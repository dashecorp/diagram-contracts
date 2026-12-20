package library.commons;

import java.time.Clock;
import java.time.Instant;

public final class Ids {
    private Ids() {
    }

    static Instant stamp(Clock clock) {
        return Instant.now(clock);
    }
}
