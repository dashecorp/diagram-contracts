package library.tests.stores;

import java.util.List;
import java.util.Map;
import java.util.function.Consumer;
import library.commons.Bus;
import library.commons.Dispatcher;
import library.commons.DomainEvent;
import library.commons.Events;
import library.commons.Publisher;
import library.commons.ReceiptStore;
import library.lending.LendingDatabase;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

// The dispatcher over lending's real SQLite stores (docs/runtime.md#event-delivery): the dispatcher tests of #402
// use in-memory doubles, so these two show that the outbox, the receipts and the transaction of one SQLite database
// give the same delivery (D126). The handlers are test handlers registered under the ids of the events page.
final class LendingStoreDispatchTest {

    // Doc: docs/runtime.md#event-delivery: each handler records a receipt in its own module's receipt store, in the
    // same transaction as its effects; a delivered row is marked sent, and a repeat with an existing receipt is
    // skipped. BookPlacedOnHold has two handlers, so one pass starts two handler runs.
    @Test
    @DisplayName("a pass delivers an event to its two handlers once, with their receipts, and marks the row sent")
    void aPassDeliversAnEventToItsTwoHandlersOnceWithTheirReceiptsAndMarksTheRowSent() {
        try (LendingDatabase database = LendingDatabase.openInMemory()) {
            int[] runs = new int[1];
            Consumer<DomainEvent> counting = event -> runs[0]++;
            Bus bus = LendingStoreSamples.sealedBus(
                database,
                Map.of("book.on-placed-on-hold", counting, "dailysheet.on-placed-on-hold", counting));
            Publisher publisher = bus.publisherFor(LendingStoreSamples.LENDING, "patron");
            database.ports().transaction().run(() -> publisher.publish(LendingStoreSamples.placedOnHold("event-1")));
            Dispatcher dispatcher = Dispatcher.create(bus, () -> 1000L, 5);

            Assertions.assertEquals(2, dispatcher.dispatchOnce());

            ReceiptStore receipts = database.ports().receipts();
            Assertions.assertEquals(2, runs[0]);
            Assertions.assertTrue(receipts.has("event-1", "book.on-placed-on-hold"));
            Assertions.assertTrue(receipts.has("event-1", "dailysheet.on-placed-on-hold"));
            Assertions.assertEquals(List.of(), unsent(database));
            Assertions.assertEquals(0, dispatcher.dispatchOnce());
            Assertions.assertEquals(2, runs[0]);
        }
    }

    // Doc: docs/runtime.md#event-delivery: a failing handler's transaction rolls back, and only that handler is
    // retried. The book handler publishes an event and then fails on its first run: its receipt and the event it
    // published are gone, the other handler keeps its receipt, and the retry runs the book handler alone.
    @Test
    @DisplayName("a failing handler keeps no receipt and no published event, and the retry runs it alone")
    void aFailingHandlerKeepsNoReceiptAndNoPublishedEventAndTheRetryRunsItAlone() {
        try (LendingDatabase database = LendingDatabase.openInMemory()) {
            long[] now = {1000L};
            int[] bookRuns = new int[1];
            int[] sheetRuns = new int[1];
            Publisher[] bookPublisher = new Publisher[1];
            Consumer<DomainEvent> book = event -> {
                bookRuns[0]++;
                bookPublisher[0].publish(Events.newEvent(
                    "BookDuplicateHoldFound",
                    "book-1",
                    Map.of(),
                    "event-2",
                    now[0],
                    event.correlationId(),
                    event.eventId()));
                if (bookRuns[0] == 1) {
                    throw new IllegalStateException("the book handler fails once");
                }
            };
            Bus bus = LendingStoreSamples.sealedBus(
                database,
                Map.of("book.on-placed-on-hold", book, "dailysheet.on-placed-on-hold", event -> sheetRuns[0]++));
            bookPublisher[0] = bus.publisherFor(LendingStoreSamples.LENDING, "book");
            Publisher patron = bus.publisherFor(LendingStoreSamples.LENDING, "patron");
            database.ports().transaction().run(() -> patron.publish(LendingStoreSamples.placedOnHold("event-1")));
            Dispatcher dispatcher = Dispatcher.create(bus, () -> now[0], 5);
            ReceiptStore receipts = database.ports().receipts();

            Assertions.assertEquals(2, dispatcher.dispatchOnce());

            Assertions.assertFalse(receipts.has("event-1", "book.on-placed-on-hold"));
            Assertions.assertTrue(receipts.has("event-1", "dailysheet.on-placed-on-hold"));
            Assertions.assertEquals(List.of("event-1"), unsent(database));

            now[0] = 1_000_000_000L;
            Assertions.assertEquals(1, dispatcher.dispatchOnce());

            Assertions.assertEquals(2, bookRuns[0]);
            Assertions.assertEquals(1, sheetRuns[0]);
            Assertions.assertTrue(receipts.has("event-1", "book.on-placed-on-hold"));
            Assertions.assertEquals(List.of("event-2"), unsent(database));
        }
    }

    // The event ids of every row that is not sent yet, whenever its next attempt is.
    private static List<String> unsent(LendingDatabase database) {
        return StoreSamples.ids(database.ports().outbox().due(Long.MAX_VALUE));
    }
}
