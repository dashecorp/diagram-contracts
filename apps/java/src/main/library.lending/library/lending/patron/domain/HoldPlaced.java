package library.lending.patron.domain;

import library.lending.patron.Hold;

// docs/architecture/flows/place-on-hold.md "Checks and reasons": a placed hold carries the changed
// patron, the added hold and whether a regular patron has now reached the maximum.
public record HoldPlaced(Patron patron, Hold hold, boolean reachedMaximum) implements HoldDecision {
}
