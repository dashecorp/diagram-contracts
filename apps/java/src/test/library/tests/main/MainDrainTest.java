package library.tests.main;

import java.util.List;
import java.util.Map;
import library.commons.Events;
import library.commons.OutboxRow;
import library.commons.OutboxStore;
import library.commons.PublisherIdentity;
import library.main.Drain;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

// Main's drain (docs/runtime.md#draining-the-outbox): Drain.untilSettled(pass, outboxes, maxPasses) is the loop behind
// LibraryApp.drain() (docs/architecture/faces.md#main). One pass is a JDK IntSupplier that returns the number of
// handler runs it made, so these tests need no dispatcher. The texts of the drain's errors are not contract (D113):
// the tests check that it fails, and that a row still due is named by its event type and id.
final class MainDrainTest {

    // Doc: docs/runtime.md#draining-the-outbox: drain gives up with an error when the last of its allowed passes
    // still ran a handler.
    @Test
    @DisplayName("Draining the outbox: drain fails when deliveries never settle")
    void drainFailsWhenDeliveriesNeverSettle() {
        CountedPass pass = new CountedPass(1);
        List<OutboxStore> outboxes = List.of();

        Assertions.assertThrows(RuntimeException.class, () -> Drain.untilSettled(pass, outboxes, 3));

        Assertions.assertEquals(3, pass.calls());
    }

    // Doc: docs/runtime.md#draining-the-outbox: a row still due when the passes have settled fails the drain,
    // naming its event type and id.
    @Test
    @DisplayName("Draining the outbox: drain fails naming the type and id of an event that is still due")
    void drainFailsNamingTheTypeAndIdOfAnEventThatIsStillDue() {
        CountedPass pass = new CountedPass(0);
        List<OutboxStore> outboxes = List.of(new FixedDueOutbox(List.of(dueRow("BookPlacedOnHold", "event-1"))));

        RuntimeException error =
            Assertions.assertThrows(RuntimeException.class, () -> Drain.untilSettled(pass, outboxes, 3));

        String message = String.valueOf(error.getMessage());
        Assertions.assertTrue(message.contains("BookPlacedOnHold"), message);
        Assertions.assertTrue(message.contains("event-1"), message);
    }

    // Doc: docs/runtime.md#draining-the-outbox: drain repeats passes until a pass runs no handler, and returns when
    // no row is due.
    @Test
    @DisplayName("Draining the outbox: drain returns after the first pass that runs no handler when nothing is due")
    void drainReturnsAfterTheFirstPassThatRunsNoHandlerWhenNothingIsDue() {
        CountedPass pass = new CountedPass(0);
        List<OutboxStore> outboxes = List.of(new FixedDueOutbox(List.of()));

        Drain.untilSettled(pass, outboxes, 3);

        Assertions.assertEquals(1, pass.calls());
    }

    private static OutboxRow dueRow(String type, String eventId) {
        return new OutboxRow(
            1,
            Events.newEvent(type, "aggregate-1", Map.of(), eventId, 0L, "drain-test", null),
            new PublisherIdentity("test", "test"),
            Map.of());
    }
}
