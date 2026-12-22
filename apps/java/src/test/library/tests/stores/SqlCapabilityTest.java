package library.tests.stores;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import library.catalogue.CatalogueDatabase;
import library.commons.OutboxStore;
import library.commons.OwnerSql;
import library.commons.SqlCapabilityError;
import library.commons.SqlResult;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

// The SQL capability, reached through the test seam on the catalogue's database (docs/architecture/faces.md#catalogue,
// D124). Every test cites the rule it enforces, in docs/architecture/faces.md#commons ("The SQL capability") unless it
// names another page. The catalogue owns catalogue_book, catalogue_book_instance and catalogue_outbox
// (docs/architecture/data.md); the statements name no column, because the columns are the Java app's own. A row is
// put in the outbox through the outbox store, so a statement has something to count.
final class SqlCapabilityTest {

    // Doc: the capability runs one statement on the owner's own tables and gives the rows and the number of rows
    // changed; docs/architecture/faces.md#java-names: OwnerSql.run gives SqlResult(rows, changes), a whole number in a
    // row is a Long, and changes is a long.
    @Test
    @DisplayName("the capability runs a statement on the catalogue's own tables and gives rows and changes")
    void theCapabilityRunsAStatementOnTheCataloguesOwnTablesAndGivesRowsAndChanges() {
        try (CatalogueDatabase database = CatalogueDatabase.openInMemory()) {
            OwnerSql sql = database.sql();
            OutboxStore outbox = database.ports().outbox();

            SqlResult books = sql.run("SELECT COUNT(*) AS total FROM catalogue_book");
            Assertions.assertEquals(List.of(Map.of("total", 0L)), books.rows());
            Assertions.assertEquals(0L, books.changes());
            Assertions.assertEquals(
                List.of(Map.of("total", 0L)), sql.run("SELECT COUNT(*) AS total FROM catalogue_book_instance").rows());

            outbox.append(StoreSamples.entry("event-1"));
            outbox.append(StoreSamples.entry("event-2"));
            Assertions.assertEquals(
                List.of(Map.of("total", 2L)), sql.run("SELECT COUNT(*) AS total FROM catalogue_outbox").rows());

            Assertions.assertEquals(
                List.of(Map.of("total", 0L)),
                sql.run("SELECT COUNT(*) AS total FROM catalogue_book JOIN catalogue_book_instance").rows());
            Assertions.assertEquals(
                List.of(Map.of("total", 0L)),
                sql.run("SELECT COUNT(*) AS total FROM catalogue_outbox WHERE EXISTS (SELECT 1 FROM catalogue_book)")
                    .rows());

            SqlResult deleted = sql.run("DELETE FROM catalogue_outbox");
            Assertions.assertEquals(List.of(), deleted.rows());
            Assertions.assertEquals(2L, deleted.changes());
            Assertions.assertEquals(List.of(), StoreSamples.ids(outbox.due(0L)));
        }
    }

    // Doc: the values are bound to the statement and never written into its text;
    // docs/architecture/faces.md#java-names: each ? takes the next value, and a value is text, a Long or null.
    @Test
    @DisplayName("values are bound, not spliced into the statement text")
    void valuesAreBoundNotSplicedIntoTheStatementText() {
        try (CatalogueDatabase database = CatalogueDatabase.openInMemory()) {
            OwnerSql sql = database.sql();
            database.ports().outbox().append(StoreSamples.entry("event-1"));
            String hostile = "x' OR 1=1; DELETE FROM catalogue_outbox -- what?";

            SqlResult echoed =
                sql.run("SELECT ? AS echoed, ? AS number, ? AS absent FROM catalogue_outbox", hostile, 42L, null);

            Map<String, Object> expected = new HashMap<>();
            expected.put("echoed", hostile);
            expected.put("number", 42L);
            expected.put("absent", null);
            Assertions.assertEquals(List.of(expected), echoed.rows());
            Assertions.assertEquals(
                List.of(Map.of("total", 1L)), sql.run("SELECT COUNT(*) AS total FROM catalogue_outbox").rows());
        }
    }

