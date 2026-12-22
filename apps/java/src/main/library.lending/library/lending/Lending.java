package library.lending;

import java.util.Optional;
import library.catalogue.BookId;
import library.lending.book.BookComponent;
import library.lending.book.LendingBook;
import library.lending.patron.BookForHold;
import library.lending.patron.PatronId;

// faces.md, lending: for this stage the face offers the findBook test seam and the three copy queries;
// its commands and sheet queries belong to later stages.
public final class Lending {

    private final BookComponent book;

    Lending(BookComponent book) {
        this.book = book;
    }

    public Optional<LendingBook> findBook(BookId bookId) {
        return book.findBook(bookId);
    }

    public Optional<BookForHold> findAvailableBook(BookId bookId) {
        return book.findAvailableBook(bookId);
    }

    public Optional<BookForHold> findBookOnHold(BookId bookId, PatronId patronId) {
        return book.findBookOnHold(bookId, patronId);
    }

    public Optional<BookForHold> findCheckedOutBook(BookId bookId, PatronId patronId) {
        return book.findCheckedOutBook(bookId, patronId);
    }
}
