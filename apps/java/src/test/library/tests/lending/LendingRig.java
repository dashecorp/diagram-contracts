package library.tests.lending;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import library.catalogue.BookId;
import library.catalogue.BookType;
import library.commons.Bus;
import library.commons.DomainEvent;
import library.commons.Events;
import library.commons.LibraryBranchId;
import library.commons.Manifest;
import library.commons.ModulePortSet;
import library.commons.OutboxEntry;
import library.commons.Publisher;
import library.commons.RegisteredHandler;
import library.commons.Result;
import library.lending.Lending;
import library.lending.LendingDatabase;
import library.lending.LendingDependencies;
import library.lending.LendingModule;
import library.lending.book.BookState;
import library.lending.book.LendingBook;
import library.lending.patron.BookPlacedOnHold;
import library.lending.patron.CreatePatronInput;
import library.lending.patron.PatronId;
import library.lending.patron.PatronType;
import library.lending.patron.PlaceOnHoldInput;
import library.lending.patron.PlaceOnHoldRejection;
import org.junit.jupiter.api.Assertions;

// Lead-owned test helper: lending alone, over its own in-memory database, wired as a lending-only app (docs/architecture/faces.md#lending)
// (a bus holding only the lending module, a clock at 1000 that a test can move, ids "id-1", "id-2", ...). The
// lending module is created BEFORE the bus is sealed, because creating it registers its handlers and seal() checks
// them against the manifest. The module's outbox is wrapped in a recording outbox over the real one, and the pump
// delivers what was appended. Each test closes its rig with try-with-resources, because tests may not use lifecycle
// hooks.
//
// STAGED (#411, stage 2 of 3): the book and the patron components are built, so the bus is sealed with the
// database's manifest cut down to their seven handlers (what every component publishes is kept whole). The last
// stage seals with the database's own manifest.
final class LendingRig implements AutoCloseable {

    static final long START = 1000L;
    static final long DAY = 86_400_000L;

    final LendingDatabase database;
    final Bus bus;
    final MovableClock clock;
    final LendingIds ids;
    final Lending lending;
    // Every entry any module appended, in append order, kept after it is marked sent.
    final List<OutboxEntry> log;
    final LendingTestPump pump;

    private int published;

    private LendingRig(
        LendingDatabase database,
        Bus bus,
        MovableClock clock,
        LendingIds ids,
        Lending lending,
        List<OutboxEntry> log,
        LendingTestPump pump) {
        this.database = database;
        this.bus = bus;
        this.clock = clock;
        this.ids = ids;
        this.lending = lending;
        this.log = log;
        this.pump = pump;
    }

    static LendingRig open() {
        LendingDatabase database = LendingDatabase.openInMemory();
        List<OutboxEntry> log = new ArrayList<>();
        Bus bus = Bus.create(Map.of(
            "lending",
            new ModulePortSet(
                stagedManifest(database.ports().manifest()),
                new LendingRecordingOutbox(database.ports().outbox(), log),
                database.ports().receipts(),
                database.ports().transaction())));
        MovableClock clock = new MovableClock(START);
        LendingIds ids = new LendingIds();
        Lending lending = LendingModule.create(new LendingDependencies(database, bus, clock, ids));
        bus.seal();
        return new LendingRig(database, bus, clock, ids, lending, log, new LendingTestPump(bus, log));
    }

    // The manifest of the components built so far: everything the database's manifest publishes, and the handlers
    // of the book and the patron components only.
    private static Manifest stagedManifest(Manifest full) {
        return new Manifest(
            full.publishes(),
            Map.of("book", full.handles().get("book"), "patron", full.handles().get("patron")));
    }

    // Value objects from text, checked to be valid.
    static PatronId patron(String value) {
        return PatronId.of(value).value();
    }

    static BookId book(String value) {
        return BookId.of(value).value();
    }

    static LibraryBranchId branch(String value) {
        return LibraryBranchId.of(value).value();
    }

    static BookType bookType(String value) {
        return BookType.of(value).value();
    }

    // The end of a hold of the given days placed while the clock still stands at START.
    static Long tillAfter(long days) {
        return START + days * DAY;
    }

    // A payload from key, value, key, value, ...; a HashMap because a value may be null. Numbers must be Long.
    static Map<String, Object> payload(Object... pairs) {
        Map<String, Object> result = new HashMap<>();
        for (int index = 0; index < pairs.length; index += 2) {
            result.put((String) pairs[index], pairs[index + 1]);
        }
        return result;
    }

    // The payload of BookPlacedOnHold as the patron component publishes it.
    static Map<String, Object> placedPayload(String book, String patron, String branch, Long till) {
        return payload("bookId", book, "patronId", patron, "libraryBranchId", branch, "till", till);
    }

    // The payload of BookCheckedOut, BookReturned, BookHoldExpired and OverdueCheckoutRegistered.
    static Map<String, Object> bookPatronBranchPayload(String book, String patron, String branch) {
        return payload("bookId", book, "patronId", patron, "libraryBranchId", branch);
    }

