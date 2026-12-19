package library.commons;

import java.util.List;
import java.util.function.Function;

public final class Ids {
    private final List<String> values;

    public Ids(List<String> values) {
        this.values = List.copyOf(values);
    }

    public int count() {
        return this.values.size();
    }

    public List<Integer> lengths() {
        Function<String, Integer> length = String::length;
        return values.stream().map(length).toList();
    }

    public record Pair(String left, String right) {
    }

    public enum Kind { BOOK, PATRON }

    public static String describe(Object value) {
        return switch (value) {
            case Pair(String left, String right) -> left + right;
            case String text when !text.isEmpty() -> text;
            default -> "none";
        };
    }
}
