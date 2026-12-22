package library.commons;

// Faces.md commons: the branch id is trimmed, not blank, and equals another with the same text.
public final class LibraryBranchId {

    private static final String FIELD = "libraryBranchId";

    private final String value;

    private LibraryBranchId(String value) {
        this.value = value;
    }

    public static Result<LibraryBranchId, ValidationError> of(String text) {
        Result<String, ValidationError> trimmed = Results.trimmedNonEmpty(FIELD, text);
        if (!trimmed.isOk()) {
            return Result.err(trimmed.error());
        }
        return Result.ok(new LibraryBranchId(trimmed.value()));
    }

    public String value() {
        return value;
    }

    @Override
    public boolean equals(Object other) {
        if (this == other) {
            return true;
        }
        if (!(other instanceof LibraryBranchId that)) {
            return false;
        }
        return value.equals(that.value);
    }

    @Override
    public int hashCode() {
        return value.hashCode();
    }
}
