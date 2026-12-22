package library.commons;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;

// docs/runtime.md, Event delivery: a receipt store shares its module database's one connection, so
// a receipt recorded inside a transaction rolls back with it.
// adr 0009, SQL, files, events: the owning module's factory supplies every statement.
final class SqliteReceiptStore implements ReceiptStore {

    private static final int SQLITE_CONSTRAINT = 19;

    private final Connection connection;
    private final ReceiptStatements statements;

    SqliteReceiptStore(Connection connection, ReceiptStatements statements) {
        this.connection = connection;
        this.statements = statements;
    }

    // docs/runtime.md, Event delivery: a repeat with an existing receipt is skipped, so has answers
    // for that exact event and handler pair only.
    @Override
    public boolean has(String eventId, String handlerId) {
        try (PreparedStatement select =
                        connection.prepareStatement(statements.findReceipt())) {
            select.setString(1, eventId);
            select.setString(2, handlerId);
            try (ResultSet rows = select.executeQuery()) {
                return rows.next();
            }
        } catch (SQLException failure) {
            throw new IllegalStateException(
                    "cannot find receipt for event " + eventId + " and handler " + handlerId,
                    failure);
        }
    }

    // docs/runtime.md, The stores held to one contract: a second record of the same pair throws
    // DuplicateReceiptError and keeps the receipt; faces.md, commons: the error names the event and
    // the handler. Any other database failure keeps its SQLException as the cause.
    @Override
    public void record(String eventId, String handlerId) {
        try (PreparedStatement insert =
                        connection.prepareStatement(statements.addReceipt())) {
            insert.setString(1, eventId);
            insert.setString(2, handlerId);
            insert.executeUpdate();
        } catch (SQLException failure) {
            // docs/runtime.md, The stores, held to one contract: only the primary-key error of the same
            // pair maps to DuplicateReceiptError; a constraint broken for another reason keeps its
            // SQLException as the cause of an IllegalStateException.
            if ((failure.getErrorCode() & 0xFF) == SQLITE_CONSTRAINT
                    && has(eventId, handlerId)) {
                throw new DuplicateReceiptError(eventId, handlerId);
            }
            throw new IllegalStateException(
                    "cannot record receipt for event " + eventId + " and handler " + handlerId,
                    failure);
        }
    }
}
