package library.tests.catalogue;

import java.util.List;
import library.commons.OutboxEntry;
import library.commons.OutboxRow;
import library.commons.OutboxStore;

// Lead-owned test double: an outbox whose append always throws, to show that the catalogue's transaction rolls back
// the instance it had stored. Every other port method throws too.
final class FailingAppendOutbox implements OutboxStore {

    static final String MESSAGE = "outbox append failed";

    @Override
    public OutboxRow append(OutboxEntry entry) {
        throw new IllegalStateException(MESSAGE);
    }

    @Override
    public List<OutboxRow> due(long now) {
        throw new UnsupportedOperationException("due");
    }

    @Override
    public void markSent(String eventId) {
        throw new UnsupportedOperationException("markSent");
    }

    @Override
    public void failed(String eventId, String handlerId, Exception error, int attempt, long nextAttemptAt) {
        throw new UnsupportedOperationException("failed");
    }

    @Override
    public void deadLetter(String eventId, String handlerId, Exception error, int attempt) {
        throw new UnsupportedOperationException("deadLetter");
    }
}
