package library.tests.lending;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import library.commons.DomainEvent;
import library.commons.Events;
import library.commons.MalformedEvent;
import library.commons.OutboxEntry;
import library.commons.PublisherIdentity;
import library.commons.RegisteredHandler;
import library.lending.book.BookState;
import library.lending.book.LendingBook;
import library.lending.patron.BookForHold;
import library.lending.patron.PatronId;
import library.lending.patron.PatronType;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

// Scenarios S3, S16, S17 and S18 (docs/java-reference/README.md#scenarios-the-port-must-reproduce): the book component
// keeps each copy's state and follows the events it receives. Each event is handed straight to the book handler for its
// type (no delivery), and a copy's state is read through the lending face (docs/architecture/faces.md#lending): findBook
// and its three book queries. Copy versions and the stale-save case (S20) stay behind the face.
final class LendingBookTest {

    // Doc: docs/architecture/flows/add-book-instance.md: a BookInstanceAddedToCatalogue makes the copy available at the
    // event's branch and type (S3); the payload fields are in docs/architecture/events.md#events-and-their-payloads.
    @Test
    @DisplayName("S3: BookInstanceAddedToCatalogue stores an available copy at the event branch")
    void s3BookInstanceAddedToCatalogueStoresAnAvailableCopyAtTheEventBranch() {
        try (LendingRig rig = LendingRig.open()) {
            rig.addBook("book-1", "Restricted", "branch-2");

            LendingBook book = rig.lending.findBook(LendingRig.book("book-1")).orElseThrow();
            Assertions.assertEquals(BookState.AVAILABLE, book.state());
            Assertions.assertEquals(LendingRig.bookType("Restricted"), book.bookType());
            Assertions.assertEquals(LendingRig.branch("branch-2"), book.libraryBranchId());
            Assertions.assertTrue(book.holder().isEmpty());
            Assertions.assertTrue(book.till().isEmpty());
            Assertions.assertEquals(
                Optional.of(new BookForHold(
                    LendingRig.book("book-1"), LendingRig.bookType("Restricted"), LendingRig.branch("branch-2"))),
                rig.lending.findAvailableBook(LendingRig.book("book-1")));
        }
    }

    // Doc: docs/domain/event-storming.md#process-placing-a-book-on-hold: a BookPlacedOnHold puts an available copy on
    // hold by that patron (S16); the hold's end is the event's till (events.md#events-and-their-payloads); the
    // patron's own copy is found by the faces.md#lending "find a copy on hold by a patron" row.
    @Test
    @DisplayName("S16: BookPlacedOnHold puts an available copy on hold until the event till")
    void s16BookPlacedOnHoldPutsAnAvailableCopyOnHoldUntilTheEventTill() {
        try (LendingRig rig = LendingRig.open()) {
            rig.addBook("book-1");
            rig.deliverPlacedOnHold("patron-A", 5000L, "book-1");

            LendingBook book = rig.lending.findBook(LendingRig.book("book-1")).orElseThrow();
            Assertions.assertEquals(BookState.ON_HOLD, book.state());
            Assertions.assertEquals(Optional.of(LendingRig.patron("patron-A")), book.holder());
            Assertions.assertEquals(Optional.of(Long.valueOf(5000L)), book.till());
            Assertions.assertEquals(
                Optional.of(new BookForHold(
                    LendingRig.book("book-1"), LendingRig.bookType("Circulating"), LendingRig.branch("branch-1"))),
                rig.lending.findBookOnHold(LendingRig.book("book-1"), LendingRig.patron("patron-A")));
        }
    }

