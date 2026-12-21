package library.tests.lending;

import java.util.function.Supplier;

// Lead-owned test double: ids "id-1", "id-2", ... in the order they are asked for (Node and C# CountingIds). One
// instance serves every module of a rig, so the ids a test pins depend on the order the modules ask.
final class LendingIds implements Supplier<String> {

    private int issued;

    @Override
    public String get() {
        issued++;
        return "id-" + issued;
    }
}
