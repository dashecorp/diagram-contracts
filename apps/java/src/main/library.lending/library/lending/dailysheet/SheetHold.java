package library.lending.dailysheet;

import library.catalogue.BookId;
import library.commons.LibraryBranchId;
import library.lending.patron.PatronId;

// docs/architecture/data.md "Daily sheet rows" and faces.md "lending": a sheet hold row, with
// a null till for an open-ended hold.
public record SheetHold(
        BookId bookId,
        PatronId patronId,
        LibraryBranchId libraryBranchId,
        Long till,
        HoldStatus status) {
}
