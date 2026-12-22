package library.tests.dispatcher;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import library.commons.Bus;
import library.commons.Dispatcher;
import library.commons.DomainEvent;
import library.commons.DuplicateReceiptError;
import library.commons.HandlerRegistration;
import library.commons.Manifest;
import library.commons.ModulePortSet;
import library.commons.ModulePorts;
import library.commons.OutboxEntry;
import library.commons.OutboxRow;
import library.commons.Publisher;
import library.commons.PublisherIdentity;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

// Every test cites the doc row it enforces. The dispatcher (docs/runtime.md): one pass delivers the due outbox rows to the handlers the bus holds, each handler in
// its own module's transaction with its receipt; a failure is retried with backoff and dead-lettered after maxAttempts.
// The outbox, receipts and transaction are the lead-owned in-memory doubles of this package.
final class DispatcherTest {

    // Doc: docs/runtime.md#rules-the-tests-pin-down: Dispatch: rows in append order, handlers in handlerId order, the run count; docs/runtime.md#event-delivery: a row is sent when all its handlers committed.
    @Test
    @DisplayName("dispatches events in append order and handlers in handlerId order")
    void dispatchesEventsInAppendOrderAndHandlersInHandlerIdOrder() {
        MemoryModule lending = new MemoryModule(publishing("patron", "BookPlacedOnHold"));
        MemoryModule book = new MemoryModule(handling("book", "BookPlacedOnHold"));
        MemoryModule dailysheet = new MemoryModule(handling("dailysheet", "BookPlacedOnHold"));
        DispatcherClock clock = new DispatcherClock();
        Bus bus = Bus.create(Map.of("lending", lending, "book", book, "dailysheet", dailysheet));
        List<String> log = new ArrayList<>();
        bus.subscribe(
            new HandlerRegistration("b-book", "book", "book", "BookPlacedOnHold"),
            event -> log.add(event.eventId() + ":b-book"));
        bus.subscribe(
            new HandlerRegistration("a-sheet", "dailysheet", "dailysheet", "BookPlacedOnHold"),
            event -> log.add(event.eventId() + ":a-sheet"));
        bus.seal();
        Dispatcher dispatcher = dispatcherFor(bus, clock);
        append(lending.outbox(), eventOf("BookPlacedOnHold", "first", "aggregate-1"));
        append(lending.outbox(), eventOf("BookPlacedOnHold", "second", "aggregate-2"));

        Assertions.assertEquals(4, dispatcher.dispatchOnce());

        Assertions.assertEquals(List.of("first:a-sheet", "first:b-book", "second:a-sheet", "second:b-book"), log);
        Assertions.assertTrue(lending.outbox().isSent("first"));
        Assertions.assertTrue(lending.outbox().isSent("second"));
    }

    // Doc: docs/runtime.md#event-delivery: a repeat with an existing receipt is skipped (S26); docs/runtime.md#rules-the-tests-pin-down: a failing store ends the pass and its error reaches the caller.
    @Test
    @DisplayName("S26: a repeat after a crash between commit and markSent runs no handler twice")
    void s26ARepeatAfterACrashBetweenCommitAndMarkSentRunsNoHandlerTwice() {
        Manifest lendingManifest = publishing("patron", "BookPlacedOnHold");
        MemoryModule lending = new MemoryModule(lendingManifest);
        MemoryModule book = new MemoryModule(handling("book", "BookPlacedOnHold"));
        DispatcherClock clock = new DispatcherClock();
        CrashOnceMarkSentOutbox crashing = new CrashOnceMarkSentOutbox(lending.outbox());
        ModulePorts crashingLending =
            new ModulePortSet(lendingManifest, crashing, lending.receipts(), lending.transaction());
        Bus bus = Bus.create(Map.of("lending", crashingLending, "book", book));
        MemoryCounter runs = new MemoryCounter();
        bus.subscribe(
            new HandlerRegistration("book-handler", "book", "book", "BookPlacedOnHold"),
            event -> runs.increment());
        bus.seal();
        Dispatcher dispatcher = dispatcherFor(bus, clock);
        append(lending.outbox(), eventOf("BookPlacedOnHold", "event-1", "aggregate-1"));

        RuntimeException error =
            Assertions.assertThrows(RuntimeException.class, () -> dispatcher.dispatchOnce());

        Assertions.assertTrue(error.getMessage().contains("crash"));
        Assertions.assertEquals(1L, runs.value());
        Assertions.assertTrue(book.receipts().has("event-1", "book-handler"));
        Assertions.assertFalse(lending.outbox().isSent("event-1"));
        Assertions.assertEquals(0, dispatcher.dispatchOnce());
        Assertions.assertEquals(1L, runs.value());
        Assertions.assertTrue(lending.outbox().isSent("event-1"));
    }

