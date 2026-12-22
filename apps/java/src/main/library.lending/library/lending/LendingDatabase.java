package library.lending;

import java.util.List;
import java.util.Map;
import library.commons.Manifest;
import library.commons.ModulePortSet;
import library.commons.ModulePorts;
import library.commons.OutboxStatements;
import library.commons.OwnerSql;
import library.commons.ReceiptStatements;
import library.commons.SqliteDatabase;

// data.md, Schemas today: lending owns these nine tables and gives its statements to the commons
// runtime; events.md and faces.md, lending: its manifest and component ownership.
public final class LendingDatabase implements AutoCloseable {

    private static final String PATRONS_TABLE = "patrons";
    private static final String PATRON_HOLDS_TABLE = "patron_holds";
    private static final String PATRON_OVERDUE_CHECKOUTS_TABLE = "patron_overdue_checkouts";
    private static final String BOOKS_TABLE = "books";
    private static final String DAILYSHEET_HOLDS_TABLE = "dailysheet_holds";
    private static final String DAILYSHEET_CHECKOUTS_TABLE = "dailysheet_checkouts";
    private static final String LENDING_OUTBOX_TABLE = "lending_outbox";
    private static final String LENDING_RECEIPTS_TABLE = "lending_receipts";
    private static final String LENDING_DEAD_LETTERS_TABLE = "lending_dead_letters";

    private static final String PATRON = "patron";
    private static final String BOOK = "book";
    private static final String DAILYSHEET = "dailysheet";

    private static final String PATRON_CREATED = "PatronCreated";
    private static final String BOOK_PLACED_ON_HOLD = "BookPlacedOnHold";
    private static final String MAXIMUM_NUMBER_OF_HOLDS_REACHED = "MaximumNumberOfHoldsReached";
    private static final String BOOK_HOLD_FAILED = "BookHoldFailed";
    private static final String BOOK_HOLD_CANCELED = "BookHoldCanceled";
    private static final String BOOK_CHECKED_OUT = "BookCheckedOut";
    private static final String BOOK_RETURNED = "BookReturned";
    private static final String BOOK_HOLD_EXPIRED = "BookHoldExpired";
    private static final String OVERDUE_CHECKOUT_REGISTERED = "OverdueCheckoutRegistered";
    private static final String BOOK_HOLD_CANCELING_FAILED = "BookHoldCancelingFailed";
    private static final String BOOK_CHECKING_OUT_FAILED = "BookCheckingOutFailed";
    private static final String BOOK_DUPLICATE_HOLD_FOUND = "BookDuplicateHoldFound";
    private static final String BOOK_INSTANCE_ADDED_TO_CATALOGUE =
            "BookInstanceAddedToCatalogue";

    // data.md, the diagram: each component owns exactly its tables; the module-level outbox,
    // receipts and dead letters belong to no component capability.
    private static final List<String> PATRON_TABLES = List.of(
            PATRONS_TABLE, PATRON_HOLDS_TABLE, PATRON_OVERDUE_CHECKOUTS_TABLE);
    private static final List<String> BOOK_TABLES = List.of(BOOKS_TABLE);
    private static final List<String> DAILYSHEET_TABLES = List.of(
            DAILYSHEET_HOLDS_TABLE, DAILYSHEET_CHECKOUTS_TABLE);
    private static final List<String> OWNED_TABLES = List.of(
            PATRONS_TABLE,
            PATRON_HOLDS_TABLE,
            PATRON_OVERDUE_CHECKOUTS_TABLE,
            BOOKS_TABLE,
            DAILYSHEET_HOLDS_TABLE,
            DAILYSHEET_CHECKOUTS_TABLE,
            LENDING_OUTBOX_TABLE,
            LENDING_RECEIPTS_TABLE,
            LENDING_DEAD_LETTERS_TABLE);

    // data.md, Notes and Daily sheet rows; events.md, Events and their payloads; faces.md, lending:
    // an id is TEXT, patrons and books carry a version, sheet rows are keyed by book and patron.
    // adr 0009, SQL, files, events: each statement is one literal naming its own table.
    private static final String CREATE_PATRONS = """
            CREATE TABLE IF NOT EXISTS patrons (
                id TEXT PRIMARY KEY,
                patron_type TEXT NOT NULL,
                version INTEGER NOT NULL DEFAULT 0
            )
            """;

