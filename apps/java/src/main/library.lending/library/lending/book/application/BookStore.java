package library.lending.book.application;

import java.util.Optional;
import library.catalogue.BookId;
import library.lending.book.domain.BookCopy;

// layers.md, application: the book component declares the port for its copy store; a save from an old
// version is rejected with the commons stale-aggregate error (docs/runtime.md "Concurrency: two different tests").
public interface BookStore {

    Optional<BookCopy> findBy(BookId bookId);

    void add(BookCopy copy);

    void save(BookCopy copy);
}
