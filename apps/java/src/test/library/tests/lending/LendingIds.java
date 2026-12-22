package library.tests.lending;

import java.util.function.Supplier;

// Lead-owned test double: ids "id-1", "id-2", ... in the order they are asked for. One
// instance serves every module of a rig. The order ids are drawn in is not contract (docs/architecture/events.md#envelope-rules),
// so no test pins an id numeral.
final class LendingIds implements Supplier<String> {

    private int issued;

    @Override
    public String get() {
        issued++;
        return "id-" + issued;
    }
}