    // Doc: docs/runtime.md#event-delivery: crash between handlers, no effect lost or applied twice (S26); docs/runtime.md#rules-the-tests-pin-down: a retry reruns only the handlers with no receipt.
    @Test
    @DisplayName("S26: a crash in failed() between handlers reruns only the handler without a receipt")
    void s26ACrashInFailedBetweenHandlersRerunsOnlyTheHandlerWithoutAReceipt() {
        Manifest m1Manifest = publishingAndHandling("publisher", "BookPlacedOnHold", "h1", "BookPlacedOnHold");
        MemoryModule m1 = new MemoryModule(m1Manifest);
        MemoryModule m2 = new MemoryModule(handling("h2", "BookPlacedOnHold"));
        CrashOnceFailedOutbox crashing = new CrashOnceFailedOutbox(m1.outbox());
        ModulePorts crashingM1 = new ModulePortSet(m1Manifest, crashing, m1.receipts(), m1.transaction());
        DispatcherClock clock = new DispatcherClock();
        Bus bus = Bus.create(Map.of("m1", crashingM1, "m2", m2));
        MemoryCounter h1Runs = new MemoryCounter();
        MemoryCounter h2Runs = new MemoryCounter();
        MemoryCounter h1Effects = new MemoryCounter();
        MemoryCounter h2Effects = new MemoryCounter();
        bus.subscribe(
            new HandlerRegistration("h1", "m1", "h1", "BookPlacedOnHold"),
            event -> {
                h1Runs.increment();
                h1Effects.increment();
            });
        bus.subscribe(
            new HandlerRegistration("h2", "m2", "h2", "BookPlacedOnHold"),
            event -> {
                h2Runs.increment();
                if (h2Runs.value() == 1) {
                    throw new IllegalStateException("h2 failed before any effect");
                }
                h2Effects.increment();
            });
        bus.seal();
        Dispatcher dispatcher = dispatcherFor(bus, clock);
        appendTo(m1.outbox(), eventOf("BookPlacedOnHold", "event-1", "aggregate-1"), "m1", "publisher");

        RuntimeException error =
            Assertions.assertThrows(RuntimeException.class, () -> dispatcher.dispatchOnce());

        Assertions.assertTrue(error.getMessage().contains("crash"));
        Assertions.assertEquals(1L, h1Runs.value());
        Assertions.assertEquals(1L, h2Runs.value());
        Assertions.assertEquals(1L, h1Effects.value());
        Assertions.assertEquals(0L, h2Effects.value());
        Assertions.assertTrue(m1.receipts().has("event-1", "h1"));
        Assertions.assertFalse(m2.receipts().has("event-1", "h2"));
        Assertions.assertFalse(m1.outbox().isSent("event-1"));
        clock.advance(100000);
        Assertions.assertEquals(1, dispatcher.dispatchOnce());
        Assertions.assertEquals(1L, h1Runs.value());
        Assertions.assertEquals(2L, h2Runs.value());
        Assertions.assertEquals(1L, h1Effects.value());
        Assertions.assertEquals(1L, h2Effects.value());
        Assertions.assertTrue(m2.receipts().has("event-1", "h2"));
        Assertions.assertTrue(m1.outbox().isSent("event-1"));
    }

    // Doc: docs/runtime.md#event-delivery: a failing handler's transaction rolls back, crash before a commit (S26); docs/runtime.md#rules-the-tests-pin-down: a failing store ends the pass.
    @Test
    @DisplayName("S26: a crash in failed() before a handler commit rolls its effect back")
    void s26ACrashInFailedBeforeAHandlerCommitRollsItsEffectBack() {
        MemoryCounter counter = new MemoryCounter();
        Manifest m1Manifest = publishingAndHandling("publisher", "BookPlacedOnHold", "h1", "BookPlacedOnHold");
        MemoryModule m1 = new MemoryModule(m1Manifest);
        MemoryModule m2 = new MemoryModule(handling("h2", "BookPlacedOnHold"));
        MemoryTransaction m2Transaction = new MemoryTransaction(List.of(counter, m2.outbox(), m2.receipts()));
        CrashOnceFailedOutbox crashing = new CrashOnceFailedOutbox(m1.outbox());
        ModulePorts crashingM1 = new ModulePortSet(m1Manifest, crashing, m1.receipts(), m1.transaction());
        ModulePorts countingM2 = new ModulePortSet(m2.manifest(), m2.outbox(), m2.receipts(), m2Transaction);
        DispatcherClock clock = new DispatcherClock();
        Bus bus = Bus.create(Map.of("m1", crashingM1, "m2", countingM2));
        MemoryCounter h1Runs = new MemoryCounter();
        MemoryCounter h2Runs = new MemoryCounter();
        bus.subscribe(
            new HandlerRegistration("h1", "m1", "h1", "BookPlacedOnHold"),
            event -> h1Runs.increment());
        bus.subscribe(
            new HandlerRegistration("h2", "m2", "h2", "BookPlacedOnHold"),
            event -> {
                h2Runs.increment();
                counter.increment();
                if (h2Runs.value() == 1) {
                    throw new IllegalStateException("h2 failed before commit");
                }
            });
        bus.seal();
        Dispatcher dispatcher = dispatcherFor(bus, clock);
        appendTo(m1.outbox(), eventOf("BookPlacedOnHold", "event-1", "aggregate-1"), "m1", "publisher");

        RuntimeException error =
            Assertions.assertThrows(RuntimeException.class, () -> dispatcher.dispatchOnce());

        Assertions.assertTrue(error.getMessage().contains("crash"));
        Assertions.assertEquals(1L, h1Runs.value());
        Assertions.assertEquals(1L, h2Runs.value());
        Assertions.assertEquals(0L, counter.value());
        Assertions.assertTrue(m1.receipts().has("event-1", "h1"));
        Assertions.assertFalse(m2.receipts().has("event-1", "h2"));
        Assertions.assertFalse(m1.outbox().isSent("event-1"));
        clock.advance(100000);
        Assertions.assertEquals(1, dispatcher.dispatchOnce());
        Assertions.assertEquals(1L, h1Runs.value());
        Assertions.assertEquals(2L, h2Runs.value());
        Assertions.assertEquals(1L, counter.value());
        Assertions.assertTrue(m2.receipts().has("event-1", "h2"));
        Assertions.assertTrue(m1.outbox().isSent("event-1"));
    }