    // Doc: the capability refuses a statement that names another owner's table, wherever the statement names it
    // (docs/architecture/data.md: patrons, patron_holds, books, lending_outbox and lending_receipts are lending's).
    // SQLite reads a single-quoted text in a table position as the table itself, so that form names the table too.
    @Test
    @DisplayName("the capability refuses another owner's table")
    void theCapabilityRefusesAnotherOwnersTable() {
        try (CatalogueDatabase database = CatalogueDatabase.openInMemory()) {
            OwnerSql sql = database.sql();

            Assertions.assertThrows(SqlCapabilityError.class, () -> sql.run("SELECT COUNT(*) AS total FROM patrons"));
            Assertions.assertThrows(SqlCapabilityError.class, () -> sql.run("DELETE FROM books"));
            Assertions.assertThrows(
                SqlCapabilityError.class,
                () -> sql.run("SELECT COUNT(*) AS total FROM catalogue_book, lending_outbox"));
            Assertions.assertThrows(
                SqlCapabilityError.class,
                () -> sql.run("SELECT COUNT(*) AS total FROM catalogue_book JOIN patron_holds"));
            Assertions.assertThrows(
                SqlCapabilityError.class,
                () -> sql.run("SELECT COUNT(*) AS total FROM catalogue_book WHERE EXISTS (SELECT 1 FROM patrons)"));
            Assertions.assertThrows(
                SqlCapabilityError.class,
                () -> sql.run("INSERT INTO lending_receipts SELECT * FROM catalogue_outbox"));
            Assertions.assertThrows(
                SqlCapabilityError.class, () -> sql.run("SELECT COUNT(*) AS total FROM 'patrons'"));
            Assertions.assertThrows(
                SqlCapabilityError.class,
                () -> sql.run("SELECT COUNT(*) AS total FROM catalogue_book JOIN catalogue_book_instance, patrons"));
            Assertions.assertThrows(
                SqlCapabilityError.class,
                () -> sql.run("SELECT COUNT(*) AS total FROM catalogue_book WHERE 1 IN patrons"));
            // A FROM list goes on after an alias, and SQLite takes OFFSET and WINDOW as aliases.
            Assertions.assertThrows(
                SqlCapabilityError.class,
                () -> sql.run("SELECT COUNT(*) AS total FROM catalogue_book offset, patrons"));
            Assertions.assertThrows(
                SqlCapabilityError.class,
                () -> sql.run("SELECT COUNT(*) AS total FROM catalogue_book window, patrons"));
        }
    }

    // Doc: the capability refuses a statement that names another owner's table: the name itself is refused, in a table
    // position or anywhere else and in any case of its letters, for each of the nine tables that
    // docs/architecture/data.md gives to lending and its components. A name of the catalogue's own is not refused.
    @Test
    @DisplayName("the capability refuses every other owner's table, wherever a statement names it")
    void theCapabilityRefusesEveryOtherOwnersTableWhereverAStatementNamesIt() {
        try (CatalogueDatabase database = CatalogueDatabase.openInMemory()) {
            OwnerSql sql = database.sql();
            database.ports().outbox().append(StoreSamples.entry("event-1"));
            List<String> others = List.of(
                "patrons", "patron_holds", "patron_overdue_checkouts", "books", "dailysheet_holds",
                "dailysheet_checkouts", "lending_outbox", "lending_receipts", "lending_dead_letters");

            for (String other : others) {
                Assertions.assertThrows(
                    SqlCapabilityError.class, () -> sql.run("SELECT 1 AS " + other + " FROM catalogue_outbox"), other);
                Assertions.assertThrows(
                    SqlCapabilityError.class,
                    () -> sql.run("SELECT COUNT(*) AS total FROM catalogue_outbox WHERE 1 IN " + other.toUpperCase()),
                    other);
            }

            Assertions.assertEquals(
                List.of(Map.of("catalogue_book", 1L)),
                sql.run("SELECT 1 AS catalogue_book FROM catalogue_outbox").rows());
        }
    }

