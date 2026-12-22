package library.tests.catalogue;

import java.util.List;
import library.catalogue.AddBookInput;
import library.catalogue.AddBookInstanceInput;
import library.catalogue.AddBookInstanceRejection;
import library.catalogue.Book;
import library.catalogue.BookId;
import library.catalogue.BookInstance;
import library.catalogue.BookType;
import library.catalogue.Isbn;
import library.commons.Result;
import library.commons.ValidationError;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

// The catalogue's value types (the conventions of docs/architecture/faces.md#module-faces and the "Values" row of its
// Java names): what of takes and refuses, and that two values with the same text are the same value. No S-id.
final class CatalogueValuesTest {

    // Doc: docs/architecture/faces.md#module-faces: an id is text, trimmed, and not blank after trimming; a value type
    // that holds one refuses a blank. docs/architecture/flows/add-book-instance.md#inputs-and-rejections: the
    // rejection names bookId.
    @Test
    @DisplayName("Values: a book id is trimmed, and a blank one is refused naming bookId")
    void valuesABookIdIsTrimmedAndABlankOneIsRefusedNamingBookId() {
        Result<BookId, ValidationError> trimmed = BookId.of("  book-1 ");
        Assertions.assertTrue(trimmed.isOk());
        Assertions.assertEquals("book-1", trimmed.value().value());

        Result<BookId, ValidationError> blank = BookId.of("   ");
        Assertions.assertFalse(blank.isOk());
        Assertions.assertEquals("bookId", blank.error().field());
    }

    // Doc: docs/architecture/flows/add-book-instance.md#inputs-and-rejections: the ISBN is not trimmed and the copy
    // type is spelt exactly; docs/architecture/faces.md#java-names: each value has of(String) returning a result,
    // with value(). A refusal names isbn or bookType.
    @Test
    @DisplayName("Values: an ISBN and a copy type keep their text, and a wrong one is refused naming its field")
    void valuesAnIsbnAndACopyTypeKeepTheirTextAndAWrongOneIsRefusedNamingItsField() {
        Result<Isbn, ValidationError> isbn = Isbn.of("123456789X");
        Assertions.assertTrue(isbn.isOk());
        Assertions.assertEquals("123456789X", isbn.value().value());

        Result<Isbn, ValidationError> blankBeforeIsbn = Isbn.of(" 123456789X");
        Assertions.assertFalse(blankBeforeIsbn.isOk());
        Assertions.assertEquals("isbn", blankBeforeIsbn.error().field());

        Result<BookType, ValidationError> bookType = BookType.of("Restricted");
        Assertions.assertTrue(bookType.isOk());
        Assertions.assertEquals("Restricted", bookType.value().value());

        Result<BookType, ValidationError> lowerCase = BookType.of("restricted");
        Assertions.assertFalse(lowerCase.isOk());
        Assertions.assertEquals("bookType", lowerCase.error().field());
    }

    // Doc: docs/architecture/faces.md#module-faces: two values of the same type with the same text are the same
    // value.
    @Test
    @DisplayName("Values: two values with the same text are the same value")
    void valuesTwoValuesWithTheSameTextAreTheSameValue() {
        BookId firstId = BookId.of("book-1").value();
        BookId secondId = BookId.of(" book-1 ").value();
        Assertions.assertEquals(firstId, secondId);
        Assertions.assertEquals(firstId.hashCode(), secondId.hashCode());
        Assertions.assertNotEquals(firstId, BookId.of("book-2").value());

        Isbn firstIsbn = Isbn.of("123456789X").value();
        Isbn secondIsbn = Isbn.of("123456789X").value();
        Assertions.assertEquals(firstIsbn, secondIsbn);
        Assertions.assertEquals(firstIsbn.hashCode(), secondIsbn.hashCode());
        Assertions.assertNotEquals(firstIsbn, Isbn.of("1234567890").value());

        BookType firstType = BookType.of("Circulating").value();
        BookType secondType = BookType.of("Circulating").value();
        Assertions.assertEquals(firstType, secondType);
        Assertions.assertEquals(firstType.hashCode(), secondType.hashCode());
        Assertions.assertNotEquals(firstType, BookType.of("Restricted").value());
    }

    // Doc: docs/architecture/faces.md#module-faces: results that hold values compare by their contents, so the book
    // and the copy that a command gives equal the ones read back from the catalogue's database.
    @Test
    @DisplayName("Values: a stored book and a stored copy equal the ones the commands gave")
    void valuesAStoredBookAndAStoredCopyEqualTheOnesTheCommandsGave() {
        CatalogueRecordingOutbox outbox = new CatalogueRecordingOutbox();
        try (CatalogueRig rig = CatalogueRig.open(outbox)) {
            Result<Book, ValidationError> book =
                rig.catalogue.addBook(new AddBookInput("123456789X", "Dune", "Frank Herbert"));
            Assertions.assertTrue(book.isOk());
            Assertions.assertEquals(book.value(), rig.catalogue.findBook("123456789X").orElseThrow());

            Result<BookInstance, AddBookInstanceRejection> copy =
                rig.catalogue.addBookInstance(new AddBookInstanceInput("123456789X", "Circulating", " branch-1 "));
            Assertions.assertTrue(copy.isOk());
            Assertions.assertEquals(List.of(copy.value()), rig.catalogue.instancesOf("123456789X"));
        }
    }
}
