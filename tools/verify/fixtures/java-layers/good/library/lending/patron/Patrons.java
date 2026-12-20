package library.lending.patron;

import java.util.List;

public final class Patrons {
    private Patrons() {
    }

    static int count(List<String> names) {
        return names.size();
    }
}