    private static final String CREATE_PATRON_HOLDS = """
            CREATE TABLE IF NOT EXISTS patron_holds (
                patron_id TEXT NOT NULL,
                book_id TEXT NOT NULL,
                library_branch_id TEXT NOT NULL,
                till INTEGER,
                PRIMARY KEY (patron_id, book_id)
            )
            """;

    private static final String CREATE_PATRON_OVERDUE_CHECKOUTS = """
            CREATE TABLE IF NOT EXISTS patron_overdue_checkouts (
                patron_id TEXT NOT NULL,
                book_id TEXT NOT NULL,
                library_branch_id TEXT NOT NULL,
                PRIMARY KEY (patron_id, book_id)
            )
            """;

    private static final String CREATE_BOOKS = """
            CREATE TABLE IF NOT EXISTS books (
                id TEXT PRIMARY KEY,
                isbn TEXT NOT NULL,
                book_type TEXT NOT NULL,
                library_branch_id TEXT NOT NULL,
                state TEXT NOT NULL DEFAULT 'available',
                holder_id TEXT,
                till INTEGER,
                version INTEGER NOT NULL DEFAULT 0
            )
            """;

    private static final String CREATE_DAILYSHEET_HOLDS = """
            CREATE TABLE IF NOT EXISTS dailysheet_holds (
                book_id TEXT NOT NULL,
                patron_id TEXT NOT NULL,
                library_branch_id TEXT NOT NULL,
                till INTEGER,
                status TEXT NOT NULL,
                PRIMARY KEY (book_id, patron_id)
            )
            """;

    private static final String CREATE_DAILYSHEET_CHECKOUTS = """
            CREATE TABLE IF NOT EXISTS dailysheet_checkouts (
                book_id TEXT NOT NULL,
                patron_id TEXT NOT NULL,
                library_branch_id TEXT NOT NULL,
                status TEXT NOT NULL,
                PRIMARY KEY (book_id, patron_id)
            )
            """;

