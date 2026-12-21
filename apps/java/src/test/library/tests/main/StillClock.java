package library.tests.main;

import java.util.function.LongSupplier;

// Lead-owned test double: a clock that never moves (Node and C# FakeClock, which the flow tests use unmoved). The main
// rig starts it at 1_000_000, as the catalogue-and-lending rig does.
final class StillClock implements LongSupplier {

    private final long now;

    StillClock(long now) {
        this.now = now;
    }

    @Override
    public long getAsLong() {
        return now;
    }
}