    // Doc: docs/domain/event-storming.md#process-placing-a-book-on-hold (copy state table): a canceled hold changes the
    // copy only when the holder's event arrives, and then the copy is available (S17, F2).
    @Test
    @DisplayName("S17/F2: BookHoldCanceled releases the book only when the holder cancels")
    void s17F2BookHoldCanceledReleasesTheBookOnlyWhenTheHolderCancels() {
        try (LendingRig rig = LendingRig.open()) {
            rig.addBook("book-1");
            rig.deliverPlacedOnHold("patron-A", 5000L, "book-1");

            rig.deliverToBook("BookHoldCanceled", "cancel-B", LendingRig.payload("bookId", "book-1", "patronId", "patron-B"));
            rig.assertBook("book-1", BookState.ON_HOLD, "patron-A");

            rig.deliverToBook("BookHoldCanceled", "cancel-A", LendingRig.payload("bookId", "book-1", "patronId", "patron-A"));
            rig.assertBook("book-1", BookState.AVAILABLE, null);
        }
    }

    // Doc: docs/domain/event-storming.md#process-placing-a-book-on-hold (copy state table): an expired hold changes the
    // copy only when the holder's event arrives, and then the copy is available (S17, F2).
    @Test
    @DisplayName("S17/F2: BookHoldExpired releases the book only when the holder expires")
    void s17F2BookHoldExpiredReleasesTheBookOnlyWhenTheHolderExpires() {
        try (LendingRig rig = LendingRig.open()) {
            rig.addBook("book-1");
            rig.deliverPlacedOnHold("patron-A", 5000L, "book-1");

            rig.deliverToBook("BookHoldExpired", "expire-B", LendingRig.payload("bookId", "book-1", "patronId", "patron-B"));
            rig.assertBook("book-1", BookState.ON_HOLD, "patron-A");

            rig.deliverToBook("BookHoldExpired", "expire-A", LendingRig.payload("bookId", "book-1", "patronId", "patron-A"));
            rig.assertBook("book-1", BookState.AVAILABLE, null);
        }
    }

    // Doc: docs/domain/event-storming.md#process-placing-a-book-on-hold (copy state table): a checkout by another patron
    // and a return of an on-hold copy change nothing; the holder's checkout makes the copy checked out; a return by
    // another patron changes nothing; the holder's return makes it available (S17, F2).
    @Test
    @DisplayName("S17/F2: BookCheckedOut and BookReturned follow only the holding patron")
    void s17F2BookCheckedOutAndBookReturnedFollowOnlyTheHoldingPatron() {
        try (LendingRig rig = LendingRig.open()) {
            rig.addBook("book-1");
            rig.deliverPlacedOnHold("patron-A", 5000L, "book-1");

            rig.deliverToBook("BookCheckedOut", "checkout-B", LendingRig.payload("bookId", "book-1", "patronId", "patron-B"));
            rig.assertBook("book-1", BookState.ON_HOLD, "patron-A");

            rig.deliverToBook("BookReturned", "return-OnHold", LendingRig.payload("bookId", "book-1", "patronId", "patron-A"));
            rig.assertBook("book-1", BookState.ON_HOLD, "patron-A");

            rig.deliverToBook("BookCheckedOut", "checkout-A", LendingRig.payload("bookId", "book-1", "patronId", "patron-A"));
            rig.assertBook("book-1", BookState.CHECKED_OUT, "patron-A");

            rig.deliverToBook("BookReturned", "return-B", LendingRig.payload("bookId", "book-1", "patronId", "patron-B"));
            rig.assertBook("book-1", BookState.CHECKED_OUT, "patron-A");

            rig.deliverToBook("BookReturned", "return-A", LendingRig.payload("bookId", "book-1", "patronId", "patron-A"));
            rig.assertBook("book-1", BookState.AVAILABLE, null);
        }
    }

