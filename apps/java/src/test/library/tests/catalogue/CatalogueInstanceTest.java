package library.tests.catalogue;

import java.util.List;
import library.catalogue.AddBookInstanceInput;
import library.catalogue.AddBookInstanceRejection;
import library.catalogue.BookInstance;
import library.catalogue.RejectedInput;
import library.catalogue.UnknownIsbn;
import library.commons.Result;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

// Scenario S2 (docs/java-reference/README.md#scenarios-the-port-must-reproduce): a copy is added only for a known
// ISBN, with a known type and a branch. Rows are read through the catalogue's instancesOf query (a test seam of
// docs/architecture/faces.md#catalogue), not through SQL.
final class CatalogueInstanceTest {

    // Doc: docs/architecture/faces.md#catalogue and docs/architecture/data.md: AddBookInstance gives the copy, stored
    // with its ISBN, type and branch (S2).
    @Test
    @DisplayName("S2: adding an instance stores it with its type and branch")
    void s2AddingAnInstanceStoresItWithItsTypeAndBranch() {
        CatalogueRecordingOutbox outbox = new CatalogueRecordingOutbox();
        try (CatalogueRig rig = CatalogueRig.open(outbox)) {
            rig.addSampleBook();
            Result<BookInstance, AddBookInstanceRejection> result =
                rig.catalogue.addBookInstance(new AddBookInstanceInput("123456789X", "Circulating", "branch-1"));
            Assertions.assertTrue(result.isOk());

            List<BookInstance> stored = rig.catalogue.instancesOf("123456789X");
            Assertions.assertEquals(1, stored.size());
            Assertions.assertEquals("123456789X", stored.get(0).isbn().value());
            Assertions.assertEquals("Circulating", stored.get(0).bookType().value());
            Assertions.assertEquals("branch-1", stored.get(0).libraryBranchId().value());
        }
    }

    // Doc: docs/architecture/flows/add-book-instance.md#inputs-and-rejections check 2: a copy type other than
    // Circulating or Restricted is invalid input naming bookType; a rejected AddBookInstance stores and publishes
    // nothing (S2).
    @Test
    @DisplayName("S2: an unknown copy type is rejected without adding an instance")
    void s2AnUnknownCopyTypeIsRejectedWithoutAddingAnInstance() {
        CatalogueRecordingOutbox outbox = new CatalogueRecordingOutbox();
        try (CatalogueRig rig = CatalogueRig.open(outbox)) {
            rig.addSampleBook();
            Result<BookInstance, AddBookInstanceRejection> result =
                rig.catalogue.addBookInstance(new AddBookInstanceInput("123456789X", "Rare", "branch-1"));

            Assertions.assertFalse(result.isOk());
            RejectedInput rejected = Assertions.assertInstanceOf(RejectedInput.class, result.error());
            Assertions.assertEquals("bookType", rejected.error().field());
            Assertions.assertTrue(rig.catalogue.instancesOf("123456789X").isEmpty());
            Assertions.assertTrue(outbox.appended().isEmpty());
        }
    }

    // Doc: docs/architecture/flows/add-book-instance.md#inputs-and-rejections check 4 and
    // docs/java-reference/README.md#scenarios-the-port-must-reproduce S2: an unknown ISBN is rejected, naming the
    // ISBN; nothing is stored or published.
    @Test
    @DisplayName("S2: an instance for an unknown ISBN is rejected")
    void s2AnInstanceForAnUnknownIsbnIsRejected() {
        CatalogueRecordingOutbox outbox = new CatalogueRecordingOutbox();
        try (CatalogueRig rig = CatalogueRig.open(outbox)) {
            Result<BookInstance, AddBookInstanceRejection> result =
                rig.catalogue.addBookInstance(new AddBookInstanceInput("0000000000", "Circulating", "branch-1"));

            Assertions.assertFalse(result.isOk());
            UnknownIsbn unknown = Assertions.assertInstanceOf(UnknownIsbn.class, result.error());
            Assertions.assertEquals("0000000000", unknown.isbn());
            Assertions.assertTrue(rig.catalogue.instancesOf("0000000000").isEmpty());
            Assertions.assertTrue(outbox.appended().isEmpty());
        }
    }

