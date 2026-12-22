package library.commons;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

// runtime.md, SQLite adapters, rules 1 to 9 and 13; faces.md commons, RecordingOutbox: the SQLite
// outbox shares its database's one connection.
final class SqliteOutboxStore implements OutboxStore {

    private static final int SQLITE_CONSTRAINT = 19;

    private final Connection connection;
    private final String table;

    SqliteOutboxStore(Connection connection, String table) {
        this.connection = connection;
        this.table = table;
    }

    @Override
    public OutboxRow append(OutboxEntry entry) {
        if (entry == null) {
            throw new IllegalArgumentException("outbox entry is required");
        }
        DomainEvent event = entry.event();
        PublisherIdentity publisher = entry.publisher();
        if (event == null) {
            throw new IllegalArgumentException("outbox event is required");
        }
        if (publisher == null) {
            throw new IllegalArgumentException("outbox publisher is required");
        }
        Events.validatePayload(event.payload());
        String envelope = OutboxCodec.encodeEvent(event);
        Map<String, Integer> attempts = new LinkedHashMap<>();
        String sql = "INSERT INTO " + table + " ("
                + "event_id, aggregate_id, envelope, publisher_module, publisher_component, "
                + "sent, dead_lettered, next_attempt_at, attempts"
                + ") VALUES (?, ?, ?, ?, ?, 0, 0, 0, ?)";
        try (PreparedStatement insert = connection.prepareStatement(sql)) {
            insert.setString(1, event.eventId());
            insert.setString(2, event.aggregateId());
            insert.setString(3, envelope);
            insert.setString(4, publisher.module());
            insert.setString(5, publisher.component());
            insert.setString(6, OutboxCodec.encodeAttempts(attempts));
            insert.executeUpdate();
            long seq = lastSequence();
            return new OutboxRow(seq, event, publisher, attempts);
        } catch (SQLException failure) {
            if ((failure.getErrorCode() & 0xFF) == SQLITE_CONSTRAINT) {
                throw new IllegalStateException(
                        "outbox already holds event " + event.eventId(), failure);
            }
            throw new IllegalStateException(
                    "cannot append outbox event " + event.eventId(), failure);
        }
    }

    private long lastSequence() throws SQLException {
        try (PreparedStatement select = connection.prepareStatement("SELECT last_insert_rowid()");
                ResultSet rows = select.executeQuery()) {
            if (!rows.next()) {
                throw new IllegalStateException("outbox did not return a sequence");
            }
            long seq = rows.getLong(1);
            if (rows.wasNull()) {
                throw new IllegalStateException("outbox did not return a sequence");
            }
            return seq;
        }
    }

    // runtime.md, Ordering is per publishing aggregate: rows come back in sequence order; any row
    // whose aggregate has a dead letter is held, and a row waiting for its next attempt holds every
    // later row of the same aggregate.
    @Override
    public List<OutboxRow> due(long now) {
        List<StoredRow> rows = readAll();
        Set<String> deadAggregates = new HashSet<>();
        for (StoredRow row : rows) {
            if (row.deadLettered) {
                deadAggregates.add(row.aggregateId);
            }
        }
        Set<String> blockedAggregates = new HashSet<>();
        List<OutboxRow> due = new ArrayList<>();
        for (StoredRow row : rows) {
            if (row.sent || row.deadLettered) {
                continue;
            }
            String aggregateId = row.aggregateId;
            if (deadAggregates.contains(aggregateId)
                    || blockedAggregates.contains(aggregateId)) {
                continue;
            }
            if (row.nextAttemptAt > now) {
                blockedAggregates.add(aggregateId);
                continue;
            }
            due.add(new OutboxRow(row.seq, row.event, row.publisher, row.attempts));
        }
        return due;
    }

    private List<StoredRow> readAll() {
        String sql = "SELECT seq, envelope, publisher_module, publisher_component, "
                + "sent, dead_lettered, next_attempt_at, attempts FROM " + table + " ORDER BY seq";
        try (PreparedStatement select = connection.prepareStatement(sql);
                ResultSet rows = select.executeQuery()) {
            List<StoredRow> result = new ArrayList<>();
            while (rows.next()) {
                DomainEvent event = OutboxCodec.decodeEvent(rows.getString("envelope"));
                PublisherIdentity publisher = new PublisherIdentity(
                        rows.getString("publisher_module"),
                        rows.getString("publisher_component"));
                Map<String, Integer> attempts =
                        OutboxCodec.decodeAttempts(rows.getString("attempts"));
                result.add(new StoredRow(
                        rows.getLong("seq"),
                        event,
                        event.aggregateId(),
                        publisher,
                        attempts,
                        rows.getInt("sent") != 0,
                        rows.getInt("dead_lettered") != 0,
                        rows.getLong("next_attempt_at")));
            }
            return result;
        } catch (SQLException failure) {
            throw new IllegalStateException("cannot read outbox", failure);
        }
    }