    private static final String CREATE_OUTBOX = """
            CREATE TABLE IF NOT EXISTS lending_outbox (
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

    private static final String CREATE_RECEIPTS = """
            CREATE TABLE IF NOT EXISTS lending_receipts (
                event_id TEXT NOT NULL,
                handler_id TEXT NOT NULL,
                PRIMARY KEY (event_id, handler_id)
            )
            """;

    private static final String CREATE_DEAD_LETTERS = """
            CREATE TABLE IF NOT EXISTS lending_dead_letters (
                event_id TEXT NOT NULL,
                handler_id TEXT NOT NULL,
                envelope TEXT NOT NULL,
                publisher_module TEXT NOT NULL,
                publisher_component TEXT NOT NULL,
                attempts INTEGER NOT NULL,
                PRIMARY KEY (event_id, handler_id)
            )
            """;

    private static final List<String> CREATE_STATEMENTS = List.of(
            CREATE_PATRONS,
            CREATE_PATRON_HOLDS,
            CREATE_PATRON_OVERDUE_CHECKOUTS,
            CREATE_BOOKS,
            CREATE_DAILYSHEET_HOLDS,
            CREATE_DAILYSHEET_CHECKOUTS,
            CREATE_OUTBOX,
            CREATE_RECEIPTS,
            CREATE_DEAD_LETTERS);

    private static final String OUTBOX_APPEND_ROW = """
            INSERT INTO lending_outbox (
                event_id, aggregate_id, envelope, publisher_module, publisher_component,
                sent, dead_lettered, next_attempt_at, attempts
            ) VALUES (?, ?, ?, ?, ?, 0, 0, 0, ?)
            """;

    private static final String OUTBOX_UNSENT_ROWS = """
            SELECT seq, envelope, publisher_module, publisher_component,
                   sent, dead_lettered, next_attempt_at, attempts
            FROM lending_outbox
            WHERE sent = 0
            ORDER BY seq
            """;

    private static final String OUTBOX_ROW_BY_EVENT_ID = """
            SELECT seq, envelope, publisher_module, publisher_component,
                   sent, dead_lettered, next_attempt_at, attempts
            FROM lending_outbox
            WHERE event_id = ?
            """;

    private static final String OUTBOX_MARK_ROW_SENT = """
            UPDATE lending_outbox SET sent = 1 WHERE event_id = ?
            """;

    private static final String OUTBOX_STORE_ROW_DELIVERY_STATE = """
            UPDATE lending_outbox
            SET attempts = ?, next_attempt_at = ?, dead_lettered = ?
            WHERE event_id = ?
            """;

    private static final OutboxStatements OUTBOX_STATEMENTS = new OutboxStatements(
            OUTBOX_APPEND_ROW,
            OUTBOX_UNSENT_ROWS,
            OUTBOX_ROW_BY_EVENT_ID,
            OUTBOX_MARK_ROW_SENT,
            OUTBOX_STORE_ROW_DELIVERY_STATE);

    private static final String RECEIPT_FIND = """
            SELECT 1 FROM lending_receipts WHERE event_id = ? AND handler_id = ?
            """;

    private static final String RECEIPT_ADD = """
            INSERT INTO lending_receipts (event_id, handler_id) VALUES (?, ?)
            """;

    private static final ReceiptStatements RECEIPT_STATEMENTS = new ReceiptStatements(
            RECEIPT_FIND,
            RECEIPT_ADD);

    private final SqliteDatabase database;
    private final ModulePorts ports;

    private LendingDatabase(SqliteDatabase database, ModulePorts ports) {
        this.database = database;
        this.ports = ports;
    }

    // data.md, Schemas today: the module's factory creates its tables if they do not exist.
    // events.md, Handlers and their ids: the manifest lists lending's handlers and publishers.
    public static LendingDatabase openInMemory() {
        SqliteDatabase database = SqliteDatabase.openInMemory(CREATE_STATEMENTS, OWNED_TABLES);
        ModulePorts ports = new ModulePortSet(
                manifest(),
                database.outbox(OUTBOX_STATEMENTS),
                database.receipts(RECEIPT_STATEMENTS),
                database.transaction());
        return new LendingDatabase(database, ports);
    }

    public ModulePorts ports() {
        return ports;
    }

    // events.md, Events and their payloads: the patron component publishes these five events and
    // the six no app publishes yet; events.md, Handlers and their ids: each component handles the
    // listed events, the whole set of thirteen handlers.
    private static Manifest manifest() {
        return new Manifest(
                Map.of(
                        PATRON, List.of(
                                PATRON_CREATED,
                                BOOK_PLACED_ON_HOLD,
                                MAXIMUM_NUMBER_OF_HOLDS_REACHED,
                                BOOK_HOLD_FAILED,
                                BOOK_HOLD_CANCELED,
                                BOOK_CHECKED_OUT,
                                BOOK_RETURNED,
                                BOOK_HOLD_EXPIRED,
                                OVERDUE_CHECKOUT_REGISTERED,
                                BOOK_HOLD_CANCELING_FAILED,
                                BOOK_CHECKING_OUT_FAILED),
                        BOOK, List.of(BOOK_DUPLICATE_HOLD_FOUND)),
                Map.of(
                        BOOK, List.of(
                                BOOK_INSTANCE_ADDED_TO_CATALOGUE,
                                BOOK_PLACED_ON_HOLD,
                                BOOK_HOLD_CANCELED,
                                BOOK_CHECKED_OUT,
                                BOOK_RETURNED,
                                BOOK_HOLD_EXPIRED),
                        DAILYSHEET, List.of(
                                BOOK_PLACED_ON_HOLD,
                                BOOK_HOLD_CANCELED,
                                BOOK_HOLD_EXPIRED,
                                BOOK_CHECKED_OUT,
                                BOOK_RETURNED,
                                OVERDUE_CHECKOUT_REGISTERED),
                        PATRON, List.of(BOOK_DUPLICATE_HOLD_FOUND)));
    }

    // data.md, the diagram: the patron component's capability owns only its three tables.
    OwnerSql patronSql() {
        return database.sqlFor(PATRON_TABLES);
    }

    // data.md, the diagram: the book component's capability owns only the books table.
    OwnerSql bookSql() {
        return database.sqlFor(BOOK_TABLES);
    }

    // data.md, the diagram: the dailysheet component's capability owns only its two sheet tables.
    OwnerSql dailysheetSql() {
        return database.sqlFor(DAILYSHEET_TABLES);
    }

    @Override
    public void close() {
        database.close();
    }
}
