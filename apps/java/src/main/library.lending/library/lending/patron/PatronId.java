package library.lending.patron;

import library.commons.Result;
import library.commons.Results;
import library.commons.ValidationError;

// faces.md, Conventions: an id is trimmed, not blank after trimming, and equals another with the same text.
public final class PatronId {

    private static final String FIELD_PATRON_ID = "patronId";

    private final String value;

    private PatronId(String value) {
        this.value = value;
    }

    public static Result<PatronId, ValidationError> of(String text) {
        Result<String, ValidationError> validated = Results.trimmedNonEmpty(FIELD_PATRON_ID, text);
        if (!validated.isOk()) {
            return Result.err(validated.error());
        }
        return Result.ok(new PatronId(validated.value()));
    }

    public String value() {
        return value;
    }

    @Override
    public boolean equals(Object other) {
        if (this == other) {
            return true;
        }
        if (!(other instanceof PatronId that)) {
            return false;
        }
        return value.equals(that.value);
    }

    @Override
    public int hashCode() {
        return value.hashCode();
    }
}