    // Doc: the capability refuses a statement that names a table the data page does not list; SQLite's own schema
    // table is not on that page.
    @Test
    @DisplayName("the capability refuses a table the data page does not list")
    void theCapabilityRefusesATableTheDataPageDoesNotList() {
        try (CatalogueDatabase database = CatalogueDatabase.openInMemory()) {
            OwnerSql sql = database.sql();

            Assertions.assertThrows(SqlCapabilityError.class, () -> sql.run("SELECT COUNT(*) AS total FROM nowhere"));
            Assertions.assertThrows(
                SqlCapabilityError.class, () -> sql.run("SELECT COUNT(*) AS total FROM sqlite_master"));
            // A table on no list is refused in every table position, not only right after FROM. SQLite's own schema
            // tables exist in every database, so the database would run most of these statements if they reached it.
            Assertions.assertThrows(
                SqlCapabilityError.class, () -> sql.run("SELECT COUNT(*) AS total FROM catalogue_book, sqlite_master"));
            Assertions.assertThrows(
                SqlCapabilityError.class,
                () -> sql.run("SELECT COUNT(*) AS total FROM catalogue_book JOIN sqlite_master"));
            Assertions.assertThrows(
                SqlCapabilityError.class,
                () -> sql.run("SELECT COUNT(*) AS total FROM catalogue_book JOIN catalogue_book_instance, sqlite_schema"));
            Assertions.assertThrows(
                SqlCapabilityError.class,
                () -> sql.run("SELECT COUNT(*) AS total FROM catalogue_book WHERE 1 IN sqlite_master"));
            Assertions.assertThrows(
                SqlCapabilityError.class,
                () -> sql.run("SELECT COUNT(*) AS total FROM catalogue_book offset, sqlite_master"));
            Assertions.assertThrows(
                SqlCapabilityError.class,
                () -> sql.run("SELECT COUNT(*) AS total FROM catalogue_book window, sqlite_master"));
            Assertions.assertThrows(
                SqlCapabilityError.class,
                () -> sql.run("SELECT COUNT(*) AS total FROM catalogue_book WHERE EXISTS (SELECT 1 FROM sqlite_sequence)"));
            Assertions.assertThrows(
                SqlCapabilityError.class, () -> sql.run("INSERT INTO catalogue_book SELECT * FROM sqlite_master"));
            Assertions.assertThrows(
                SqlCapabilityError.class,
                () -> sql.run("SELECT COUNT(*) AS total FROM catalogue_book, pragma_table_list"));
            // The table a statement writes: after INTO, after UPDATE at the start, and after DELETE FROM. SQLite keeps
            // sqlite_sequence for the outbox's counting sequence, and it would run each of these.
            Assertions.assertThrows(
                SqlCapabilityError.class,
                () -> sql.run("INSERT INTO sqlite_sequence (name, seq) VALUES (?, ?)", "x", 1L));
            Assertions.assertThrows(SqlCapabilityError.class, () -> sql.run("UPDATE sqlite_sequence SET seq = 0"));
            Assertions.assertThrows(SqlCapabilityError.class, () -> sql.run("DELETE FROM sqlite_sequence"));
        }
    }

    // Doc: the capability refuses ATTACH, whether the file is written in the text or bound as a value.
    @Test
    @DisplayName("the capability refuses ATTACH")
    void theCapabilityRefusesAttach() {
        try (CatalogueDatabase database = CatalogueDatabase.openInMemory()) {
            OwnerSql sql = database.sql();

            Assertions.assertThrows(
                SqlCapabilityError.class, () -> sql.run("ATTACH DATABASE ':memory:' AS other"));
            Assertions.assertThrows(
                SqlCapabilityError.class, () -> sql.run("ATTACH DATABASE ? AS other", ":memory:"));
        }
    }

    // Doc: the capability refuses PRAGMA.
    @Test
    @DisplayName("the capability refuses PRAGMA")
    void theCapabilityRefusesPragma() {
        try (CatalogueDatabase database = CatalogueDatabase.openInMemory()) {
            OwnerSql sql = database.sql();

            Assertions.assertThrows(SqlCapabilityError.class, () -> sql.run("PRAGMA user_version"));
            Assertions.assertThrows(SqlCapabilityError.class, () -> sql.run("PRAGMA table_info(catalogue_book)"));
        }
    }

    // Doc: the capability refuses a quoted identifier. SQLite reads double quotes, backticks and square brackets as
    // identifier quotes, so each would name a table the capability could not check.
    @Test
    @DisplayName("the capability refuses a quoted identifier")
    void theCapabilityRefusesAQuotedIdentifier() {
        try (CatalogueDatabase database = CatalogueDatabase.openInMemory()) {
            OwnerSql sql = database.sql();

            Assertions.assertThrows(
                SqlCapabilityError.class, () -> sql.run("SELECT COUNT(*) AS total FROM \"catalogue_book\""));
            Assertions.assertThrows(
                SqlCapabilityError.class, () -> sql.run("SELECT COUNT(*) AS total FROM `catalogue_book`"));
            Assertions.assertThrows(
                SqlCapabilityError.class, () -> sql.run("SELECT COUNT(*) AS total FROM [catalogue_book]"));
        }
    }

    // Doc: the capability refuses any statement it cannot analyse, with a capability error: no text at all, and a
    // text literal that never ends.
    @Test
    @DisplayName("the capability refuses a statement it cannot analyse")
    void theCapabilityRefusesAStatementItCannotAnalyse() {
        try (CatalogueDatabase database = CatalogueDatabase.openInMemory()) {
            OwnerSql sql = database.sql();

            Assertions.assertThrows(SqlCapabilityError.class, () -> sql.run(""));
            Assertions.assertThrows(SqlCapabilityError.class, () -> sql.run("   "));
            Assertions.assertThrows(
                SqlCapabilityError.class, () -> sql.run("SELECT 'open FROM catalogue_book"));
        }
    }

