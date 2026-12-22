package library.commons;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.List;
import java.util.Set;

// faces.md, The SQL capability: one connection for one database; every store and the capability
// of a database share that connection. This is the only code that names the URL.
public final class SqliteDatabase implements AutoCloseable {

    private static final String IN_MEMORY_URL = "jdbc:sqlite::memory:";

    private final Connection connection;
    private final List<String> ownedTables;
    private final SqliteTransaction transaction;

    private SqliteDatabase(Connection connection, List<String> ownedTables) {
        this.connection = connection;
        this.ownedTables = List.copyOf(ownedTables);
        this.transaction = new SqliteTransaction(connection);
    }

    // data.md, Schemas today: the module's factory creates its tables if they do not exist.
    public static SqliteDatabase openInMemory(List<String> createStatements, List<String> ownedTables) {
        Connection connection = null;
        try {
            connection = DriverManager.getConnection(IN_MEMORY_URL);
            SqliteDatabase database = new SqliteDatabase(connection, ownedTables);
            database.createTables(createStatements);
            return database;
        } catch (SQLException failure) {
            if (connection != null) {
                try {
                    connection.close();
                } catch (SQLException closeFailure) {
                    failure.addSuppressed(closeFailure);
                }
            }
            throw new IllegalStateException("cannot open in-memory SQLite database", failure);
        }
    }

    private void createTables(List<String> statements) throws SQLException {
        try (Statement statement = connection.createStatement()) {
            for (String sql : statements) {
                statement.execute(sql);
            }
        }
    }

    public OutboxStore outbox(OutboxStatements statements) {
        return new SqliteOutboxStore(connection, statements);
    }

    // docs/runtime.md, Event delivery: the receipt store runs over the module's receipts table on
    // this database's one connection.
    public ReceiptStore receipts(ReceiptStatements statements) {
        return new SqliteReceiptStore(connection, statements);
    }

    public Transaction transaction() {
        return transaction;
    }

    public ReceiptStore refusingReceipts() {
        return new RefusingReceiptStore();
    }

    public OwnerSql sql() {
        return new OwnerSql(connection, Set.copyOf(ownedTables));
    }

    // data.md, How it is enforced: one database hands each owner its own capability over exactly
    // that owner's tables.
    public OwnerSql sqlFor(List<String> tables) {
        return new OwnerSql(connection, Set.copyOf(tables));
    }

    public void close() {
        try {
            connection.close();
        } catch (SQLException failure) {
            throw new IllegalStateException("cannot close SQLite database", failure);
        }
    }
}
