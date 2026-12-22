package library.lending;

import library.commons.OwnerSql;
import library.commons.Transaction;
import library.lending.book.BookComponent;
import library.lending.dailysheet.DailySheetComponent;
import library.lending.patron.PatronComponent;
import library.lending.patronprofile.PatronProfileComponent;

// docs/runtime.md "Event delivery": the module entry point creates its components and gives
// lending the module's transaction; it does not seal the bus.
public final class LendingModule {

    private LendingModule() {
    }

    public static Lending create(LendingDependencies dependencies) {
        OwnerSql bookSql = dependencies.database().bookSql();
        BookComponent book = BookComponent.create(
                bookSql, dependencies.bus(), dependencies.clock(), dependencies.ids());
        OwnerSql patronSql = dependencies.database().patronSql();
        PatronComponent patron = PatronComponent.create(
                patronSql,
                dependencies.bus(),
                dependencies.clock(),
                dependencies.ids(),
                book);
        OwnerSql dailysheetSql = dependencies.database().dailysheetSql();
        DailySheetComponent dailysheet = DailySheetComponent.create(
                dailysheetSql, dependencies.bus());
        Transaction transaction = dependencies.database().ports().transaction();
        PatronProfileComponent patronprofile = PatronProfileComponent.create(
                input -> transaction.call(() -> patron.placeOnHold(input)));
        return new Lending(book, patron, dailysheet, patronprofile, transaction);
    }
}
