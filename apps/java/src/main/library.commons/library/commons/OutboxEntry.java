package library.commons;

// Faces.md commons: the outbox stores an event together with its publisher.
public record OutboxEntry(DomainEvent event, PublisherIdentity publisher) {
}
