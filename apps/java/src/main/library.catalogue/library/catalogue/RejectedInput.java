package library.catalogue;

import library.commons.ValidationError;

// faces.md, catalogue: invalid input names the field that failed.
public record RejectedInput(ValidationError error) implements AddBookInstanceRejection {
}
