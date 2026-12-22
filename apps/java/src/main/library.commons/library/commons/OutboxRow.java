package library.commons;

import java.util.Map;

// Faces.md commons: an outbox row carries its sequence, entry and per-handler latest attempt.
public record OutboxRow(
        long seq,
        DomainEvent event,
        PublisherIdentity publisher,
        Map<String, Integer> attempts) {
}
