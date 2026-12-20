package library.tests.commons;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;
import library.commons.Bus;
import library.commons.DomainEvent;
import library.commons.HandlerRegistration;
import library.commons.Manifest;
import library.commons.ModulePortSet;
import library.commons.ModulePorts;
import library.commons.OutboxEntry;
import library.commons.OutboxStore;
import library.commons.Publisher;
import library.commons.PublisherError;
import library.commons.PublisherIdentity;
import library.commons.ReceiptStore;
import library.commons.RegisteredHandler;
import library.commons.Transaction;
import library.commons.WiringError;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.function.Executable;

// The bus and its outbox: wiring is checked against the modules' manifests at seal(), and a publisher appends only
// the events its manifest lists (docs/architecture/events.md). The dispatcher is not tested here.
final class BusTest {

    // C# BusTests: seal passes when registered handlers match the manifests, and the bus is then sealed.
    @Test
    @DisplayName("seal passes when registered handlers match the manifests")
    void sealPassesWhenRegisteredHandlersMatchTheManifests() {
        Bus bus = Bus.create(Map.of("lending", lendingModule(new RecordingOutbox())));
        bus.subscribe(new HandlerRegistration("hold-handler", "lending", "book", "BookPlacedOnHold"), event -> { });

        bus.seal();

        Assertions.assertTrue(bus.isSealed());
    }

    // C# BusTests: after seal, ports(module) returns the very object the module was created with.
    @Test
    @DisplayName("ports returns the module's own ports after seal")
    void portsReturnsTheModulesOwnPortsAfterSeal() {
        ModulePortSet lending = lendingModule(new RecordingOutbox());
        Bus bus = Bus.create(Map.of("lending", lending));
        bus.subscribe(new HandlerRegistration("hold-handler", "lending", "book", "BookPlacedOnHold"), event -> { });
        bus.seal();

        Assertions.assertSame(lending, bus.ports("lending"));
    }

    // C# BusTests: after seal, moduleNames lists the modules, and the list cannot be changed.
    @Test
    @DisplayName("moduleNames lists the modules and is immutable")
    void moduleNamesListsTheModulesAndIsImmutable() {
        Bus bus = Bus.create(Map.of("lending", lendingModule(new RecordingOutbox())));
        bus.subscribe(new HandlerRegistration("hold-handler", "lending", "book", "BookPlacedOnHold"), event -> { });
        bus.seal();

        List<String> names = bus.moduleNames();

        Assertions.assertEquals(List.of("lending"), names);
        Assertions.assertThrowsExactly(UnsupportedOperationException.class, () -> names.add("mutated"));
    }

    // C# Bus.cs ModuleNames: the names are sorted in ordinal order, whatever the order of the map.
    @Test
    @DisplayName("moduleNames are sorted")
    void moduleNamesAreSorted() {
        Manifest empty = new Manifest(Map.of(), Map.of());
        Map<String, ModulePorts> modules = new HashMap<>();
        modules.put("lending", module(empty, new RecordingOutbox()));
        modules.put("catalogue", module(empty, new RecordingOutbox()));
        modules.put("main", module(empty, new RecordingOutbox()));
        Bus bus = Bus.create(modules);
        bus.seal();

        Assertions.assertEquals(List.of("catalogue", "lending", "main"), bus.moduleNames());
    }

    // C# BusTests: after seal, handlersFor(type) returns the registered handler, and the list cannot be changed.
    @Test
    @DisplayName("handlersFor returns the registered handlers and is immutable")
    void handlersForReturnsTheRegisteredHandlersAndIsImmutable() {
        Bus bus = Bus.create(Map.of("lending", lendingModule(new RecordingOutbox())));
        Consumer<DomainEvent> sink = event -> { };
        bus.subscribe(new HandlerRegistration("hold-handler", "lending", "book", "BookPlacedOnHold"), sink);
        bus.seal();

        List<RegisteredHandler> handlers = bus.handlersFor("BookPlacedOnHold");

        Assertions.assertEquals(1, handlers.size());
        RegisteredHandler registered = handlers.get(0);
        Assertions.assertEquals("hold-handler", registered.handlerId());
        Assertions.assertEquals("lending", registered.module());
        Assertions.assertEquals("book", registered.component());
        Assertions.assertEquals("BookPlacedOnHold", registered.type());
        Assertions.assertSame(sink, registered.handler());
        Assertions.assertThrowsExactly(UnsupportedOperationException.class, () -> handlers.add(registered));
    }

