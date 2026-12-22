package library.tests.catalogue;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import library.commons.OutboxEntry;
import library.commons.OutboxRow;
import library.commons.OutboxStore;

// Lead-owned test double: an outbox that only records what the catalogue's publisher appended. A port method the
// catalogue tests do not need throws, so a test that reaches one fails loudly.
final class CatalogueRecordingOutbox implements OutboxStore {

    private final List<OutboxEntry> appended = new ArrayList<>();

    // Every entry the publisher passed to append, in call order.
    List<OutboxEntry> appended() {
        return List.copyOf(appended);
    }

    @Override
    public OutboxRow append(OutboxEntry entry) {
        appended.add(entry);
        return new OutboxRow(appended.size(), entry.event(), entry.publisher(), Map.of());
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
