package library.catalogue.infrastructure;

import java.util.Map;
import java.util.Optional;
import library.catalogue.Book;
import library.catalogue.BookId;
import library.catalogue.Isbn;
import library.catalogue.application.BookStore;
import library.commons.OwnerSql;
import library.commons.Results;
import library.commons.SqlResult;

// docs/architecture/data.md "How it is enforced": every statement is one literal at its run call and every value is bound.
public final class SqlBookStore implements BookStore {

    private static final String COLUMN_ID = "id";
    private static final String COLUMN_ISBN = "isbn";
    private static final String COLUMN_TITLE = "title";
    private static final String COLUMN_AUTHOR = "author";
    private static final int FIRST_ROW = 0;

    private final OwnerSql sql;

    public SqlBookStore(OwnerSql sql) {
        this.sql = sql;
    }

    @Override
    public void store(Book book) {
        sql.run("""
                INSERT INTO catalogue_book (id, isbn, title, author)
                VALUES (?, ?, ?, ?)
                """,
                book.id().value(), book.isbn().value(), book.title(), book.author());
    }

    @Override
    public boolean containsIsbn(Isbn isbn) {
        SqlResult result = sql.run("""
                SELECT id FROM catalogue_book WHERE isbn = ? LIMIT 1
                """, isbn.value());
        return !result.rows().isEmpty();
    }

    @Override
    public Optional<Book> find(Isbn isbn) {
        SqlResult result = sql.run("""
                SELECT id, isbn, title, author FROM catalogue_book WHERE isbn = ?
                """, isbn.value());
        if (result.rows().isEmpty()) {
            return Optional.empty();
        }
        return Optional.of(bookFromRow(result.rows().get(FIRST_ROW)));
    }

    private static Book bookFromRow(Map<String, Object> row) {
        BookId id = Results.valueOrThrow(BookId.of(text(row, COLUMN_ID)));
        Isbn isbn = Results.valueOrThrow(Isbn.of(text(row, COLUMN_ISBN)));
        return new Book(id, isbn, text(row, COLUMN_TITLE), text(row, COLUMN_AUTHOR));
    }

    private static String text(Map<String, Object> row, String column) {
        Object value = row.get(column);
        if (value instanceof String text) {
            return text;
        }
        throw new IllegalStateException("column " + column + " is not text");
    }
}
