package library.tests.lending;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import library.catalogue.AddBookInput;
import library.catalogue.AddBookInstanceInput;
import library.catalogue.AddBookInstanceRejection;
import library.catalogue.Book;
import library.catalogue.BookId;
import library.catalogue.BookInstance;
import library.catalogue.Catalogue;
import library.catalogue.CatalogueDatabase;
import library.catalogue.CatalogueDependencies;
import library.catalogue.CatalogueModule;
import library.commons.Bus;
import library.commons.ModulePortSet;
import library.commons.ModulePorts;
import library.commons.OutboxEntry;
import library.commons.Result;
import library.commons.ValidationError;
import library.lending.Lending;
import library.lending.LendingDatabase;
import library.lending.LendingDependencies;
import library.lending.LendingModule;
import library.lending.patron.BookPlacedOnHold;
import library.lending.patron.CreatePatronInput;
import library.lending.patron.PatronId;
import library.lending.patron.PatronType;
import library.lending.patron.PlaceOnHoldInput;
import library.lending.patron.PlaceOnHoldRejection;
import org.junit.jupiter.api.Assertions;

// Lead-owned test helper: catalogue and lending on ONE bus, each over its own in-memory database, sharing one clock
// (starting at 1_000_000) and one ids supplier, as Node's openTestLibrary does. Both outboxes are wrapped in recording
// outboxes over the real ones that write one shared log, and the pump delivers that log, so an event the catalogue
// appends reaches lending's handlers. Lending is created before the bus is sealed (its handlers are checked by seal());
// the catalogue is created after, as the catalogue tests do. Each test closes its rig with try-with-resources.
final class LibraryRig implements AutoCloseable {

    static final long START = 1_000_000L;

    final CatalogueDatabase catalogueDatabase;
    final LendingDatabase lendingDatabase;
    final Bus bus;
    final MovableClock clock;
    final LendingIds ids;
    final Catalogue catalogue;
    final Lending lending;
    final List<OutboxEntry> log;
    final LendingTestPump pump;

    private LibraryRig(
        CatalogueDatabase catalogueDatabase,
        LendingDatabase lendingDatabase,
        Bus bus,
        MovableClock clock,
        LendingIds ids,
        Catalogue catalogue,
        Lending lending,
        List<OutboxEntry> log,
        LendingTestPump pump) {
        this.catalogueDatabase = catalogueDatabase;
        this.lendingDatabase = lendingDatabase;
        this.bus = bus;
        this.clock = clock;
        this.ids = ids;
        this.catalogue = catalogue;
        this.lending = lending;
        this.log = log;
        this.pump = pump;
    }

    static LibraryRig open() {
        CatalogueDatabase catalogueDatabase = CatalogueDatabase.openInMemory();
        LendingDatabase lendingDatabase = LendingDatabase.openInMemory();
        List<OutboxEntry> log = new ArrayList<>();
        Map<String, ModulePorts> modules = new HashMap<>();
        modules.put(
            "catalogue",
            new ModulePortSet(
                catalogueDatabase.ports().manifest(),
                new LendingRecordingOutbox(catalogueDatabase.ports().outbox(), log),
                catalogueDatabase.ports().receipts(),
                catalogueDatabase.ports().transaction()));
        modules.put(
            "lending",
            new ModulePortSet(
                lendingDatabase.ports().manifest(),
                new LendingRecordingOutbox(lendingDatabase.ports().outbox(), log),
                lendingDatabase.ports().receipts(),
                lendingDatabase.ports().transaction()));
        Bus bus = Bus.create(modules);
        MovableClock clock = new MovableClock(START);
        LendingIds ids = new LendingIds();
        Lending lending = LendingModule.create(new LendingDependencies(lendingDatabase, bus, clock, ids));
        bus.seal();
        Catalogue catalogue = CatalogueModule.create(new CatalogueDependencies(catalogueDatabase, bus, clock, ids));
        return new LibraryRig(
            catalogueDatabase, lendingDatabase, bus, clock, ids, catalogue, lending, log, new LendingTestPump(bus, log));
    }

    // AddBook then AddBookInstance, both checked to be accepted; returns the copy's id (the instance id, which
    // lending knows the copy by). Nothing is delivered to lending yet.
    BookId addCopy(String isbn, String bookType, String branch) {
        Result<Book, ValidationError> book =
            catalogue.addBook(new AddBookInput(isbn, "Domain-Driven Design", "Eric Evans"));
        Assertions.assertTrue(book.isOk());
        Result<BookInstance, AddBookInstanceRejection> instance =
            catalogue.addBookInstance(new AddBookInstanceInput(isbn, bookType, branch));
        Assertions.assertTrue(instance.isOk());
        return instance.value().id();
    }

    PatronId createPatron(PatronType type) {
        return lending.createPatron(new CreatePatronInput(type)).patronId();
    }

    Result<BookPlacedOnHold, PlaceOnHoldRejection> placeHold(PatronId patron, BookId copy, Long holdDays) {
        return lending.placeOnHold(new PlaceOnHoldInput(patron, copy, holdDays));
    }

    @Override
    public void close() {
        lendingDatabase.close();
        catalogueDatabase.close();
    }
}
