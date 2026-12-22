package library.lending;

import java.util.List;
import java.util.Optional;
import library.catalogue.BookId;
import library.commons.LibraryBranchId;
import library.commons.Result;
import library.commons.Transaction;
import library.lending.book.BookComponent;
import library.lending.book.LendingBook;
import library.lending.dailysheet.DailySheetComponent;
import library.lending.dailysheet.SheetCheckout;
import library.lending.dailysheet.SheetHold;
import library.lending.patron.BookForHold;
import library.lending.patron.BookPlacedOnHold;
import library.lending.patron.CreatePatronInput;
import library.lending.patron.Hold;
import library.lending.patron.PatronComponent;
import library.lending.patron.PatronCreated;
import library.lending.patron.PatronId;
import library.lending.patron.PlaceOnHoldInput;
import library.lending.patron.PlaceOnHoldRejection;
import library.lending.patronprofile.HoldHttpAnswer;
import library.lending.patronprofile.PatronProfileComponent;

// docs/runtime.md "Event delivery": each command and the test seam run in one module transaction;
// a query opens none.
public final class Lending {

    private final BookComponent book;
    private final PatronComponent patron;
    private final DailySheetComponent dailysheet;
    private final PatronProfileComponent patronprofile;
    private final Transaction transaction;

    Lending(
            BookComponent book,
            PatronComponent patron,
            DailySheetComponent dailysheet,
            PatronProfileComponent patronprofile,
            Transaction transaction) {
        this.book = book;
        this.patron = patron;
        this.dailysheet = dailysheet;
        this.patronprofile = patronprofile;
        this.transaction = transaction;
    }

    public PatronCreated createPatron(CreatePatronInput input) {
        return transaction.call(() -> patron.createPatron(input));
    }

    public Result<BookPlacedOnHold, PlaceOnHoldRejection> placeOnHold(PlaceOnHoldInput input) {
        return transaction.call(() -> patron.placeOnHold(input));
    }

    public HoldHttpAnswer placeHttpHold(String patronId, String body) {
        return patronprofile.placeHttpHold(patronId, body);
    }

    public List<Hold> patronHolds(PatronId patronId) {
        return patron.patronHolds(patronId);
    }

    public List<SheetHold> sheetHolds() {
        return dailysheet.sheetHolds();
    }

    public List<SheetCheckout> sheetCheckouts() {
        return dailysheet.sheetCheckouts();
    }

    public void registerOverdueCheckout(
            PatronId patronId, BookId bookId, LibraryBranchId libraryBranchId) {
        transaction.run(() ->
                patron.registerOverdueCheckout(patronId, bookId, libraryBranchId));
    }

    public Optional<LendingBook> findBook(BookId bookId) {
        return book.findBook(bookId);
    }

    public Optional<BookForHold> findAvailableBook(BookId bookId) {
        return book.findAvailableBook(bookId);
    }

    public Optional<BookForHold> findBookOnHold(BookId bookId, PatronId patronId) {
        return book.findBookOnHold(bookId, patronId);
    }

    public Optional<BookForHold> findCheckedOutBook(BookId bookId, PatronId patronId) {
        return book.findCheckedOutBook(bookId, patronId);
    }
}