    // Doc: docs/runtime.md#event-delivery: delays 100 then 200 ms for the attempts the apps allow; docs/runtime.md#the-stores-held-to-one-contract: a row is due again at exactly its next attempt time.
    @Test
    @DisplayName("a handler that throws twice succeeds on the third due attempt")
    void aHandlerThatThrowsTwiceSucceedsOnTheThirdDueAttempt() {
        MemoryModule lending = new MemoryModule(publishing("patron", "BookPlacedOnHold"));
        MemoryModule book = new MemoryModule(handling("book", "BookPlacedOnHold"));
        DispatcherClock clock = new DispatcherClock();
        Bus bus = Bus.create(Map.of("lending", lending, "book", book));
        MemoryCounter calls = new MemoryCounter();
        bus.subscribe(
            new HandlerRegistration("flaky", "book", "book", "BookPlacedOnHold"),
            event -> {
                calls.increment();
                if (calls.value() < 3) {
                    throw new IllegalStateException("temporary failure");
                }
            });
        bus.seal();
        Dispatcher dispatcher = dispatcherFor(bus, clock);
        append(lending.outbox(), eventOf("BookPlacedOnHold", "event-1", "aggregate-1"));

        Assertions.assertEquals(1, dispatcher.dispatchOnce());
        Assertions.assertEquals(1L, calls.value());
        Assertions.assertEquals(1, lending.outbox().attempts("event-1", "flaky"));
        Assertions.assertEquals(100L, lending.outbox().nextAttempt("event-1", "flaky"));

        Assertions.assertEquals(0, dispatcher.dispatchOnce());
        Assertions.assertEquals(1L, calls.value());

        clock.advance(99);
        Assertions.assertEquals(0, dispatcher.dispatchOnce());
        Assertions.assertEquals(1L, calls.value());

        clock.advance(1);
        Assertions.assertEquals(1, dispatcher.dispatchOnce());
        Assertions.assertEquals(2L, calls.value());
        Assertions.assertEquals(2, lending.outbox().attempts("event-1", "flaky"));
        Assertions.assertEquals(300L, lending.outbox().nextAttempt("event-1", "flaky"));

        Assertions.assertEquals(0, dispatcher.dispatchOnce());
        clock.advance(199);
        Assertions.assertEquals(0, dispatcher.dispatchOnce());
        Assertions.assertEquals(2L, calls.value());

        clock.advance(1);
        Assertions.assertEquals(1, dispatcher.dispatchOnce());
        Assertions.assertEquals(3L, calls.value());
        Assertions.assertTrue(book.receipts().has("event-1", "flaky"));
        Assertions.assertTrue(lending.outbox().isSent("event-1"));
    }

    // Doc: docs/runtime.md#event-delivery: only the failing handler is retried; docs/runtime.md#the-stores-held-to-one-contract: a row's attempts has an entry only for a handler that failed.
    @Test
    @DisplayName("only the failing handler is retried while the successful handler keeps its receipt")
    void onlyTheFailingHandlerIsRetriedWhileTheSuccessfulHandlerKeepsItsReceipt() {
        MemoryModule m1 = new MemoryModule(publishingAndHandling("publisher", "BookPlacedOnHold", "h1", "BookPlacedOnHold"));
        MemoryModule m2 = new MemoryModule(handling("h2", "BookPlacedOnHold"));
        DispatcherClock clock = new DispatcherClock();
        Bus bus = Bus.create(Map.of("m1", m1, "m2", m2));
        MemoryCounter h1Runs = new MemoryCounter();
        MemoryCounter h2Runs = new MemoryCounter();
        MemoryCounter h2Effects = new MemoryCounter();
        bus.subscribe(
            new HandlerRegistration("h1", "m1", "h1", "BookPlacedOnHold"),
            event -> h1Runs.increment());
        bus.subscribe(
            new HandlerRegistration("h2", "m2", "h2", "BookPlacedOnHold"),
            event -> {
                h2Runs.increment();
                if (h2Runs.value() <= 2) {
                    throw new IllegalStateException("h2 temporary failure");
                }
                h2Effects.increment();
            });
        bus.seal();
        Dispatcher dispatcher = dispatcherFor(bus, clock);
        appendTo(m1.outbox(), eventOf("BookPlacedOnHold", "event-1", "aggregate-1"), "m1", "publisher");

        Assertions.assertEquals(2, dispatcher.dispatchOnce());
        Assertions.assertEquals(1L, h1Runs.value());
        Assertions.assertEquals(1L, h2Runs.value());
        Assertions.assertEquals(1, m1.outbox().attempts("event-1", "h2"));
        OutboxRow afterFirst = m1.outbox().stored().get(0);
        Assertions.assertEquals(1, afterFirst.attempts().size());
        Assertions.assertEquals(1, attemptsOf(afterFirst, "h2"));

        clock.advance(100);
        Assertions.assertEquals(1, dispatcher.dispatchOnce());
        Assertions.assertEquals(1L, h1Runs.value());
        Assertions.assertEquals(2L, h2Runs.value());
        Assertions.assertEquals(2, m1.outbox().attempts("event-1", "h2"));
        OutboxRow afterSecond = m1.outbox().stored().get(0);
        Assertions.assertEquals(1, afterSecond.attempts().size());
        Assertions.assertEquals(2, attemptsOf(afterSecond, "h2"));

        clock.advance(200);
        Assertions.assertEquals(1, dispatcher.dispatchOnce());
        Assertions.assertEquals(1L, h1Runs.value());
        Assertions.assertEquals(3L, h2Runs.value());
        Assertions.assertEquals(1L, h2Effects.value());
        Assertions.assertTrue(m1.receipts().has("event-1", "h1"));
        Assertions.assertTrue(m2.receipts().has("event-1", "h2"));
        Assertions.assertTrue(m1.outbox().isSent("event-1"));
    }

