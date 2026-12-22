package library.catalogue.application;

import java.util.function.LongSupplier;
import java.util.function.Supplier;
import library.catalogue.AddBookInstanceInput;
import library.catalogue.AddBookInstanceRejection;
import library.catalogue.BookId;
import library.catalogue.BookInstance;
import library.catalogue.BookType;
import library.catalogue.Isbn;
import library.catalogue.RejectedInput;
import library.catalogue.UnknownIsbn;
import library.catalogue.domain.BookInstanceAddedEvent;
import library.commons.DomainEvent;
import library.commons.LibraryBranchId;
import library.commons.Publisher;
import library.commons.Result;
import library.commons.Results;
import library.commons.ValidationError;

// add-book-instance.md, Inputs and rejections: AddBookInstance checks ISBN, bookType, branch, known ISBN.
public final class AddBookInstance {

    private final BookStore books;
    private final BookInstanceStore instances;
    private final Publisher publisher;
    private final Supplier<String> ids;
    private final LongSupplier clock;

    public AddBookInstance(
            BookStore books,
            BookInstanceStore instances,
            Publisher publisher,
            Supplier<String> ids,
            LongSupplier clock) {
        this.books = books;
        this.instances = instances;
        this.publisher = publisher;
        this.ids = ids;
        this.clock = clock;
    }

    public Result<BookInstance, AddBookInstanceRejection> execute(AddBookInstanceInput input) {
        Result<Isbn, ValidationError> isbnResult = Isbn.of(input.isbn());
        if (!isbnResult.isOk()) {
            return Result.err(new RejectedInput(isbnResult.error()));
        }
        Result<BookType, ValidationError> bookTypeResult = BookType.of(input.bookType());
        if (!bookTypeResult.isOk()) {
            return Result.err(new RejectedInput(bookTypeResult.error()));
        }
        Result<LibraryBranchId, ValidationError> branchResult =
                LibraryBranchId.of(input.libraryBranchId());
        if (!branchResult.isOk()) {
            return Result.err(new RejectedInput(branchResult.error()));
        }
        Isbn isbn = isbnResult.value();
        if (!books.containsIsbn(isbn)) {
            return Result.err(new UnknownIsbn(isbn.value()));
        }
        // docs/architecture/faces.md "catalogue": the copy and the event each take a new id; the clock is read only for occurredAt.
        BookId copyId = Results.valueOrThrow(BookId.of(ids.get()));
        String eventId = ids.get();
        BookInstance instance =
                new BookInstance(copyId, isbn, bookTypeResult.value(), branchResult.value());
        instances.store(instance);
        DomainEvent event =
                BookInstanceAddedEvent.create(instance, eventId, clock.getAsLong());
        // docs/architecture/events.md "Envelope rules": publishing goes through the catalogue's publisher so the bus appends the outbox.
        publisher.publish(event);
        return Result.ok(instance);
    }
}
