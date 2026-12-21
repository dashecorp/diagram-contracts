package library.tests.main;

import java.util.List;
import library.commons.OutboxEntry;
import library.commons.OutboxRow;
import library.commons.OutboxStore;

// Lead-owned test double: an outbox whose due rows are fixed, whatever the time asked (Node fakeOutbox, C#
// FixedOutbox). Drain only reads due(); the other calls must not matter.
final class FixedDueOutbox implements OutboxStore {

    private final List<OutboxRow> rows;

    FixedDueOutbox(List<OutboxRow> rows) {
        this.rows = rows;
    }

    @Override
    public OutboxRow append(OutboxEntry entry) {
        throw new IllegalStateException("append is not used");
    }

    @Override
    public List<OutboxRow> due(long now) {
        return rows;
    }

    @Override
    public void markSent(String eventId) {
    }

    @Override
    public void failed(String eventId, String handlerId, Exception error, int attempt, long nextAttemptAt) {
    }

    @Override
    public void deadLetter(String eventId, String handlerId, Exception error, int attempt) {
    }
}
