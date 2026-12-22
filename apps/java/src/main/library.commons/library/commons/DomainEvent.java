package library.commons;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;

// Rule 5: the event carries its envelope and the payload it was made with.
public record DomainEvent(
        String eventId,
        String type,
        int schemaVersion,
        long occurredAt,
        String aggregateId,
        String causationId,
        String correlationId,
        Map<String, Object> payload) {

    // events.md, Envelope rules, D123 and faces.md, Java names: every event holds its own unmodifiable copy of
    // the payload, however it was built; a null payload stays null.
    public DomainEvent {
        if (payload != null) {
            payload = Collections.unmodifiableMap(new LinkedHashMap<>(payload));
        }
    }
}
