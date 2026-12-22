package library.commons;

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
}
