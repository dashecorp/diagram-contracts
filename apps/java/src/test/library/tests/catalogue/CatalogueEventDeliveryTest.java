package library.tests.catalogue;

import java.util.List;
import java.util.Map;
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
// same transaction as the stored instance (docs/architecture/events.md; no S-id, as in C# and Node).
final class CatalogueEventDeliveryTest {

    // C# CatalogueTests / Node catalogue.test.ts: one outbox entry from catalogue/catalogue with the four-field
    // payload. The envelope extras follow Node add-book-instance.ts: ids come book id-1, instance id-2, event id-3;
    // occurredAt is the clock; correlationId is the event id; causationId is null; schemaVersion is 1.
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
            Assertions.assertEquals("id-2", bookId);
            DomainEvent event = entry.event();
            Assertions.assertEquals("BookInstanceAddedToCatalogue", event.type());
            Assertions.assertEquals(bookId, event.aggregateId());
            Assertions.assertEquals(1, event.schemaVersion());
            Assertions.assertEquals(CatalogueRig.NOW, event.occurredAt());
            Assertions.assertEquals("id-3", event.eventId());
            Assertions.assertEquals(event.eventId(), event.correlationId());
            Assertions.assertNull(event.causationId());
            Assertions.assertEquals(4, event.payload().size());
            Assertions.assertEquals(bookId, event.payload().get("bookId"));
            Assertions.assertEquals("123456789X", event.payload().get("isbn"));
            Assertions.assertEquals("Restricted", event.payload().get("bookType"));
            Assertions.assertEquals("branch-2", event.payload().get("libraryBranchId"));
        }
    }

    // C# CatalogueTests (FailingAppendOutbox) / Node catalogue.test.ts: when the outbox append throws, the exception
    // reaches the caller and the instance stored in the same transaction is rolled back; the book stays.
    @Test
    @DisplayName("Event delivery: a failed outbox append rolls the stored instance back")
    void eventDeliveryAFailedOutboxAppendRollsTheStoredInstanceBack() {
        try (CatalogueRig rig = CatalogueRig.open(new FailingAppendOutbox())) {
            rig.addSampleBook();

            IllegalStateException error = Assertions.assertThrowsExactly(
                IllegalStateException.class,
                () -> rig.catalogue.addBookInstance(new AddBookInstanceInput("123456789X", "Circulating", "branch-1")));

            Assertions.assertEquals(FailingAppendOutbox.MESSAGE, error.getMessage());
            Assertions.assertTrue(rig.catalogue.instancesOf("123456789X").isEmpty());
            Assertions.assertTrue(rig.catalogue.findBook("123456789X").isPresent());
        }
    }

    // C# CatalogueTests / Node catalogue.test.ts: the bus over the catalogue's own ports refuses an event type its
    // manifest does not list (BookReturned), which pins the catalogue manifest through commons' bus.
    @Test
    @DisplayName("Event delivery: the bus refuses an event the manifest does not list")
    void eventDeliveryTheBusRefusesAnEventTheManifestDoesNotList() {
        try (CatalogueDatabase database = CatalogueDatabase.openInMemory()) {
            Bus bus = Bus.create(Map.of("catalogue", database.ports()));
            bus.seal();
            Publisher publish = bus.publisherFor("catalogue", "catalogue");
            DomainEvent refused =
                Events.newEvent("BookReturned", "book-1", Map.of(), "event-1", 0L, "correlation-1", null);

            Assertions.assertThrowsExactly(PublisherError.class, () -> publish.publish(refused));
        }
    }
}
