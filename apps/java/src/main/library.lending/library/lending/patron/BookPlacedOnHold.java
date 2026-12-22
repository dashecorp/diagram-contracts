package library.lending.patron;

import library.catalogue.BookId;
import library.commons.LibraryBranchId;

// events.md, Events and their payloads: BookPlacedOnHold names the patron, copy, branch and end;
// faces.md, Java names: BookPlacedOnHold(patronId, bookId, libraryBranchId, till), till null for open-ended.
public record BookPlacedOnHold(
        PatronId patronId,
        BookId bookId,
        LibraryBranchId libraryBranchId,
        Long till) {
}
