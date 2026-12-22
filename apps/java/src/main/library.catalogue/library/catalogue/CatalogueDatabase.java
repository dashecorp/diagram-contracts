package library.catalogue;

import java.util.List;
import java.util.Map;
import library.commons.Manifest;
import library.commons.ModulePortSet;
import library.commons.OwnerSql;
import library.commons.SqliteDatabase;

// Catalogue, on SQLite: the module owns these three tables and hands them to the commons runtime.
public final class CatalogueDatabase implements AutoCloseable {

    private static final String BOOK_TABLE = "catalogue_book";
    private static final String BOOK_INSTANCE_TABLE = "catalogue_book_instance";
    private static final String OUTBOX_TABLE = "catalogue_outbox";

    private static final String COMPONENT = "catalogue";
    private static final String BOOK_INSTANCE_ADDED = "BookInstanceAddedToCatalogue";

    private static final List<String> OWNED_TABLES = List.of(
            BOOK_TABLE, BOOK_INSTANCE_TABLE, OUTBOX_TABLE);

    private static final List<String> CREATE_STATEMENTS = List.of(
            "CREATE TABLE " + BOOK_TABLE + " ("
                    + "id INTEGER PRIMARY KEY AUTOINCREMENT, "
                    + "isbn TEXT NOT NULL UNIQUE, "
                    + "title TEXT NOT NULL, "
                    + "author TEXT NOT NULL"
                    + ")",
            "CREATE TABLE " + BOOK_INSTANCE_TABLE + " ("
                    + "id INTEGER PRIMARY KEY AUTOINCREMENT, "
                    + "isbn TEXT NOT NULL, "
                    + "book_type TEXT NOT NULL, "
                    + "library_branch_id TEXT NOT NULL"
                    + ")",
            "CREATE TABLE " + OUTBOX_TABLE + " ("
                    + "seq INTEGER PRIMARY KEY AUTOINCREMENT, "
                    + "event_id TEXT NOT NULL UNIQUE, "
                    + "aggregate_id TEXT NOT NULL, "
                    + "envelope TEXT NOT NULL, "
                    + "publisher_module TEXT NOT NULL, "
                    + "publisher_component TEXT NOT NULL, "
                    + "sent INTEGER NOT NULL DEFAULT 0, "
                    + "dead_lettered INTEGER NOT NULL DEFAULT 0, "
                    + "next_attempt_at INTEGER NOT NULL DEFAULT 0, "
                    + "attempts TEXT NOT NULL"
                    + ")");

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
                database.outbox(OUTBOX_TABLE),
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
