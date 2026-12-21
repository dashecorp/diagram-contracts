package library.tests.catalogue;

import java.util.function.Supplier;

// Lead-owned test double: ids "id-1", "id-2", ... in the order they are asked for; tests check that ids are
// distinct, never the numerals.
final class CountingIds implements Supplier<String> {

    private int issued;

    @Override
    public String get() {
        issued++;
        return "id-" + issued;
    }
}
