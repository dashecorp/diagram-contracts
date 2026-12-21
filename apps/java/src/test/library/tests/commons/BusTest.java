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

// The bus: wiring is checked against the modules' manifests at seal(), and a publisher appends only the events its
// manifest lists (docs/runtime.md#rules-the-tests-pin-down, docs/architecture/faces.md#commons). The exact words of
// an internal error are not contract (D113), so a test checks the kind of error and what it names. The dispatcher is
// not tested here.
final class BusTest {

    // Doc: docs/runtime.md#rules-the-tests-pin-down: wiring is checked at seal; registered handlers matching the manifests pass and the bus is sealed.
    @Test
    @DisplayName("seal passes when registered handlers match the manifests")
    void sealPassesWhenRegisteredHandlersMatchTheManifests() {
        Bus bus = Bus.create(Map.of("lending", lendingModule(new RecordingOutbox())));
        bus.subscribe(new HandlerRegistration("hold-handler", "lending", "book", "BookPlacedOnHold"), event -> { });

        bus.seal();

        Assertions.assertTrue(bus.isSealed());
    }

    // Doc: docs/architecture/faces.md#commons: the Bus face gives a module's ports (after seal).
    @Test
    @DisplayName("ports returns the module's own ports after seal")
    void portsReturnsTheModulesOwnPortsAfterSeal() {
        ModulePortSet lending = lendingModule(new RecordingOutbox());
        Bus bus = Bus.create(Map.of("lending", lending));
        bus.subscribe(new HandlerRegistration("hold-handler", "lending", "book", "BookPlacedOnHold"), event -> { });
        bus.seal();

        Assertions.assertSame(lending, bus.ports("lending"));
    }

    // Doc: docs/architecture/faces.md#commons: the Bus face lists the module names (after seal).
    @Test
    @DisplayName("moduleNames lists the modules")
    void moduleNamesListsTheModules() {
        Bus bus = Bus.create(Map.of("lending", lendingModule(new RecordingOutbox())));
        bus.subscribe(new HandlerRegistration("hold-handler", "lending", "book", "BookPlacedOnHold"), event -> { });
        bus.seal();

        Assertions.assertEquals(List.of("lending"), bus.moduleNames());
    }

    // Doc: docs/architecture/faces.md#commons: the Bus face lists the handlers of an event type (RegisteredHandler: handlerId, module, component, type, handler).
    @Test
    @DisplayName("handlersFor returns the registered handlers")
    void handlersForReturnsTheRegisteredHandlers() {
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
    }

    // Doc: docs/runtime.md#rules-the-tests-pin-down: seal throws WiringError listing every difference between the handlers and the manifests, in both directions, and any handlerId used twice.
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

        WiringError error = Assertions.assertThrows(WiringError.class, () -> bus.seal());

