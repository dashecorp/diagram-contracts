package library.lending.patron.infrastructure;

import java.sql.Connection;
import java.util.Optional;

public final class PatronRows {
    private PatronRows() {
    }

    static Optional<Connection> open(Connection connection) {
        return Optional.ofNullable(connection);
    }
}
