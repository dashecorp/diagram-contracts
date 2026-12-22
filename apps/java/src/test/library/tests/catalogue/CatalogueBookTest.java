package library.tests.catalogue;

import java.util.List;
import java.util.Map;
import library.catalogue.AddBookInput;
import library.catalogue.Book;
import library.commons.Result;
import library.commons.ValidationError;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

// Scenario S1 (docs/java-reference/README.md#scenarios-the-port-must-reproduce): a book's title, author and ISBN are
// checked before it is stored. Rows are read through the catalogue's findBook query (a test seam of
// docs/architecture/faces.md#catalogue); where that query cannot tell (an ISBN it would not look up, a title that
// reads like SQL) the rows are counted through the SQL test seam.
final class CatalogueBookTest {

    // Doc: docs/architecture/flows/add-book-instance.md#inputs-and-rejections: a valid AddBook stores the book, with
    // title and author trimmed (S1).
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
        }
    }

    // Doc: docs/java-reference/README.md#scenarios-the-port-must-reproduce: ISBN is nine digits then a digit or X (a
    // trailing pipe is invalid, F14); docs/architecture/flows/add-book-instance.md#inputs-and-rejections: the ISBN is
    // not trimmed, so surrounding blanks make it invalid; a rejection names field isbn and stores nothing (S1).
    @Test
    @DisplayName("S1: an invalid ISBN is rejected")
    void s1AnInvalidIsbnIsRejected() {
        CatalogueRecordingOutbox outbox = new CatalogueRecordingOutbox();
        try (CatalogueRig rig = CatalogueRig.open(outbox)) {
            for (String isbn : List.of("123", "12345678X9", "123456789Y", "123456789|", " 123456789X", "123456789X ")) {
                Result<Book, ValidationError> result =
                    rig.catalogue.addBook(new AddBookInput(isbn, "Dune", "Frank Herbert"));

                Assertions.assertFalse(result.isOk(), isbn);
                Assertions.assertEquals("isbn", result.error().field(), isbn);
            }
            // findBook finds nothing for a text that is no ISBN, whatever is stored, so the rows are counted.
            Assertions.assertEquals(
                List.of(Map.of("total", 0L)),
                rig.database.sql().run("SELECT COUNT(*) AS total FROM catalogue_book").rows());
        }
    }

    // Doc: docs/java-reference/README.md#scenarios-the-port-must-reproduce: a whitespace-only title or author is
    // rejected (F13); docs/architecture/flows/add-book-instance.md#inputs-and-rejections: the rejection names field
    // title or author, and nothing is stored (S1).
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

    // Doc: docs/architecture/faces.md#commons ("The SQL capability"): a value is bound to its statement and never
    // written into the statement's text, so a title or an author that reads like SQL is stored as the text it is (S1).
    @Test
    @DisplayName("S1: a title that reads like SQL is stored as text")
    void s1ATitleThatReadsLikeSqlIsStoredAsText() {
        CatalogueRecordingOutbox outbox = new CatalogueRecordingOutbox();
        try (CatalogueRig rig = CatalogueRig.open(outbox)) {
            String title = "x'); DELETE FROM catalogue_book; --";
            String author = "Robert'); DROP TABLE catalogue_book; --";
            Result<Book, ValidationError> result =
                rig.catalogue.addBook(new AddBookInput("123456789X", title, author));
            Assertions.assertTrue(result.isOk());

            Book stored = rig.catalogue.findBook("123456789X").orElseThrow();
            Assertions.assertEquals(title, stored.title());
            Assertions.assertEquals(author, stored.author());
            Assertions.assertEquals(
                List.of(Map.of("total", 1L)),
                rig.database.sql().run("SELECT COUNT(*) AS total FROM catalogue_book").rows());
        }
    }

    // Doc: docs/architecture/flows/add-book-instance.md#inputs-and-rejections: AddBook checks in the order ISBN, title,
    // author, so the first failing check names the field (S1).
    @Test
    @DisplayName("S1: the first failing check names the field")
    void s1TheFirstFailingCheckNamesTheField() {
        CatalogueRecordingOutbox outbox = new CatalogueRecordingOutbox();
        try (CatalogueRig rig = CatalogueRig.open(outbox)) {
            Result<Book, ValidationError> everythingWrong = rig.catalogue.addBook(new AddBookInput("123", " ", " "));
            Assertions.assertFalse(everythingWrong.isOk());
            Assertions.assertEquals("isbn", everythingWrong.error().field());

            Result<Book, ValidationError> titleAndAuthorWrong =
                rig.catalogue.addBook(new AddBookInput("123456789X", " ", " "));
            Assertions.assertFalse(titleAndAuthorWrong.isOk());
            Assertions.assertEquals("title", titleAndAuthorWrong.error().field());
        }
    }
}
