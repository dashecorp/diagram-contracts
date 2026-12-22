package library.lending;

import java.util.function.LongSupplier;
import java.util.function.Supplier;
import library.commons.Bus;
import library.commons.FlowRecorder;

// faces.md, Java names: the lending module's dependencies (database, bus, clock, id supplier and flow recorder).
public record LendingDependencies(
        LendingDatabase database,
        Bus bus,
        LongSupplier clock,
        Supplier<String> ids,
        FlowRecorder recorder) {

    public LendingDependencies(
            LendingDatabase database,
            Bus bus,
            LongSupplier clock,
            Supplier<String> ids) {
        this(database, bus, clock, ids, FlowRecorder.none());
    }
}
