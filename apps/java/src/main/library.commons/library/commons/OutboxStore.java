package library.commons;

import java.util.List;

// Faces.md commons and RecordingOutbox: the outbox port.
public interface OutboxStore {

    OutboxRow append(OutboxEntry entry);

    List<OutboxRow> due(long now);

    void markSent(String eventId);

    void failed(String eventId, String handlerId, Exception error, int attempt, long nextAttemptAt);

    void deadLetter(String eventId, String handlerId, Exception error, int attempt);
}