    // Doc: a statement the capability accepts reaches the database as it was written, and a failure of the database
    // itself is not a capability error. The capability cannot know a table's columns, and NOTHING is a reserved word
    // of the pinned SQLite, so the database fails both statements; the capability still runs the next one.
    @Test
    @DisplayName("a failure of the database itself is not a capability error")
    void aFailureOfTheDatabaseItselfIsNotACapabilityError() {
        try (CatalogueDatabase database = CatalogueDatabase.openInMemory()) {
            OwnerSql sql = database.sql();

            RuntimeException unknownColumn = Assertions.assertThrows(
                RuntimeException.class, () -> sql.run("SELECT no_such_column FROM catalogue_book"));
            Assertions.assertFalse(unknownColumn instanceof SqlCapabilityError, unknownColumn.toString());
            RuntimeException reservedWord = Assertions.assertThrows(
                RuntimeException.class, () -> sql.run("SELECT 1 AS nothing FROM catalogue_outbox"));
            Assertions.assertFalse(reservedWord instanceof SqlCapabilityError, reservedWord.toString());

            Assertions.assertEquals(
                List.of(Map.of("total", 0L)), sql.run("SELECT COUNT(*) AS total FROM catalogue_book").rows());
        }
    }

    // Doc: the capability refuses the word ROLLBACK: a statement such as INSERT OR ROLLBACK would end the caller's
    // transaction, and what the caller wrote after it would stay. Refused, the statement does not run, and the
    // transaction around it commits what it wrote before and after.
    @Test
    @DisplayName("the capability refuses ROLLBACK in a statement")
    void theCapabilityRefusesRollbackInAStatement() {
        try (CatalogueDatabase database = CatalogueDatabase.openInMemory()) {
            OwnerSql sql = database.sql();
            OutboxStore outbox = database.ports().outbox();
            outbox.append(StoreSamples.entry("event-1"));

            database.ports().transaction().run(() -> {
                outbox.append(StoreSamples.entry("event-2"));
                Assertions.assertThrows(
                    SqlCapabilityError.class,
                    () -> sql.run("INSERT OR ROLLBACK INTO catalogue_outbox SELECT * FROM catalogue_outbox"));
                Assertions.assertThrows(
                    SqlCapabilityError.class,
                    () -> sql.run("insert or rollback into catalogue_outbox select * from catalogue_outbox"));
                outbox.append(StoreSamples.entry("event-3"));
            });

            Assertions.assertEquals(List.of("event-1", "event-2", "event-3"), StoreSamples.ids(outbox.due(0L)));
        }
    }

    // Doc: the capability refuses a read of the connection's counters, which count other owners' writes too.
    @Test
    @DisplayName("the capability refuses connection counters")
    void theCapabilityRefusesConnectionCounters() {
        try (CatalogueDatabase database = CatalogueDatabase.openInMemory()) {
            OwnerSql sql = database.sql();
            database.ports().outbox().append(StoreSamples.entry("event-1"));

            Assertions.assertThrows(
                SqlCapabilityError.class, () -> sql.run("SELECT changes() AS counted FROM catalogue_outbox"));
            Assertions.assertThrows(
                SqlCapabilityError.class, () -> sql.run("SELECT total_changes() AS counted FROM catalogue_outbox"));
            Assertions.assertThrows(
                SqlCapabilityError.class, () -> sql.run("SELECT last_insert_rowid() AS counted FROM catalogue_outbox"));
            Assertions.assertThrows(
                SqlCapabilityError.class, () -> sql.run("SELECT CHANGES () AS counted FROM catalogue_outbox"));
        }
    }

    // Doc: the capability refuses two statements in one text, and a refused statement does not run: the row the
    // first statement would delete is still there.
    @Test
    @DisplayName("the capability refuses two statements")
    void theCapabilityRefusesTwoStatements() {
        try (CatalogueDatabase database = CatalogueDatabase.openInMemory()) {
            OwnerSql sql = database.sql();
            OutboxStore outbox = database.ports().outbox();
            outbox.append(StoreSamples.entry("event-1"));

            Assertions.assertThrows(
                SqlCapabilityError.class,
                () -> sql.run("DELETE FROM catalogue_outbox; DELETE FROM catalogue_book"));
            Assertions.assertThrows(
                SqlCapabilityError.class,
                () -> sql.run("SELECT 1 AS one FROM catalogue_book; SELECT 2 AS two FROM catalogue_book"));

            Assertions.assertEquals(List.of("event-1"), StoreSamples.ids(outbox.due(0L)));
        }
    }
}
