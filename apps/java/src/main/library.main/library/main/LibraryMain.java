package library.main;

import java.util.List;
import java.util.Map;
import library.catalogue.Catalogue;
import library.catalogue.CatalogueDatabase;
import library.catalogue.CatalogueDependencies;
import library.catalogue.CatalogueModule;
import library.commons.Bus;
import library.commons.Dispatcher;
import library.commons.ModulePorts;
import library.commons.OutboxStore;
import library.lending.Lending;
import library.lending.LendingDatabase;
import library.lending.LendingDependencies;
import library.lending.LendingModule;

// docs/architecture/faces.md "main": opens both databases, builds the bus, creates the modules, seals the
// bus and wires the dispatcher.
public final class LibraryMain {

    private static final String IN_MEMORY_LOCATION = ":memory:";
    private static final String CATALOGUE_MODULE = "catalogue";
    private static final String LENDING_MODULE = "lending";
    private static final int MAX_HANDLER_ATTEMPTS = 5;

    private LibraryMain() {
    }

    public static LibraryApp create(LibraryDependencies dependencies) {
        requireInMemoryLocation(dependencies.catalogueDatabase());
        requireInMemoryLocation(dependencies.lendingDatabase());
        CatalogueDatabase catalogueDatabase = CatalogueDatabase.openInMemory();
        try {
            LendingDatabase lendingDatabase = LendingDatabase.openInMemory();
            try {
                ModulePorts cataloguePorts = catalogueDatabase.ports();
                ModulePorts lendingPorts = lendingDatabase.ports();
                FlowLog flowLog = flowLog(dependencies);
                FlowLogRecorder recorder = new FlowLogRecorder(flowLog);
                Map<String, ModulePorts> modules = Map.of(
                    CATALOGUE_MODULE, cataloguePorts,
                    LENDING_MODULE, lendingPorts);
                Bus bus = Bus.create(modules);
                Lending lending = LendingModule.create(new LendingDependencies(
                    lendingDatabase, bus, dependencies.clock(), dependencies.ids(), recorder));
                Catalogue catalogue = CatalogueModule.create(new CatalogueDependencies(
                    catalogueDatabase, bus, dependencies.clock(), dependencies.ids(), recorder));
                bus.seal();
                Dispatcher dispatcher = Dispatcher.create(
                    bus, dependencies.clock(), MAX_HANDLER_ATTEMPTS, recorder);
                List<OutboxStore> outboxes =
                    List.of(cataloguePorts.outbox(), lendingPorts.outbox());
                return new LibraryApp(
                    catalogue,
                    lending,
                    dispatcher,
                    catalogueDatabase,
                    lendingDatabase,
                    outboxes,
                    flowLog,
                    recorder);
            } catch (RuntimeException error) {
                lendingDatabase.close();
                throw error;
            }
        } catch (RuntimeException error) {
            catalogueDatabase.close();
            throw error;
        }
    }

    // docs/architecture/faces.md "main": a null log directory leaves the app without flow recording.
    private static FlowLog flowLog(LibraryDependencies dependencies) {
        if (dependencies.flowLogDirectory() == null) {
            return null;
        }
        return new FlowLog(dependencies.flowLogDirectory());
    }

    // docs/architecture/faces.md "Java names": a location other than ":memory:" is refused until the
    // file database is built.
    private static void requireInMemoryLocation(String location) {
        if (!IN_MEMORY_LOCATION.equals(location)) {
            throw new IllegalArgumentException(
                "database location must be " + IN_MEMORY_LOCATION
                    + " until the file database is built: " + location);
        }
    }
}
