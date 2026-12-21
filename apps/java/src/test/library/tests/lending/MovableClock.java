package library.tests.lending;

import java.util.function.LongSupplier;

// Lead-owned test double: a clock that stands still until a test moves it (Node and C# FakeClock). The lending rig
// starts it at 1000, the library rig at 1_000_000.
final class MovableClock implements LongSupplier {

    private long now;

    MovableClock(long start) {
        this.now = start;
    }

    @Override
    public long getAsLong() {
        return now;
    }

    void advance(long milliseconds) {
        now += milliseconds;
    }
}