    // C# BusTests: handlersFor an unknown type returns an empty list that cannot be changed.
    @Test
    @DisplayName("handlersFor an unknown type is empty and immutable")
    void handlersForAnUnknownTypeIsEmptyAndImmutable() {
        Bus bus = Bus.create(Map.of("lending", lendingModule(new RecordingOutbox())));
        bus.subscribe(new HandlerRegistration("hold-handler", "lending", "book", "BookPlacedOnHold"), event -> { });
        bus.seal();
        RegisteredHandler known = bus.handlersFor("BookPlacedOnHold").get(0);

        List<RegisteredHandler> unknown = bus.handlersFor("Unknown");

        Assertions.assertEquals(0, unknown.size());
        Assertions.assertThrowsExactly(UnsupportedOperationException.class, () -> unknown.add(known));
    }

    // C# Bus.cs Seal: the handlers of one type are ordered by handlerId, ordinal, not by registration order.
    @Test
    @DisplayName("handlersFor orders the handlers of a type by handlerId")
    void handlersForOrdersTheHandlersOfATypeByHandlerId() {
        Manifest manifest = new Manifest(
            Map.of(), Map.of("book", List.of("BookPlacedOnHold"), "patron", List.of("BookPlacedOnHold")));
        Bus bus = Bus.create(Map.of("lending", module(manifest, new RecordingOutbox())));
        bus.subscribe(new HandlerRegistration("z-handler", "lending", "book", "BookPlacedOnHold"), event -> { });
        bus.subscribe(new HandlerRegistration("a-handler", "lending", "patron", "BookPlacedOnHold"), event -> { });
        bus.seal();

        List<RegisteredHandler> handlers = bus.handlersFor("BookPlacedOnHold");

        Assertions.assertEquals(2, handlers.size());
        Assertions.assertEquals("a-handler", handlers.get(0).handlerId());
        Assertions.assertEquals("z-handler", handlers.get(1).handlerId());
    }

    // C# BusTests: seal lists missing, extra and duplicate handlers; the problems are sorted, ordinal, and immutable.
    @Test
    @DisplayName("seal lists missing, extra and duplicate handlers")
    void sealListsMissingExtraAndDuplicateHandlers() {
        Manifest manifest = new Manifest(
            Map.of("patron", List.of("BookPlacedOnHold")),
            Map.of("book", List.of("BookPlacedOnHold", "BookHoldCanceled")));
        Bus bus = Bus.create(Map.of("lending", module(manifest, new RecordingOutbox())));
        bus.subscribe(new HandlerRegistration("h1", "lending", "book", "BookPlacedOnHold"), event -> { });
        bus.subscribe(new HandlerRegistration("h2", "lending", "book", "BookCheckedOut"), event -> { });
        bus.subscribe(new HandlerRegistration("h1", "lending", "dailysheet", "BookHoldCanceled"), event -> { });
        List<String> problems = List.of(
            "duplicate handlerId: h1",
            "handler not in manifest: BookCheckedOut -> book (lending)",
            "handler not in manifest: BookHoldCanceled -> dailysheet (lending)",
            "missing handler: BookHoldCanceled -> book (lending)");

        WiringError error = Assertions.assertThrowsExactly(WiringError.class, () -> bus.seal());

        Assertions.assertEquals(problems, error.problems());
        Assertions.assertThrowsExactly(UnsupportedOperationException.class, () -> error.problems().add("mutated"));
        Assertions.assertEquals("wiring differs from manifests: " + String.join("; ", problems), error.getMessage());
    }

    // C# BusTests: subscribe after seal throws "cannot subscribe after seal()".
    @Test
    @DisplayName("subscribe after seal throws")
    void subscribeAfterSealThrows() {
        Bus bus = Bus.create(Map.of("lending", lendingModule(new RecordingOutbox())));
        bus.subscribe(new HandlerRegistration("early", "lending", "book", "BookPlacedOnHold"), event -> { });
        bus.seal();
        HandlerRegistration late = new HandlerRegistration("late", "lending", "book", "BookPlacedOnHold");

        IllegalStateException error = Assertions.assertThrowsExactly(
            IllegalStateException.class, () -> bus.subscribe(late, event -> { }));

        Assertions.assertEquals("cannot subscribe after seal()", error.getMessage());
    }

    // C# BusTests: publisherFor appends an allowed event to the module's outbox. The test double records the
    // OutboxEntry the publisher passed to append: the event as given and the publisher's identity.
    @Test
    @DisplayName("publisherFor appends an allowed event with the publisher's identity")
    void publisherForAppendsAnAllowedEventWithThePublishersIdentity() {
        RecordingOutbox outbox = new RecordingOutbox();
        Bus bus = Bus.create(Map.of("lending", lendingModule(outbox)));
        Publisher publish = bus.publisherFor("lending", "patron");
        Map<String, Object> payload = EventSamples.payloadOf("bookId", "book-1");
        payload.put("till", 5000L);
        DomainEvent event = EventSamples.handBuilt("BookPlacedOnHold", "event-1", payload);

        publish.publish(event);

        List<OutboxEntry> appended = outbox.appended();
        Assertions.assertEquals(1, appended.size());
        Assertions.assertEquals(event, appended.get(0).event());
        Assertions.assertEquals("book-1", appended.get(0).event().payload().get("bookId"));
        Assertions.assertEquals(Long.valueOf(5000L), appended.get(0).event().payload().get("till"));
        Assertions.assertEquals(new PublisherIdentity("lending", "patron"), appended.get(0).publisher());
    }

