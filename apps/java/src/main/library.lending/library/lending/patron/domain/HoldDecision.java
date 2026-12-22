package library.lending.patron.domain;

// docs/domain/event-storming.md "Process: placing a book on hold": a hold decision is a refusal
// with its reason or a placement.
public sealed interface HoldDecision permits HoldRefused, HoldPlaced {
}