    // Doc: docs/architecture/flows/add-book-instance.md#inputs-and-rejections check 3: a library branch that is blank
    // after trimming is invalid input naming libraryBranchId; nothing is stored or published (S2).
    @Test
    @DisplayName("S2: a blank library branch is rejected without adding an instance")
    void s2ABlankLibraryBranchIsRejectedWithoutAddingAnInstance() {
        CatalogueRecordingOutbox outbox = new CatalogueRecordingOutbox();
        try (CatalogueRig rig = CatalogueRig.open(outbox)) {
            rig.addSampleBook();
            Result<BookInstance, AddBookInstanceRejection> result =
                rig.catalogue.addBookInstance(new AddBookInstanceInput("123456789X", "Circulating", "   "));

            Assertions.assertFalse(result.isOk());
            RejectedInput rejected = Assertions.assertInstanceOf(RejectedInput.class, result.error());
            Assertions.assertEquals("libraryBranchId", rejected.error().field());
            Assertions.assertTrue(rig.catalogue.instancesOf("123456789X").isEmpty());
            Assertions.assertTrue(outbox.appended().isEmpty());
        }
    }

    // Doc: docs/architecture/flows/add-book-instance.md#inputs-and-rejections: AddBookInstance runs its checks in the
    // order ISBN, copy type (spelt exactly), library branch, known ISBN, and the first failing one ends the command
    // (S2).
    @Test
    @DisplayName("S2: the first failing check decides the rejection")
    void s2TheFirstFailingCheckDecidesTheRejection() {
        CatalogueRecordingOutbox outbox = new CatalogueRecordingOutbox();
        try (CatalogueRig rig = CatalogueRig.open(outbox)) {
            rig.addSampleBook();

            Assertions.assertEquals("isbn", rejectedField(rig, "123", "Rare", "   "));
            Assertions.assertEquals("bookType", rejectedField(rig, "123456789X", "Rare", "   "));
            Assertions.assertEquals("bookType", rejectedField(rig, "123456789X", "circulating", "branch-1"));
            Assertions.assertEquals("libraryBranchId", rejectedField(rig, "0000000000", "Circulating", "   "));
            Assertions.assertEquals("bookType", rejectedField(rig, "0000000000", "Rare", "branch-1"));
            Assertions.assertTrue(outbox.appended().isEmpty());
        }
    }

    // Doc: docs/architecture/flows/add-book-instance.md#inputs-and-rejections check 3: the library branch is stored
    // trimmed (S2).
    @Test
    @DisplayName("S2: the library branch is stored trimmed")
    void s2TheLibraryBranchIsStoredTrimmed() {
        CatalogueRecordingOutbox outbox = new CatalogueRecordingOutbox();
        try (CatalogueRig rig = CatalogueRig.open(outbox)) {
            rig.addSampleBook();
            Result<BookInstance, AddBookInstanceRejection> result =
                rig.catalogue.addBookInstance(new AddBookInstanceInput("123456789X", "Restricted", "  branch-7 "));
            Assertions.assertTrue(result.isOk());

            List<BookInstance> stored = rig.catalogue.instancesOf("123456789X");
            Assertions.assertEquals(1, stored.size());
            Assertions.assertEquals("branch-7", stored.get(0).libraryBranchId().value());
        }
    }

    // The field an AddBookInstance rejects with; fails the test when the rejection is not invalid input.
    private static String rejectedField(CatalogueRig rig, String isbn, String bookType, String branch) {
        Result<BookInstance, AddBookInstanceRejection> result =
            rig.catalogue.addBookInstance(new AddBookInstanceInput(isbn, bookType, branch));
        Assertions.assertFalse(result.isOk());
        return Assertions.assertInstanceOf(RejectedInput.class, result.error()).error().field();
    }
}
