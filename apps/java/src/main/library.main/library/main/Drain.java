package library.main;

import java.util.ArrayList;
import java.util.List;
import java.util.function.IntSupplier;
import library.commons.DomainEvent;
import library.commons.Events;
import library.commons.OutboxRow;
import library.commons.OutboxStore;

// docs/runtime.md "Draining the outbox": the app's drain runs dispatch passes until no handler runs
// and then checks that no outbox row is still due.
public final class Drain {

    private Drain() {
    }

    // docs/runtime.md "Draining the outbox": repeat dispatch passes until a pass runs no handler; give up
    // when the last allowed pass still ran one, then fail if any outbox still has a due row.
    public static void untilSettled(IntSupplier pass, List<OutboxStore> outboxes, int maxPasses) {
        runPassesUntilSettled(pass, maxPasses);
        requireNothingDue(outboxes);
    }

    // docs/runtime.md "Draining the outbox": a pass that returns 0 means nothing was dispatched.
    private static void runPassesUntilSettled(IntSupplier pass, int maxPasses) {
        for (int passCount = 0; passCount < maxPasses; passCount++) {
            if (pass.getAsInt() == 0) {
                return;
            }
        }
        throw new IllegalStateException(
            "outbox did not settle within " + maxPasses + " dispatch passes");
    }

    // docs/runtime.md "Draining the outbox": when the passes have settled, a row still due names its event
    // type and id in the failure.
    private static void requireNothingDue(List<OutboxStore> outboxes) {
        List<String> stillDue = new ArrayList<>();
        for (OutboxStore outbox : outboxes) {
            for (OutboxRow row : outbox.due(Events.MAX_SAFE_INTEGER)) {
                DomainEvent event = row.event();
                stillDue.add(event.type() + " " + event.eventId());
            }
        }
        if (!stillDue.isEmpty()) {
            throw new IllegalStateException(
                "outbox rows still due after drain: " + String.join(", ", stillDue));
        }
    }
}
