package library.tests.stores;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import library.catalogue.CatalogueDatabase;
import library.commons.Bus;
import library.commons.DomainEvent;
import library.commons.Manifest;
import library.commons.OutboxRow;
import library.commons.Publisher;
import library.commons.ReceiptStore;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

// The ports the catalogue's database hands the bus (docs/architecture/faces.md#commons: a manifest, an outbox store,
// a receipt store and a transaction), with the real SQLite stores behind them (D106 and D124). Every test cites the
// rule it enforces.
final class StorePortsTest {

    // Doc: docs/architecture/events.md: the catalogue's one component publishes BookInstanceAddedToCatalogue;
    // docs/architecture/faces.md#catalogue: it handles nothing; #java-names: Manifest(publishes, handles), maps from a
    // component to its event types.
    @Test
    @DisplayName("the catalogue's ports carry its manifest: one published event and nothing handled")
    void theCataloguesPortsCarryItsManifestOnePublishedEventAndNothingHandled() {
        try (CatalogueDatabase database = CatalogueDatabase.openInMemory()) {
            Manifest manifest = database.ports().manifest();

            Assertions.assertEquals(Map.of("catalogue", List.of("BookInstanceAddedToCatalogue")), manifest.publishes());
            List<String> handled = new ArrayList<>();
            for (List<String> types : manifest.handles().values()) {
                handled.addAll(types);
            }
            Assertions.assertEquals(List.of(), handled);
        }
    }

    // Doc: docs/runtime.md#sqlite-adapters: the receipt store of a module that handles no events refuses has and
    // record: both throw.
    @Test
    @DisplayName("the catalogue's receipt store refuses has and record")
    void theCataloguesReceiptStoreRefusesHasAndRecord() {
        try (CatalogueDatabase database = CatalogueDatabase.openInMemory()) {
            ReceiptStore receipts = database.ports().receipts();

            Assertions.assertThrows(RuntimeException.class, () -> receipts.has("event-1", "handler-1"));
            Assertions.assertThrows(RuntimeException.class, () -> receipts.record("event-1", "handler-1"));
        }
    }

    // Doc: docs/runtime.md#rules-the-tests-pin-down (publisher identity): publishing appends the event and its
    // publisher to that module's outbox, inside the caller's transaction.
    @Test
    @DisplayName("an event published through the bus is in the catalogue's outbox with its publisher")
    void anEventPublishedThroughTheBusIsInTheCataloguesOutboxWithItsPublisher() {
        try (CatalogueDatabase database = CatalogueDatabase.openInMemory()) {
            Bus bus = Bus.create(Map.of("catalogue", database.ports()));
            bus.seal();
            Publisher publisher = bus.publisherFor("catalogue", "catalogue");
            DomainEvent event = StoreSamples.event("event-1", "book-1");

            database.ports().transaction().run(() -> publisher.publish(event));

            List<OutboxRow> rows = database.ports().outbox().due(0L);
            Assertions.assertEquals(1, rows.size());
            Assertions.assertEquals(event, rows.get(0).event());
            Assertions.assertEquals(StoreSamples.CATALOGUE, rows.get(0).publisher());
        }
    }

    // Doc: docs/runtime.md#event-delivery: a change and the events it causes are written in one transaction, so an
    // event published by work that fails is not in the outbox.
    @Test
    @DisplayName("an event published in a transaction that fails is not in the catalogue's outbox")
    void anEventPublishedInATransactionThatFailsIsNotInTheCataloguesOutbox() {
        try (CatalogueDatabase database = CatalogueDatabase.openInMemory()) {
            Bus bus = Bus.create(Map.of("catalogue", database.ports()));
            bus.seal();
            Publisher publisher = bus.publisherFor("catalogue", "catalogue");
            IllegalStateException abort = new IllegalStateException("abort");

            IllegalStateException thrown = Assertions.assertThrows(
                IllegalStateException.class,
                () -> database.ports().transaction().run(() -> {
                    publisher.publish(StoreSamples.event("event-1", "book-1"));
                    throw abort;
                }));

            Assertions.assertSame(abort, thrown);
            Assertions.assertEquals(List.of(), StoreSamples.ids(database.ports().outbox().due(0L)));
        }
    }
}
