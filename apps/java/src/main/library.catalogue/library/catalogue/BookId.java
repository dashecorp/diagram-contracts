package library.catalogue;

import library.commons.Result;
import library.commons.Results;
import library.commons.ValidationError;

// faces.md, catalogue and Conventions: the book id is trimmed, not blank, and equals by text.
public final class BookId {

    private static final String FIELD_BOOK_ID = "bookId";

    private final String value;

    private BookId(String value) {
        this.value = value;
    }

    public static Result<BookId, ValidationError> of(String text) {
        Result<String, ValidationError> validated = Results.trimmedNonEmpty(FIELD_BOOK_ID, text);
        if (!validated.isOk()) {
            return Result.err(validated.error());
        }
        return Result.ok(new BookId(validated.value()));
    }

    public String value() {
        return value;
    }

    @Override
    public boolean equals(Object other) {
        if (this == other) {
            return true;
        }
        if (!(other instanceof BookId that)) {
            return false;
        }
        return value.equals(that.value);
    }

    @Override
    public int hashCode() {
        return value.hashCode();
    }
}
