package library.tests.lending;

import java.util.List;
import library.commons.OutboxEntry;
import library.commons.OutboxRow;
import library.commons.OutboxStore;

// Lead-owned test double: wraps a module's real outbox, passes every call on to it, and records each entry that was
// appended (after the real append succeeded) in a log the rig shares between its modules. The log keeps an event after
// it is marked sent, which the real outbox's due() no longer lists (C# RecordingOutbox).
final class LendingRecordingOutbox implements OutboxStore {

    private final OutboxStore inner;
    private final List<OutboxEntry> log;

    LendingRecordingOutbox(OutboxStore inner, List<OutboxEntry> log) {
        this.inner = inner;
        this.log = log;
    }

    @Override
    public OutboxRow append(OutboxEntry entry) {
        OutboxRow row = inner.append(entry);
        log.add(entry);
        return row;
    }

    @Override
    public List<OutboxRow> due(long now) {
        return inner.due(now);
    }

    @Override
    public void markSent(String eventId) {
        inner.markSent(eventId);
    }

    @Override
    public void failed(String eventId, String handlerId, Exception error, int attempt, long nextAttemptAt) {
        inner.failed(eventId, handlerId, error, attempt, nextAttemptAt);
    }

    @Override
    public void deadLetter(String eventId, String handlerId, Exception error, int attempt) {
        inner.deadLetter(eventId, handlerId, error, attempt);
    }
}