    // Doc: docs/domain/event-storming.md#process-placing-a-book-on-hold (copy state table: a hold for a checked-out
    // copy leaves it unchanged and finds no duplicate; a canceled or expired hold changes only a copy that is on hold):
    // a checked-out copy stays checked out by its holder through another patron's hold, a cancel and an expiry, and
    // nothing is published (S17).
    @Test
    @DisplayName("S17: a checked-out copy ignores a hold, a cancel and an expiry")
    void s17ACheckedOutCopyIgnoresAHoldACancelAndAnExpiry() {
        try (LendingRig rig = LendingRig.open()) {
            rig.addBook("book-1");
            rig.deliverPlacedOnHold("patron-A", 5000L, "book-1");
            rig.deliverToBook("BookCheckedOut", "checkout-A", LendingRig.payload("bookId", "book-1", "patronId", "patron-A"));

            rig.deliverPlacedOnHold("patron-B", 6000L, "book-1");
            rig.assertBook("book-1", BookState.CHECKED_OUT, "patron-A");

            rig.deliverToBook("BookHoldCanceled", "cancel-A", LendingRig.payload("bookId", "book-1", "patronId", "patron-A"));
            rig.assertBook("book-1", BookState.CHECKED_OUT, "patron-A");

            rig.deliverToBook("BookHoldExpired", "expire-A", LendingRig.payload("bookId", "book-1", "patronId", "patron-A"));
            rig.assertBook("book-1", BookState.CHECKED_OUT, "patron-A");
            Assertions.assertTrue(rig.events().isEmpty());
        }
    }

    // Doc: docs/architecture/events.md#events-and-their-payloads (`till` is null for an open-ended hold) and
    // docs/architecture/faces.md#lending (find a copy: its state, holder and hold end): a BookPlacedOnHold with a null
    // till puts the copy on hold by that patron with no end (S16).
    @Test
    @DisplayName("S16: an open-ended BookPlacedOnHold puts the copy on hold with no end")
    void s16AnOpenEndedBookPlacedOnHoldPutsTheCopyOnHoldWithNoEnd() {
        try (LendingRig rig = LendingRig.open()) {
            rig.addBook("book-1");
            rig.deliverPlacedOnHold("patron-A", null, "book-1");

            LendingBook book = rig.lending.findBook(LendingRig.book("book-1")).orElseThrow();
            Assertions.assertEquals(BookState.ON_HOLD, book.state());
            Assertions.assertEquals(Optional.of(LendingRig.patron("patron-A")), book.holder());
            Assertions.assertTrue(book.till().isEmpty());
        }
    }

    // Doc: docs/domain/event-storming.md#process-placing-a-book-on-hold (copy state table, "on hold by the same
    // patron: unchanged") and docs/java-reference/README.md S18 ("same patron twice -> nothing"): a repeat hold by the
    // holder publishes nothing and keeps the hold.
    @Test
    @DisplayName("S18: a repeat hold by the same patron publishes nothing")
    void s18ARepeatHoldByTheSamePatronPublishesNothing() {
        try (LendingRig rig = LendingRig.open()) {
            rig.addBook("book-1");
            rig.deliverPlacedOnHold("patron-A", 5000L, "book-1");
            rig.deliverPlacedOnHold("patron-A", 5000L, "book-1");

            rig.assertBook("book-1", BookState.ON_HOLD, "patron-A");
            Assertions.assertTrue(rig.events().isEmpty());
        }
    }

    // Doc: docs/architecture/events.md#events-and-their-payloads and #envelope-rules: another patron's BookPlacedOnHold
    // on a held copy makes the book component publish one BookDuplicateHoldFound (aggregate: the copy; first: the
    // holder, second: the other patron, with the branch); a handler's event carries the cause's correlation id and the
    // cause's event id as its causation id, and its own distinct event id (S18). The copy is at branch-2 while both
    // holds name branch-1, because the event's branch is the copy's own as the book component stores it
    // (events.md#events-and-their-payloads, rules for these rows), not the branch of the hold that arrived.
    @Test
    @DisplayName("Event delivery: a duplicate hold appends exactly one outbox row from the book component")
    void eventDeliveryADuplicateHoldAppendsExactlyOneOutboxRowFromTheBookComponent() {
        try (LendingRig rig = LendingRig.open()) {
            rig.addBook("book-1", "Circulating", "branch-2");
            rig.deliverPlacedOnHold("patron-A", 5000L, "book-1");
            Assertions.assertTrue(rig.log.isEmpty());

            rig.deliverPlacedOnHold("patron-B", 5000L, "book-1");

            Assertions.assertEquals(1, rig.log.size());
            OutboxEntry entry = rig.log.get(0);
            Assertions.assertEquals(new PublisherIdentity("lending", "book"), entry.publisher());
            DomainEvent event = entry.event();
            Assertions.assertEquals("BookDuplicateHoldFound", event.type());
            Assertions.assertEquals("book-1", event.aggregateId());
            Assertions.assertNotNull(event.eventId());
            Assertions.assertNotEquals("hold-patron-B-book-1", event.eventId());
            Assertions.assertEquals("hold-patron-B-book-1", event.causationId());
            Assertions.assertEquals("correlation-hold-patron-B-book-1", event.correlationId());
            Assertions.assertEquals(
                LendingRig.payload(
                    "bookId", "book-1",
                    "firstPatronId", "patron-A",
                    "secondPatronId", "patron-B",
                    "libraryBranchId", "branch-2"),
                event.payload());
            rig.assertBook("book-1", BookState.ON_HOLD, "patron-A");
        }
    }

