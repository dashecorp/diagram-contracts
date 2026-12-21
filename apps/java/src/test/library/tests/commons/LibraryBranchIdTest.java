package library.tests.commons;

import library.commons.LibraryBranchId;
import library.commons.Result;
import library.commons.ValidationError;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

// The LibraryBranchId value type of the shared kernel (docs/architecture/modules.md). No C# or Node test exists; these
// cases are new and follow C# LibraryBranchId.Of.
final class LibraryBranchIdTest {

    // C# LibraryBranchId.Of: valid input is trimmed and branded.
    @Test
    @DisplayName("of trims the input and keeps the value")
    void ofTrimsTheInputAndKeepsTheValue() {
        Result<LibraryBranchId, ValidationError> result = LibraryBranchId.of("  branch-1 ");

        Assertions.assertTrue(result.isOk());
        Assertions.assertEquals("branch-1", result.value().value());
    }

    // C# LibraryBranchId.Of: blank input is rejected through trimmedNonEmpty with the field name "libraryBranchId".
    @Test
    @DisplayName("of rejects blank input naming libraryBranchId")
    void ofRejectsBlankInputNamingLibraryBranchId() {
        Result<LibraryBranchId, ValidationError> result = LibraryBranchId.of("   ");

        Assertions.assertFalse(result.isOk());
        Assertions.assertEquals("libraryBranchId", result.error().field());
        Assertions.assertEquals("libraryBranchId must not be empty", result.error().getMessage());
    }

    // C# LibraryBranchId is a record: two ids with the same value are equal and hash alike, after trimming.
    @Test
    @DisplayName("two ids with the same value are equal")
    void twoIdsWithTheSameValueAreEqual() {
        LibraryBranchId first = LibraryBranchId.of("branch-1").value();
        LibraryBranchId second = LibraryBranchId.of(" branch-1 ").value();

        Assertions.assertEquals(first, second);
        Assertions.assertEquals(first.hashCode(), second.hashCode());
    }

    // C# LibraryBranchId is a record: ids with different values are not equal.
    @Test
    @DisplayName("ids with different values are not equal")
    void idsWithDifferentValuesAreNotEqual() {
        LibraryBranchId first = LibraryBranchId.of("branch-1").value();
        LibraryBranchId second = LibraryBranchId.of("branch-2").value();

        Assertions.assertNotEquals(first, second);
    }

    // C# LibraryBranchId.ToString: the text form is the value.
    @Test
    @DisplayName("toString is the value")
    void toStringIsTheValue() {
        LibraryBranchId id = LibraryBranchId.of("branch-1").value();

        Assertions.assertEquals("branch-1", id.toString());
    }
}
