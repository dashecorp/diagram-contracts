package library.tests.stores;

import java.util.List;
import java.util.Map;
import java.util.function.Consumer;
import library.commons.Bus;
import library.commons.DomainEvent;
import library.commons.Events;
import library.commons.HandlerRegistration;
import library.lending.LendingDatabase;

// Lead-owned test helper: a bus over lending's own ports, with a handler registered for each of the thirteen
// handler ids of docs/architecture/events.md#handlers-and-their-ids, so that seal() passes. A test passes the
// handlers it cares about by id; every other handler does nothing.
final class LendingStoreSamples {

    static final String LENDING = "lending";

    // Handler id, component, event type: the whole table of the events page.
    static final List<HandlerRegistration> HANDLERS = List.of(
        new HandlerRegistration("book.on-instance-added", LENDING, "book", "BookInstanceAddedToCatalogue"),
        new HandlerRegistration("book.on-placed-on-hold", LENDING, "book", "BookPlacedOnHold"),
        new HandlerRegistration("book.on-hold-canceled", LENDING, "book", "BookHoldCanceled"),
        new HandlerRegistration("book.on-checked-out", LENDING, "book", "BookCheckedOut"),
        new HandlerRegistration("book.on-returned", LENDING, "book", "BookReturned"),
        new HandlerRegistration("book.on-hold-expired", LENDING, "book", "BookHoldExpired"),
        new HandlerRegistration("dailysheet.on-placed-on-hold", LENDING, "dailysheet", "BookPlacedOnHold"),
        new HandlerRegistration("dailysheet.on-hold-canceled", LENDING, "dailysheet", "BookHoldCanceled"),
        new HandlerRegistration("dailysheet.on-hold-expired", LENDING, "dailysheet", "BookHoldExpired"),
        new HandlerRegistration("dailysheet.on-checked-out", LENDING, "dailysheet", "BookCheckedOut"),
        new HandlerRegistration("dailysheet.on-returned", LENDING, "dailysheet", "BookReturned"),
        new HandlerRegistration("dailysheet.on-overdue-registered", LENDING, "dailysheet", "OverdueCheckoutRegistered"),
        new HandlerRegistration("patron.on-duplicate-hold-found", LENDING, "patron", "BookDuplicateHoldFound"));

    private LendingStoreSamples() {
    }

    // A sealed bus that holds only the lending module, over the database's own ports.
    static Bus sealedBus(LendingDatabase database, Map<String, Consumer<DomainEvent>> handlersById) {
        Bus bus = Bus.create(Map.of(LENDING, database.ports()));
        for (HandlerRegistration registration : HANDLERS) {
            Consumer<DomainEvent> given = handlersById.get(registration.handlerId());
            Consumer<DomainEvent> handler = given == null ? event -> { } : given;
            bus.subscribe(registration, handler);
        }
        bus.seal();
        return bus;
    }

    // A hold placed by patron-1 on book-1, as the patron component publishes it (the aggregate is the patron).
    static DomainEvent placedOnHold(String eventId) {
        return Events.newEvent("BookPlacedOnHold", "patron-1", Map.of(), eventId, 0L, "correlation-1", null);
    }
}
