package library.lending.patron.domain;

import java.util.List;
import java.util.function.Function;

public record Hold(String book, Kind kind) {
    public enum Kind { CLOSE_ENDED, OPEN_ENDED }

    static Kind parse(String text) {
        return Kind.valueOf(text);
    }

    static int days(Kind kind) {
        switch (kind) {
            case CLOSE_ENDED:
                return 7;
            default:
                return 0;
        }
    }

    static List<String> describe(List<Hold> holds) {
        Function<Hold, String> text = hold -> hold.book() + ":" + hold.kind();
        return holds.stream().map(text).toList();
    }
}
