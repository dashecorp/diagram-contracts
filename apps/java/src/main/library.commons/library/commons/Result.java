package library.commons;

import java.util.Objects;

// Faces.md commons: a result is the value or the rejection, never both.
public final class Result<T, E> {

    private final boolean ok;
    private final T value;
    private final E error;

    private Result(boolean ok, T value, E error) {
        this.ok = ok;
        this.value = value;
        this.error = error;
    }

    public static <T, E> Result<T, E> ok(T value) {
        return new Result<>(true, value, null);
    }

    public static <T, E> Result<T, E> err(E error) {
        return new Result<>(false, null, error);
    }

    public boolean isOk() {
        return ok;
    }

    public T value() {
        if (!ok) {
            throw new IllegalStateException("failed result has no value: " + error);
        }
        return value;
    }

    public E error() {
        if (ok) {
            throw new IllegalStateException("ok result has no error");
        }
        return error;
    }

    // Faces.md commons: "Two values of the same type with the same text are the same value, so results that hold them
    // compare by their contents." Two ok results compare by value, two errors by rejection, and ok never equals failed.
    @Override
    public boolean equals(Object other) {
        if (this == other) {
            return true;
        }
        if (!(other instanceof Result<?, ?> that)) {
            return false;
        }
        if (ok != that.ok) {
            return false;
        }
        return ok ? Objects.equals(value, that.value) : Objects.equals(error, that.error);
    }

    @Override
    public int hashCode() {
        return Objects.hash(ok, ok ? value : error);
    }
}
