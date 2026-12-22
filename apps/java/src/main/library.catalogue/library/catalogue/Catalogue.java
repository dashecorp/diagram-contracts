package library.catalogue;

import java.util.List;
import java.util.Optional;
import library.catalogue.application.AddBook;
import library.catalogue.application.AddBookInstance;
import library.catalogue.application.FindBook;
import library.catalogue.application.InstancesOf;
import library.commons.Result;
import library.commons.Transaction;
import library.commons.ValidationError;

// faces.md, catalogue: the two commands and the two read test seams.
public final class Catalogue {

    private final AddBook addBook;
    private final AddBookInstance addBookInstance;
    private final FindBook findBook;
    private final InstancesOf instancesOf;
    private final Transaction transaction;

    Catalogue(
            AddBook addBook,
            AddBookInstance addBookInstance,
            FindBook findBook,
            InstancesOf instancesOf,
            Transaction transaction) {
        this.addBook = addBook;
        this.addBookInstance = addBookInstance;
        this.findBook = findBook;
        this.instancesOf = instancesOf;
        this.transaction = transaction;
    }

    // docs/runtime.md "Event delivery": the command and its publish run inside one transaction opened at the face.
    public Result<Book, ValidationError> addBook(AddBookInput input) {
        return transaction.call(() -> addBook.execute(input));
    }

    // docs/runtime.md "Event delivery": the command and its publish run inside one transaction opened at the face.
    public Result<BookInstance, AddBookInstanceRejection> addBookInstance(AddBookInstanceInput input) {
        return transaction.call(() -> addBookInstance.execute(input));
    }

    public Optional<Book> findBook(String isbn) {
        return findBook.execute(isbn);
    }

    public List<BookInstance> instancesOf(String isbn) {
        return instancesOf.execute(isbn);
    }
}
