package library.commons;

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
}