    // Doc: docs/runtime.md#rules-the-tests-pin-down: Retries: at attempt maxAttempts deadLetter is called, the aggregate is held; docs/runtime.md#the-stores-held-to-one-contract: deadLetter records the attempt.
    @Test
    @DisplayName("with maxAttempts 2 the failing handler is dead-lettered and the other receipt stays")
    void withMaxAttempts2TheFailingHandlerIsDeadLetteredAndTheOtherReceiptStays() {
        MemoryModule m1 = new MemoryModule(publishingAndHandling("publisher", "BookPlacedOnHold", "h1", "BookPlacedOnHold"));
        MemoryModule m2 = new MemoryModule(handling("h2", "BookPlacedOnHold"));
        DispatcherClock clock = new DispatcherClock();
        Bus bus = Bus.create(Map.of("m1", m1, "m2", m2));
        MemoryCounter h1Runs = new MemoryCounter();
        MemoryCounter h2Runs = new MemoryCounter();
        bus.subscribe(
            new HandlerRegistration("h1", "m1", "h1", "BookPlacedOnHold"),
            event -> h1Runs.increment());
        bus.subscribe(
            new HandlerRegistration("h2", "m2", "h2", "BookPlacedOnHold"),
            event -> {
                h2Runs.increment();
                throw new IllegalStateException("h2 permanent failure");
            });
        bus.seal();
        Dispatcher dispatcher = Dispatcher.create(bus, clock, 2);
        appendTo(m1.outbox(), eventOf("BookPlacedOnHold", "event-1", "aggregate-1"), "m1", "publisher");

        Assertions.assertEquals(2, dispatcher.dispatchOnce());
        Assertions.assertEquals(1L, h1Runs.value());
        Assertions.assertEquals(1L, h2Runs.value());
        Assertions.assertEquals(1, m1.outbox().attempts("event-1", "h2"));
        Assertions.assertTrue(m1.receipts().has("event-1", "h1"));

        clock.advance(100);
        Assertions.assertEquals(1, dispatcher.dispatchOnce());
        Assertions.assertEquals(1L, h1Runs.value());
        Assertions.assertEquals(2L, h2Runs.value());
        Assertions.assertTrue(m1.outbox().isDeadLettered("event-1", "h2"));
        Assertions.assertEquals(2, m1.outbox().attempts("event-1", "h2"));
        Assertions.assertTrue(m1.receipts().has("event-1", "h1"));
        Assertions.assertFalse(m2.receipts().has("event-1", "h2"));
        Assertions.assertFalse(m1.outbox().isSent("event-1"));
        Assertions.assertTrue(m1.outbox().isAggregateHeld("m1", "aggregate-1"));

        clock.advance(100000);
        Assertions.assertEquals(0, dispatcher.dispatchOnce());
    }

    // Doc: docs/runtime.md#rules-the-tests-pin-down: Retries: at attempt maxAttempts deadLetter is called and the event's later handlers are not run, in that pass or a later one.
    @Test
    @DisplayName("a dead letter stops the event's later handlers")
    void aDeadLetterStopsTheEventsLaterHandlers() {
        MemoryModule m1 = new MemoryModule(publishingAndHandling("publisher", "BookPlacedOnHold", "first", "BookPlacedOnHold"));
        MemoryModule m2 = new MemoryModule(handling("second", "BookPlacedOnHold"));
        DispatcherClock clock = new DispatcherClock();
        Bus bus = Bus.create(Map.of("m1", m1, "m2", m2));
        MemoryCounter failingRuns = new MemoryCounter();
        MemoryCounter laterRuns = new MemoryCounter();
        bus.subscribe(
            new HandlerRegistration("a-fails", "m1", "first", "BookPlacedOnHold"),
            event -> {
                failingRuns.increment();
                throw new IllegalStateException("permanent failure");
            });
        bus.subscribe(
            new HandlerRegistration("b-later", "m2", "second", "BookPlacedOnHold"),
            event -> laterRuns.increment());
        bus.seal();
        Dispatcher dispatcher = Dispatcher.create(bus, clock, 1);
        appendTo(m1.outbox(), eventOf("BookPlacedOnHold", "event-1", "aggregate-1"), "m1", "publisher");

        Assertions.assertEquals(1, dispatcher.dispatchOnce());
        Assertions.assertEquals(1L, failingRuns.value());
        Assertions.assertEquals(0L, laterRuns.value());
        Assertions.assertTrue(m1.outbox().isDeadLettered("event-1", "a-fails"));
        Assertions.assertEquals(1, m1.outbox().attempts("event-1", "a-fails"));
        Assertions.assertEquals(0, m1.outbox().attempts("event-1", "b-later"));
        Assertions.assertFalse(m2.receipts().has("event-1", "b-later"));
        Assertions.assertFalse(m1.outbox().isSent("event-1"));
        Assertions.assertTrue(m1.outbox().isAggregateHeld("m1", "aggregate-1"));

        clock.advance(100000);
        Assertions.assertEquals(0, dispatcher.dispatchOnce());
        Assertions.assertEquals(0L, laterRuns.value());
        Assertions.assertFalse(m2.receipts().has("event-1", "b-later"));
    }

