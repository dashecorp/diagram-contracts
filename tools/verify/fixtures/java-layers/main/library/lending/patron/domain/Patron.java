package library.lending.patron.domain;

import java.sql.Connection;
import java.time.Instant;
import java.util.List;

@Deprecated
public final class Patron {
    private final List<Instant> holds = List.of();

    private Patron() {
    }

    static Instant stamp() {
        return Instant.now();
    }

    int count(Connection connection) {
        return holds.size() + (connection == null ? 0 : 1);
    }
}
