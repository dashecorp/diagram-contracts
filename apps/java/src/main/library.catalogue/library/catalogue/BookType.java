package library.catalogue;

import library.commons.Result;
import library.commons.ValidationError;

// faces.md, catalogue: BookType is Circulating or Restricted, spelt exactly, and equals by text.
public final class BookType {

    private static final String FIELD_BOOK_TYPE = "bookType";
    private static final String MESSAGE_BOOK_TYPE = "must be Circulating or Restricted";
    private static final String CIRCULATING = "Circulating";
    private static final String RESTRICTED = "Restricted";

    private final String value;

    private BookType(String value) {
        this.value = value;
    }

    // add-book-instance.md, Inputs and rejections check 2: the copy type is spelt exactly.
    public static Result<BookType, ValidationError> of(String text) {
        if (!CIRCULATING.equals(text) && !RESTRICTED.equals(text)) {
            return Result.err(new ValidationError(FIELD_BOOK_TYPE, MESSAGE_BOOK_TYPE));
        }
        return Result.ok(new BookType(text));
    }

    public String value() {
        return value;
    }

    @Override
    public boolean equals(Object other) {
        if (this == other) {
            return true;
        }
        if (!(other instanceof BookType that)) {
            return false;
        }
        return value.equals(that.value);
    }

    @Override
    public int hashCode() {
        return value.hashCode();
    }
}
