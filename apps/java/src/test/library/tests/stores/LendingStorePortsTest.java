package library.tests.stores;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import library.commons.Bus;
import library.commons.DomainEvent;
import library.commons.HandlerRegistration;
import library.commons.Manifest;
import library.commons.OutboxRow;
import library.commons.Publisher;
import library.commons.PublisherIdentity;
import library.lending.LendingDatabase;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

// The ports lending's database hands the bus (docs/architecture/faces.md#commons: a manifest, an outbox store, a
// receipt store and a transaction), with the real SQLite stores behind them (D106, D126). Every test cites the rule
// it enforces.
final class LendingStorePortsTest {

    // Doc: docs/architecture/events.md#events-and-their-payloads: the patron component publishes PatronCreated,
    // BookPlacedOnHold, MaximumNumberOfHoldsReached, BookHoldFailed and BookHoldCanceled, and the manifest also lists
    // for it the six events no app publishes yet; the book component publishes BookDuplicateHoldFound. The order
    // inside a list is not part of the contract.
    @Test
    @DisplayName("lending's manifest lists what the patron and the book component publish")
    void lendingsManifestListsWhatThePatronAndTheBookComponentPublish() {
        try (LendingDatabase database = LendingDatabase.openInMemory()) {
            Manifest manifest = database.ports().manifest();

            Assertions.assertEquals(Set.of("patron", "book"), manifest.publishes().keySet());
            Assertions.assertEquals(
                Set.of(
                    "PatronCreated",
                    "BookPlacedOnHold",
                    "MaximumNumberOfHoldsReached",
                    "BookHoldFailed",
                    "BookHoldCanceled",
                    "BookCheckedOut",
                    "BookReturned",
                    "BookHoldExpired",
                    "OverdueCheckoutRegistered",
                    "BookHoldCancelingFailed",
                    "BookCheckingOutFailed"),
                asSet(manifest.publishes().get("patron")));
            Assertions.assertEquals(Set.of("BookDuplicateHoldFound"), asSet(manifest.publishes().get("book")));
        }
    }

    // Doc: docs/architecture/events.md#handlers-and-their-ids: the thirteen handlers of that table are the whole set
    // (six for the book component, six for the daily sheet, one for the patron), and the bus refuses to start when
    // the registered handlers differ from the manifest: with a handler for each row, seal passes.
    @Test
    @DisplayName("lending's manifest lists the thirteen handlers of the events page, and a bus with them seals")
    void lendingsManifestListsTheThirteenHandlersOfTheEventsPageAndABusWithThemSeals() {
        try (LendingDatabase database = LendingDatabase.openInMemory()) {
            Manifest manifest = database.ports().manifest();

            Set<String> expected = new HashSet<>();
            for (HandlerRegistration registration : LendingStoreSamples.HANDLERS) {
                expected.add(registration.component() + " handles " + registration.type());
            }
            List<String> listed = new ArrayList<>();
            for (Map.Entry<String, List<String>> handled : manifest.handles().entrySet()) {
                for (String type : handled.getValue()) {
                    listed.add(handled.getKey() + " handles " + type);
                }
            }
            Assertions.assertEquals(13, listed.size());
            Assertions.assertEquals(expected, asSet(listed));

            Bus bus = LendingStoreSamples.sealedBus(database, Map.of());
            Assertions.assertTrue(bus.isSealed());
        }
    }

    // Doc: docs/runtime.md#rules-the-tests-pin-down (publisher identity): publishing appends the event and its
    // publisher to that module's outbox, inside the caller's transaction; here the module is lending and the
    // publisher its patron component.
    @Test
    @DisplayName("an event the patron component publishes is in lending's outbox with its publisher")
    void anEventThePatronComponentPublishesIsInLendingsOutboxWithItsPublisher() {
        try (LendingDatabase database = LendingDatabase.openInMemory()) {
            Bus bus = LendingStoreSamples.sealedBus(database, Map.of());
            Publisher publisher = bus.publisherFor(LendingStoreSamples.LENDING, "patron");
            DomainEvent event = LendingStoreSamples.placedOnHold("event-1");

            database.ports().transaction().run(() -> publisher.publish(event));

            List<OutboxRow> rows = database.ports().outbox().due(0L);
            Assertions.assertEquals(1, rows.size());
            Assertions.assertEquals(event, rows.get(0).event());
            Assertions.assertEquals(
                new PublisherIdentity(LendingStoreSamples.LENDING, "patron"), rows.get(0).publisher());
        }
    }

    private static Set<String> asSet(List<String> values) {
        Set<String> set = new HashSet<>(values);
        Assertions.assertEquals(values.size(), set.size(), "no value is listed twice");
        return set;
    }
}
