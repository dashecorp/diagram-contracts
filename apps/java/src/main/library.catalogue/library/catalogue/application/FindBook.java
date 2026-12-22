package library.catalogue.application;

import java.util.Optional;
import library.catalogue.Book;
import library.catalogue.Isbn;
import library.commons.Result;
import library.commons.ValidationError;

// faces.md, catalogue: findBook is a test seam; a text that is no ISBN finds nothing.
public final class FindBook {

    private final BookStore books;

    public FindBook(BookStore books) {
        this.books = books;
    }

    public Optional<Book> execute(String isbn) {
        Result<Isbn, ValidationError> parsed = Isbn.of(isbn);
        if (!parsed.isOk()) {
            return Optional.empty();
        }
        return books.find(parsed.value());
    }
}
