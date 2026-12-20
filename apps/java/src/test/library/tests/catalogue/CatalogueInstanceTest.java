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

// Scenario S2 (docs/java-reference/README.md): a copy is added only for a known ISBN, with a known type and a branch.
// Rows are read through the catalogue's instancesOf query, not through SQL.
final class CatalogueInstanceTest {

    // C# CatalogueTests / Node catalogue.test.ts S2: the instance is stored with its type and branch, under the
    // returned id.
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
            Assertions.assertEquals(result.value().id(), stored.get(0).id());
        }
    }

    // C# CatalogueTests / Node catalogue.test.ts S2: type "Rare" is rejected with field "bookType"; no instance is
    // stored and nothing is published.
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

    // C# CatalogueTests / Node catalogue.test.ts S2: an unknown ISBN is the rejection UnknownIsbn naming it; nothing
    // is published.
    @Test
    @DisplayName("S2: an instance for an unknown ISBN is rejected")
    void s2AnInstanceForAnUnknownIsbnIsRejected() {
        CatalogueRecordingOutbox outbox = new CatalogueRecordingOutbox();
        try (CatalogueRig rig = CatalogueRig.open(outbox)) {
            Result<BookInstance, AddBookInstanceRejection> result =
                rig.catalogue.addBookInstance(new AddBookInstanceInput("0000000000", "Circulating", "branch-1"));

            Assertions.assertFalse(result.isOk());
            Assertions.assertEquals(new UnknownIsbn("0000000000"), result.error());
            Assertions.assertTrue(outbox.appended().isEmpty());
        }
    }

    // New (no C# or Node test): the branch is built with commons' LibraryBranchId, so a blank one is RejectedInput
    // with field "libraryBranchId"; nothing is stored or published (Node add-book-instance.ts validates it third).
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
}
