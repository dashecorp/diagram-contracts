package library.lending.book.application;

import java.util.Optional;
import library.catalogue.BookId;
import library.lending.book.LendingBook;

// faces.md, lending: the findBook test seam returns the copy's state, holder and hold end, or none.
public final class FindBookCopy {

    private final BookStore store;

    public FindBookCopy(BookStore store) {
        this.store = store;
    }

    public Optional<LendingBook> execute(BookId bookId) {
        return store.findBy(bookId)
                .map(copy -> new LendingBook(
                        copy.bookId(),
                        copy.bookType(),
                        copy.libraryBranchId(),
                        copy.state(),
                        copy.holder(),
                        copy.till()));
    }
}
