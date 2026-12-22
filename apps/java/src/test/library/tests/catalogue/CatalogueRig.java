package library.tests.catalogue;

import java.util.Map;
import java.util.function.LongSupplier;
import library.catalogue.AddBookInput;
import library.catalogue.Book;
import library.catalogue.Catalogue;
import library.catalogue.CatalogueDatabase;
import library.catalogue.CatalogueDependencies;
import library.catalogue.CatalogueModule;
import library.commons.Bus;
import library.commons.ModulePortSet;
import library.commons.OutboxStore;
import library.commons.Result;
import library.commons.ValidationError;
import org.junit.jupiter.api.Assertions;

// Lead-owned test helper: one catalogue over its own in-memory database, wired as docs/architecture/faces.md#main
// wires the modules (a sealed bus holding only the catalogue module, a clock fixed at 1000, ids "id-1", "id-2", ...;
// tests must not depend on the numerals). The caller passes
// the outbox the bus uses, so a test can record what is published or make the append fail. Each test closes its rig
// with try-with-resources, because the tests may not use lifecycle hooks.
final class CatalogueRig implements AutoCloseable {

    static final long NOW = 1000L;
    static final String SAMPLE_ISBN = "123456789X";

    final CatalogueDatabase database;
    final Bus bus;
    final Catalogue catalogue;

    private CatalogueRig(CatalogueDatabase database, Bus bus, Catalogue catalogue) {
        this.database = database;
        this.bus = bus;
        this.catalogue = catalogue;
    }

    static CatalogueRig open(OutboxStore outbox) {
        CatalogueDatabase database = CatalogueDatabase.openInMemory();
        Bus bus = Bus.create(Map.of(
            "catalogue",
            new ModulePortSet(
                database.ports().manifest(), outbox, database.ports().receipts(), database.ports().transaction())));
        bus.seal();
        LongSupplier clock = () -> NOW;
        CountingIds ids = new CountingIds();
        Catalogue catalogue = CatalogueModule.create(new CatalogueDependencies(database, bus, clock, ids));
        return new CatalogueRig(database, bus, catalogue);
    }

    // Adds the sample book (id-1) and checks it was accepted.
    void addSampleBook() {
        Result<Book, ValidationError> result =
            catalogue.addBook(new AddBookInput(SAMPLE_ISBN, "Domain-Driven Design", "Eric Evans"));
        Assertions.assertTrue(result.isOk());
    }

    @Override
    public void close() {
        database.close();
    }
}
