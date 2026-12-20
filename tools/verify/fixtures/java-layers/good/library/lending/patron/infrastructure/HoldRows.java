package library.lending.patron.infrastructure;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.SQLException;

public final class HoldRows {
    private HoldRows() {
    }

    static int count(Connection connection) throws SQLException {
        try (PreparedStatement statement = connection.prepareStatement("SELECT 1")) {
            return statement.executeUpdate();
        }
    }
}
