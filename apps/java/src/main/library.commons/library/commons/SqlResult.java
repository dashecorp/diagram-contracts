package library.commons;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

// Faces.md, The SQL capability: a statement's rows and the number of rows it changed.
public record SqlResult(List<Map<String, Object>> rows, long changes) {

    public SqlResult {
        List<Map<String, Object>> copy = new ArrayList<>();
        for (Map<String, Object> row : rows) {
            copy.add(Collections.unmodifiableMap(new LinkedHashMap<>(row)));
        }
        rows = Collections.unmodifiableList(copy);
    }
}
