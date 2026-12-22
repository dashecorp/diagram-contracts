package library.lending.patron;

import java.util.List;
import java.util.function.LongSupplier;
import java.util.function.Supplier;
import library.catalogue.BookId;
import library.commons.Bus;
import library.commons.FlowRecorder;
import library.commons.HandlerRegistration;
import library.commons.LibraryBranchId;
import library.commons.OwnerSql;
import library.commons.Publisher;
import library.commons.Result;
import library.lending.patron.application.BookDuplicateHoldFoundHandler;
import library.lending.patron.application.CreatePatron;
import library.lending.patron.application.FindPatronHolds;
import library.lending.patron.application.PatronStore;
import library.lending.patron.application.PlaceOnHold;
import library.lending.patron.application.RegisterOverdueCheckout;
import library.lending.patron.infrastructure.SqlPatronStore;

// docs/architecture/events.md "Handlers and their ids": the patron subscribes its one handler,
// patron.on-duplicate-hold-found, under module lending and component patron.
public final class PatronComponent {

    private static final String MODULE_NAME = "lending";
    private static final String COMPONENT_NAME = "patron";
    private static final String DUPLICATE_HOLD_HANDLER_ID = "patron.on-duplicate-hold-found";
    private static final String BOOK_DUPLICATE_HOLD_FOUND = "BookDuplicateHoldFound";

    private final CreatePatron createPatron;
    private final PlaceOnHold placeOnHold;
    private final FindPatronHolds findPatronHolds;
    private final RegisterOverdueCheckout registerOverdueCheckout;

    private PatronComponent(
            CreatePatron createPatron,
            PlaceOnHold placeOnHold,
            FindPatronHolds findPatronHolds,
            RegisterOverdueCheckout registerOverdueCheckout) {
        this.createPatron = createPatron;
        this.placeOnHold = placeOnHold;
        this.findPatronHolds = findPatronHolds;
        this.registerOverdueCheckout = registerOverdueCheckout;
    }

    public static PatronComponent create(
            OwnerSql sql,
            Bus bus,
            LongSupplier clock,
            Supplier<String> ids,
            FindAvailableBook findAvailableBook,
            FlowRecorder recorder) {
        PatronStore store = new SqlPatronStore(sql);
        Publisher publisher = bus.publisherFor(MODULE_NAME, COMPONENT_NAME);
        CreatePatron createPatron = new CreatePatron(store, publisher, clock, ids);
        PlaceOnHold placeOnHold =
                new PlaceOnHold(store, findAvailableBook, publisher, clock, ids);
        FindPatronHolds findPatronHolds = new FindPatronHolds(store);
        RegisterOverdueCheckout registerOverdueCheckout = new RegisterOverdueCheckout(store);
        BookDuplicateHoldFoundHandler duplicateHoldHandler =
                new BookDuplicateHoldFoundHandler(store, publisher, clock, ids, recorder);
        bus.subscribe(
                new HandlerRegistration(
                        DUPLICATE_HOLD_HANDLER_ID,
                        MODULE_NAME,
                        COMPONENT_NAME,
                        BOOK_DUPLICATE_HOLD_FOUND),
                duplicateHoldHandler::handle);
        return new PatronComponent(
                createPatron, placeOnHold, findPatronHolds, registerOverdueCheckout);
    }

    public PatronCreated createPatron(CreatePatronInput input) {
        return createPatron.execute(input);
    }

    public Result<BookPlacedOnHold, PlaceOnHoldRejection> placeOnHold(PlaceOnHoldInput input) {
        return placeOnHold.execute(input);
    }

    public List<Hold> patronHolds(PatronId patronId) {
        return findPatronHolds.execute(patronId);
    }

    public void registerOverdueCheckout(
            PatronId patronId, BookId bookId, LibraryBranchId libraryBranchId) {
        registerOverdueCheckout.execute(patronId, bookId, libraryBranchId);
    }
}
