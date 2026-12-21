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

// Main's drain (S-2, docs/runtime.md): Drain.untilSettled(dispatchOnce, outboxes, maximumPasses) is the loop behind
// LibraryApp.drain(). One pass is a JDK IntSupplier that returns the number of deliveries it made, so these tests need
// no dispatcher. A pass that always delivers never settles; a row still due at the end is named in the error.
final class MainDrainTest {

    // C# MainTests / Node main.test.ts S-2: a pass that always reports a delivery never settles; the loop gives up
    // after the maximum number of passes, having made exactly that many.
    @Test
    @DisplayName("S-2: drain throws when deliveries never settle")
    void s2DrainThrowsWhenDeliveriesNeverSettle() {
        CountedPass pass = new CountedPass(1);
        List<OutboxStore> outboxes = List.of();

        IllegalStateException error =
            Assertions.assertThrowsExactly(IllegalStateException.class, () -> Drain.untilSettled(pass, outboxes, 3));

        Assertions.assertEquals("drain did not settle after 3 passes", error.getMessage());
        Assertions.assertEquals(3, pass.calls());
    }

    // C# MainTests / Node main.test.ts S-2: no pass delivers, but an outbox still has a due row (read as due at the
    // largest time); the error names its event type and id.
    @Test
    @DisplayName("S-2: drain throws naming an event that is still due")
    void s2DrainThrowsNamingAnEventThatIsStillDue() {
        CountedPass pass = new CountedPass(0);
        List<OutboxStore> outboxes = List.of(new FixedDueOutbox(List.of(dueRow("BookPlacedOnHold", "event-1"))));

        IllegalStateException error =
            Assertions.assertThrowsExactly(IllegalStateException.class, () -> Drain.untilSettled(pass, outboxes, 3));

        Assertions.assertEquals("drain left undelivered events: BookPlacedOnHold event-1", error.getMessage());
    }

    // C# MainTests / Node main.test.ts S-2: nothing is due and the first pass delivers nothing, so drain returns after
    // exactly one pass.
    @Test
    @DisplayName("S-2: drain returns when nothing is due")
    void s2DrainReturnsWhenNothingIsDue() {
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
