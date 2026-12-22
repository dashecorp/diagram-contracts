package library.catalogue.domain;

import library.commons.Result;
import library.commons.Results;
import library.commons.ValidationError;

// add-book-instance.md, Inputs and rejections: the checks of a book's title and author.
public final class BookRules {

    private static final String FIELD_TITLE = "title";
    private static final String FIELD_AUTHOR = "author";

    private BookRules() {
    }

    // add-book-instance.md, Inputs and rejections: title is trimmed with the contract whitespace set.
    public static Result<String, ValidationError> title(String text) {
        return Results.trimmedNonEmpty(FIELD_TITLE, text);
    }

    // add-book-instance.md, Inputs and rejections: author is trimmed with the contract whitespace set.
    public static Result<String, ValidationError> author(String text) {
        return Results.trimmedNonEmpty(FIELD_AUTHOR, text);
    }
}
