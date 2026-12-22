package library.lending;

import java.util.function.LongSupplier;
import java.util.function.Supplier;
import library.commons.Bus;

// faces.md, Java names: the lending module's dependencies (database, bus, clock and id supplier).
public record LendingDependencies(
        LendingDatabase database,
        Bus bus,
        LongSupplier clock,
        Supplier<String> ids) {
}
