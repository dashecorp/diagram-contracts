package library.catalogue;

import java.util.function.LongSupplier;
import java.util.function.Supplier;
import library.commons.Bus;
import library.commons.FlowRecorder;

// faces.md, Java names: the catalogue's own database, the bus, the clock, the id supplier and its flow recorder.
public record CatalogueDependencies(
        CatalogueDatabase database,
        Bus bus,
        LongSupplier clock,
        Supplier<String> ids,
        FlowRecorder recorder) {

    public CatalogueDependencies(
            CatalogueDatabase database, Bus bus, LongSupplier clock, Supplier<String> ids) {
        this(database, bus, clock, ids, FlowRecorder.none());
    }
}