    // C# BusTests: publisherFor refuses another type with PublisherError "patron (lending) may not publish
    // BookHoldCanceled"; a refused publish calls append zero times.
    @Test
    @DisplayName("publisherFor refuses an event the manifest does not list")
    void publisherForRefusesAnEventTheManifestDoesNotList() {
        RecordingOutbox outbox = new RecordingOutbox();
        Bus bus = Bus.create(Map.of("lending", lendingModule(outbox)));
        Publisher publish = bus.publisherFor("lending", "patron");
        DomainEvent refused = EventSamples.handBuilt("BookHoldCanceled", "event-2", new HashMap<>());

        PublisherError error = Assertions.assertThrowsExactly(PublisherError.class, () -> publish.publish(refused));

        Assertions.assertEquals("patron (lending) may not publish BookHoldCanceled", error.getMessage());
        Assertions.assertEquals(0, outbox.appended().size());
    }

    // New, beside C# BusTests publisherFor: a refused event leaves the earlier appended event in place.
    @Test
    @DisplayName("a refused publish leaves an earlier append alone")
    void aRefusedPublishLeavesAnEarlierAppendAlone() {
        RecordingOutbox outbox = new RecordingOutbox();
        Bus bus = Bus.create(Map.of("lending", lendingModule(outbox)));
        Publisher publish = bus.publisherFor("lending", "patron");
        DomainEvent allowed = EventSamples.handBuilt("BookPlacedOnHold", "event-1", new HashMap<>());
        DomainEvent refused = EventSamples.handBuilt("BookHoldCanceled", "event-2", new HashMap<>());
        publish.publish(allowed);

        Assertions.assertThrowsExactly(PublisherError.class, () -> publish.publish(refused));

        Assertions.assertEquals(1, outbox.appended().size());
        Assertions.assertEquals(allowed, outbox.appended().get(0).event());
    }

    // C# BusTests: publisherFor refuses a hand-built event whose payload breaks the payload rule, naming the
    // field; a refused publish calls append zero times.
    @Test
    @DisplayName("publisherFor refuses an event whose payload breaks the payload rule")
    void publisherForRefusesAnEventWhosePayloadBreaksThePayloadRule() {
        RecordingOutbox outbox = new RecordingOutbox();
        Bus bus = Bus.create(Map.of("lending", lendingModule(outbox)));
        Publisher publish = bus.publisherFor("lending", "patron");
        DomainEvent bad = EventSamples.handBuilt("BookPlacedOnHold", "event-bad-payload", EventSamples.payloadOf("till", 7));

        IllegalArgumentException error = Assertions.assertThrowsExactly(
            IllegalArgumentException.class, () -> publish.publish(bad));

        Assertions.assertTrue(error.getMessage().contains("till"));
        Assertions.assertEquals(0, outbox.appended().size());
    }

    // C# BusTests: handlersFor throws "bus is not sealed" before seal.
    @Test
    @DisplayName("handlersFor throws before seal")
    void handlersForThrowsBeforeSeal() {
        Bus bus = Bus.create(Map.of("lending", lendingModule(new RecordingOutbox())));

        Assertions.assertFalse(bus.isSealed());
        assertNotSealed(() -> bus.handlersFor("BookPlacedOnHold"));
    }

    // C# BusTests: moduleNames throws "bus is not sealed" before seal.
    @Test
    @DisplayName("moduleNames throws before seal")
    void moduleNamesThrowsBeforeSeal() {
        Bus bus = Bus.create(Map.of("lending", lendingModule(new RecordingOutbox())));

        assertNotSealed(() -> bus.moduleNames());
    }

    // C# BusTests: ports throws "bus is not sealed" before seal.
    @Test
    @DisplayName("ports throws before seal")
    void portsThrowsBeforeSeal() {
        Bus bus = Bus.create(Map.of("lending", lendingModule(new RecordingOutbox())));

        assertNotSealed(() -> bus.ports("lending"));
    }

