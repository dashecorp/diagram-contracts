package library.lending.patron;

// place-on-hold.md, Checks and reasons: a failed check returns its reason text.
public record HoldRejection(String reason) implements PlaceOnHoldRejection {
}
