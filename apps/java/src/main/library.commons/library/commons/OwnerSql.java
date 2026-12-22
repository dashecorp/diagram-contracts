package library.commons;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.ResultSetMetaData;
import java.sql.SQLException;
import java.sql.Types;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

// Faces.md, The SQL capability: one owner's capability over its own tables and shared connection.
public final class OwnerSql {

    private final Connection connection;
    private final Set<String> ownedTables;

    OwnerSql(Connection connection, Set<String> ownedTables) {
        this.connection = connection;
        this.ownedTables = Set.copyOf(ownedTables);
    }

    // Faces.md, The SQL capability; runtime.md rules 3 and values-bound: the text is analysed before the
    // database sees it, every ? takes the next text, Long or null value, and a refused statement does not run.
    public SqlResult run(String statement, Object... values) {
        SqlStatement analysed = SqlStatement.analyse(statement, ownedTables);
        if (values == null) {
            throw new SqlCapabilityError("statement values are required");
        }
        if (analysed.placeholders() != values.length) {
            throw new SqlCapabilityError(
                    "statement expects " + analysed.placeholders() + " values but got " + values.length);
        }
        for (int index = 0; index < values.length; index++) {
            Object value = values[index];
            if (value != null && !(value instanceof String) && !(value instanceof Long)) {
                throw new SqlCapabilityError("value " + (index + 1) + " is not text, a Long or null");
            }
        }
        try (PreparedStatement prepared = connection.prepareStatement(analysed.executable())) {
            for (int index = 0; index < values.length; index++) {
                bind(prepared, index + 1, values[index]);
            }
            if (prepared.execute()) {
                try (ResultSet rows = prepared.getResultSet()) {
                    return new SqlResult(readRows(rows), 0L);
                }
            }
            return new SqlResult(List.of(), Math.max(0L, (long) prepared.getUpdateCount()));
        } catch (SQLException failure) {
            throw new SqlCapabilityError("statement failed: " + failure.getMessage(), failure);
        }
    }

    private static void bind(PreparedStatement prepared, int index, Object value) throws SQLException {
        if (value == null) {
            prepared.setNull(index, Types.NULL);
        } else if (value instanceof String text) {
            prepared.setString(index, text);
        } else {
            prepared.setLong(index, (Long) value);
        }
    }

    // Faces.md, Java names: a row's whole number is a Long, never the driver's Integer; each column is
    // named by its label and holds text, a Long or null.
    private static List<Map<String, Object>> readRows(ResultSet rows) throws SQLException {
        ResultSetMetaData meta = rows.getMetaData();
        int columns = meta.getColumnCount();
        List<Map<String, Object>> result = new ArrayList<>();
        while (rows.next()) {
            Map<String, Object> row = new LinkedHashMap<>();
            for (int column = 1; column <= columns; column++) {
                row.put(meta.getColumnLabel(column), columnValue(rows.getObject(column)));
            }
            result.add(row);
        }
        return result;
    }

    private static Object columnValue(Object value) {
        if (value == null || value instanceof String) {
            return value;
        }
        if (value instanceof Long whole) {
            return whole;
        }
        if (value instanceof Integer whole) {
            return Long.valueOf(whole.longValue());
        }
        if (value instanceof Short whole) {
            return Long.valueOf(whole.longValue());
        }
        if (value instanceof Byte whole) {
            return Long.valueOf(whole.longValue());
        }
        throw new SqlCapabilityError("unsupported column value type");
    }
}
