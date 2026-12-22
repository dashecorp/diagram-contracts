package library.lending.book.application;

import java.util.Map;
import java.util.Optional;
import java.util.function.LongSupplier;
import java.util.function.Supplier;
import library.catalogue.BookId;
import library.commons.DomainEvent;
import library.commons.Events;
import library.commons.LibraryBranchId;
import library.commons.Publisher;
import library.lending.book.domain.BookCopy;
import library.lending.patron.PatronId;

// events.md, Handlers and their ids: book.on-placed-on-hold reads exactly bookId, patronId, libraryBranchId and till.
// event-storming.md, Process: placing a book on hold (copy state table): a hold on another patron's copy
// is unchanged and publishes one duplicate-hold event; the dispatcher opens the transaction and records
// the receipt (docs/runtime.md "Event delivery").
public final class BookPlacedOnHoldHandler {

    private final BookStore store;
    private final Publisher publisher;
    private final LongSupplier clock;
    private final Supplier<String> ids;

    public BookPlacedOnHoldHandler(
            BookStore store, Publisher publisher, LongSupplier clock, Supplier<String> ids) {
        this.store = store;
        this.publisher = publisher;
        this.clock = clock;
        this.ids = ids;
    }

    public void handle(DomainEvent event) {
        BookId bookId = Events.eventField(event, "bookId", BookId::of);
        PatronId patronId = Events.eventField(event, "patronId", PatronId::of);
        // events.md, Handlers and their ids: libraryBranchId is read only to refuse an event without it.
        Events.eventField(event, "libraryBranchId", LibraryBranchId::of);
        Long till = Events.nullableIntegerField(event, "till");
        Optional<BookCopy> found = store.findBy(bookId);
        if (found.isEmpty()) {
            return;
        }
        BookCopy copy = found.get();
        if (copy.isOnHoldByAnotherPatron(patronId)) {
            publishDuplicateHold(event, copy, patronId);
            return;
        }
        copy.placeOnHold(patronId, till).ifPresent(store::save);
    }

    // events.md, Events and their payloads: the duplicate's branch is the stored copy's branch, not the hold's.
    // events.md, Envelope rules: a handler's event carries the arriving correlation id and event id.
    private void publishDuplicateHold(DomainEvent arriving, BookCopy copy, PatronId secondPatronId) {
        PatronId firstPatronId = copy.holder().orElseThrow();
        Map<String, Object> payload = Map.of(
                "bookId", copy.bookId().value(),
                "firstPatronId", firstPatronId.value(),
                "secondPatronId", secondPatronId.value(),
                "libraryBranchId", copy.libraryBranchId().value());
        DomainEvent duplicate = Events.newEvent(
                "BookDuplicateHoldFound",
                copy.bookId().value(),
                payload,
                ids.get(),
                clock.getAsLong(),
                arriving.correlationId(),
                arriving.eventId());
        publisher.publish(duplicate);
    }
}
