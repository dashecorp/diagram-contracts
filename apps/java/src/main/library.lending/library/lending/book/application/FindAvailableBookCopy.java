package library.lending.book.application;

import java.util.Optional;
import library.catalogue.BookId;
import library.lending.book.BookState;
import library.lending.patron.BookForHold;

// faces.md, lending: the available-copy query returns the copy only when its state is available.
public final class FindAvailableBookCopy {

    private final BookStore store;

    public FindAvailableBookCopy(BookStore store) {
        this.store = store;
    }

    public Optional<BookForHold> execute(BookId bookId) {
        return store.findBy(bookId)
                .filter(copy -> copy.state() == BookState.AVAILABLE)
                .map(copy -> new BookForHold(
                        copy.bookId(), copy.bookType(), copy.libraryBranchId()));
    }
}
