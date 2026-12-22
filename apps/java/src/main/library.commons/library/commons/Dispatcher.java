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

// Faces.md commons: one dispatch pass over a sealed bus.
public final class Dispatcher {

    private static final long FIRST_FAILURE_DELAY_MILLIS = 100L;
    private static final long FAILURE_DELAY_MULTIPLIER = 2L;

    private final Bus bus;
    private final LongSupplier clock;
    private final int maxAttempts;
    private final FlowRecorder recorder;

    private Dispatcher(Bus bus, LongSupplier clock, int maxAttempts, FlowRecorder recorder) {
        this.bus = bus;
        this.clock = clock;
        this.maxAttempts = maxAttempts;
        this.recorder = recorder;
    }

    // runtime.md, nothing dispatches before seal(): refusing an unsealed bus keeps a pass from
    // marking rows before seal() has checked the wiring.
    public static Dispatcher create(Bus bus, LongSupplier clock, int maxAttempts) {
        return create(bus, clock, maxAttempts, FlowRecorder.none());
    }

    // docs/adr/0009-java-gates.md "Flow recordings (G5)": the app gives its dispatcher the one
    // recorder; a dispatcher created without one records nothing.
    public static Dispatcher create(
            Bus bus, LongSupplier clock, int maxAttempts, FlowRecorder recorder) {
        Objects.requireNonNull(bus, "bus");
        Objects.requireNonNull(clock, "clock");
        Objects.requireNonNull(recorder, "recorder");
        if (maxAttempts < 1) {
            throw new IllegalArgumentException("maxAttempts must be at least 1");
        }
        if (!bus.isSealed()) {
            throw new IllegalStateException("bus is not sealed");
        }
        return new Dispatcher(bus, clock, maxAttempts, recorder);
    }