    @Override
    public void markSent(String eventId) {
        String sql = "UPDATE " + table + " SET sent = 1 WHERE event_id = ?";
        try (PreparedStatement update = connection.prepareStatement(sql)) {
            update.setString(1, eventId);
            if (update.executeUpdate() == 0) {
                throw unknown(eventId);
            }
        } catch (SQLException failure) {
            throw new IllegalStateException("cannot mark outbox event sent: " + eventId, failure);
        }
    }

    @Override
    public void failed(
            String eventId,
            String handlerId,
            Exception error,
            int attempt,
            long nextAttemptAt) {
        RowAttempts current = readAttempts(eventId);
        Map<String, Integer> attempts = new LinkedHashMap<>(current.attempts);
        attempts.put(handlerId, attempt);
        long next = Math.max(current.nextAttemptAt, nextAttemptAt);
        String sql = "UPDATE " + table
                + " SET attempts = ?, next_attempt_at = ? WHERE event_id = ?";
        try (PreparedStatement update = connection.prepareStatement(sql)) {
            update.setString(1, OutboxCodec.encodeAttempts(attempts));
            update.setLong(2, next);
            update.setString(3, eventId);
            if (update.executeUpdate() == 0) {
                throw unknown(eventId);
            }
        } catch (SQLException failure) {
            throw new IllegalStateException("cannot record outbox failure: " + eventId, failure);
        }
    }

    @Override
    public void deadLetter(String eventId, String handlerId, Exception error, int attempt) {
        RowAttempts current = readAttempts(eventId);
        Map<String, Integer> attempts = new LinkedHashMap<>(current.attempts);
        attempts.put(handlerId, attempt);
        String sql = "UPDATE " + table
                + " SET attempts = ?, dead_lettered = 1 WHERE event_id = ?";
        try (PreparedStatement update = connection.prepareStatement(sql)) {
            update.setString(1, OutboxCodec.encodeAttempts(attempts));
            update.setString(2, eventId);
            if (update.executeUpdate() == 0) {
                throw unknown(eventId);
            }
        } catch (SQLException failure) {
            throw new IllegalStateException("cannot dead-letter outbox event: " + eventId, failure);
        }
    }

    private RowAttempts readAttempts(String eventId) {
        String sql = "SELECT attempts, next_attempt_at FROM " + table
                + " WHERE event_id = ?";
        try (PreparedStatement select = connection.prepareStatement(sql)) {
            select.setString(1, eventId);
            try (ResultSet rows = select.executeQuery()) {
                if (!rows.next()) {
                    throw unknown(eventId);
                }
                Map<String, Integer> attempts =
                        OutboxCodec.decodeAttempts(rows.getString("attempts"));
                long nextAttemptAt = rows.getLong("next_attempt_at");
                return new RowAttempts(attempts, nextAttemptAt);
            }
        } catch (SQLException failure) {
            throw new IllegalStateException("cannot read outbox attempts: " + eventId, failure);
        }
    }

    private static IllegalStateException unknown(String eventId) {
        return new IllegalStateException("unknown outbox event: " + eventId);
    }

    private static final class RowAttempts {
        private final Map<String, Integer> attempts;
        private final long nextAttemptAt;

        private RowAttempts(Map<String, Integer> attempts, long nextAttemptAt) {
            this.attempts = attempts;
            this.nextAttemptAt = nextAttemptAt;
        }
    }

    private static final class StoredRow {
        private final long seq;
        private final DomainEvent event;
        private final String aggregateId;
        private final PublisherIdentity publisher;
        private final Map<String, Integer> attempts;
        private final boolean sent;
        private final boolean deadLettered;
        private final long nextAttemptAt;

        private StoredRow(
                long seq,
                DomainEvent event,
                String aggregateId,
                PublisherIdentity publisher,
                Map<String, Integer> attempts,
                boolean sent,
                boolean deadLettered,
                long nextAttemptAt) {
            this.seq = seq;
            this.event = event;
            this.aggregateId = aggregateId;
            this.publisher = publisher;
            this.attempts = attempts;
            this.sent = sent;
            this.deadLettered = deadLettered;
            this.nextAttemptAt = nextAttemptAt;
        }
    }
}
