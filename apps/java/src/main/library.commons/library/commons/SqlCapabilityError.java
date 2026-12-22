package library.commons;

// Faces.md, The SQL capability: a refused or unanalysable statement failed with a capability error.
public final class SqlCapabilityError extends RuntimeException {

    private static final long serialVersionUID = 1L;

    SqlCapabilityError(String message) {
        super(message);
    }

    SqlCapabilityError(String message, Throwable cause) {
        super(message, cause);
    }
}
