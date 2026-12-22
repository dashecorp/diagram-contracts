package library.tests.catalogue;

import java.util.List;
import java.util.Map;
import java.util.Set;
import library.catalogue.AddBookInstanceInput;
import library.catalogue.AddBookInstanceRejection;
import library.catalogue.BookInstance;
import library.catalogue.CatalogueDatabase;
import library.commons.Bus;
import library.commons.DomainEvent;
import library.commons.Events;
import library.commons.OutboxEntry;
import library.commons.Publisher;
import library.commons.PublisherError;
import library.commons.PublisherIdentity;
import library.commons.Result;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

// What the catalogue publishes and how: the one event BookInstanceAddedToCatalogue, appended through the bus in the
// same transaction as the stored instance (docs/architecture/events.md and docs/runtime.md#event-delivery; no S-id).
final class CatalogueEventDeliveryTest {

    // Doc: docs/architecture/events.md#events-and-their-payloads (publisher catalogue, aggregate id the new copy's id,
    // the four payload fields) and #envelope-rules (schemaVersion 1, occurredAt the clock, distinct eventId, the
    // catalogue's event has correlationId equal to its own eventId and causationId null).
    @Test
    @DisplayName("Event delivery: adding an instance appends exactly one outbox row with its event")
    void eventDeliveryAddingAnInstanceAppendsExactlyOneOutboxRowWithItsEvent() {
        CatalogueRecordingOutbox outbox = new CatalogueRecordingOutbox();
        try (CatalogueRig rig = CatalogueRig.open(outbox)) {
            rig.addSampleBook();
            Result<BookInstance, AddBookInstanceRejection> result =
                rig.catalogue.addBookInstance(new AddBookInstanceInput("123456789X", "Restricted", "branch-2"));
            Assertions.assertTrue(result.isOk());

            List<OutboxEntry> entries = outbox.appended();
            Assertions.assertEquals(1, entries.size());
            OutboxEntry entry = entries.get(0);
            Assertions.assertEquals(new PublisherIdentity("catalogue", "catalogue"), entry.publisher());

            String bookId = result.value().id().value();
            DomainEvent event = entry.event();
            Assertions.assertEquals("BookInstanceAddedToCatalogue", event.type());
            Assertions.assertEquals(bookId, event.aggregateId());
            Assertions.assertEquals(1, event.schemaVersion());
            Assertions.assertEquals(CatalogueRig.NOW, event.occurredAt());
            Assertions.assertFalse(event.eventId().isBlank());
            Assertions.assertNotEquals(bookId, event.eventId());
            Assertions.assertEquals(event.eventId(), event.correlationId());
            Assertions.assertNull(event.causationId());
            Assertions.assertEquals(Set.of("bookId", "isbn", "bookType", "libraryBranchId"), event.payload().keySet());
            Assertions.assertEquals(bookId, event.payload().get("bookId"));
            Assertions.assertEquals("123456789X", event.payload().get("isbn"));
            Assertions.assertEquals("Restricted", event.payload().get("bookType"));
            Assertions.assertEquals("branch-2", event.payload().get("libraryBranchId"));
        }
    }

    // Doc: docs/runtime.md#event-delivery: a change and its events are written in one transaction, and when the
    // append fails the stored change rolls back with it. The double's own exception ends the command.
    @Test
    @DisplayName("Event delivery: a failed outbox append rolls the stored instance back")
    void eventDeliveryAFailedOutboxAppendRollsTheStoredInstanceBack() {
        try (CatalogueRig rig = CatalogueRig.open(new FailingAppendOutbox())) {
            rig.addSampleBook();

            IllegalStateException thrown = Assertions.assertThrows(
                IllegalStateException.class,
                () -> rig.catalogue.addBookInstance(new AddBookInstanceInput("123456789X", "Circulating", "branch-1")));
            Assertions.assertEquals(FailingAppendOutbox.MESSAGE, thrown.getMessage());

            Assertions.assertTrue(rig.catalogue.instancesOf("123456789X").isEmpty());
        }
    }

    // Doc: docs/runtime.md#rules-the-tests-pin-down (publisher identity) and docs/architecture/faces.md#commons: a
    // publisher can publish only what its manifest lists; the catalogue publishes only
    // BookInstanceAddedToCatalogue (docs/architecture/events.md), so BookReturned is refused with the publisher error.
    @Test
    @DisplayName("Event delivery: the bus refuses an event the manifest does not list")
    void eventDeliveryTheBusRefusesAnEventTheManifestDoesNotList() {
        try (CatalogueDatabase database = CatalogueDatabase.openInMemory()) {
            Bus bus = Bus.create(Map.of("catalogue", database.ports()));
            bus.seal();
            Publisher publish = bus.publisherFor("catalogue", "catalogue");
            DomainEvent refused =
                Events.newEvent("BookReturned", "book-1", Map.of(), "event-1", 0L, "correlation-1", null);

            Assertions.assertThrows(PublisherError.class, () -> publish.publish(refused));
        }
    }
}
