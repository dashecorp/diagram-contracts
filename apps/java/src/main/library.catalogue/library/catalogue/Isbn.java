package library.catalogue;

import library.commons.Result;
import library.commons.ValidationError;

// faces.md, catalogue and add-book-instance.md: the ISBN is validated exactly and equals by text.
public final class Isbn {

    private static final String FIELD_ISBN = "isbn";
    private static final String MESSAGE_ISBN = "must be nine digits then a digit or X";
    private static final int ISBN_LENGTH = 10;
    private static final int ISBN_DIGIT_COUNT = 9;
    private static final char CHECK_DIGIT_X = 'X';
    private static final char DIGIT_START = '0';
    private static final char DIGIT_END = '9';

    private final String value;

    private Isbn(String value) {
        this.value = value;
    }

    // add-book-instance.md, Inputs and rejections: the ISBN is not trimmed, so surrounding blanks are invalid.
    public static Result<Isbn, ValidationError> of(String text) {
        if (text == null || text.length() != ISBN_LENGTH) {
            return Result.err(new ValidationError(FIELD_ISBN, MESSAGE_ISBN));
        }
        for (int index = 0; index < ISBN_DIGIT_COUNT; index++) {
            if (!isDigit(text.charAt(index))) {
                return Result.err(new ValidationError(FIELD_ISBN, MESSAGE_ISBN));
            }
        }
        char check = text.charAt(ISBN_DIGIT_COUNT);
        if (!isDigit(check) && check != CHECK_DIGIT_X) {
            return Result.err(new ValidationError(FIELD_ISBN, MESSAGE_ISBN));
        }
        return Result.ok(new Isbn(text));
    }

    public String value() {
        return value;
    }

    @Override
    public boolean equals(Object other) {
        if (this == other) {
            return true;
        }
        if (!(other instanceof Isbn that)) {
            return false;
        }
        return value.equals(that.value);
    }

    @Override
    public int hashCode() {
        return value.hashCode();
    }

    private static boolean isDigit(char value) {
        return value >= DIGIT_START && value <= DIGIT_END;
    }
}