    // Doc: docs/architecture/events.md#handlers-and-their-ids (handler rules): the book component ignores a change for
    // an unknown copy without an error; no copy appears and nothing is published.
    @Test
    @DisplayName("Handler rule: events about an unknown book id are ignored")
    void handlerRuleEventsAboutAnUnknownBookIdAreIgnored() {
        try (LendingRig rig = LendingRig.open()) {
            rig.deliverToBook(
                "BookPlacedOnHold",
                "unknown-hold",
                LendingRig.placedPayload("missing", "patron-A", "branch-1", null));
            rig.deliverToBook(
                "BookHoldCanceled", "unknown-cancel", LendingRig.payload("bookId", "missing", "patronId", "patron-A"));
            rig.deliverToBook(
                "BookHoldExpired", "unknown-expire", LendingRig.payload("bookId", "missing", "patronId", "patron-A"));
            rig.deliverToBook(
                "BookCheckedOut", "unknown-checkout", LendingRig.payload("bookId", "missing", "patronId", "patron-A"));
            rig.deliverToBook(
                "BookReturned", "unknown-return", LendingRig.payload("bookId", "missing", "patronId", "patron-A"));

            Assertions.assertTrue(rig.lending.findBook(LendingRig.book("missing")).isEmpty());
            Assertions.assertTrue(rig.events().isEmpty());
        }
    }

    // Doc: docs/architecture/events.md#events-and-their-payloads (`till` is a whole number or null, and a field that is
    // read must be present) and #handlers-and-their-ids (a missing field is a malformed-event error naming the field,
    // never ignored): a BookPlacedOnHold without a till is malformed, not an open-ended hold; the copy stays available.
    @Test
    @DisplayName("Handler rule: a BookPlacedOnHold without a till is malformed, not an open-ended hold")
    void handlerRuleABookPlacedOnHoldWithoutATillIsMalformedNotAnOpenEndedHold() {
        try (LendingRig rig = LendingRig.open()) {
            rig.addBook("book-1");
            Map<String, Object> payload = LendingRig.payload(
                "bookId", "book-1", "patronId", "patron-A", "libraryBranchId", "branch-1");
            DomainEvent event = Events.newEvent(
                "BookPlacedOnHold", "book-1", payload, "malformed-hold", LendingRig.START, "correlation-malformed-hold", null);
            RegisteredHandler handler = rig.handlerOf("BookPlacedOnHold", "book");

            MalformedEvent error = Assertions.assertThrows(MalformedEvent.class, () -> handler.handler().accept(event));

            Assertions.assertEquals("till", error.field());
            rig.assertBook("book-1", BookState.AVAILABLE, null);
        }
    }

