package library.catalogue;

import library.commons.LibraryBranchId;

// faces.md, catalogue Java names: the stored copy exposed by addBookInstance and instancesOf.
public record BookInstance(
        BookId id, Isbn isbn, BookType bookType, LibraryBranchId libraryBranchId) {
}
