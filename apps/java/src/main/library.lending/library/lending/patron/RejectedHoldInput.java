package library.lending.patron;

import library.commons.ValidationError;

// place-on-hold.md, Checks and reasons: invalid hold input is a validation error naming holdDays.
public record RejectedHoldInput(ValidationError error) implements PlaceOnHoldRejection {
}
