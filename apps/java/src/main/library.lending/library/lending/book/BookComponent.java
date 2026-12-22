package library.lending.book;

import java.util.Optional;
import java.util.function.LongSupplier;
import java.util.function.Supplier;
import library.catalogue.BookId;
import library.commons.Bus;
import library.commons.HandlerRegistration;
import library.commons.OwnerSql;
import library.commons.Publisher;
import library.lending.book.application.BookCheckedOutHandler;
import library.lending.book.application.BookHoldCanceledHandler;
import library.lending.book.application.BookHoldExpiredHandler;
import library.lending.book.application.BookInstanceAddedHandler;
import library.lending.book.application.BookPlacedOnHoldHandler;
import library.lending.book.application.BookReturnedHandler;
import library.lending.book.application.BookStore;
import library.lending.book.application.FindAvailableBookCopy;
import library.lending.book.application.FindBookCopy;
import library.lending.book.application.FindBookOnHoldCopy;
import library.lending.book.application.FindCheckedOutBookCopy;
import library.lending.book.infrastructure.SqlBookStore;
import library.lending.patron.BookForHold;
import library.lending.patron.FindAvailableBook;
import library.lending.patron.FindBookOnHold;
import library.lending.patron.FindCheckedOutBook;
import library.lending.patron.PatronId;

// faces.md, lending; events.md, Handlers and their ids: the book component's entry point wires its
// store and queries, subscribes its six handlers, and gives lending the copy lookup and patron ports.
public final class BookComponent implements FindAvailableBook, FindBookOnHold, FindCheckedOutBook {

    private static final String MODULE_NAME = "lending";
    private static final String COMPONENT_NAME = "book";

    private final FindBookCopy bookLookup;
    private final FindAvailableBookCopy availableBookQuery;
    private final FindBookOnHoldCopy holdBookQuery;
    private final FindCheckedOutBookCopy checkedOutBookQuery;

    private BookComponent(
            FindBookCopy bookLookup,
            FindAvailableBookCopy availableBookQuery,
            FindBookOnHoldCopy holdBookQuery,
            FindCheckedOutBookCopy checkedOutBookQuery) {
        this.bookLookup = bookLookup;
        this.availableBookQuery = availableBookQuery;
        this.holdBookQuery = holdBookQuery;
        this.checkedOutBookQuery = checkedOutBookQuery;
    }

    public static BookComponent create(OwnerSql sql, Bus bus, LongSupplier clock, Supplier<String> ids) {
        BookStore store = new SqlBookStore(sql);
        Publisher publisher = bus.publisherFor(MODULE_NAME, COMPONENT_NAME);
        BookInstanceAddedHandler instanceAdded = new BookInstanceAddedHandler(store);
        BookPlacedOnHoldHandler placedOnHold =
                new BookPlacedOnHoldHandler(store, publisher, clock, ids);
        BookHoldCanceledHandler holdCanceled = new BookHoldCanceledHandler(store);
        BookCheckedOutHandler checkedOut = new BookCheckedOutHandler(store);
        BookReturnedHandler returned = new BookReturnedHandler(store);
        BookHoldExpiredHandler holdExpired = new BookHoldExpiredHandler(store);

        // events.md, Handlers and their ids: one registration per book handler, with its row's id and type.
        bus.subscribe(
                new HandlerRegistration(
                        "book.on-instance-added", MODULE_NAME, COMPONENT_NAME,
                        "BookInstanceAddedToCatalogue"),
                instanceAdded::handle);
        bus.subscribe(
                new HandlerRegistration(
                        "book.on-placed-on-hold", MODULE_NAME, COMPONENT_NAME, "BookPlacedOnHold"),
                placedOnHold::handle);
        bus.subscribe(
                new HandlerRegistration(
                        "book.on-hold-canceled", MODULE_NAME, COMPONENT_NAME, "BookHoldCanceled"),
                holdCanceled::handle);
        bus.subscribe(
                new HandlerRegistration(
                        "book.on-checked-out", MODULE_NAME, COMPONENT_NAME, "BookCheckedOut"),
                checkedOut::handle);
        bus.subscribe(
                new HandlerRegistration(
                        "book.on-returned", MODULE_NAME, COMPONENT_NAME, "BookReturned"),
                returned::handle);
        bus.subscribe(
                new HandlerRegistration(
                        "book.on-hold-expired", MODULE_NAME, COMPONENT_NAME, "BookHoldExpired"),
                holdExpired::handle);

        return new BookComponent(
                new FindBookCopy(store),
                new FindAvailableBookCopy(store),
                new FindBookOnHoldCopy(store),
                new FindCheckedOutBookCopy(store));
    }

    public Optional<LendingBook> findBook(BookId bookId) {
        return bookLookup.execute(bookId);
    }

    // modules.md, Level 2: the book component implements the patron's three query ports.
    @Override
    public Optional<BookForHold> findAvailableBook(BookId bookId) {
        return availableBookQuery.execute(bookId);
    }

    @Override
    public Optional<BookForHold> findBookOnHold(BookId bookId, PatronId patronId) {
        return holdBookQuery.execute(bookId, patronId);
    }

    @Override
    public Optional<BookForHold> findCheckedOutBook(BookId bookId, PatronId patronId) {
        return checkedOutBookQuery.execute(bookId, patronId);
    }
}
