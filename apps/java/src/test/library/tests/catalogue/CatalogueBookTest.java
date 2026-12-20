package library.tests.catalogue;

import java.util.List;
import library.catalogue.AddBookInput;
import library.catalogue.Book;
import library.commons.Result;
import library.commons.ValidationError;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

// Scenario S1 (docs/java-reference/README.md): a book's title, author and ISBN are checked before it is stored. Rows
// are read through the catalogue's findBook query, not through SQL.
final class CatalogueBookTest {

    // C# CatalogueTests / Node catalogue.test.ts S1: the book is stored with its title and author trimmed.
    @Test
    @DisplayName("S1: adding a book persists it")
    void s1AddingABookPersistsIt() {
        CatalogueRecordingOutbox outbox = new CatalogueRecordingOutbox();
        try (CatalogueRig rig = CatalogueRig.open(outbox)) {
            Result<Book, ValidationError> result =
                rig.catalogue.addBook(new AddBookInput("123456789X", "  Domain-Driven Design  ", " Eric Evans "));
            Assertions.assertTrue(result.isOk());

            Book stored = rig.catalogue.findBook("123456789X").orElseThrow();
            Assertions.assertEquals("123456789X", stored.isbn().value());
            Assertions.assertEquals("Domain-Driven Design", stored.title());
            Assertions.assertEquals("Eric Evans", stored.author());
            Assertions.assertEquals(result.value().id(), stored.id());
        }
    }

    // C# CatalogueTests / Node catalogue.test.ts S1: too short, X not last, bad last character and a pipe (F14) all
    // fail with field "isbn", and nothing is stored.
    @Test
    @DisplayName("S1: an invalid ISBN is rejected")
    void s1AnInvalidIsbnIsRejected() {
        CatalogueRecordingOutbox outbox = new CatalogueRecordingOutbox();
        try (CatalogueRig rig = CatalogueRig.open(outbox)) {
            for (String isbn : List.of("123", "12345678X9", "123456789Y", "123456789|")) {
                Result<Book, ValidationError> result =
                    rig.catalogue.addBook(new AddBookInput(isbn, "Dune", "Frank Herbert"));

                Assertions.assertFalse(result.isOk(), isbn);
                Assertions.assertEquals("isbn", result.error().field(), isbn);
                Assertions.assertTrue(rig.catalogue.findBook(isbn).isEmpty(), isbn);
            }
        }
    }

    // C# CatalogueTests / Node catalogue.test.ts S1: a whitespace-only title (F13) and author are rejected with their
    // own field names, and nothing is stored.
    @Test
    @DisplayName("S1: a blank title or author is rejected")
    void s1ABlankTitleOrAuthorIsRejected() {
        CatalogueRecordingOutbox outbox = new CatalogueRecordingOutbox();
        try (CatalogueRig rig = CatalogueRig.open(outbox)) {
            Result<Book, ValidationError> blankTitle =
                rig.catalogue.addBook(new AddBookInput("123456789X", "   ", "Frank Herbert"));
            Assertions.assertFalse(blankTitle.isOk());
            Assertions.assertEquals("title", blankTitle.error().field());

            Result<Book, ValidationError> blankAuthor =
                rig.catalogue.addBook(new AddBookInput("123456789X", "Dune", "\t"));
            Assertions.assertFalse(blankAuthor.isOk());
            Assertions.assertEquals("author", blankAuthor.error().field());

            Assertions.assertTrue(rig.catalogue.findBook("123456789X").isEmpty());
        }
    }
}