    // Doc: docs/architecture/events.md#handlers-and-their-ids (handler rules, and the table of the fields each handler
    // reads: `book.on-placed-on-hold` reads `bookId`, `patronId`, `libraryBranchId` and `till`): a BookPlacedOnHold
    // that lacks one of the three ids is a malformed-event error naming that field, with one field missing at a time.
    // The branch is read although the book component does not use it.
    @Test
    @DisplayName("Handler rule: a BookPlacedOnHold missing bookId, patronId or libraryBranchId is malformed on that field")
    void handlerRuleABookPlacedOnHoldMissingBookIdPatronIdOrLibraryBranchIdIsMalformedOnThatField() {
        try (LendingRig rig = LendingRig.open()) {
            rig.addBook("book-1");
            RegisteredHandler handler = rig.handlerOf("BookPlacedOnHold", "book");
            for (String missing : List.of("bookId", "patronId", "libraryBranchId")) {
                Map<String, Object> payload = new HashMap<>();
                payload.put("bookId", "book-1");
                payload.put("patronId", "patron-A");
                payload.put("libraryBranchId", "branch-1");
                payload.put("till", Long.valueOf(5000L));
                payload.remove(missing);
                DomainEvent event = Events.newEvent(
                    "BookPlacedOnHold", "book-1", payload, "hold-no-" + missing, LendingRig.START, "correlation-" + missing, null);

                MalformedEvent error = Assertions.assertThrows(MalformedEvent.class, () -> handler.handler().accept(event));

                Assertions.assertEquals(missing, error.field());
            }
            rig.assertBook("book-1", BookState.AVAILABLE, null);
        }
    }

    // Doc: docs/architecture/faces.md#lending (find an available copy; find a copy on hold by a patron; find a
    // checked-out copy of a patron): each answers the copy only in its state and, for the last two, only for that
    // patron. Two copies are held by one patron (placed through the face, delivered), one of them is then checked out,
    // a third is untouched.
    @Test
    @DisplayName("The lending face answers the three book queries")
    void theLendingFaceAnswersTheThreeBookQueries() {
        try (LendingRig rig = LendingRig.open()) {
            PatronId patron = rig.createPatron(PatronType.REGULAR);
            rig.addBook("book-1");
            rig.addBook("book-2");
            rig.addBook("book-3");
            Assertions.assertTrue(rig.placeHold(patron, "book-1", 7L).isOk(), "expected the hold on book-1");
            Assertions.assertTrue(rig.placeHold(patron, "book-2", 7L).isOk(), "expected the hold on book-2");
            rig.pump.drain();
            rig.publishAsPatron(
                "BookCheckedOut",
                patron.value(),
                LendingRig.bookPatronBranchPayload("book-1", patron.value(), "branch-1"));

            BookForHold bookOne = new BookForHold(
                LendingRig.book("book-1"), LendingRig.bookType("Circulating"), LendingRig.branch("branch-1"));
            BookForHold bookTwo = new BookForHold(
                LendingRig.book("book-2"), LendingRig.bookType("Circulating"), LendingRig.branch("branch-1"));
            BookForHold bookThree = new BookForHold(
                LendingRig.book("book-3"), LendingRig.bookType("Circulating"), LendingRig.branch("branch-1"));
            PatronId other = LendingRig.patron("patron-other");
            Assertions.assertEquals(Optional.of(bookThree), rig.lending.findAvailableBook(LendingRig.book("book-3")));
            Assertions.assertTrue(rig.lending.findAvailableBook(LendingRig.book("book-2")).isEmpty());
            Assertions.assertTrue(rig.lending.findAvailableBook(LendingRig.book("missing")).isEmpty());
            Assertions.assertEquals(
                Optional.of(bookTwo), rig.lending.findBookOnHold(LendingRig.book("book-2"), patron));
            Assertions.assertTrue(rig.lending.findBookOnHold(LendingRig.book("book-2"), other).isEmpty());
            Assertions.assertTrue(rig.lending.findBookOnHold(LendingRig.book("book-1"), patron).isEmpty());
            Assertions.assertEquals(
                Optional.of(bookOne), rig.lending.findCheckedOutBook(LendingRig.book("book-1"), patron));
            Assertions.assertTrue(rig.lending.findCheckedOutBook(LendingRig.book("book-1"), other).isEmpty());
            Assertions.assertTrue(rig.lending.findCheckedOutBook(LendingRig.book("book-2"), patron).isEmpty());
        }
    }
}