    // Doc: docs/runtime.md#rules-the-tests-pin-down: Retries: the next attempt time comes from the clock, read when the failure is recorded and not at the start of the pass.
    @Test
    @DisplayName("a retry is due its delay after the failure, not after the start of the pass")
    void aRetryIsDueItsDelayAfterTheFailureNotAfterTheStartOfThePass() {
        MemoryModule lending = new MemoryModule(publishing("patron", "BookPlacedOnHold"));
        MemoryModule book = new MemoryModule(handling("book", "BookPlacedOnHold"));
        DispatcherClock clock = new DispatcherClock();
        Bus bus = Bus.create(Map.of("lending", lending, "book", book));
        bus.subscribe(
            new HandlerRegistration("slow", "book", "book", "BookPlacedOnHold"),
            event -> {
                clock.advance(40);
                throw new IllegalStateException("failed 40 ms into the pass");
            });
        bus.seal();
        Dispatcher dispatcher = dispatcherFor(bus, clock);
        append(lending.outbox(), eventOf("BookPlacedOnHold", "event-1", "aggregate-1"));

        Assertions.assertEquals(1, dispatcher.dispatchOnce());
        Assertions.assertEquals(1, lending.outbox().attempts("event-1", "slow"));
        Assertions.assertEquals(140L, lending.outbox().nextAttempt("event-1", "slow"));
    }

    // Doc: docs/runtime.md#event-delivery: up to 5 attempts, delays 100/200/400/800 ms, then dead letter holds the aggregate, not the module; docs/runtime.md#rules-the-tests-pin-down: ordering per publishing aggregate.
    @Test
    @DisplayName("dead letters after five attempts, holding the aggregate but not the module")
    void deadLettersAfterFiveAttemptsHoldingTheAggregateButNotTheModule() {
        MemoryModule lending = new MemoryModule(publishing("patron", "BookPlacedOnHold"));
        MemoryModule book = new MemoryModule(handling("book", "BookPlacedOnHold"));
        DispatcherClock clock = new DispatcherClock();
        Bus bus = Bus.create(Map.of("lending", lending, "book", book));
        List<String> delivered = new ArrayList<>();
        bus.subscribe(
            new HandlerRegistration("book-handler", "book", "book", "BookPlacedOnHold"),
            event -> {
                if (event.aggregateId().equals("aggregate-a")) {
                    throw new IllegalStateException("permanent failure");
                }
                delivered.add(event.eventId());
            });
        bus.seal();
        Dispatcher dispatcher = dispatcherFor(bus, clock);
        append(lending.outbox(), eventOf("BookPlacedOnHold", "a-1", "aggregate-a"));
        append(lending.outbox(), eventOf("BookPlacedOnHold", "a-2", "aggregate-a"));
        append(lending.outbox(), eventOf("BookPlacedOnHold", "b-1", "aggregate-b"));

        // a-2 never runs while a-1 waits (ordering per aggregate), so the first pass runs a-1 and b-1 only.
        Assertions.assertEquals(2, dispatcher.dispatchOnce());
        Assertions.assertEquals(List.of("b-1"), delivered);
        clock.advance(100);
        Assertions.assertEquals(1, dispatcher.dispatchOnce());
        clock.advance(200);
        Assertions.assertEquals(1, dispatcher.dispatchOnce());
        clock.advance(400);
        Assertions.assertEquals(1, dispatcher.dispatchOnce());
        clock.advance(800);
        Assertions.assertEquals(1, dispatcher.dispatchOnce());

        Assertions.assertTrue(lending.outbox().isDeadLettered("a-1", "book-handler"));
        Assertions.assertTrue(lending.outbox().isAggregateHeld("lending", "aggregate-a"));
        Assertions.assertEquals(5, lending.outbox().attempts("a-1", "book-handler"));
        Assertions.assertEquals(0, lending.outbox().attempts("a-2", "book-handler"));
        Assertions.assertFalse(lending.outbox().isSent("a-2"));
        Assertions.assertTrue(lending.outbox().isSent("b-1"));

        clock.advance(100000);
        Assertions.assertEquals(0, dispatcher.dispatchOnce());
        Assertions.assertEquals(List.of("b-1"), delivered);
        Assertions.assertFalse(lending.outbox().isSent("a-2"));

        append(lending.outbox(), eventOf("BookPlacedOnHold", "b-2", "aggregate-b"));
        Assertions.assertEquals(1, dispatcher.dispatchOnce());
        Assertions.assertEquals(List.of("b-1", "b-2"), delivered);
        Assertions.assertTrue(lending.outbox().isSent("b-2"));
        Assertions.assertFalse(lending.outbox().isSent("a-2"));
        Assertions.assertEquals(0, lending.outbox().attempts("a-2", "book-handler"));
    }

