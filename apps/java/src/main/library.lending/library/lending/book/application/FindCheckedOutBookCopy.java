package library.lending.book.application;

import java.util.Optional;
import library.catalogue.BookId;
import library.lending.book.BookState;
import library.lending.patron.BookForHold;
import library.lending.patron.PatronId;

// faces.md, lending: the checked-out query returns the copy only when that patron has it checked out.
public final class FindCheckedOutBookCopy {

    private final BookStore store;

    public FindCheckedOutBookCopy(BookStore store) {
        this.store = store;
    }

    public Optional<BookForHold> execute(BookId bookId, PatronId patronId) {
        return store.findBy(bookId)
                .filter(copy -> copy.state() == BookState.CHECKED_OUT
                        && copy.holder().equals(Optional.of(patronId)))
                .map(copy -> new BookForHold(
                        copy.bookId(), copy.bookType(), copy.libraryBranchId()));
    }
}
