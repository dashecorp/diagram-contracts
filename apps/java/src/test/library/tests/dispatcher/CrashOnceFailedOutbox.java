package library.tests.dispatcher;

import java.util.List;
import library.commons.OutboxEntry;
import library.commons.OutboxRow;
import library.commons.OutboxStore;

// Lead-owned test double (S26): wraps a MemoryOutbox and throws on the first failed(), as a process that died while
// recording a handler failure. Every other call, and later failed() calls, go through.
final class CrashOnceFailedOutbox implements OutboxStore {

    private final MemoryOutbox inner;
    private boolean crashed;

    CrashOnceFailedOutbox(MemoryOutbox inner) {
        this.inner = inner;
    }

    @Override
    public OutboxRow append(OutboxEntry entry) {
        return inner.append(entry);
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
        if (!crashed) {
            crashed = true;
            throw new IllegalStateException("crash in failed");
        }
        inner.failed(eventId, handlerId, error, attempt, nextAttemptAt);
    }

    @Override
    public void deadLetter(String eventId, String handlerId, Exception error, int attempt) {
        inner.deadLetter(eventId, handlerId, error, attempt);
    }
}