    // Doc: docs/runtime.md#rules-the-tests-pin-down: Publisher identity: a handler's published event is appended in the handler's transaction; Dispatch: it waits for the next pass.
    @Test
    @DisplayName("a handler-published event waits a pass and rolls back with the receipt")
    void aHandlerPublishedEventWaitsAPassAndRollsBackWithTheReceipt() {
        Manifest lendingManifest = new Manifest(
            Map.of("patron", List.of("BookPlacedOnHold"), "book", List.of("BookDuplicateHoldFound")),
            Map.of("book", List.of("BookPlacedOnHold"), "patron", List.of("BookDuplicateHoldFound")));
        MemoryModule lending = new MemoryModule(lendingManifest);
        DispatcherClock clock = new DispatcherClock();
        Bus bus = Bus.create(Map.of("lending", lending));
        Publisher publishFollowed = bus.publisherFor("lending", "book");
        List<String> log = new ArrayList<>();
        bus.subscribe(
            new HandlerRegistration("book-handler", "lending", "book", "BookPlacedOnHold"),
            event -> {
                publishFollowed.publish(eventOf("BookDuplicateHoldFound", "followed", event.aggregateId()));
                log.add("book:" + event.eventId());
            });
        bus.subscribe(
            new HandlerRegistration("patron-handler", "lending", "patron", "BookDuplicateHoldFound"),
            event -> log.add("patron:" + event.eventId()));
        bus.seal();
        Dispatcher dispatcher = dispatcherFor(bus, clock);
        append(lending.outbox(), eventOf("BookPlacedOnHold", "placed", "aggregate-1"));

        Assertions.assertEquals(1, dispatcher.dispatchOnce());
        Assertions.assertEquals(List.of("book:placed"), log);
        Assertions.assertTrue(lending.outbox().isSent("placed"));
        Assertions.assertTrue(lending.receipts().has("placed", "book-handler"));
        Assertions.assertEquals(2, lending.outbox().stored().size());
        Assertions.assertFalse(lending.outbox().isSent("followed"));

        Assertions.assertEquals(1, dispatcher.dispatchOnce());
        Assertions.assertEquals(List.of("book:placed", "patron:followed"), log);
        Assertions.assertTrue(lending.outbox().isSent("followed"));
        Assertions.assertTrue(lending.receipts().has("followed", "patron-handler"));

        MemoryModule rolledBack = new MemoryModule(lendingManifest);
        Bus throwingBus = Bus.create(Map.of("lending", rolledBack));
        Publisher publishLost = throwingBus.publisherFor("lending", "book");
        throwingBus.subscribe(
            new HandlerRegistration("book-handler", "lending", "book", "BookPlacedOnHold"),
            event -> {
                publishLost.publish(eventOf("BookDuplicateHoldFound", "lost", "aggregate-2"));
                throw new IllegalStateException("handler failed after publishing");
            });
        throwingBus.subscribe(
            new HandlerRegistration("patron-handler", "lending", "patron", "BookDuplicateHoldFound"),
            event -> { });
        throwingBus.seal();
        Dispatcher throwingDispatcher = dispatcherFor(throwingBus, clock);
        append(rolledBack.outbox(), eventOf("BookPlacedOnHold", "placed-2", "aggregate-2"));

        Assertions.assertEquals(1, throwingDispatcher.dispatchOnce());
        Assertions.assertEquals(1, rolledBack.outbox().stored().size());
        OutboxRow rolledBackRow = rolledBack.outbox().stored().get(0);
        Assertions.assertEquals("placed-2", rolledBackRow.event().eventId());
        Assertions.assertFalse(rolledBack.receipts().has("placed-2", "book-handler"));
        Assertions.assertEquals(1, rolledBack.outbox().attempts("placed-2", "book-handler"));
    }

    // Doc: docs/runtime.md#rules-the-tests-pin-down: Dispatch: the rows due when the pass starts, so an event a handler publishes waits for the next pass.
    @Test
    @DisplayName("an event a handler publishes is not dispatched in the same pass")
    void anEventAHandlerPublishesIsNotDispatchedInTheSamePass() {
        MemoryModule a = new MemoryModule(publishing("source", "PlacedOnHold"));
        MemoryModule z = new MemoryModule(new Manifest(
            Map.of("z", List.of("Followed")),
            Map.of("za", List.of("PlacedOnHold"), "zb", List.of("Followed"))));
        DispatcherClock clock = new DispatcherClock();
        Bus bus = Bus.create(Map.of("a", a, "z", z));
        Publisher publishFollowed = bus.publisherFor("z", "z");
        List<String> seen = new ArrayList<>();
        bus.subscribe(
            new HandlerRegistration("za", "z", "za", "PlacedOnHold"),
            event -> publishFollowed.publish(eventOf("Followed", "followed", event.aggregateId())));
        bus.subscribe(
            new HandlerRegistration("zb", "z", "zb", "Followed"),
            event -> seen.add(event.eventId()));
        bus.seal();
        Dispatcher dispatcher = dispatcherFor(bus, clock);
        appendTo(a.outbox(), eventOf("PlacedOnHold", "placed", "aggregate-1"), "a", "source");

        Assertions.assertEquals(1, dispatcher.dispatchOnce());
        Assertions.assertEquals(List.of(), seen);
        Assertions.assertTrue(a.outbox().isSent("placed"));
        Assertions.assertFalse(z.outbox().isSent("followed"));

        Assertions.assertEquals(1, dispatcher.dispatchOnce());
        Assertions.assertEquals(List.of("followed"), seen);
        Assertions.assertTrue(z.outbox().isSent("followed"));
    }

