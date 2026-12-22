package library.main;

import java.util.function.LongSupplier;
import java.util.function.Supplier;

// docs/architecture/faces.md "main" and "Java names": the composition root's inputs.
public record LibraryDependencies(
    String catalogueDatabase,
    String lendingDatabase,
    LongSupplier clock,
    Supplier<String> ids,
    String flowLogDirectory) {
}