    PatronId createPatron(PatronType type) {
        return lending.createPatron(new CreatePatronInput(type)).patronId();
    }

    Result<BookPlacedOnHold, PlaceOnHoldRejection> placeHold(PatronId patron, String bookId, Long holdDays) {
        return lending.placeOnHold(new PlaceOnHoldInput(patron, book(bookId), holdDays));
    }

    // Adds an available copy to lending's book component by handing it a BookInstanceAddedToCatalogue event, as
    // the catalogue would deliver it (event id "added-<book id>"). Nothing is appended to the outbox.
    void addBook(String bookId, String bookType, String branch) {
        deliverToBook(
            "BookInstanceAddedToCatalogue",
            "added-" + bookId,
            payload("bookId", bookId, "bookType", bookType, "libraryBranchId", branch));
    }

    void addBook(String bookId) {
        addBook(bookId, "Circulating", "branch-1");
    }

    // Hands an event to the book component's handler for its type, inside the lending transaction. The payload holds
    // the bookId, which is the aggregate; the event is stamped at START and correlated as "correlation-<event id>".
    void deliverToBook(String type, String eventId, Map<String, Object> payload) {
        deliverTo("book", type, eventId, payload);
    }

    // The same for the patron component's handler (BookDuplicateHoldFound).
    void deliverToPatron(String type, String eventId, Map<String, Object> payload) {
        deliverTo("patron", type, eventId, payload);
    }

    private void deliverTo(String component, String type, String eventId, Map<String, Object> payload) {
        DomainEvent event = Events.newEvent(
            type, (String) payload.get("bookId"), payload, eventId, START, "correlation-" + eventId, null);
        RegisteredHandler handler = handlerOf(type, component);
        bus.ports("lending").transaction().run(() -> handler.handler().accept(event));
    }

    // A BookPlacedOnHold for the copy at branch-1, as the book component receives it (event id "hold-<patron>-<book>").
    void deliverPlacedOnHold(String patron, Long till, String bookId) {
        deliverToBook("BookPlacedOnHold", "hold-" + patron + "-" + bookId, placedPayload(bookId, patron, "branch-1", till));
    }

    // The lending handler of the given component registered for the type; fails if there is none.
    RegisteredHandler handlerOf(String type, String component) {
        for (RegisteredHandler handler : bus.handlersFor(type)) {
            if (handler.module().equals("lending") && handler.component().equals(component)) {
                return handler;
            }
        }
        throw new AssertionError("no lending/" + component + " handler for " + type);
    }

    // Places the patron's holds of 7 days on the books, adding each as an available copy first, and checks each was
    // placed. No delivery runs, so the book component still lists each copy as available.
    void holdBooks(PatronId patron, String... bookIds) {
        for (String bookId : bookIds) {
            addBook(bookId);
            Result<BookPlacedOnHold, PlaceOnHoldRejection> result = placeHold(patron, bookId, 7L);
            Assertions.assertTrue(result.isOk(), "expected a hold for " + bookId);
        }
    }

    // Gives the patron the number of overdue checkouts at the branch, through the test-only seam on the face.
    void addOverdue(PatronId patron, int count, String branchId) {
        for (int index = 0; index < count; index++) {
            lending.registerOverdueCheckout(patron, book("overdue-" + index), branch(branchId));
        }
    }

    // Publishes an event as the lending patron component (for events no command produces yet), in one transaction,
    // then delivers everything pending.
    void publishAsPatron(String type, String patron, Map<String, Object> payload) {
        published++;
        String eventId = "published-" + published;
        DomainEvent event =
            Events.newEvent(type, patron, payload, eventId, clock.getAsLong(), "correlation-" + eventId, null);
        Publisher publisher = bus.publisherFor("lending", "patron");
        bus.ports("lending").transaction().run(() -> publisher.publish(event));
        pump.drain();
    }

    // Every event any module appended, in append order.
    List<DomainEvent> events() {
        List<DomainEvent> events = new ArrayList<>();
        for (OutboxEntry entry : log) {
            events.add(entry.event());
        }
        return events;
    }

    List<DomainEvent> eventsOfType(String type) {
        List<DomainEvent> events = new ArrayList<>();
        for (DomainEvent event : events()) {
            if (event.type().equals(type)) {
                events.add(event);
            }
        }
        return events;
    }

    List<String> eventTypes() {
        List<String> types = new ArrayList<>();
        for (DomainEvent event : events()) {
            types.add(event.type());
        }
        return types;
    }

    // Checks the stored state of a copy and who holds it (null: nobody), read through the face's findBook.
    void assertBook(String bookId, BookState state, String holder) {
        LendingBook found = lending.findBook(book(bookId)).orElseThrow();
        Assertions.assertEquals(state, found.state());
        Optional<PatronId> expected = holder == null ? Optional.empty() : Optional.of(patron(holder));
        Assertions.assertEquals(expected, found.holder());
    }

    @Override
    public void close() {
        database.close();
    }
}
