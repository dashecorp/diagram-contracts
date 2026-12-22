package library.lending.patron;

import library.catalogue.BookId;

// faces.md, lending: PlaceOnHold takes a patron id, a copy id and a hold length in whole days or none.
// faces.md, Java names: PlaceOnHoldInput(PatronId, BookId, Long holdDays), null for an open-ended hold.
public record PlaceOnHoldInput(PatronId patronId, BookId bookId, Long holdDays) {
}