    // Doc: docs/runtime.md#rules-the-tests-pin-down: Dispatch: modules in name order, each module's rows in append order.
    @Test
    @DisplayName("modules run in name order with FIFO within each module")
    void modulesRunInNameOrderWithFifoWithinEachModule() {
        MemoryModule m1 = new MemoryModule(publishingAndHandling("publisher", "Event", "recorder", "Event"));
        MemoryModule m2 = new MemoryModule(publishing("publisher", "Event"));
        DispatcherClock clock = new DispatcherClock();
        Map<String, ModulePorts> modules = new LinkedHashMap<>();
        modules.put("m2", m2);
        modules.put("m1", m1);
        Bus bus = Bus.create(modules);
        List<String> seen = new ArrayList<>();
        bus.subscribe(
            new HandlerRegistration("recorder", "m1", "recorder", "Event"),
            event -> seen.add(event.eventId()));
        bus.seal();
        Dispatcher dispatcher = dispatcherFor(bus, clock);
        appendTo(m2.outbox(), eventOf("Event", "m2-row1", "m2-a1"), "m2", "publisher");
        appendTo(m2.outbox(), eventOf("Event", "m2-row2", "m2-a2"), "m2", "publisher");
        appendTo(m1.outbox(), eventOf("Event", "m1-row1", "m1-a1"), "m1", "publisher");
        appendTo(m1.outbox(), eventOf("Event", "m1-row2", "m1-a2"), "m1", "publisher");

        Assertions.assertEquals(4, dispatcher.dispatchOnce());

        Assertions.assertEquals(List.of("m1-row1", "m1-row2", "m2-row1", "m2-row2"), seen);
        Assertions.assertTrue(m1.outbox().isSent("m1-row1"));
        Assertions.assertTrue(m1.outbox().isSent("m1-row2"));
        Assertions.assertTrue(m2.outbox().isSent("m2-row1"));
        Assertions.assertTrue(m2.outbox().isSent("m2-row2"));
    }

    // Doc: docs/runtime.md#event-delivery: a row is marked sent at once when no handler takes its event.
    @Test
    @DisplayName("a row with no subscribed handlers is marked sent without a run")
    void aRowWithNoSubscribedHandlersIsMarkedSentWithoutARun() {
        MemoryModule lending = new MemoryModule(publishing("patron", "PatronCreated"));
        DispatcherClock clock = new DispatcherClock();
        Bus bus = Bus.create(Map.of("lending", lending));
        bus.seal();
        Dispatcher dispatcher = dispatcherFor(bus, clock);
        append(lending.outbox(), eventOf("PatronCreated", "event-1", "aggregate-1"));

        Assertions.assertEquals(0, dispatcher.dispatchOnce());

        Assertions.assertTrue(lending.outbox().isSent("event-1"));
    }

    // Doc: docs/runtime.md#rules-the-tests-pin-down: Ordering per aggregate: a row that did not complete holds its aggregate; docs/runtime.md#the-stores-held-to-one-contract: due() skips a waiting row and the later rows of its aggregate.
    @Test
    @DisplayName("a row waiting for a retry holds later rows of its aggregate only")
    void aRowWaitingForARetryHoldsLaterRowsOfItsAggregateOnly() {
        MemoryModule lending = new MemoryModule(publishing("patron", "BookPlacedOnHold"));
        MemoryModule book = new MemoryModule(handling("book", "BookPlacedOnHold"));
        DispatcherClock clock = new DispatcherClock();
        Bus bus = Bus.create(Map.of("lending", lending, "book", book));
        List<String> seen = new ArrayList<>();
        MemoryCounter failures = new MemoryCounter();
        bus.subscribe(
            new HandlerRegistration("book-holds", "book", "book", "BookPlacedOnHold"),
            event -> {
                if (event.eventId().equals("a-1") && failures.value() == 0) {
                    failures.increment();
                    throw new IllegalStateException("temporary failure");
                }
                seen.add(event.eventId());
            });
        bus.seal();
        Dispatcher dispatcher = dispatcherFor(bus, clock);
        append(lending.outbox(), eventOf("BookPlacedOnHold", "a-1", "aggregate-a"));
        append(lending.outbox(), eventOf("BookPlacedOnHold", "a-2", "aggregate-a"));
        append(lending.outbox(), eventOf("BookPlacedOnHold", "b-1", "aggregate-b"));

        dispatcher.dispatchOnce();
        Assertions.assertEquals(List.of("b-1"), seen, "a-2 must not overtake a-1 in the same pass");

        clock.advance(50);
        dispatcher.dispatchOnce();
        Assertions.assertEquals(List.of("b-1"), seen, "a-2 must not overtake a-1 while a-1 waits");

        clock.advance(50);
        dispatcher.dispatchOnce();
        Assertions.assertEquals(List.of("b-1", "a-1", "a-2"), seen);
    }

