package library.commons;

public final class Results {

    private Results() {
    }

    // Rule 8: trim the surrounding whitespace and refuse text that is empty after trimming.
    public static Result<String, ValidationError> trimmedNonEmpty(String field, String text) {
        if (text == null) {
            return Result.err(new ValidationError(field, "must not be blank"));
        }
        String trimmed = text.strip();
        if (trimmed.isEmpty()) {
            return Result.err(new ValidationError(field, "must not be blank"));
        }
        return Result.ok(trimmed);
    }

    // Faces.md java names: a failed result is loud rather than silently defaulted.
    public static <T, E> T valueOrThrow(Result<T, E> result) {
        if (!result.isOk()) {
            throw new IllegalStateException("result is an error: " + result.error());
        }
        return result.value();
    }
}
