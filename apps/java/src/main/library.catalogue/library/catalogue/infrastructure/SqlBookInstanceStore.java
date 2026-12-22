package library.catalogue.infrastructure;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import library.catalogue.BookId;
import library.catalogue.BookInstance;
import library.catalogue.BookType;
import library.catalogue.Isbn;
import library.catalogue.application.BookInstanceStore;
import library.commons.LibraryBranchId;
import library.commons.OwnerSql;
import library.commons.Results;
import library.commons.SqlResult;

// docs/architecture/data.md "How it is enforced": every statement is one literal at its run call and every value is bound.
public final class SqlBookInstanceStore implements BookInstanceStore {

    private static final String COLUMN_ID = "id";
    private static final String COLUMN_ISBN = "isbn";
    private static final String COLUMN_BOOK_TYPE = "book_type";
    private static final String COLUMN_LIBRARY_BRANCH_ID = "library_branch_id";

    private final OwnerSql sql;

    public SqlBookInstanceStore(OwnerSql sql) {
        this.sql = sql;
    }

    @Override
    public void store(BookInstance instance) {
        sql.run("""
                INSERT INTO catalogue_book_instance (id, isbn, book_type, library_branch_id)
                VALUES (?, ?, ?, ?)
                """,
                instance.id().value(),
                instance.isbn().value(),
                instance.bookType().value(),
                instance.libraryBranchId().value());
    }

    @Override
    public List<BookInstance> findByIsbn(Isbn isbn) {
        SqlResult result = sql.run("""
                SELECT id, isbn, book_type, library_branch_id
                FROM catalogue_book_instance
                WHERE isbn = ?
                ORDER BY id
                """, isbn.value());
        List<BookInstance> instances = new ArrayList<>();
        for (Map<String, Object> row : result.rows()) {
            instances.add(instanceFromRow(row));
        }
        return instances;
    }

    private static BookInstance instanceFromRow(Map<String, Object> row) {
        BookId id = Results.valueOrThrow(BookId.of(text(row, COLUMN_ID)));
        Isbn isbn = Results.valueOrThrow(Isbn.of(text(row, COLUMN_ISBN)));
        BookType bookType = Results.valueOrThrow(BookType.of(text(row, COLUMN_BOOK_TYPE)));
        LibraryBranchId branch =
                Results.valueOrThrow(LibraryBranchId.of(text(row, COLUMN_LIBRARY_BRANCH_ID)));
        return new BookInstance(id, isbn, bookType, branch);
    }

    private static String text(Map<String, Object> row, String column) {
        Object value = row.get(column);
        if (value instanceof String text) {
            return text;
        }
        throw new IllegalStateException("column " + column + " is not text");
    }
}
