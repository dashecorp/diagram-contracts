package library.tests.commons;

import java.util.HashMap;
import java.util.Map;
import library.commons.DomainEvent;
import library.commons.Events;

// Lead-owned test helper: sample events for the event and bus tests. The payload map is a HashMap because Map.of
// refuses a null value and a payload may hold one.
final class EventSamples {

    private EventSamples() {
    }

    static Map<String, Object> payloadOf(String field, Object value) {
        Map<String, Object> payload = new HashMap<>();
        payload.put(field, value);
        return payload;
    }

    // Built with the record's own constructor, which does not check the payload: the cases that need a value
    // Events.newEvent refuses build the event this way.
    static DomainEvent handBuilt(String type, String eventId, Map<String, Object> payload) {
        return new DomainEvent(eventId, type, 1, 1000L, "book-1", null, "correlation-1", payload);
    }

    static DomainEvent handBuilt(Map<String, Object> payload) {
        return handBuilt("BookPlacedOnHold", "event-1", payload);
    }

    static DomainEvent newEventWith(Map<String, Object> payload) {
        return Events.newEvent("BookPlacedOnHold", "book-1", payload, "event-1", 1000L, "correlation-1", null);
    }
}
