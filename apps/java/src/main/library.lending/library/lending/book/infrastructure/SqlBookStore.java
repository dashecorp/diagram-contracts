package library.lending.book.infrastructure;

import java.util.Map;
import java.util.Optional;
import library.catalogue.BookId;
import library.catalogue.BookType;
import library.commons.LibraryBranchId;
import library.commons.OwnerSql;
import library.commons.Results;
import library.commons.SqlResult;
import library.lending.book.BookState;
import library.lending.book.application.BookStore;
import library.lending.book.application.StaleBookCopyException;
import library.lending.book.domain.BookCopy;
import library.lending.patron.PatronId;

// data.md, Schemas today: books is the book component's only table, with id, type, branch, state,
// holder, till and version. adr 0009, SQL, files, events: each statement is one literal at its run call.
public final class SqlBookStore implements BookStore {

    private static final String COLUMN_ID = "id";
    private static final String COLUMN_BOOK_TYPE = "book_type";
    private static final String COLUMN_LIBRARY_BRANCH_ID = "library_branch_id";
    private static final String COLUMN_STATE = "state";
    private static final String COLUMN_HOLDER_ID = "holder_id";
    private static final String COLUMN_TILL = "till";
    private static final String COLUMN_VERSION = "version";
    private static final String STATE_AVAILABLE = "Available";
    private static final String STATE_ON_HOLD = "OnHold";
    private static final String STATE_CHECKED_OUT = "CheckedOut";
    private static final long VERSION_STEP = 1L;

    private final OwnerSql sql;

    public SqlBookStore(OwnerSql sql) {
        this.sql = sql;
    }

    // data.md, Notes: a new copy is stored with version 0.
    @Override
    public void add(BookCopy copy) {
        sql.run("""
                INSERT INTO books (id, book_type, library_branch_id, state, holder_id, till, version)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                copy.bookId().value(),
                copy.bookType().value(),
                copy.libraryBranchId().value(),
                storedState(copy.state()),
                holderText(copy),
                tillValue(copy),
                copy.version());
    }

    @Override
    public Optional<BookCopy> findBy(BookId bookId) {
        SqlResult result = sql.run("""
                SELECT id, book_type, library_branch_id, state, holder_id, till, version
                FROM books
                WHERE id = ?
                """, bookId.value());
        if (result.rows().isEmpty()) {
            return Optional.empty();
        }
        return Optional.of(copyFromRow(result.rows().get(0)));
    }

    // docs/runtime.md "Concurrency: two different tests": an update names the version it read and stores
    // that version plus one; a save with an old version changes no row and is rejected as stale.
    @Override
    public void save(BookCopy copy) {
        long nextVersion = copy.version() + VERSION_STEP;
        SqlResult result = sql.run("""
                UPDATE books
                SET state = ?, holder_id = ?, till = ?, version = ?
                WHERE id = ? AND version = ?
                """,
                storedState(copy.state()),
                holderText(copy),
                tillValue(copy),
                nextVersion,
                copy.bookId().value(),
                copy.version());
        if (result.changes() == 0) {
            throw new StaleBookCopyException(copy.bookId().value());
        }
    }

    private static String holderText(BookCopy copy) {
        return copy.holder().map(PatronId::value).orElse(null);
    }

    private static Long tillValue(BookCopy copy) {
        return copy.till().orElse(null);
    }

    // data.md, Notes: a stored row that cannot be read back is an error, never a default.
    private static BookCopy copyFromRow(Map<String, Object> row) {
        BookId bookId = Results.valueOrThrow(BookId.of(requiredText(row, COLUMN_ID)));
        BookType bookType = Results.valueOrThrow(BookType.of(requiredText(row, COLUMN_BOOK_TYPE)));
        LibraryBranchId libraryBranchId = Results.valueOrThrow(
                LibraryBranchId.of(requiredText(row, COLUMN_LIBRARY_BRANCH_ID)));
        BookState state = stateFromStored(requiredText(row, COLUMN_STATE));
        Optional<PatronId> holder = heldBy(row);
        Optional<Long> till = holdEnd(row);
        long version = requiredLong(row, COLUMN_VERSION);
        return new BookCopy(bookId, bookType, libraryBranchId, state, holder, till, version);
    }

    private static String storedState(BookState state) {
        if (state == BookState.AVAILABLE) {
            return STATE_AVAILABLE;
        }
        if (state == BookState.ON_HOLD) {
            return STATE_ON_HOLD;
        }
        if (state == BookState.CHECKED_OUT) {
            return STATE_CHECKED_OUT;
        }
        throw new IllegalStateException("unknown book state");
    }

    private static BookState stateFromStored(String text) {
        if (STATE_AVAILABLE.equals(text)) {
            return BookState.AVAILABLE;
        }
        if (STATE_ON_HOLD.equals(text)) {
            return BookState.ON_HOLD;
        }
        if (STATE_CHECKED_OUT.equals(text)) {
            return BookState.CHECKED_OUT;
        }
        throw new IllegalStateException("column " + COLUMN_STATE + " is not a known book state");
    }

    private static Optional<PatronId> heldBy(Map<String, Object> row) {
        Object value = row.get(COLUMN_HOLDER_ID);
        if (value == null) {
            return Optional.empty();
        }
        if (value instanceof String text) {
            return Optional.of(Results.valueOrThrow(PatronId.of(text)));
        }
        throw new IllegalStateException("column " + COLUMN_HOLDER_ID + " is not text");
    }

    private static Optional<Long> holdEnd(Map<String, Object> row) {
        Object value = row.get(COLUMN_TILL);
        if (value == null) {
            return Optional.empty();
        }
        if (value instanceof Long number) {
            return Optional.of(number);
        }
        throw new IllegalStateException("column " + COLUMN_TILL + " is not a whole number");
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
}