    // Doc: docs/runtime.md#rules-the-tests-pin-down: Receipts: a DuplicateReceiptError raised for any other pair is an ordinary failure.
    @Test
    @DisplayName("a handler raising a DuplicateReceiptError for another pair is a failure")
    void aHandlerRaisingADuplicateReceiptErrorForAnotherPairIsAFailure() {
        MemoryModule lending = new MemoryModule(publishingAndHandling("patron", "PatronCreated", "patron", "PatronCreated"));
        DispatcherClock clock = new DispatcherClock();
        Bus bus = Bus.create(Map.of("lending", lending));
        bus.subscribe(
            new HandlerRegistration("h1", "lending", "patron", "PatronCreated"),
            event -> {
                throw new DuplicateReceiptError("other-event", "h1");
            });
        bus.seal();
        Dispatcher dispatcher = dispatcherFor(bus, clock);
        append(lending.outbox(), eventOf("PatronCreated", "event-1", "aggregate-1"));

        Assertions.assertEquals(1, dispatcher.dispatchOnce());

        Assertions.assertFalse(lending.outbox().isSent("event-1"));
        Assertions.assertEquals(1, lending.outbox().attempts("event-1", "h1"));
        Assertions.assertFalse(lending.receipts().has("event-1", "h1"));
    }

    // Doc: docs/runtime.md#rules-the-tests-pin-down: Receipts: a DuplicateReceiptError for this same pair rolls the effects back and counts as delivered, not as a failure (S25).
    @Test
    @DisplayName("a receipt whose has() missed once still delivers once and marks the row sent")
    void aReceiptWhoseHasMissedOnceStillDeliversOnceAndMarksTheRowSent() {
        Manifest manifest = publishingAndHandling("publisher", "PatronCreated", "recorder", "PatronCreated");
        MemoryOutbox outbox = new MemoryOutbox();
        MemoryReceipts receipts = new MemoryReceipts();
        MemoryCounter counter = new MemoryCounter();
        MemoryTransaction transaction = new MemoryTransaction(List.of(counter, outbox, receipts));
        outbox.append(new OutboxEntry(eventOf("PatronCreated", "event-1", "aggregate-1"), new PublisherIdentity("m", "publisher")));
        transaction.run(() -> {
            counter.increment();
            receipts.record("event-1", "recorder");
        });
        Assertions.assertEquals(1L, counter.value());
        Assertions.assertTrue(receipts.has("event-1", "recorder"));
        Assertions.assertFalse(outbox.isSent("event-1"));
        ForgetOnceReceipts forgetting = new ForgetOnceReceipts(receipts, "event-1", "recorder");
        DispatcherClock clock = new DispatcherClock();
        Bus bus = Bus.create(Map.of("m", new ModulePortSet(manifest, outbox, forgetting, transaction)));
        MemoryCounter runs = new MemoryCounter();
        bus.subscribe(
            new HandlerRegistration("recorder", "m", "recorder", "PatronCreated"),
            event -> {
                runs.increment();
                counter.increment();
            });
        bus.seal();
        Dispatcher dispatcher = dispatcherFor(bus, clock);

        Assertions.assertEquals(1, dispatcher.dispatchOnce());

        Assertions.assertEquals(1L, runs.value());
        Assertions.assertEquals(1L, counter.value());
        OutboxRow sentRow = outbox.stored().get(0);
        Assertions.assertEquals(0, sentRow.attempts().size());
        Assertions.assertTrue(outbox.isSent("event-1"));
        Assertions.assertTrue(receipts.has("event-1", "recorder"));
    }

    // Doc: docs/runtime.md#rules-the-tests-pin-down: nothing dispatches before seal(); the dispatcher refuses an unsealed bus and marks nothing sent.
    @Test
    @DisplayName("the dispatcher refuses an unsealed bus and marks nothing sent")
    void theDispatcherRefusesAnUnsealedBusAndMarksNothingSent() {
        MemoryModule lending = new MemoryModule(publishing("patron", "PatronCreated"));
        DispatcherClock clock = new DispatcherClock();
        Bus bus = Bus.create(Map.of("lending", lending));
        append(lending.outbox(), eventOf("PatronCreated", "event-1", "aggregate-1"));

        Assertions.assertThrows(RuntimeException.class, () -> dispatcherFor(bus, clock).dispatchOnce());

        Assertions.assertFalse(lending.outbox().isSent("event-1"));
    }

    private static Dispatcher dispatcherFor(Bus bus, DispatcherClock clock) {
        return Dispatcher.create(bus, clock, 5);
    }

    private static Manifest publishing(String component, String type) {
        return new Manifest(Map.of(component, List.of(type)), Map.of());
    }

    private static Manifest handling(String component, String type) {
        return new Manifest(Map.of(), Map.of(component, List.of(type)));
    }

    private static Manifest publishingAndHandling(
        String publishComponent, String publishType, String handleComponent, String handleType) {
        return new Manifest(Map.of(publishComponent, List.of(publishType)), Map.of(handleComponent, List.of(handleType)));
    }

    private static DomainEvent eventOf(String type, String eventId, String aggregateId) {
        return new DomainEvent(eventId, type, 1, 1000L, aggregateId, null, "correlation-1", new HashMap<>());
    }

    // The default publisher: lending's patron component.
    private static void append(MemoryOutbox outbox, DomainEvent appended) {
        appendTo(outbox, appended, "lending", "patron");
    }

    private static void appendTo(MemoryOutbox outbox, DomainEvent appended, String module, String component) {
        outbox.append(new OutboxEntry(appended, new PublisherIdentity(module, component)));
    }

    private static int attemptsOf(OutboxRow row, String handlerId) {
        return row.attempts().get(handlerId);
    }
}
