package library.tests.stores;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import library.commons.DomainEvent;
import library.commons.Events;
import library.commons.OutboxEntry;
import library.commons.OutboxRow;
import library.commons.PublisherIdentity;

// Lead-owned test helper: sample outbox entries for the store tests. Every entry is published by the catalogue's one
// component, as the bus would append it (docs/architecture/events.md).
final class StoreSamples {

    static final PublisherIdentity CATALOGUE = new PublisherIdentity("catalogue", "catalogue");

    private StoreSamples() {
    }

    // An event that is its own aggregate, so no two sample events share an aggregate unless a test says so.
    static OutboxEntry entry(String eventId) {
        return entry(eventId, eventId);
    }

    static OutboxEntry entry(String eventId, String aggregateId) {
        return new OutboxEntry(event(eventId, aggregateId), CATALOGUE);
    }

    static DomainEvent event(String eventId, String aggregateId) {
        return Events.newEvent("BookInstanceAddedToCatalogue", aggregateId, Map.of(), eventId, 0L, "correlation-1", null);
    }

    // The event ids of the rows, in the order the store gave them.
    static List<String> ids(List<OutboxRow> rows) {
        List<String> ids = new ArrayList<>();
        for (OutboxRow row : rows) {
            ids.add(row.event().eventId());
        }
        return ids;
    }
}
