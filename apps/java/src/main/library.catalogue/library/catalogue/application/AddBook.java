package library.catalogue.application;

import java.util.function.Supplier;
import library.catalogue.AddBookInput;
import library.catalogue.Book;
import library.catalogue.BookId;
import library.catalogue.Isbn;
import library.catalogue.domain.BookRules;
import library.commons.Result;
import library.commons.Results;
import library.commons.ValidationError;

// add-book-instance.md, Inputs and rejections: AddBook checks ISBN, title, author in that order.
public final class AddBook {

    private final BookStore books;
    private final Supplier<String> ids;

    public AddBook(BookStore books, Supplier<String> ids) {
        this.books = books;
        this.ids = ids;
    }

    public Result<Book, ValidationError> execute(AddBookInput input) {
        Result<Isbn, ValidationError> isbn = Isbn.of(input.isbn());
        if (!isbn.isOk()) {
            return Result.err(isbn.error());
        }
        Result<String, ValidationError> title = BookRules.title(input.title());
        if (!title.isOk()) {
            return Result.err(title.error());
        }
        Result<String, ValidationError> author = BookRules.author(input.author());
        if (!author.isOk()) {
            return Result.err(author.error());
        }
        // docs/architecture/faces.md "catalogue": the book takes its id from the injected supplier.
        BookId id = Results.valueOrThrow(BookId.of(ids.get()));
        Book book = new Book(id, isbn.value(), title.value(), author.value());
        books.store(book);
        return Result.ok(book);
    }
}
