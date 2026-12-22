package library.catalogue.application;

import java.util.Optional;
import library.catalogue.Book;
import library.catalogue.Isbn;

// faces.md, catalogue: the port behind the use cases; only infrastructure runs SQL.
public interface BookStore {

    void store(Book book);

    boolean containsIsbn(Isbn isbn);

    Optional<Book> find(Isbn isbn);
}
