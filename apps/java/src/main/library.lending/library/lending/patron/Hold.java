package library.lending.patron;

import library.catalogue.BookId;
import library.commons.LibraryBranchId;

// faces.md, lending: a patron's hold is the copy, its branch and its end, or null for an open-ended hold.
public record Hold(BookId bookId, LibraryBranchId libraryBranchId, Long till) {
}
