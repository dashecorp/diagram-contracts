package library.tests.main;

import java.util.function.Supplier;

// Lead-owned test double: ids "id-1", "id-2", ... in the order they are asked for (Node and C# CountingIds). One
// instance serves both modules of a main rig.
final class NumberedIds implements Supplier<String> {

    private int issued;

    @Override
    public String get() {
        issued++;
        return "id-" + issued;
    }
}
