package library.tests.commons;

import library.commons.LibraryBranchId;
import library.commons.Result;
import library.commons.ValidationError;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

// The LibraryBranchId value type of the shared kernel (docs/architecture/faces.md#commons, docs/architecture/modules.md).
final class LibraryBranchIdTest {

    // Doc: docs/architecture/faces.md#commons: Library branch id takes text and gives the id, trimmed.
    @Test
    @DisplayName("of trims the input and keeps the value")
    void ofTrimsTheInputAndKeepsTheValue() {
        Result<LibraryBranchId, ValidationError> result = LibraryBranchId.of("  branch-1 ");

        Assertions.assertTrue(result.isOk());
        Assertions.assertEquals("branch-1", result.value().value());
    }

    // Doc: docs/architecture/faces.md#commons: a blank text is invalid input naming the field (libraryBranchId, as in the catalogue flow rejections).
    @Test
    @DisplayName("of rejects blank input naming libraryBranchId")
    void ofRejectsBlankInputNamingLibraryBranchId() {
        Result<LibraryBranchId, ValidationError> result = LibraryBranchId.of("   ");

        Assertions.assertFalse(result.isOk());
        Assertions.assertEquals("libraryBranchId", result.error().field());
    }

    // Doc: docs/architecture/faces.md#module-faces: two values of one id type with the same text are the same value.
    @Test
    @DisplayName("two ids with the same text are the same value")
    void twoIdsWithTheSameTextAreTheSameValue() {
        LibraryBranchId first = LibraryBranchId.of("branch-1").value();
        LibraryBranchId second = LibraryBranchId.of(" branch-1 ").value();
        LibraryBranchId other = LibraryBranchId.of("branch-2").value();

        Assertions.assertEquals(first, second);
        Assertions.assertEquals(first.hashCode(), second.hashCode());
        Assertions.assertNotEquals(first, other);
    }
}
