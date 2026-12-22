package library.lending.patron;

// faces.md, lending: a rejected hold is invalid input naming holdDays or the reason of the first failing check.
public sealed interface PlaceOnHoldRejection permits HoldRejection, RejectedHoldInput {
}
