package library.tests.commons;

import java.util.Set;
import library.commons.Result;
import library.commons.Results;
import library.commons.ValidationError;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

// The shared kernel's Result and required text (docs/architecture/faces.md#commons). The exact words of an error are
// not contract (D113), so a test checks the field a rejection names, not its message.
final class ResultTest {

    // Doc: docs/architecture/faces.md#java-names: Results.valueOrThrow gives the value of an ok result.
    @Test
    @DisplayName("valueOrThrow returns the value of an ok result")
    void valueOrThrowReturnsTheValueOfAnOkResult() {
        Result<String, ValidationError> ok = Result.ok("book-1");

        Assertions.assertEquals("book-1", Results.valueOrThrow(ok));
    }

    // Doc: docs/architecture/faces.md#java-names: Results.valueOrThrow on a failed result throws, so a corrupt stored value is loud.
    @Test
    @DisplayName("valueOrThrow throws for a failed result, so a corrupt stored value is loud")
    void valueOrThrowThrowsForAFailedResult() {
        Result<String, ValidationError> failed = Result.err(new ValidationError("bookId", "rejected"));

        Assertions.assertThrows(Exception.class, () -> Results.valueOrThrow(failed));
    }

    // Doc: docs/architecture/faces.md#commons: Result is ok with its value.
    @Test
    @DisplayName("an ok result is ok and holds its value")
    void anOkResultIsOkAndHoldsItsValue() {
        Result<String, ValidationError> ok = Result.ok("book-1");

        Assertions.assertTrue(ok.isOk());
        Assertions.assertEquals("book-1", ok.value());
    }

    // Doc: docs/architecture/faces.md#commons: Result is an error with its rejection (a ValidationError names its field).
    @Test
    @DisplayName("a failed result is not ok and holds its error")
    void aFailedResultIsNotOkAndHoldsItsError() {
        ValidationError error = new ValidationError("bookId", "rejected");
        Result<String, ValidationError> failed = Result.err(error);

        Assertions.assertFalse(failed.isOk());
        Assertions.assertSame(error, failed.error());
        Assertions.assertEquals("bookId", failed.error().field());
    }

    // Doc: docs/architecture/faces.md#commons: a Result is the value or the rejection, never both; the value of a failed result is not readable.
    @Test
    @DisplayName("value of a failed result throws")
    void valueOfAFailedResultThrows() {
        Result<String, ValidationError> failed = Result.err(new ValidationError("bookId", "rejected"));

        Assertions.assertThrows(RuntimeException.class, () -> failed.value());
    }

    // Doc: docs/architecture/faces.md#commons: a Result is the value or the rejection, never both; the error of an ok result is not readable.
    @Test
    @DisplayName("error of an ok result throws")
    void errorOfAnOkResultThrows() {
        Result<String, ValidationError> ok = Result.ok("book-1");

        Assertions.assertThrows(RuntimeException.class, () -> ok.error());
    }

    // Doc: docs/architecture/faces.md#commons: Trim a required text gives the trimmed text.
    @Test
    @DisplayName("trimmedNonEmpty returns the trimmed text")
    void trimmedNonEmptyReturnsTheTrimmedText() {
        Result<String, ValidationError> result = Results.trimmedNonEmpty("bookId", "  book-1 \t");

        Assertions.assertTrue(result.isOk());
        Assertions.assertEquals("book-1", result.value());
    }

