package library.lending;

import library.commons.FlowMessage;
import library.commons.FlowRecorder;
import library.commons.OwnerSql;
import library.commons.Transaction;
import library.lending.book.BookComponent;
import library.lending.dailysheet.DailySheetComponent;
import library.lending.patron.FindAvailableBook;
import library.lending.patron.PatronComponent;
import library.lending.patronprofile.PatronProfileComponent;

// docs/runtime.md "Event delivery": the module entry point creates its components and gives
// lending the module's transaction; it does not seal the bus.
public final class LendingModule {

    private static final String PATRON = "patron";
    private static final String PATRONPROFILE = "patronprofile";
    private static final String BOOK = "book";
    private static final String PLACE_ON_HOLD = "PlaceOnHold";
    private static final String FIND_AVAILABLE_BOOK = "FindAvailableBook";

    private LendingModule() {
    }

    public static Lending create(LendingDependencies dependencies) {
        FlowRecorder recorder = dependencies.recorder();
        OwnerSql bookSql = dependencies.database().bookSql();
        BookComponent book = BookComponent.create(
                bookSql, dependencies.bus(), dependencies.clock(), dependencies.ids());
        // docs/adr/0009-java-gates.md "Flow recordings (G5)": the hold command's query records the
        // ask to the book, while the face's own findAvailableBook stays unrecorded.
        FindAvailableBook recordedFindAvailableBook = bookId -> {
            recorder.record(FlowMessage.call(PATRON, BOOK, FIND_AVAILABLE_BOOK));
            return book.findAvailableBook(bookId);
        };
        OwnerSql patronSql = dependencies.database().patronSql();
        PatronComponent patron = PatronComponent.create(
                patronSql,
                dependencies.bus(),
                dependencies.clock(),
                dependencies.ids(),
                recordedFindAvailableBook,
                recorder);
        OwnerSql dailysheetSql = dependencies.database().dailysheetSql();
        DailySheetComponent dailysheet = DailySheetComponent.create(
                dailysheetSql, dependencies.bus());
        Transaction transaction = dependencies.database().ports().transaction();
        PatronProfileComponent patronprofile = PatronProfileComponent.create(
                input -> {
                    // docs/adr/0009-java-gates.md "Flow recordings (G5)": each route call records
                    // the ask from the profile to the patron before its transaction.
                    recorder.record(FlowMessage.call(PATRONPROFILE, PATRON, PLACE_ON_HOLD));
                    return transaction.call(() -> patron.placeOnHold(input));
                },
                recorder);
        return new Lending(book, patron, dailysheet, patronprofile, transaction, recorder);
    }
}
