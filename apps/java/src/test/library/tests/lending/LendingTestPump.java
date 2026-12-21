package library.tests.lending;

import java.util.List;
import library.commons.Bus;
import library.commons.DomainEvent;
import library.commons.ModulePorts;
import library.commons.OutboxEntry;
import library.commons.RegisteredHandler;

// Lead-owned test helper: delivers the events the modules appended, in append order, to the handlers the bus has
// registered for their type. It stands in for the dispatcher, which is a later commons slice: no retries, no backoff,
// no dead letters, no receipts. Each handler runs inside its own module's transaction, and the entry is marked sent on
// the real outbox once every handler has run. A handler that throws ends the delivery with its exception.
final class LendingTestPump {

    private final Bus bus;
    private final List<OutboxEntry> log;
    private int next;

    LendingTestPump(Bus bus, List<OutboxEntry> log) {
        this.bus = bus;
        this.log = log;
    }

    // The number of appended events that have not been delivered yet.
    int pending() {
        return log.size() - next;
    }

    // Delivers the oldest undelivered event; false when there is none. Events the handlers append are delivered later.
    boolean deliverNext() {
        if (next >= log.size()) {
            return false;
        }
        OutboxEntry entry = log.get(next);
        next++;
        DomainEvent event = entry.event();
        for (RegisteredHandler handler : bus.handlersFor(event.type())) {
            bus.ports(handler.module()).transaction().run(() -> handler.handler().accept(event));
        }
        ModulePorts owner = bus.ports(entry.publisher().module());
        owner.transaction().run(() -> owner.outbox().markSent(event.eventId()));
        return true;
    }

    // Delivers until nothing is left, including the events the handlers append; returns how many were delivered.
    int drain() {
        int delivered = 0;
        while (deliverNext()) {
            delivered++;
        }
        return delivered;
    }
}
