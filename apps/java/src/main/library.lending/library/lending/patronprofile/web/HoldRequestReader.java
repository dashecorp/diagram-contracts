package library.lending.patronprofile.web;

import java.util.Optional;
import library.catalogue.BookId;
import library.commons.LibraryBranchId;
import library.commons.Result;
import library.commons.ValidationError;
import library.lending.patron.PatronId;

// docs/architecture/flows/place-on-hold.md "The HTTP route": the fields are checked in the page's
// order, and the first check that fails gives the reason.
final class HoldRequestReader {

    private static final String BOOK_ID_FIELD = "bookId";
    private static final String LIBRARY_BRANCH_ID_FIELD = "libraryBranchId";
    private static final String NUMBER_OF_DAYS_FIELD = "numberOfDays";

    private static final String PATRON_ID_EMPTY = "patronId must not be empty";
    private static final String BOOK_ID_EMPTY = "bookId must not be empty";
    private static final String LIBRARY_BRANCH_ID_EMPTY = "libraryBranchId must not be empty";
    private static final String NOT_JSON_OBJECT = "body must be a JSON object";
    private static final String UNKNOWN_FIELD_PREFIX = "unknown field: ";
    private static final String BOOK_ID_NOT_STRING = "bookId must be a string";
    private static final String LIBRARY_BRANCH_ID_NOT_STRING = "libraryBranchId must be a string";
    private static final String NUMBER_OF_DAYS_TYPE = "numberOfDays must be a number or null";
    private static final String HOLD_DAYS = "holdDays must be a whole number from 1 to 365";

    private static final double LONG_MINIMUM = (double) Long.MIN_VALUE;
    private static final double LONG_LIMIT = (double) Long.MAX_VALUE;

    Result<HoldRequest, String> read(String patronId, String body) {
        Result<PatronId, String> id = readPatronId(patronId);
        if (!id.isOk()) {
            return Result.err(id.error());
        }
        Result<JsonObject, String> object = readJsonObject(body);
        if (!object.isOk()) {
            return Result.err(object.error());
        }
        Result<JsonObject, String> known = checkUnknownFields(object.value());
        if (!known.isOk()) {
            return Result.err(known.error());
        }
        Result<String, String> bookText = readRequiredText(
                known.value(), BOOK_ID_FIELD, BOOK_ID_NOT_STRING);
        if (!bookText.isOk()) {
            return Result.err(bookText.error());
        }
        Result<String, String> branchText = readRequiredText(
                known.value(), LIBRARY_BRANCH_ID_FIELD, LIBRARY_BRANCH_ID_NOT_STRING);
        if (!branchText.isOk()) {
            return Result.err(branchText.error());
        }
        Result<Optional<Double>, String> days = readNumberOfDaysType(known.value());
        if (!days.isOk()) {
            return Result.err(days.error());
        }
        Result<BookId, String> bookId = readBookId(bookText.value());
        if (!bookId.isOk()) {
            return Result.err(bookId.error());
        }
        Result<LibraryBranchId, String> branchId = checkLibraryBranchId(branchText.value());
        if (!branchId.isOk()) {
            return Result.err(branchId.error());
        }
        Result<Long, String> holdDays = readHoldDays(days.value());
        if (!holdDays.isOk()) {
            return Result.err(holdDays.error());
        }
        return Result.ok(new HoldRequest(id.value(), bookId.value(), holdDays.value()));
    }

    private Result<PatronId, String> readPatronId(String patronId) {
        Result<PatronId, ValidationError> id = PatronId.of(patronId);
        if (!id.isOk()) {
            return Result.err(PATRON_ID_EMPTY);
        }
        return Result.ok(id.value());
    }

    private Result<JsonObject, String> readJsonObject(String body) {
        Optional<JsonValue> parsed = JsonReader.read(body);
        if (parsed.isEmpty()) {
            return Result.err(NOT_JSON_OBJECT);
        }
        JsonValue value = parsed.get();
        if (!(value instanceof JsonObject object)) {
            return Result.err(NOT_JSON_OBJECT);
        }
        return Result.ok(object);
    }

    private Result<JsonObject, String> checkUnknownFields(JsonObject object) {
        for (JsonField field : object.fields()) {
            String name = field.name();
            if (!name.equals(BOOK_ID_FIELD)
                    && !name.equals(LIBRARY_BRANCH_ID_FIELD)
                    && !name.equals(NUMBER_OF_DAYS_FIELD)) {
                return Result.err(UNKNOWN_FIELD_PREFIX + name);
            }
        }
        return Result.ok(object);
    }

    private Result<String, String> readRequiredText(
            JsonObject object, String fieldName, String reason) {
        Optional<JsonValue> value = valueOfField(object, fieldName);
        if (value.isEmpty()) {
            return Result.err(reason);
        }
        JsonValue found = value.get();
        if (!(found instanceof JsonString string)) {
            return Result.err(reason);
        }
        return Result.ok(string.text());
    }

    private Result<Optional<Double>, String> readNumberOfDaysType(JsonObject object) {
        Optional<JsonValue> value = valueOfField(object, NUMBER_OF_DAYS_FIELD);
        if (value.isEmpty()) {
            return Result.ok(Optional.empty());
        }
        JsonValue found = value.get();
        if (found instanceof JsonNull) {
            return Result.ok(Optional.empty());
        }
        if (!(found instanceof JsonNumber number)) {
            return Result.err(NUMBER_OF_DAYS_TYPE);
        }
        Double days = number.value();
        return Result.ok(Optional.of(days));
    }

    private Result<BookId, String> readBookId(String text) {
        Result<BookId, ValidationError> book = BookId.of(text);
        if (!book.isOk()) {
            return Result.err(BOOK_ID_EMPTY);
        }
        return Result.ok(book.value());
    }

    private Result<LibraryBranchId, String> checkLibraryBranchId(String text) {
        Result<LibraryBranchId, ValidationError> branch = LibraryBranchId.of(text);
        if (!branch.isOk()) {
            return Result.err(LIBRARY_BRANCH_ID_EMPTY);
        }
        return Result.ok(branch.value());
    }

    private Result<Long, String> readHoldDays(Optional<Double> value) {
        if (value.isEmpty()) {
            Long openEnded = null;
            return Result.ok(openEnded);
        }
        double days = value.get();
        if (!Double.isFinite(days)
                || days != Math.rint(days)
                || days < LONG_MINIMUM
                || days >= LONG_LIMIT) {
            return Result.err(HOLD_DAYS);
        }
        Long wholeDays = (long) days;
        return Result.ok(wholeDays);
    }

    private Optional<JsonValue> valueOfField(JsonObject object, String name) {
        Optional<JsonValue> found = Optional.empty();
        for (JsonField field : object.fields()) {
            if (field.name().equals(name)) {
                found = Optional.of(field.value());
            }
        }
        return found;
    }
}
