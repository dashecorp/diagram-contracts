package library.lending.patronprofile.web;

import library.catalogue.BookId;
import library.lending.patron.PatronId;

// docs/architecture/flows/place-on-hold.md "The HTTP route": a checked hold request carries the
// patron, the copy and the hold length in whole days, or null for an open-ended hold.
record HoldRequest(PatronId patronId, BookId bookId, Long holdDays) {
}