    // C# BusTests: a seal() that throws leaves the bus unsealed, and a later correct subscribe and seal succeeds.
    @Test
    @DisplayName("a seal() that throws leaves the bus unsealed")
    void aSealThatThrowsLeavesTheBusUnsealed() {
        Bus bus = Bus.create(Map.of("lending", lendingModule(new RecordingOutbox())));

        Assertions.assertThrowsExactly(WiringError.class, () -> bus.seal());
        Assertions.assertFalse(bus.isSealed());

        bus.subscribe(new HandlerRegistration("hold-handler", "lending", "book", "BookPlacedOnHold"), event -> { });
        bus.seal();
        Assertions.assertTrue(bus.isSealed());
    }

    // C# BusTests: seal rejects the same registration (type, component, module) twice.
    @Test
    @DisplayName("seal rejects the same registration twice")
    void sealRejectsTheSameRegistrationTwice() {
        Manifest manifest = new Manifest(Map.of(), Map.of("book", List.of("BookPlacedOnHold")));
        Bus bus = Bus.create(Map.of("lending", module(manifest, new RecordingOutbox())));
        bus.subscribe(new HandlerRegistration("first", "lending", "book", "BookPlacedOnHold"), event -> { });
        bus.subscribe(new HandlerRegistration("second", "lending", "book", "BookPlacedOnHold"), event -> { });

        WiringError error = Assertions.assertThrowsExactly(WiringError.class, () -> bus.seal());

        Assertions.assertEquals(
            List.of("duplicate registration: BookPlacedOnHold -> book (lending)"), error.problems());
    }

    // C# BusTests: seal rejects a handler for an unknown module.
    @Test
    @DisplayName("seal rejects a handler for an unknown module")
    void sealRejectsAHandlerForAnUnknownModule() {
        Manifest empty = new Manifest(Map.of(), Map.of());
        Bus bus = Bus.create(Map.of("lending", module(empty, new RecordingOutbox())));
        bus.subscribe(new HandlerRegistration("ghost", "ghost", "book", "BookPlacedOnHold"), event -> { });

        WiringError error = Assertions.assertThrowsExactly(WiringError.class, () -> bus.seal());

        Assertions.assertEquals(List.of("unknown module: ghost"), error.problems());
    }

    // C# BusTests: seal reports every missing port, sorted: manifest, outbox, receipts, transaction.
    @Test
    @DisplayName("seal reports every missing port")
    void sealReportsEveryMissingPort() {
        Bus bus = Bus.create(Map.of("lending", new MissingPorts()));

        WiringError error = Assertions.assertThrowsExactly(WiringError.class, () -> bus.seal());

        Assertions.assertEquals(
            List.of(
                "missing port: manifest (lending)",
                "missing port: outbox (lending)",
                "missing port: receipts (lending)",
                "missing port: transaction (lending)"),
            error.problems());
    }

    // C# BusTests: a module added to the caller's map after create is not seen: the bus copies the map.
    @Test
    @DisplayName("a module added to the caller's map after create is not seen")
    void aModuleAddedToTheCallersMapAfterCreateIsNotSeen() {
        Manifest empty = new Manifest(Map.of(), Map.of());
        Map<String, ModulePorts> modules = new HashMap<>();
        modules.put("lending", module(empty, new RecordingOutbox()));
        Bus bus = Bus.create(modules);
        modules.put("catalogue", module(empty, new RecordingOutbox()));
        bus.seal();

        Assertions.assertEquals(List.of("lending"), bus.moduleNames());
        IllegalStateException error = Assertions.assertThrowsExactly(
            IllegalStateException.class, () -> bus.ports("catalogue"));
        Assertions.assertEquals("unknown module: catalogue", error.getMessage());
    }

    // The lending module of the C# tests: patron publishes BookPlacedOnHold, book handles it.
    private static ModulePortSet lendingModule(RecordingOutbox outbox) {
        Manifest manifest = new Manifest(
            Map.of("patron", List.of("BookPlacedOnHold")), Map.of("book", List.of("BookPlacedOnHold")));
        return module(manifest, outbox);
    }

    private static ModulePortSet module(Manifest manifest, RecordingOutbox outbox) {
        return new ModulePortSet(manifest, outbox, new SilentReceipts(), new DirectTransaction());
    }

    private static void assertNotSealed(Executable action) {
        IllegalStateException error = Assertions.assertThrowsExactly(IllegalStateException.class, action);
        Assertions.assertEquals("bus is not sealed", error.getMessage());
    }

    // C# BusTests MissingPorts: a module whose four ports are all absent (null).
    private static final class MissingPorts implements ModulePorts {

        @Override
        public Manifest manifest() {
            return null;
        }

        @Override
        public OutboxStore outbox() {
            return null;
        }

        @Override
        public ReceiptStore receipts() {
            return null;
        }

        @Override
        public Transaction transaction() {
            return null;
        }
    }
}
