package library.lending.patron.domain;

// docs/architecture/flows/place-on-hold.md "Checks and reasons": a refused hold carries the reason
// of the first failing check.
public record HoldRefused(String reason) implements HoldDecision {
}
