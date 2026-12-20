package library.tests.commons;

import library.commons.Result;
import library.commons.Results;
import library.commons.ValidationError;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

// The shared kernel's Result: a value or a rejection, never both (D104; behaviour ported from the C# and Node commons tests).
final class ResultTest {

    // C# ResultTests: valueOrThrow returns the value of an ok result.
    @Test
    @DisplayName("valueOrThrow returns the value of an ok result")
    void valueOrThrowReturnsTheValueOfAnOkResult() {
        Result<String, ValidationError> ok = Result.ok("book-1");

        Assertions.assertEquals("book-1", Results.valueOrThrow(ok));
    }

    // C# ResultTests: valueOrThrow throws the very error object of a failed result, so a corrupt stored value is loud.
    @Test
    @DisplayName("valueOrThrow throws the error of a failed result, so a corrupt stored value is loud")
    void valueOrThrowThrowsTheErrorOfAFailedResult() {
        ValidationError error = new ValidationError("bookId", "bookId must not be empty");
        Result<String, ValidationError> failed = Result.err(error);

        ValidationError thrown = Assertions.assertThrowsExactly(ValidationError.class, () -> Results.valueOrThrow(failed));

        Assertions.assertSame(error, thrown);
    }

    // C# Result.cs: an ok result reports isOk and holds its value.
    @Test
    @DisplayName("an ok result is ok and holds its value")
    void anOkResultIsOkAndHoldsItsValue() {
        Result<String, ValidationError> ok = Result.ok("book-1");

        Assertions.assertTrue(ok.isOk());
        Assertions.assertEquals("book-1", ok.value());
    }

    // C# Result.cs: a failed result reports not ok and holds its very error object.
    @Test
    @DisplayName("a failed result is not ok and holds its error")
    void aFailedResultIsNotOkAndHoldsItsError() {
        ValidationError error = new ValidationError("bookId", "bookId must not be empty");
        Result<String, ValidationError> failed = Result.err(error);

        Assertions.assertFalse(failed.isOk());
        Assertions.assertSame(error, failed.error());
    }

    // C# Result.cs: reading the value of a failed result throws "a failed result has no value".
    @Test
    @DisplayName("value of a failed result throws")
    void valueOfAFailedResultThrows() {
        Result<String, ValidationError> failed = Result.err(new ValidationError("bookId", "bookId must not be empty"));

        IllegalStateException thrown = Assertions.assertThrowsExactly(IllegalStateException.class, () -> failed.value());

        Assertions.assertEquals("a failed result has no value", thrown.getMessage());
    }

    // C# Result.cs: reading the error of an ok result throws "an ok result has no error".
    @Test
    @DisplayName("error of an ok result throws")
    void errorOfAnOkResultThrows() {
        Result<String, ValidationError> ok = Result.ok("book-1");

        IllegalStateException thrown = Assertions.assertThrowsExactly(IllegalStateException.class, () -> ok.error());

        Assertions.assertEquals("an ok result has no error", thrown.getMessage());
    }

    // C# Results.TrimmedNonEmpty: the input is trimmed.
    @Test
    @DisplayName("trimmedNonEmpty returns the trimmed text")
    void trimmedNonEmptyReturnsTheTrimmedText() {
        Result<String, ValidationError> result = Results.trimmedNonEmpty("bookId", "  book-1 \t");

        Assertions.assertTrue(result.isOk());
        Assertions.assertEquals("book-1", result.value());
    }

    // C# Results.TrimmedNonEmpty: blank input is rejected with the field name and "<field> must not be empty".
    @Test
    @DisplayName("trimmedNonEmpty rejects blank text naming the field")
    void trimmedNonEmptyRejectsBlankTextNamingTheField() {
        Result<String, ValidationError> result = Results.trimmedNonEmpty("bookId", "  \t ");

        Assertions.assertFalse(result.isOk());
        Assertions.assertEquals("bookId", result.error().field());
        Assertions.assertEquals("bookId must not be empty", result.error().getMessage());
    }

    // C# Results.TrimmedNonEmpty: empty input is blank too.
    @Test
    @DisplayName("trimmedNonEmpty rejects the empty text")
    void trimmedNonEmptyRejectsTheEmptyText() {
        Result<String, ValidationError> result = Results.trimmedNonEmpty("title", "");

        Assertions.assertFalse(result.isOk());
        Assertions.assertEquals("title", result.error().field());
        Assertions.assertEquals("title must not be empty", result.error().getMessage());
    }
}
