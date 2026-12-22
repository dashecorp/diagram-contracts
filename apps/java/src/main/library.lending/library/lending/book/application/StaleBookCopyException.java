package library.lending.book.application;

// docs/runtime.md "Concurrency: two different tests": the book repository rejects a save that supplies
// an old version. Declared beside the store's port because commons has no error type for a stale copy.
public final class StaleBookCopyException extends RuntimeException {

    private static final long serialVersionUID = 1L;

    private final String bookId;

    public StaleBookCopyException(String bookId) {
        super("book copy is stale: " + bookId);
        this.bookId = bookId;
    }

    public String bookId() {
        return bookId;
    }
}
