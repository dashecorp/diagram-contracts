package library.lending.patron;

import java.util.Optional;
import library.catalogue.BookId;

// modules.md, Level 2: patron declares the port; the book component implements it to avoid a patron/book cycle.
public interface FindCheckedOutBook {

    Optional<BookForHold> findCheckedOutBook(BookId bookId, PatronId patronId);
}
