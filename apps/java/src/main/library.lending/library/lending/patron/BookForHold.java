package library.lending.patron;

import library.catalogue.BookId;
import library.catalogue.BookType;
import library.commons.LibraryBranchId;

// faces.md, lending: the copy as a patron's hold query sees it (id, type, branch).
public record BookForHold(BookId bookId, BookType bookType, LibraryBranchId libraryBranchId) {
}
