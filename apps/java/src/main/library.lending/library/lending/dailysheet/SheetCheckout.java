package library.lending.dailysheet;

import library.catalogue.BookId;
import library.commons.LibraryBranchId;
import library.lending.patron.PatronId;

// docs/architecture/data.md "Daily sheet rows" and faces.md "lending": a sheet checkout row.
public record SheetCheckout(
        BookId bookId,
        PatronId patronId,
        LibraryBranchId libraryBranchId,
        CheckoutStatus status) {
}
