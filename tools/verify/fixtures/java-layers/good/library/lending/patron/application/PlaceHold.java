package library.lending.patron.application;

import java.util.Map;
import java.util.Optional;

public final class PlaceHold {
    private PlaceHold() {
    }

    static Optional<String> place(Map<String, String> holds, String book) {
        return Optional.ofNullable(holds.get(book));
    }
}
