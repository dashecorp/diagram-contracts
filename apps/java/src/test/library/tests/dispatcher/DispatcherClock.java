package library.tests.dispatcher;

import java.util.function.LongSupplier;

// Lead-owned test double: a clock that stands still at 0 until a test moves it.
final class DispatcherClock implements LongSupplier {

    private long now;

    void advance(long millis) {
        now += millis;
    }

    @Override
    public long getAsLong() {
        return now;
    }
}
