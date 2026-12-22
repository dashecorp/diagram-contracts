package library.catalogue;

import java.util.List;
import java.util.Map;
import library.commons.Manifest;
import library.commons.ModulePortSet;
import library.commons.OutboxStatements;
import library.commons.OwnerSql;
import library.commons.SqliteDatabase;

// data.md, Schemas today: the catalogue owns these three tables and gives its statements to the
// commons runtime.
public final class CatalogueDatabase implements AutoCloseable {

    private static final String BOOK_TABLE = "catalogue_book";
    private static final String BOOK_INSTANCE_TABLE = "catalogue_book_instance";
    private static final String OUTBOX_TABLE = "catalogue_outbox";

    private static final String COMPONENT = "catalogue";
    private static final String BOOK_INSTANCE_ADDED = "BookInstanceAddedToCatalogue";

    private static final List<String> OWNED_TABLES = List.of(
            BOOK_TABLE, BOOK_INSTANCE_TABLE, OUTBOX_TABLE);

    // adr 0009, SQL, files, events: each statement is one literal naming its own table.
    private static final String CREATE_BOOK = """
            CREATE TABLE IF NOT EXISTS catalogue_book (
                id TEXT PRIMARY KEY,
                isbn TEXT NOT NULL UNIQUE,
                title TEXT NOT NULL,
                author TEXT NOT NULL
            )
            """;

    private static final String CREATE_BOOK_INSTANCE = """
            CREATE TABLE IF NOT EXISTS catalogue_book_instance (
                id TEXT PRIMARY KEY,
                isbn TEXT NOT NULL,
                book_type TEXT NOT NULL,
                library_branch_id TEXT NOT NULL
            )
            """;

    private static final String CREATE_OUTBOX = """
            CREATE TABLE IF NOT EXISTS catalogue_outbox (
                seq INTEGER PRIMARY KEY AUTOINCREMENT,
                event_id TEXT NOT NULL UNIQUE,
                aggregate_id TEXT NOT NULL,
                envelope TEXT NOT NULL,
                publisher_module TEXT NOT NULL,
                publisher_component TEXT NOT NULL,
                sent INTEGER NOT NULL DEFAULT 0,
                dead_lettered INTEGER NOT NULL DEFAULT 0,
                next_attempt_at INTEGER NOT NULL DEFAULT 0,
                attempts TEXT NOT NULL
            )
            """;

    private static final List<String> CREATE_STATEMENTS = List.of(
            CREATE_BOOK, CREATE_BOOK_INSTANCE, CREATE_OUTBOX);

    private static final String OUTBOX_APPEND_ROW = """
            INSERT INTO catalogue_outbox (
                event_id, aggregate_id, envelope, publisher_module, publisher_component,
                sent, dead_lettered, next_attempt_at, attempts
            ) VALUES (?, ?, ?, ?, ?, 0, 0, 0, ?)
            """;

    private static final String OUTBOX_UNSENT_ROWS = """
            SELECT seq, envelope, publisher_module, publisher_component,
                   sent, dead_lettered, next_attempt_at, attempts
            FROM catalogue_outbox
            WHERE sent = 0
            ORDER BY seq
            """;

    private static final String OUTBOX_ROW_BY_EVENT_ID = """
            SELECT seq, envelope, publisher_module, publisher_component,
                   sent, dead_lettered, next_attempt_at, attempts
            FROM catalogue_outbox
            WHERE event_id = ?
            """;

    private static final String OUTBOX_MARK_ROW_SENT = """
            UPDATE catalogue_outbox SET sent = 1 WHERE event_id = ?
            """;

    private static final String OUTBOX_STORE_ROW_DELIVERY_STATE = """
            UPDATE catalogue_outbox
            SET attempts = ?, next_attempt_at = ?, dead_lettered = ?
            WHERE event_id = ?
            """;

    private static final OutboxStatements OUTBOX_STATEMENTS = new OutboxStatements(
            OUTBOX_APPEND_ROW,
            OUTBOX_UNSENT_ROWS,
            OUTBOX_ROW_BY_EVENT_ID,
            OUTBOX_MARK_ROW_SENT,
            OUTBOX_STORE_ROW_DELIVERY_STATE);

    private final SqliteDatabase database;
    private final ModulePortSet ports;

    private CatalogueDatabase(SqliteDatabase database, ModulePortSet ports) {
        this.database = database;
        this.ports = ports;
    }

    public static CatalogueDatabase openInMemory() {
        SqliteDatabase database = SqliteDatabase.openInMemory(CREATE_STATEMENTS, OWNED_TABLES);
        Manifest manifest = new Manifest(
                Map.of(COMPONENT, List.of(BOOK_INSTANCE_ADDED)),
                Map.of());
        ModulePortSet ports = new ModulePortSet(
                manifest,
                database.outbox(OUTBOX_STATEMENTS),
                database.refusingReceipts(),
                database.transaction());
        return new CatalogueDatabase(database, ports);
    }

    public ModulePortSet ports() {
        return ports;
    }

    public OwnerSql sql() {
        return database.sql();
    }

    @Override
    public void close() {
        database.close();
    }
}