        List<String> problems = error.problems();
        Assertions.assertEquals(4, problems.size());
        Assertions.assertTrue(someProblemMentions(problems, "h1"), "a handlerId used twice");
        Assertions.assertTrue(someProblemMentions(problems, "BookCheckedOut", "book"), "a handler the manifest does not list");
        Assertions.assertTrue(someProblemMentions(problems, "BookHoldCanceled", "dailysheet"), "a handler on a component that does not handle it");
        Assertions.assertTrue(someProblemMentions(problems, "BookHoldCanceled", "book"), "a handler the manifest lists but nobody registered");
    }

    // Doc: docs/runtime.md#rules-the-tests-pin-down: subscribe after seal() throws.
    @Test
    @DisplayName("subscribe after seal throws")
    void subscribeAfterSealThrows() {
        Bus bus = Bus.create(Map.of("lending", lendingModule(new RecordingOutbox())));
        bus.subscribe(new HandlerRegistration("early", "lending", "book", "BookPlacedOnHold"), event -> { });
        bus.seal();
        HandlerRegistration late = new HandlerRegistration("late", "lending", "book", "BookPlacedOnHold");

        Assertions.assertThrows(RuntimeException.class, () -> bus.subscribe(late, event -> { }));
    }

    // Doc: docs/runtime.md#rules-the-tests-pin-down: a publisher appends the event and its publisher to the module's outbox when the manifest lists the type under that component's publishes.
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
        Assertions.assertEquals(new PublisherIdentity("lending", "patron"), appended.get(0).publisher());
    }

    // Doc: docs/runtime.md#rules-the-tests-pin-down: publish throws PublisherError unless the manifest lists the type under the component's publishes; nothing is appended.
    @Test
    @DisplayName("publisherFor refuses an event the manifest does not list")
    void publisherForRefusesAnEventTheManifestDoesNotList() {
        RecordingOutbox outbox = new RecordingOutbox();
        Bus bus = Bus.create(Map.of("lending", lendingModule(outbox)));
        Publisher publish = bus.publisherFor("lending", "patron");
        DomainEvent refused = EventSamples.handBuilt("BookHoldCanceled", "event-2", new HashMap<>());

        Assertions.assertThrows(PublisherError.class, () -> publish.publish(refused));

        Assertions.assertEquals(0, outbox.appended().size());
    }

    // Doc: docs/runtime.md#rules-the-tests-pin-down: a refused publish appends nothing, and an earlier allowed publish stays appended.
    @Test
    @DisplayName("a refused publish leaves an earlier append alone")
    void aRefusedPublishLeavesAnEarlierAppendAlone() {
        RecordingOutbox outbox = new RecordingOutbox();
        Bus bus = Bus.create(Map.of("lending", lendingModule(outbox)));
        Publisher publish = bus.publisherFor("lending", "patron");
        DomainEvent allowed = EventSamples.handBuilt("BookPlacedOnHold", "event-1", new HashMap<>());
        DomainEvent refused = EventSamples.handBuilt("BookHoldCanceled", "event-2", new HashMap<>());
        publish.publish(allowed);

        Assertions.assertThrows(PublisherError.class, () -> publish.publish(refused));

        Assertions.assertEquals(1, outbox.appended().size());
        Assertions.assertEquals(allowed, outbox.appended().get(0).event());
    }

    // Doc: docs/runtime.md#rules-the-tests-pin-down: publishing an event with a payload value other than text, a whole number within plus or minus 2^53 - 1, or null is refused (D117); nothing is appended.
    @Test
    @DisplayName("publisherFor refuses an event whose payload breaks the payload rule")
    void publisherForRefusesAnEventWhosePayloadBreaksThePayloadRule() {
        RecordingOutbox outbox = new RecordingOutbox();
        Bus bus = Bus.create(Map.of("lending", lendingModule(outbox)));
        Publisher publish = bus.publisherFor("lending", "patron");
        DomainEvent bad = EventSamples.handBuilt("BookPlacedOnHold", "event-bad-payload", EventSamples.payloadOf("till", 1.5));

        Assertions.assertThrows(RuntimeException.class, () -> publish.publish(bad));

        Assertions.assertEquals(0, outbox.appended().size());
    }

    // Doc: docs/runtime.md#rules-the-tests-pin-down: nothing dispatches before seal; handlersFor throws until then.
    @Test
    @DisplayName("handlersFor throws before seal")
    void handlersForThrowsBeforeSeal() {
        Bus bus = Bus.create(Map.of("lending", lendingModule(new RecordingOutbox())));

        Assertions.assertFalse(bus.isSealed());
        assertNotSealed(() -> bus.handlersFor("BookPlacedOnHold"));
    }

    // Doc: docs/runtime.md#rules-the-tests-pin-down: nothing dispatches before seal; moduleNames throws until then.
    @Test
    @DisplayName("moduleNames throws before seal")
    void moduleNamesThrowsBeforeSeal() {
        Bus bus = Bus.create(Map.of("lending", lendingModule(new RecordingOutbox())));

        assertNotSealed(() -> bus.moduleNames());
    }

    // Doc: docs/runtime.md#rules-the-tests-pin-down: nothing dispatches before seal; ports throws until then.
    @Test
    @DisplayName("ports throws before seal")
    void portsThrowsBeforeSeal() {
        Bus bus = Bus.create(Map.of("lending", lendingModule(new RecordingOutbox())));

        assertNotSealed(() -> bus.ports("lending"));
    }

    // Doc: docs/runtime.md#rules-the-tests-pin-down: a seal() that throws leaves the bus unsealed, so a later subscribe and a second seal() can still succeed.
    @Test
    @DisplayName("a seal() that throws leaves the bus unsealed")
    void aSealThatThrowsLeavesTheBusUnsealed() {
        Bus bus = Bus.create(Map.of("lending", lendingModule(new RecordingOutbox())));

        Assertions.assertThrows(WiringError.class, () -> bus.seal());
        Assertions.assertFalse(bus.isSealed());

        bus.subscribe(new HandlerRegistration("hold-handler", "lending", "book", "BookPlacedOnHold"), event -> { });
        bus.seal();
        Assertions.assertTrue(bus.isSealed());
    }

    // Doc: docs/runtime.md#rules-the-tests-pin-down: seal also refuses the same (module, component, type) registered twice ("duplicate registration: <Event> -> <component> (<module>)").
    @Test
    @DisplayName("seal rejects the same registration twice")
    void sealRejectsTheSameRegistrationTwice() {
        Manifest manifest = new Manifest(Map.of(), Map.of("book", List.of("BookPlacedOnHold")));
        Bus bus = Bus.create(Map.of("lending", module(manifest, new RecordingOutbox())));
        bus.subscribe(new HandlerRegistration("first", "lending", "book", "BookPlacedOnHold"), event -> { });
        bus.subscribe(new HandlerRegistration("second", "lending", "book", "BookPlacedOnHold"), event -> { });

        WiringError error = Assertions.assertThrows(WiringError.class, () -> bus.seal());

        Assertions.assertEquals(
            List.of("duplicate registration: BookPlacedOnHold -> book (lending)"), error.problems());
    }

    // Doc: docs/runtime.md#rules-the-tests-pin-down: seal also refuses a handler for a module not in the modules.
    @Test
    @DisplayName("seal rejects a handler for an unknown module")
    void sealRejectsAHandlerForAnUnknownModule() {
        Manifest empty = new Manifest(Map.of(), Map.of());
        Bus bus = Bus.create(Map.of("lending", module(empty, new RecordingOutbox())));
        bus.subscribe(new HandlerRegistration("ghost", "ghost", "book", "BookPlacedOnHold"), event -> { });

        WiringError error = Assertions.assertThrows(WiringError.class, () -> bus.seal());

        Assertions.assertEquals(1, error.problems().size());
        Assertions.assertTrue(someProblemMentions(error.problems(), "ghost"));
    }

    // Doc: docs/runtime.md#rules-the-tests-pin-down: seal also refuses a module whose ports are incomplete ("missing port: <port> (<module>)"), every missing port listed.
    @Test
    @DisplayName("seal reports every missing port")
    void sealReportsEveryMissingPort() {
        Bus bus = Bus.create(Map.of("lending", new MissingPorts()));

        WiringError error = Assertions.assertThrows(WiringError.class, () -> bus.seal());

        List<String> problems = error.problems();
        Assertions.assertEquals(4, problems.size());
        Assertions.assertTrue(problems.contains("missing port: manifest (lending)"));
        Assertions.assertTrue(problems.contains("missing port: outbox (lending)"));
        Assertions.assertTrue(problems.contains("missing port: receipts (lending)"));
        Assertions.assertTrue(problems.contains("missing port: transaction (lending)"));
    }

    // Doc: docs/runtime.md#rules-the-tests-pin-down: the bus copies the module map it is given, so a module added to the caller's map afterwards is not part of the bus.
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
    }

    // True when one problem text contains every given part.
    private static boolean someProblemMentions(List<String> problems, String... parts) {
        for (String problem : problems) {
            boolean all = true;
            for (String part : parts) {
                if (!problem.contains(part)) {
                    all = false;
                }
            }
            if (all) {
                return true;
            }
        }
        return false;
    }

    // The lending module of the tests: patron publishes BookPlacedOnHold, book handles it.
    private static ModulePortSet lendingModule(RecordingOutbox outbox) {
        Manifest manifest = new Manifest(
            Map.of("patron", List.of("BookPlacedOnHold")), Map.of("book", List.of("BookPlacedOnHold")));
        return module(manifest, outbox);
    }

    private static ModulePortSet module(Manifest manifest, RecordingOutbox outbox) {
        return new ModulePortSet(manifest, outbox, new SilentReceipts(), new DirectTransaction());
    }

    private static void assertNotSealed(Executable action) {
        Assertions.assertThrows(RuntimeException.class, action);
    }

    // A module whose four ports are all absent (null).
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
