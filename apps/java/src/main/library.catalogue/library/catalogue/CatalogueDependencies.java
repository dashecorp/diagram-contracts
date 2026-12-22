package library.catalogue;

import java.util.function.LongSupplier;
import java.util.function.Supplier;
import library.commons.Bus;

// faces.md, Java names: the catalogue's own database, the bus, the clock and the id supplier.
public record CatalogueDependencies(
        CatalogueDatabase database, Bus bus, LongSupplier clock, Supplier<String> ids) {
}
