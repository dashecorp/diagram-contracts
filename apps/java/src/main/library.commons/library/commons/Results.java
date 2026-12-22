package library.commons;

public final class Results {

    private Results() {
    }

    // Rule 8: trim the surrounding whitespace and refuse text that is empty after trimming.
    // faces.md, Whitespace, D122: the platform's own trim is not the exact White_Space set.
    public static Result<String, ValidationError> trimmedNonEmpty(String field, String text) {
        if (text == null) {
            return Result.err(new ValidationError(field, "must not be blank"));
        }
        int start = 0;
        int end = text.length();
        while (start < end && isWhitespace(text.charAt(start))) {
            start++;
        }
        while (end > start && isWhitespace(text.charAt(end - 1))) {
            end--;
        }
        if (start == end) {
            return Result.err(new ValidationError(field, "must not be blank"));
        }
        return Result.ok(text.substring(start, end));
    }

    // faces.md, Whitespace, D122: exactly the 25 characters with Unicode's White_Space property.
    private static boolean isWhitespace(char c) {
        return (c >= 0x0009 && c <= 0x000D)
                || c == 0x0020
                || c == 0x0085
                || c == 0x00A0
                || c == 0x1680
                || (c >= 0x2000 && c <= 0x200A)
                || c == 0x2028
                || c == 0x2029
                || c == 0x202F
                || c == 0x205F
                || c == 0x3000;
    }

    // Faces.md java names: a failed result is loud rather than silently defaulted.
    public static <T, E> T valueOrThrow(Result<T, E> result) {
        if (!result.isOk()) {
            throw new IllegalStateException("result is an error: " + result.error());
        }
        return result.value();
    }
}
