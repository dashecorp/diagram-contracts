package library.lending.book;

import java.util.Optional;
import library.catalogue.BookId;
import library.catalogue.BookType;
import library.commons.LibraryBranchId;
import library.lending.patron.PatronId;

// faces.md, lending and Java names: the copy's state, holder and hold end for the findBook test seam.
public record LendingBook(
        BookId bookId,
        BookType bookType,
        LibraryBranchId libraryBranchId,
        BookState state,
        Optional<PatronId> holder,
        Optional<Long> till) {
}
