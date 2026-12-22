package library.lending.patron;

import library.commons.Result;
import library.commons.ValidationError;

// event-storming.md, Process: placing a book on hold: the patron type is written Regular or Researcher exactly;
// faces.md, Java names: PatronType is REGULAR or RESEARCHER with of(String) and value().
public enum PatronType {
    REGULAR("Regular"),
    RESEARCHER("Researcher");

    private static final String FIELD_PATRON_TYPE = "patronType";
    private static final String MESSAGE_PATRON_TYPE = "must be Regular or Researcher";

    private final String value;

    PatronType(String value) {
        this.value = value;
    }

    public static Result<PatronType, ValidationError> of(String text) {
        if (REGULAR.value.equals(text)) {
            return Result.ok(REGULAR);
        }
        if (RESEARCHER.value.equals(text)) {
            return Result.ok(RESEARCHER);
        }
        return Result.err(new ValidationError(FIELD_PATRON_TYPE, MESSAGE_PATRON_TYPE));
    }

    public String value() {
        return value;
    }
}
