package library.catalogue.application;

import java.util.List;
import library.catalogue.BookInstance;
import library.catalogue.Isbn;

// faces.md, catalogue: the port behind the use cases; only infrastructure runs SQL.
public interface BookInstanceStore {

    void store(BookInstance instance);

    List<BookInstance> findByIsbn(Isbn isbn);
}
