package library.commons;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.LongSupplier;

// Faces.md commons: one dispatch pass over a sealed bus (rules 1-10).
public final class Dispatcher {

    private static final long FIRST_FAILURE_DELAY_MILLIS = 100L;
    private static final long FAILURE_DELAY_MULTIPLIER = 2L;

    private final Bus bus;
    private final LongSupplier clock;
    private final int maxAttempts;

    private Dispatcher(Bus bus, LongSupplier clock, int maxAttempts) {
        this.bus = bus;
        this.clock = clock;
        this.maxAttempts = maxAttempts;
    }

    // Rule 1: refusing an unsealed bus keeps a pass from marking rows before seal() has checked the wiring.
    public static Dispatcher create(Bus bus, LongSupplier clock, int maxAttempts) {
        Objects.requireNonNull(bus, "bus");
        Objects.requireNonNull(clock, "clock");
        if (maxAttempts < 1) {
            throw new IllegalArgumentException("maxAttempts must be at least 1");
        }
        if (!bus.isSealed()) {
            throw new IllegalStateException("bus is not sealed");
        }
        return new Dispatcher(bus, clock, maxAttempts);
    }

    // Rules 2 and 9: the clock is read once and all due rows are taken before a handler runs, so an
    // event a handler publishes waits for the next pass; modules are visited in name order.
    // Rule 10: exceptions from the outbox's markSent, failed and deadLetter are not caught here.
    public int dispatchOnce() {
        long passTime = clock.getAsLong();
        Map<String, List<OutboxRow>> dueByModule = dueRowsByModule(passTime);
        int startedRuns = 0;
        for (Map.Entry<String, List<OutboxRow>> entry : dueByModule.entrySet()) {
            String module = entry.getKey();
            OutboxStore outbox = bus.ports(module).outbox();
            Set<String> heldAggregates = new HashSet<>();
            for (OutboxRow row : entry.getValue()) {
                String aggregateId = row.event().aggregateId();
                if (heldAggregates.contains(aggregateId)) {
                    continue; // Rule 9: an unfinished earlier row keeps its aggregate from being overtaken.
                }
                startedRuns += dispatchRow(outbox, row, passTime, heldAggregates);
            }
        }
        return startedRuns;
    }

    // Rule 2: every module's due rows are read before any handler runs so a new event waits for the next pass.
    private Map<String, List<OutboxRow>> dueRowsByModule(long passTime) {
        List<String> moduleNames = new ArrayList<>(bus.moduleNames());
        moduleNames.sort(Comparator.naturalOrder());
        Map<String, List<OutboxRow>> dueByModule = new LinkedHashMap<>();
        for (String module : moduleNames) {
            dueByModule.put(module, bus.ports(module).outbox().due(passTime));
        }
        return dueByModule;
    }

    // Rules 3, 8 and 9: handlers run in handlerId order; a row is marked sent only after the last
    // transaction, and a failed handler leaves the row unfinished and holds its aggregate.
    private int dispatchRow(
            OutboxStore outbox, OutboxRow row, long passTime, Set<String> heldAggregates) {
        DomainEvent event = row.event();
        int startedRuns = 0;
        boolean complete = true;
        for (RegisteredHandler handler : handlersInOrder(event.type())) {
            HandlerOutcome outcome = dispatchHandler(handler, event, row, outbox, passTime);
            if (outcome != HandlerOutcome.SKIPPED) {
                startedRuns++;
            }
            if (outcome == HandlerOutcome.FAILED) {
                complete = false;
            }
        }
        if (complete) {
            outbox.markSent(event.eventId());
        } else {
            heldAggregates.add(event.aggregateId());
        }
        return startedRuns;
    }

    // Rule 3: the bus promises no handler order, so handlers are sorted here.
    private List<RegisteredHandler> handlersInOrder(String type) {
        List<RegisteredHandler> handlers = new ArrayList<>(bus.handlersFor(type));
        handlers.sort(Comparator.comparing(RegisteredHandler::handlerId));
        return handlers;
    }

    // Rules 4, 5 and 6: the receipt check, handler call and receipt record share the handler
    // module's one transaction, so effects, published events and the receipt commit or roll back together.
    private HandlerOutcome dispatchHandler(
            RegisteredHandler handler, DomainEvent event, OutboxRow row, OutboxStore rowOutbox, long passTime) {
        ModulePorts handlerPorts = bus.ports(handler.module());
        try {
            boolean delivered = handlerPorts.transaction().call(() -> {
                if (handlerPorts.receipts().has(event.eventId(), handler.handlerId())) {
                    return false;
                }
                handler.handler().accept(event);
                handlerPorts.receipts().record(event.eventId(), handler.handlerId());
                return true;
            });
            return delivered ? HandlerOutcome.DELIVERED : HandlerOutcome.SKIPPED;
        } catch (DuplicateReceiptError duplicate) {
            if (isSameReceipt(duplicate, event, handler)) {
                return HandlerOutcome.DELIVERED; // Rule 6 / S25: another dispatcher already committed this pair.
            }
            recordFailure(rowOutbox, row, handler.handlerId(), duplicate, passTime);
            return HandlerOutcome.FAILED;
        } catch (RuntimeException failure) {
            recordFailure(rowOutbox, row, handler.handlerId(), failure, passTime);
            return HandlerOutcome.FAILED;
        }
    }

    // Rule 6: only this event and this handler count as already delivered.
    private static boolean isSameReceipt(
            DuplicateReceiptError duplicate, DomainEvent event, RegisteredHandler handler) {
        return event.eventId().equals(duplicate.eventId())
                && handler.handlerId().equals(duplicate.handlerId());
    }

    // Rules 5 and 7: the failure is recorded after the transaction rolled back, with the delay
    // doubling from the first failure until maxAttempts dead-letters the handler.
    private void recordFailure(
            OutboxStore outbox, OutboxRow row, String handlerId, RuntimeException error, long passTime) {
        int attempt = row.attempts().getOrDefault(handlerId, 0) + 1;
        if (attempt < maxAttempts) {
            long nextAttemptAt = passTime + retryDelayMillis(attempt);
            outbox.failed(row.event().eventId(), handlerId, error, attempt, nextAttemptAt);
        } else {
            outbox.deadLetter(row.event().eventId(), handlerId, error, attempt);
        }
    }

    // Rule 7: 100 ms after the first failure, then doubling (200, 400, 800 ms).
    private static long retryDelayMillis(int attempt) {
        long delay = FIRST_FAILURE_DELAY_MILLIS;
        for (int failure = 1; failure < attempt; failure++) {
            delay *= FAILURE_DELAY_MULTIPLIER;
        }
        return delay;
    }

    // Rule 3: a receipt skip is not a run; a failed run and a duplicate-receipt run are runs.
    private enum HandlerOutcome {
        SKIPPED,
        DELIVERED,
        FAILED
    }
}
