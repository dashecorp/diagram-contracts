package library.lending.patron.infrastructure;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import library.catalogue.BookId;
import library.commons.AggregateRootIsStale;
import library.commons.LibraryBranchId;
import library.commons.OwnerSql;
import library.commons.Results;
import library.commons.SqlResult;
import library.lending.patron.Hold;
import library.lending.patron.PatronId;
import library.lending.patron.PatronType;
import library.lending.patron.application.PatronStore;
import library.lending.patron.domain.OverdueCheckout;
import library.lending.patron.domain.Patron;

// docs/architecture/data.md "Notes": the patron's tables are patrons, patron_holds and
// patron_overdue_checkouts; a stored row that cannot be read back is an error, never a default.
// docs/runtime.md "Concurrency: two different tests": versioned writes name the version read and
// store it plus one.
public final class SqlPatronStore implements PatronStore {

    private static final String COLUMN_ID = "id";
    private static final String COLUMN_PATRON_TYPE = "patron_type";
    private static final String COLUMN_VERSION = "version";
    private static final String COLUMN_PATRON_ID = "patron_id";
    private static final String COLUMN_BOOK_ID = "book_id";
    private static final String COLUMN_LIBRARY_BRANCH_ID = "library_branch_id";
    private static final String COLUMN_TILL = "till";
    private static final long VERSION_STEP = 1L;

    private final OwnerSql sql;

    public SqlPatronStore(OwnerSql sql) {
        this.sql = sql;
    }

    // docs/architecture/data.md "Notes": a new patron is stored with the version its domain class carries.
    @Override
    public void add(Patron patron) {
        sql.run("""
                INSERT INTO patrons (id, patron_type, version)
                VALUES (?, ?, ?)
                """,
                patron.patronId().value(),
                patron.patronType().value(),
                patron.version());
    }

    @Override
    public Optional<Patron> findBy(PatronId patronId) {
        SqlResult result = sql.run("""
                SELECT id, patron_type, version
                FROM patrons
                WHERE id = ?
                """, patronId.value());
        if (result.rows().isEmpty()) {
            return Optional.empty();
        }
        Map<String, Object> row = result.rows().get(0);
        PatronId storedId = Results.valueOrThrow(PatronId.of(requiredText(row, COLUMN_ID)));
        PatronType patronType = Results.valueOrThrow(
                PatronType.of(requiredText(row, COLUMN_PATRON_TYPE)));
        long version = requiredLong(row, COLUMN_VERSION);
        List<Hold> holds = holdsOf(storedId);
        List<OverdueCheckout> overdueCheckouts = overdueCheckoutsOf(storedId);
        return Optional.of(new Patron(storedId, patronType, holds, overdueCheckouts, version));
    }

    // faces.md, lending: a patron's holds are ordered by the copy's id.
    @Override
    public List<Hold> holdsOf(PatronId patronId) {
        SqlResult result = sql.run("""
                SELECT book_id, library_branch_id, till
                FROM patron_holds
                WHERE patron_id = ?
                ORDER BY book_id
                """, patronId.value());
        List<Hold> holds = new ArrayList<>();
        for (Map<String, Object> row : result.rows()) {
            BookId bookId = Results.valueOrThrow(
                    BookId.of(requiredText(row, COLUMN_BOOK_ID)));
            LibraryBranchId libraryBranchId = Results.valueOrThrow(
                    LibraryBranchId.of(requiredText(row, COLUMN_LIBRARY_BRANCH_ID)));
            Long till = nullableLong(row, COLUMN_TILL);
            holds.add(new Hold(bookId, libraryBranchId, till));
        }
        return holds;
    }

    // docs/architecture/data.md "Notes" and docs/runtime.md "Concurrency: two different tests":
    // update the patron's version first, naming the version read; then insert the added hold's row.
    @Override
    public void saveAddedHold(Patron patron, Hold hold) {
        updatePatronVersion(patron);
        sql.run("""
                INSERT INTO patron_holds (patron_id, book_id, library_branch_id, till)
                VALUES (?, ?, ?, ?)
                """,
                patron.patronId().value(),
                hold.bookId().value(),
                hold.libraryBranchId().value(),
                hold.till());
    }

    // docs/architecture/data.md "Notes" and docs/runtime.md "Concurrency: two different tests":
    // update the patron's version first, naming the version read; then delete the removed hold's row.
    @Override
    public void saveRemovedHold(Patron patron, Hold hold) {
        updatePatronVersion(patron);
        sql.run("""
                DELETE FROM patron_holds
                WHERE patron_id = ? AND book_id = ?
                """,
                patron.patronId().value(),
                hold.bookId().value());
    }

    // faces.md, lending: the overdue test seam stores one row and changes not the patron's version.
    @Override
    public void addOverdueCheckout(
            PatronId patronId, BookId bookId, LibraryBranchId libraryBranchId) {
        sql.run("""
                INSERT INTO patron_overdue_checkouts (patron_id, book_id, library_branch_id)
                VALUES (?, ?, ?)
                """,
                patronId.value(),
                bookId.value(),
                libraryBranchId.value());
    }

    private void updatePatronVersion(Patron patron) {
        long nextVersion = patron.version() + VERSION_STEP;
        SqlResult result = sql.run("""
                UPDATE patrons
                SET version = ?
                WHERE id = ? AND version = ?
                """,
                nextVersion,
                patron.patronId().value(),
                patron.version());
        if (result.changes() == 0) {
            throw new AggregateRootIsStale("Patron", patron.patronId().value());
        }
    }

    private List<OverdueCheckout> overdueCheckoutsOf(PatronId patronId) {
        SqlResult result = sql.run("""
                SELECT book_id, library_branch_id
                FROM patron_overdue_checkouts
                WHERE patron_id = ?
                ORDER BY book_id
                """, patronId.value());
        List<OverdueCheckout> overdueCheckouts = new ArrayList<>();
        for (Map<String, Object> row : result.rows()) {
            BookId bookId = Results.valueOrThrow(
                    BookId.of(requiredText(row, COLUMN_BOOK_ID)));
            LibraryBranchId libraryBranchId = Results.valueOrThrow(
                    LibraryBranchId.of(requiredText(row, COLUMN_LIBRARY_BRANCH_ID)));
            overdueCheckouts.add(new OverdueCheckout(bookId, libraryBranchId));
        }
        return overdueCheckouts;
    }

    private static String requiredText(Map<String, Object> row, String column) {
        Object value = row.get(column);
        if (value instanceof String text) {
            return text;
        }
        throw new IllegalStateException("column " + column + " is not text");
    }

    private static long requiredLong(Map<String, Object> row, String column) {
        Object value = row.get(column);
        if (value instanceof Long number) {
            return number;
        }
        throw new IllegalStateException("column " + column + " is not a whole number");
    }

    private static Long nullableLong(Map<String, Object> row, String column) {
        Object value = row.get(column);
        if (value == null) {
            return null;
        }
        if (value instanceof Long number) {
            return number;
        }
        throw new IllegalStateException("column " + column + " is not a whole number");
    }
}