    // Doc: docs/architecture/faces.md#commons: Whitespace is exactly the 25 characters with Unicode's White_Space property (D122): a non-breaking space is trimmed; U+FEFF, U+200B, U+180E and U+001C to U+001F are not whitespace and stay.
    @Test
    @DisplayName("trimmedNonEmpty removes exactly the characters of Unicode's White_Space set")
    void trimmedNonEmptyRemovesExactlyTheCharactersOfUnicodesWhiteSpaceSet() {
        Set<Integer> whitespace = Set.of(
            0x0009, 0x000A, 0x000B, 0x000C, 0x000D, 0x0020, 0x0085, 0x00A0, 0x1680,
            0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2007, 0x2008, 0x2009, 0x200A,
            0x2028, 0x2029, 0x202F, 0x205F, 0x3000);
        Assertions.assertEquals(25, whitespace.size());
        // Every UTF-16 unit but the surrogates, which are not characters on their own.
        for (int unit = 0; unit <= 0xFFFF; unit++) {
            if (unit >= 0xD800 && unit <= 0xDFFF) {
                continue;
            }
            String character = String.valueOf((char) unit);
            String wrapped = character + "book-1" + character;
            Result<String, ValidationError> around = Results.trimmedNonEmpty("bookId", wrapped);
            Result<String, ValidationError> alone = Results.trimmedNonEmpty("bookId", character);
            boolean isWhitespace = whitespace.contains(unit);
            String label = "U+" + Integer.toHexString(unit);
            Assertions.assertTrue(around.isOk(), label);
            // Whitespace is trimmed and a text of only it is blank; any other character stays and is a text.
            Assertions.assertEquals(isWhitespace ? "book-1" : wrapped, around.value(), label);
            Assertions.assertEquals(!isWhitespace, alone.isOk(), "a text of only " + label);
        }
        // Named, because each platform's own trim gets at least one of them wrong.
        for (int kept : new int[] {0x001C, 0x001F, 0x180E, 0x200B, 0x2060, 0xFEFF}) {
            String text = (char) kept + "book-1" + (char) kept;
            Assertions.assertEquals(text, Results.trimmedNonEmpty("bookId", text).value(), "U+" + Integer.toHexString(kept));
        }
        for (int trimmed : new int[] {0x0085, 0x00A0, 0x2007, 0x202F}) {
            String text = (char) trimmed + "book-1" + (char) trimmed;
            Assertions.assertEquals("book-1", Results.trimmedNonEmpty("bookId", text).value(), "U+" + Integer.toHexString(trimmed));
        }

        String noBreakSpace = String.valueOf((char) 0x00A0);
        String nextLine = String.valueOf((char) 0x0085);
        Result<String, ValidationError> inside =
            Results.trimmedNonEmpty("title", noBreakSpace + " The" + noBreakSpace + "Hobbit " + nextLine);
        Assertions.assertTrue(inside.isOk());
        Assertions.assertEquals("The" + noBreakSpace + "Hobbit", inside.value());
    }

    // Doc: docs/architecture/faces.md#commons: a text that is blank after trimming is invalid input naming the field.
    @Test
    @DisplayName("trimmedNonEmpty rejects blank text naming the field")
    void trimmedNonEmptyRejectsBlankTextNamingTheField() {
        Result<String, ValidationError> result = Results.trimmedNonEmpty("bookId", "  \t ");

        Assertions.assertFalse(result.isOk());
        Assertions.assertEquals("bookId", result.error().field());
    }

    // Doc: docs/architecture/faces.md#commons: an empty text is blank after trimming, so it is refused naming the field.
    @Test
    @DisplayName("trimmedNonEmpty rejects the empty text")
    void trimmedNonEmptyRejectsTheEmptyText() {
        Result<String, ValidationError> result = Results.trimmedNonEmpty("title", "");

        Assertions.assertFalse(result.isOk());
        Assertions.assertEquals("title", result.error().field());
    }

    // Doc: docs/architecture/faces.md#module-faces: results that hold the same values compare by their contents.
    @Test
    @DisplayName("results with the same contents are equal, and an ok result differs from a failed one")
    void resultsCompareByTheirContents() {
        Result<String, ValidationError> first = Result.ok("book-1");
        Result<String, ValidationError> second = Result.ok("book-1");
        Result<String, ValidationError> other = Result.ok("book-2");
        Result<String, ValidationError> failed = Result.err(new ValidationError("bookId", "rejected"));
        Result<String, ValidationError> failedAgain = Result.err(new ValidationError("bookId", "rejected"));

        Assertions.assertEquals(first, second);
        Assertions.assertEquals(first.hashCode(), second.hashCode());
        Assertions.assertNotEquals(first, other);
        Assertions.assertEquals(failed, failedAgain);
        Assertions.assertEquals(failed.hashCode(), failedAgain.hashCode());
        Assertions.assertNotEquals(first, failed);
    }
}
