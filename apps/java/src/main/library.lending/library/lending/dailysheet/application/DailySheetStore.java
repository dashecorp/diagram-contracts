package library.lending.dailysheet.application;

import java.util.List;
import library.catalogue.BookId;
import library.commons.LibraryBranchId;
import library.lending.dailysheet.SheetCheckout;
import library.lending.dailysheet.SheetHold;
import library.lending.patron.PatronId;

// docs/architecture/layers.md "application": the sheet's application layer declares the port for
// its rows; infrastructure implements it.
public interface DailySheetStore {

    void placedOnHold(BookId bookId, PatronId patronId, LibraryBranchId libraryBranchId, Long till);

    void holdCanceled(BookId bookId, PatronId patronId);

    void holdExpired(BookId bookId, PatronId patronId);

    void holdCheckedOut(BookId bookId, PatronId patronId);

    void checkoutCheckedOut(BookId bookId, PatronId patronId, LibraryBranchId libraryBranchId);

    void returned(BookId bookId, PatronId patronId);

    void overdueRegistered(BookId bookId, PatronId patronId);

    List<SheetHold> sheetHolds();

    List<SheetCheckout> sheetCheckouts();
}
