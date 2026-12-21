package library.tests.dispatcher;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import library.commons.DomainEvent;
import library.commons.OutboxEntry;
import library.commons.OutboxRow;
import library.commons.OutboxStore;
import library.commons.PublisherIdentity;

// Lead-owned test double: an in-memory outbox with the full port behaviour the dispatcher relies on.
// append: rows keep append order with increasing seq; a repeated eventId throws.
// due(now): skips sent rows and dead-lettered rows; skips every row of an aggregate held by a dead letter (held per
// publishing module and aggregate); a row still in backoff is skipped and blocks the later rows of its aggregate; a row
// is due again at exactly its nextAttemptAt (the latest of its handlers' times); due rows show the attempts per handler.
// markSent, failed and deadLetter throw for an unknown eventId. The query methods are for the tests only.
final class MemoryOutbox implements OutboxStore, MemoryState {

    private List<StoredRow> rows = new ArrayList<>();
    private long nextSeq = 1;
    private Set<String> held = new HashSet<>();

    @Override
    public OutboxRow append(OutboxEntry entry) {
        for (StoredRow candidate : rows) {
            if (candidate.event.eventId().equals(entry.event().eventId())) {
                throw new IllegalStateException("duplicate event: " + entry.event().eventId());
            }
        }
        StoredRow row = new StoredRow(nextSeq, copyOf(entry.event()), entry.publisher());
        nextSeq++;
        rows.add(row);
        return row.view();
    }

    @Override
    public List<OutboxRow> due(long now) {
        Set<String> blocked = new HashSet<>();
        List<OutboxRow> due = new ArrayList<>();
        for (StoredRow row : rows) {
            if (row.sent || !row.dead.isEmpty()) {
                continue;
            }
            String key = holdKey(row.publisher.module(), row.event.aggregateId());
            if (held.contains(key) || blocked.contains(key)) {
                continue;
            }
            if (nextDue(row) > now) {
                blocked.add(key);
                continue;
            }
            due.add(row.view());
        }
        return due;
    }

    @Override
    public void markSent(String eventId) {
        find(eventId).sent = true;
    }

    @Override
    public void failed(String eventId, String handlerId, Exception error, int attempt, long nextAttemptAt) {
        StoredRow row = find(eventId);
        row.attempts.put(handlerId, attempt);
        row.nextAt.put(handlerId, nextAttemptAt);
    }

    @Override
    public void deadLetter(String eventId, String handlerId, Exception error, int attempt) {
        StoredRow row = find(eventId);
        row.attempts.put(handlerId, attempt);
        row.dead.add(handlerId);
        held.add(holdKey(row.publisher.module(), row.event.aggregateId()));
    }

    // Every row, in append order, whatever its state.
    List<OutboxRow> stored() {
        List<OutboxRow> all = new ArrayList<>();
        for (StoredRow row : rows) {
            all.add(row.view());
        }
        return all;
    }

    boolean isSent(String eventId) {
        return find(eventId).sent;
    }

    // Attempts recorded for the handler on the row; 0 when none.
    int attempts(String eventId, String handlerId) {
        return find(eventId).attempts.getOrDefault(handlerId, 0);
    }

    // The time the handler may next run on the row; -1 when none is recorded.
    long nextAttempt(String eventId, String handlerId) {
        return find(eventId).nextAt.getOrDefault(handlerId, -1L);
    }

    boolean isDeadLettered(String eventId, String handlerId) {
        return find(eventId).dead.contains(handlerId);
    }

    boolean isAggregateHeld(String module, String aggregateId) {
        return held.contains(holdKey(module, aggregateId));
    }

    @Override
    public Object snapshot() {
        return new Snapshot(copyRows(rows), nextSeq, new HashSet<>(held));
    }

    @Override
    public void restore(Object state) {
        Snapshot snapshot = (Snapshot) state;
        rows = copyRows(snapshot.rows());
        nextSeq = snapshot.nextSeq();
        held = new HashSet<>(snapshot.held());
    }

    private StoredRow find(String eventId) {
        for (StoredRow row : rows) {
            if (row.event.eventId().equals(eventId)) {
                return row;
            }
        }
        throw new IllegalStateException("unknown event: " + eventId);
    }

    private static long nextDue(StoredRow row) {
        long next = 0;
        for (Map.Entry<String, Long> entry : row.nextAt.entrySet()) {
            if (!row.dead.contains(entry.getKey()) && entry.getValue() > next) {
                next = entry.getValue();
            }
        }
        return next;
    }

    private static List<StoredRow> copyRows(List<StoredRow> source) {
        List<StoredRow> copy = new ArrayList<>();
        for (StoredRow row : source) {
            copy.add(row.copy());
        }
        return copy;
    }

    private static DomainEvent copyOf(DomainEvent event) {
        return new DomainEvent(
            event.eventId(),
            event.type(),
            event.schemaVersion(),
            event.occurredAt(),
            event.aggregateId(),
            event.causationId(),
            event.correlationId(),
            new HashMap<>(event.payload()));
    }

    private static String holdKey(String module, String aggregateId) {
        return module + "|" + aggregateId;
    }

    private record Snapshot(List<StoredRow> rows, long nextSeq, Set<String> held) {
    }

    private static final class StoredRow {

        private final long seq;
        private final DomainEvent event;
        private final PublisherIdentity publisher;
        private boolean sent;
        private final Map<String, Integer> attempts = new HashMap<>();
        private final Map<String, Long> nextAt = new HashMap<>();
        private final Set<String> dead = new HashSet<>();

        private StoredRow(long seq, DomainEvent event, PublisherIdentity publisher) {
            this.seq = seq;
            this.event = event;
            this.publisher = publisher;
        }

        private OutboxRow view() {
            return new OutboxRow(seq, copyOf(event), publisher, new HashMap<>(attempts));
        }

        private StoredRow copy() {
            StoredRow copy = new StoredRow(seq, copyOf(event), publisher);
            copy.sent = sent;
            copy.attempts.putAll(attempts);
            copy.nextAt.putAll(nextAt);
            copy.dead.addAll(dead);
            return copy;
        }
    }
}