    // runtime.md, Dispatch; runtime.md, Ordering is per publishing aggregate: the clock is read
    // once and all due rows are taken before a handler runs, so an event a handler publishes waits
    // for the next pass; modules are visited in name order.
    // runtime.md, A failing store ends the pass: exceptions from the outbox's markSent, failed and
    // deadLetter are not caught here.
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
                    continue; // runtime.md, Ordering is per publishing aggregate: an unfinished earlier row keeps its aggregate from being overtaken.
                }
                startedRuns += dispatchRow(outbox, row, heldAggregates);
            }
        }
        return startedRuns;
    }

    // runtime.md, Dispatch: every module's due rows are read before any handler runs so a new
    // event waits for the next pass.
    private Map<String, List<OutboxRow>> dueRowsByModule(long passTime) {
        List<String> moduleNames = new ArrayList<>(bus.moduleNames());
        moduleNames.sort(Comparator.naturalOrder());
        Map<String, List<OutboxRow>> dueByModule = new LinkedHashMap<>();
        for (String module : moduleNames) {
            dueByModule.put(module, bus.ports(module).outbox().due(passTime));
        }
        return dueByModule;
    }

    // runtime.md, Dispatch; runtime.md, Event delivery: a row is marked sent when all its
    // handlers have committed; runtime.md, Ordering is per publishing aggregate: handlers run in
    // handlerId order, a row is marked sent only after the last transaction, and a failed handler
    // leaves the row unfinished and holds its aggregate.
    private int dispatchRow(
            OutboxStore outbox, OutboxRow row, Set<String> heldAggregates) {
        DomainEvent event = row.event();
        int startedRuns = 0;
        boolean complete = true;
        for (RegisteredHandler handler : handlersInOrder(event.type())) {
            HandlerOutcome outcome = dispatchHandler(handler, event, row, outbox);
            if (outcome != HandlerOutcome.SKIPPED) {
                startedRuns++;
            }
            if (outcome == HandlerOutcome.DEAD_LETTERED) {
                // runtime.md, Retries belong to the dispatcher: a dead letter leaves no later handler of the event to run.
                complete = false;
                break;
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

    // runtime.md, Dispatch: the bus promises no handler order, so handlers are sorted here.
    private List<RegisteredHandler> handlersInOrder(String type) {
        List<RegisteredHandler> handlers = new ArrayList<>(bus.handlersFor(type));
        handlers.sort(Comparator.comparing(RegisteredHandler::handlerId));
        return handlers;
    }

    // runtime.md, Receipts; runtime.md, Event delivery: a failing handler's transaction rolls
    // back: the receipt check, handler call and receipt record share the handler module's one
    // transaction, so effects, published events and the receipt commit or roll back together.
    private HandlerOutcome dispatchHandler(
            RegisteredHandler handler, DomainEvent event, OutboxRow row, OutboxStore rowOutbox) {
        ModulePorts handlerPorts = bus.ports(handler.module());
        try {
            boolean delivered = handlerPorts.transaction().call(() -> {
                if (handlerPorts.receipts().has(event.eventId(), handler.handlerId())) {
                    return false;
                }
                // docs/adr/0009-java-gates.md "Flow recordings (G5)": a delivery is recorded inside
                // the handler's transaction after the receipt check and before the handler runs.
                recorder.record(FlowMessage.delivery(
                        row.publisher().component(),
                        handler.component(),
                        event.type(),
                        event.eventId()));
                handler.handler().accept(event);
                handlerPorts.receipts().record(event.eventId(), handler.handlerId());
                return true;
            });
            return delivered ? HandlerOutcome.DELIVERED : HandlerOutcome.SKIPPED;
        } catch (DuplicateReceiptError duplicate) {
            if (isSameReceipt(duplicate, event, handler)) {
                return HandlerOutcome.DELIVERED; // runtime.md, Receipts / S25: another dispatcher already committed this pair.
            }
            return recordFailure(rowOutbox, row, handler.handlerId(), duplicate);
        } catch (RuntimeException failure) {
            return recordFailure(rowOutbox, row, handler.handlerId(), failure);
        }
    }

    // runtime.md, Receipts: only this event and this handler count as already delivered.
    private static boolean isSameReceipt(
            DuplicateReceiptError duplicate, DomainEvent event, RegisteredHandler handler) {
        return event.eventId().equals(duplicate.eventId())
                && handler.handlerId().equals(duplicate.handlerId());
    }

    // runtime.md, Event delivery: a failing handler's transaction rolls back; runtime.md, Retries
    // belong to the dispatcher: the failure is recorded after the transaction rolled back, with
    // the clock read when the failure is recorded, and the delay doubling from the first failure
    // until maxAttempts dead-letters the handler.
    private HandlerOutcome recordFailure(
            OutboxStore outbox, OutboxRow row, String handlerId, RuntimeException error) {
        int attempt = row.attempts().getOrDefault(handlerId, 0) + 1;
        if (attempt < maxAttempts) {
            long nextAttemptAt = clock.getAsLong() + retryDelayMillis(attempt);
            outbox.failed(row.event().eventId(), handlerId, error, attempt, nextAttemptAt);
            return HandlerOutcome.FAILED;
        }
        outbox.deadLetter(row.event().eventId(), handlerId, error, attempt);
        return HandlerOutcome.DEAD_LETTERED;
    }

    // runtime.md, Retries belong to the dispatcher: 100 ms after the first failure, then doubling (200, 400, 800 ms).
    private static long retryDelayMillis(int attempt) {
        long delay = FIRST_FAILURE_DELAY_MILLIS;
        for (int failure = 1; failure < attempt; failure++) {
            delay *= FAILURE_DELAY_MULTIPLIER;
        }
        return delay;
    }

    // runtime.md, Dispatch: a receipt skip is not a run; a failed run and a duplicate-receipt run are runs.
    private enum HandlerOutcome {
        SKIPPED,
        DELIVERED,
        FAILED,
        DEAD_LETTERED
    }
}
