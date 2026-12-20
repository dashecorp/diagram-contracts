package library.tests.lending;

import java.util.HashMap;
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

// Scenarios S3, S16, S17 and S18 (docs/java-reference/README.md): the book component keeps each copy's state and
// follows the events it receives. As in the Node and C# tests, each event is handed straight to the book handler for
// its type (no delivery), and a copy's state is read through the lending face's findBook and its three book queries.
// Copy versions and the stale-save case (S20) stay behind the face.
final class LendingBookTest {

    // C# LendingBookTests / Node book.test.ts S3: a BookInstanceAddedToCatalogue stores an available copy of the event's
    // type at the event's branch, and the copy is found as available.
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

    // C# LendingBookTests / Node book.test.ts S16: a BookPlacedOnHold puts the available copy on hold by that patron
    // until the event's till, and findBookOnHold finds it for that patron.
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

    // C# LendingBookTests / Node book.test.ts S17/F2: a cancel by another patron changes nothing; the holder's cancel
    // makes the copy available.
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

    // C# LendingBookTests / Node book.test.ts S17/F2: an expiry for another patron changes nothing; the holder's expiry
    // makes the copy available.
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

    // C# LendingBookTests / Node book.test.ts S17/F2: five steps. A checkout by another patron and a return of a copy
    // that is on hold change nothing; the holder's checkout makes the copy checked out; a return by another patron
    // changes nothing; the holder's return makes it available.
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

    // C# LendingBookTests / Node book.test.ts S18: the same patron's BookPlacedOnHold again publishes nothing and keeps
    // the hold. (Node's "redelivered ... exactly once" test needs the dispatcher and waits for that slice.)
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

    // C# LendingBookTests / Node book.test.ts Event delivery: another patron's BookPlacedOnHold on a held copy appends
    // exactly one BookDuplicateHoldFound, published by lending/book, caused by that hold event, in the cause's
    // correlation. The ids follow W9: the book component takes one id (id-1) for the event.
    @Test
    @DisplayName("Event delivery: a duplicate hold appends exactly one outbox row from the book component")
    void eventDeliveryADuplicateHoldAppendsExactlyOneOutboxRowFromTheBookComponent() {
        try (LendingRig rig = LendingRig.open()) {
            rig.addBook("book-1");
            rig.deliverPlacedOnHold("patron-A", 5000L, "book-1");
            Assertions.assertTrue(rig.log.isEmpty());

            rig.deliverPlacedOnHold("patron-B", 5000L, "book-1");

            Assertions.assertEquals(1, rig.log.size());
            OutboxEntry entry = rig.log.get(0);
            Assertions.assertEquals(new PublisherIdentity("lending", "book"), entry.publisher());
            DomainEvent event = entry.event();
            Assertions.assertEquals("BookDuplicateHoldFound", event.type());
            Assertions.assertEquals("book-1", event.aggregateId());
            Assertions.assertEquals("id-1", event.eventId());
            Assertions.assertEquals("hold-patron-B-book-1", event.causationId());
            Assertions.assertEquals("correlation-hold-patron-B-book-1", event.correlationId());
            Assertions.assertEquals(
                LendingRig.payload(
                    "bookId", "book-1",
                    "firstPatronId", "patron-A",
                    "secondPatronId", "patron-B",
                    "libraryBranchId", "branch-1"),
                event.payload());
            rig.assertBook("book-1", BookState.ON_HOLD, "patron-A");
        }
    }

    // C# LendingBookTests / Node book.test.ts Q5: every event type the book handles is ignored when the book is
    // unknown: no copy appears and nothing is published.
    @Test
    @DisplayName("Q5: events about an unknown book id are ignored")
    void q5EventsAboutAnUnknownBookIdAreIgnored() {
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

    // C# LendingBookTests / Node book.test.ts Q3: a BookPlacedOnHold without a till field is MalformedEvent naming
    // "till" (it is not an open-ended hold, which carries till null); the copy stays available. The handler is called
    // directly, so the exception is the handler's own.
    @Test
    @DisplayName("Q3: a BookPlacedOnHold without a till is malformed, not an open-ended hold")
    void q3ABookPlacedOnHoldWithoutATillIsMalformedNotAnOpenEndedHold() {
        try (LendingRig rig = LendingRig.open()) {
            rig.addBook("book-1");
            Map<String, Object> payload = LendingRig.payload(
                "bookId", "book-1", "patronId", "patron-A", "libraryBranchId", "branch-1");
            DomainEvent event = Events.newEvent(
                "BookPlacedOnHold", "book-1", payload, "malformed-hold", LendingRig.START, "correlation-malformed-hold", null);
            RegisteredHandler handler = rig.handlerOf("BookPlacedOnHold", "book");

            MalformedEvent error = Assertions.assertThrowsExactly(
                MalformedEvent.class, () -> handler.handler().accept(event));

            Assertions.assertEquals("BookPlacedOnHold", error.eventType());
            Assertions.assertEquals("malformed-hold", error.eventId());
            Assertions.assertEquals("till", error.field());
            Assertions.assertTrue(error.getMessage().contains("till"));
            rig.assertBook("book-1", BookState.AVAILABLE, null);
        }
    }

    // C# LendingGapTests G5 (Q3/C1) / Node patron/application/events.ts:47-53: the book handler for BookPlacedOnHold
    // reads bookId first, so a payload with neither bookId nor patronId is malformed on "bookId".
    @Test
    @DisplayName("Q3/C1: a BookPlacedOnHold is parsed bookId first, then patronId")
    void q3C1ABookPlacedOnHoldIsParsedBookIdFirstThenPatronId() {
        try (LendingRig rig = LendingRig.open()) {
            Map<String, Object> payload = new HashMap<>();
            payload.put("libraryBranchId", "branch-1");
            payload.put("till", Long.valueOf(5000L));
            DomainEvent event = Events.newEvent(
                "BookPlacedOnHold", "book-1", payload, "hold-no-ids", LendingRig.START, "correlation-hold-no-ids", null);
            RegisteredHandler handler = rig.handlerOf("BookPlacedOnHold", "book");

            MalformedEvent error = Assertions.assertThrowsExactly(
                MalformedEvent.class, () -> handler.handler().accept(event));

            Assertions.assertEquals("bookId", error.field());
        }
    }

    // C# LendingGapTests G7 (W1) / Node index.ts:24-26: the lending face answers the three book queries. Two copies are
    // held by one patron (placed through the face, delivered), one of them is then checked out, a third is untouched.
    @Test
    @DisplayName("W1: the facade answers the three book queries")
    void w1TheFacadeAnswersTheThreeBookQueries() {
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
