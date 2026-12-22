package library.lending.patron.application;

import java.util.HashMap;
import java.util.Map;
import java.util.Optional;
import java.util.function.LongSupplier;
import java.util.function.Supplier;
import library.catalogue.BookId;
import library.commons.DomainEvent;
import library.commons.Events;
import library.commons.FlowMessage;
import library.commons.FlowRecorder;
import library.commons.LibraryBranchId;
import library.commons.Publisher;
import library.lending.patron.Hold;
import library.lending.patron.PatronId;
import library.lending.patron.domain.Patron;

// docs/architecture/flows/duplicate-hold.md: the patron removes the second patron's hold from its
// own record and publishes BookHoldCanceled with the removed hold's branch and reason duplicate.
// docs/architecture/events.md "Handlers and their ids": patron.on-duplicate-hold-found reads
// bookId, firstPatronId, secondPatronId and libraryBranchId.
public final class BookDuplicateHoldFoundHandler {

    private static final String BOOK_HOLD_CANCELED = "BookHoldCanceled";
    private static final String REASON_DUPLICATE = "duplicate";
    private static final String PATRON = "patron";
    private static final String CANCEL_DUPLICATE_HOLD = "CancelDuplicateHold";
    private static final String FIELD_BOOK_ID = "bookId";
    private static final String FIELD_FIRST_PATRON_ID = "firstPatronId";
    private static final String FIELD_SECOND_PATRON_ID = "secondPatronId";
    private static final String FIELD_LIBRARY_BRANCH_ID = "libraryBranchId";
    private static final String FIELD_PATRON_ID = "patronId";
    private static final String FIELD_REASON = "reason";

    private final PatronStore store;
    private final Publisher publisher;
    private final LongSupplier clock;
    private final Supplier<String> ids;
    private final FlowRecorder recorder;

    public BookDuplicateHoldFoundHandler(
            PatronStore store,
            Publisher publisher,
            LongSupplier clock,
            Supplier<String> ids,
            FlowRecorder recorder) {
        this.store = store;
        this.publisher = publisher;
        this.clock = clock;
        this.ids = ids;
        this.recorder = recorder;
    }

    public void handle(DomainEvent event) {
        BookId bookId = Events.eventField(event, FIELD_BOOK_ID, BookId::of);
        Events.eventField(event, FIELD_FIRST_PATRON_ID, PatronId::of);
        PatronId secondPatronId =
                Events.eventField(event, FIELD_SECOND_PATRON_ID, PatronId::of);
        Events.eventField(event, FIELD_LIBRARY_BRANCH_ID, LibraryBranchId::of);
        // docs/adr/0009-java-gates.md "Flow recordings (G5)": record the cancellation after reading
        // the fields and before looking for the patron, so a missing patron is still recorded.
        recorder.record(FlowMessage.call(PATRON, PATRON, CANCEL_DUPLICATE_HOLD));
        Optional<Patron> found = store.findBy(secondPatronId);
        if (found.isEmpty()) {
            return;
        }
        Patron patron = found.get();
        Optional<Hold> foundHold = patron.holdFor(bookId);
        if (foundHold.isEmpty()) {
            return;
        }
        Hold removed = foundHold.get();
        Patron changed = patron.removeHold(bookId);
        store.saveRemovedHold(changed, removed);
        publishCanceled(event, secondPatronId, bookId, removed);
    }

    // docs/architecture/events.md "Envelope rules": a handler's event carries the arriving event's
    // correlation id and event id as its causation id.
    private void publishCanceled(
            DomainEvent arriving, PatronId patronId, BookId bookId, Hold removed) {
        Map<String, Object> payload = new HashMap<>();
        payload.put(FIELD_PATRON_ID, patronId.value());
        payload.put(FIELD_BOOK_ID, bookId.value());
        payload.put(FIELD_LIBRARY_BRANCH_ID, removed.libraryBranchId().value());
        payload.put(FIELD_REASON, REASON_DUPLICATE);
        DomainEvent canceled = Events.newEvent(
                BOOK_HOLD_CANCELED,
                patronId.value(),
                payload,
                ids.get(),
                clock.getAsLong(),
                arriving.correlationId(),
                arriving.eventId());
        publisher.publish(canceled);
    }
}
