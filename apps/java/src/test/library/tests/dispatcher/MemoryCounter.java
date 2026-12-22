package library.tests.dispatcher;

// Lead-owned test double: a counter store. Inside a MemoryTransaction an increment is rolled back with the work; outside
// one it simply counts (the tests use it to count handler runs).
final class MemoryCounter implements MemoryState {

    private long current;

    void increment() {
        current++;
    }

    long value() {
        return current;
    }

    @Override
    public Object snapshot() {
        return Long.valueOf(current);
    }

    @Override
    public void restore(Object state) {
        current = ((Long) state).longValue();
    }
}
