package library.tests.lending;

import java.util.List;
import library.commons.DomainEvent;
import library.commons.OutboxEntry;
import library.commons.PublisherIdentity;
import library.commons.Result;
import library.commons.ValidationError;
import library.lending.patron.BookPlacedOnHold;
import library.lending.patron.Hold;
import library.lending.patron.HoldRejection;
import library.lending.patron.PatronId;
import library.lending.patron.PatronType;
import library.lending.patron.PlaceOnHoldRejection;
import library.lending.patron.RejectedHoldInput;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

// Scenarios S4-S12, S-3 and F1 (docs/java-reference/README.md): a patron's hold is accepted or rejected by the policies
// in a fixed order, and every outcome is published as an event. State is read through the lending face (patronHolds,
// findBook), events through the rig's recording outbox. No event is delivered unless a test says so, so every copy
// stays available in the book component while a patron places holds, as in the Node and C# tests.
final class LendingPatronTest {

    // C# LendingPatronTests / Node patron.test.ts S4/F1: the rejection is returned and published once with the book's
    // branch; no hold is placed and none is stored.
    @Test
    @DisplayName("S4/F1: a regular patron cannot hold a restricted book")
    void s4F1ARegularPatronCannotHoldARestrictedBook() {
        try (LendingRig rig = LendingRig.open()) {
            rig.addBook("book-1", "Restricted", "branch-1");
            PatronId patron = rig.createPatron(PatronType.REGULAR);

            Result<BookPlacedOnHold, PlaceOnHoldRejection> result = rig.placeHold(patron, "book-1", 7L);

            Assertions.assertFalse(result.isOk());
            Assertions.assertEquals(new HoldRejection("Regular patrons cannot hold restricted books"), result.error());
            List<DomainEvent> failed = rig.eventsOfType("BookHoldFailed");
            Assertions.assertEquals(1, failed.size());
            Assertions.assertEquals(
                LendingRig.payload(
                    "patronId", patron.value(),
                    "bookId", "book-1",
                    "libraryBranchId", "branch-1",
                    "reason", "Regular patrons cannot hold restricted books"),
                failed.get(0).payload());
            Assertions.assertEquals(0, rig.eventsOfType("BookPlacedOnHold").size());
            Assertions.assertTrue(rig.lending.patronHolds(patron).isEmpty());
        }
    }

    // C# LendingPatronTests / Node patron.test.ts S5: BookPlacedOnHold is published with till = clock + 7 days.
    @Test
    @DisplayName("S5: a researcher can hold a circulating book")
    void s5AResearcherCanHoldACirculatingBook() {
        try (LendingRig rig = LendingRig.open()) {
            rig.addBook("book-1");
            PatronId patron = rig.createPatron(PatronType.RESEARCHER);

            Result<BookPlacedOnHold, PlaceOnHoldRejection> result = rig.placeHold(patron, "book-1", 7L);

            Assertions.assertTrue(result.isOk());
            List<DomainEvent> placed = rig.eventsOfType("BookPlacedOnHold");
            Assertions.assertEquals(1, placed.size());
            Assertions.assertEquals(
                LendingRig.placedPayload("book-1", patron.value(), "branch-1", LendingRig.tillAfter(7)),
                placed.get(0).payload());
        }
    }

    // C# LendingPatronTests / Node patron.test.ts Event delivery: placing a hold appends exactly one more outbox entry,
    // published by lending/patron with the patron as aggregate.
    @Test
    @DisplayName("Event delivery: placing a hold appends exactly one outbox row from the patron component")
    void eventDeliveryPlacingAHoldAppendsExactlyOneOutboxRowFromThePatronComponent() {
        try (LendingRig rig = LendingRig.open()) {
            rig.addBook("book-1");
            PatronId patron = rig.createPatron(PatronType.REGULAR);
            Assertions.assertEquals(List.of("PatronCreated"), rig.eventTypes());

            Result<BookPlacedOnHold, PlaceOnHoldRejection> result = rig.placeHold(patron, "book-1", 7L);

            Assertions.assertTrue(result.isOk());
            Assertions.assertEquals(2, rig.log.size());
            OutboxEntry entry = rig.log.get(1);
            Assertions.assertEquals(new PublisherIdentity("lending", "patron"), entry.publisher());
            Assertions.assertEquals("BookPlacedOnHold", entry.event().type());
            Assertions.assertEquals(patron.value(), entry.event().aggregateId());
            Assertions.assertEquals(
                LendingRig.placedPayload("book-1", patron.value(), "branch-1", LendingRig.tillAfter(7)),
                entry.event().payload());
        }
    }

    // C# LendingPatronTests / Node patron.test.ts S6: a Regular patron with five holds is refused a sixth; five
    // BookPlacedOnHold events and five stored holds remain.
    @Test
    @DisplayName("S6: a regular patron with five holds cannot hold another book")
    void s6ARegularPatronWithFiveHoldsCannotHoldAnotherBook() {
        try (LendingRig rig = LendingRig.open()) {
            PatronId patron = rig.createPatron(PatronType.REGULAR);
            rig.holdBooks(patron, "book-1", "book-2", "book-3", "book-4", "book-5");
            rig.addBook("book-6");

            Result<BookPlacedOnHold, PlaceOnHoldRejection> result = rig.placeHold(patron, "book-6", 7L);

            Assertions.assertFalse(result.isOk());
            Assertions.assertEquals(new HoldRejection("patron cannot hold more books"), result.error());
            Assertions.assertEquals(5, rig.eventsOfType("BookPlacedOnHold").size());
            Assertions.assertEquals(5, rig.lending.patronHolds(patron).size());
        }
    }

    // C# LendingPatronTests / Node patron.test.ts S7: two overdue checkouts at the book's branch block the hold; the
    // published BookHoldFailed carries the book's branch. The overdue checkouts come from the test-only seam.
    @Test
    @DisplayName("S7: two overdue checkouts at the book branch block a hold")
    void s7TwoOverdueCheckoutsAtTheBookBranchBlockAHold() {
        try (LendingRig rig = LendingRig.open()) {
            rig.addBook("book-1");
            PatronId patron = rig.createPatron(PatronType.REGULAR);
            rig.addOverdue(patron, 2, "branch-1");

            Result<BookPlacedOnHold, PlaceOnHoldRejection> result = rig.placeHold(patron, "book-1", 7L);

            Assertions.assertFalse(result.isOk());
            Assertions.assertEquals(
                new HoldRejection("cannot place on hold when there are overdue checkouts"), result.error());
            List<DomainEvent> failed = rig.eventsOfType("BookHoldFailed");
            Assertions.assertEquals(1, failed.size());
            Assertions.assertEquals(
                LendingRig.payload(
                    "patronId", patron.value(),
                    "bookId", "book-1",
                    "libraryBranchId", "branch-1",
                    "reason", "cannot place on hold when there are overdue checkouts"),
                failed.get(0).payload());
        }
    }

    // C# LendingPatronTests / Node patron.test.ts S8: overdue checkouts at branch-2 do not block a hold on a copy at
    // branch-1.
    @Test
    @DisplayName("S8: overdue checkouts at another branch do not block a hold")
    void s8OverdueCheckoutsAtAnotherBranchDoNotBlockAHold() {
        try (LendingRig rig = LendingRig.open()) {
            rig.addBook("book-1", "Circulating", "branch-1");
            PatronId patron = rig.createPatron(PatronType.REGULAR);
            rig.addOverdue(patron, 2, "branch-2");

            Result<BookPlacedOnHold, PlaceOnHoldRejection> result = rig.placeHold(patron, "book-1", 7L);

            Assertions.assertTrue(result.isOk());
            Assertions.assertEquals(1, rig.eventsOfType("BookPlacedOnHold").size());
        }
    }

    // C# LendingPatronTests / Node patron.test.ts S9: a Regular patron may not place an open-ended hold (holdDays null).
    @Test
    @DisplayName("S9: a regular patron cannot place an open ended hold")
    void s9ARegularPatronCannotPlaceAnOpenEndedHold() {
        try (LendingRig rig = LendingRig.open()) {
            rig.addBook("book-1");
            PatronId patron = rig.createPatron(PatronType.REGULAR);

            Result<BookPlacedOnHold, PlaceOnHoldRejection> result = rig.placeHold(patron, "book-1", null);

            Assertions.assertFalse(result.isOk());
            Assertions.assertEquals(new HoldRejection("regular patron cannot place open ended holds"), result.error());
        }
    }

    // C# LendingPatronTests / Node patron.test.ts S10: a Researcher's open-ended hold is published with till null.
    @Test
    @DisplayName("S10: a researcher can place an open ended hold")
    void s10AResearcherCanPlaceAnOpenEndedHold() {
        try (LendingRig rig = LendingRig.open()) {
            rig.addBook("book-1");
            PatronId patron = rig.createPatron(PatronType.RESEARCHER);

            Result<BookPlacedOnHold, PlaceOnHoldRejection> result = rig.placeHold(patron, "book-1", null);

            Assertions.assertTrue(result.isOk());
            List<DomainEvent> placed = rig.eventsOfType("BookPlacedOnHold");
            Assertions.assertEquals(1, placed.size());
            Assertions.assertEquals(
                LendingRig.placedPayload("book-1", patron.value(), "branch-1", null), placed.get(0).payload());
        }
    }

    // C# LendingPatronTests / Node patron.test.ts S11: a hold of 3 days ends 3 * 86_400_000 ms after the clock's time.
    @Test
    @DisplayName("S11: a close ended hold of N days ends N days after it starts")
    void s11ACloseEndedHoldOfNDaysEndsNDaysAfterItStarts() {
        try (LendingRig rig = LendingRig.open()) {
            rig.addBook("book-1");
            PatronId patron = rig.createPatron(PatronType.REGULAR);

            Result<BookPlacedOnHold, PlaceOnHoldRejection> result = rig.placeHold(patron, "book-1", 3L);

            Assertions.assertTrue(result.isOk());
            List<DomainEvent> placed = rig.eventsOfType("BookPlacedOnHold");
            Assertions.assertEquals(1, placed.size());
            Assertions.assertEquals(
                LendingRig.placedPayload("book-1", patron.value(), "branch-1", LendingRig.tillAfter(3)),
                placed.get(0).payload());
        }
    }

    // C# LendingPatronTests / Node patron.test.ts S12: the fifth hold of a Regular patron also publishes
    // MaximumNumberOfHoldsReached with numberOfHolds 5.
    @Test
    @DisplayName("S12: the hold that makes exactly five also reaches the maximum")
    void s12TheHoldThatMakesExactlyFiveAlsoReachesTheMaximum() {
        try (LendingRig rig = LendingRig.open()) {
            PatronId patron = rig.createPatron(PatronType.REGULAR);
            rig.holdBooks(patron, "book-1", "book-2", "book-3", "book-4");
            rig.addBook("book-5");

            Result<BookPlacedOnHold, PlaceOnHoldRejection> result = rig.placeHold(patron, "book-5", 7L);

            Assertions.assertTrue(result.isOk());
            List<DomainEvent> maximum = rig.eventsOfType("MaximumNumberOfHoldsReached");
            Assertions.assertEquals(1, maximum.size());
            Assertions.assertEquals(
                LendingRig.payload("patronId", patron.value(), "numberOfHolds", Long.valueOf(5L)),
                maximum.get(0).payload());
            Assertions.assertEquals(5, rig.lending.patronHolds(patron).size());
        }
    }

    // C# LendingPatronTests / Node patron.test.ts F11: the maximum warning is for Regular patrons only.
    @Test
    @DisplayName("F11: a researcher reaching five holds gets no maximum warning")
    void f11AResearcherReachingFiveHoldsGetsNoMaximumWarning() {
        try (LendingRig rig = LendingRig.open()) {
            PatronId patron = rig.createPatron(PatronType.RESEARCHER);

            rig.holdBooks(patron, "book-1", "book-2", "book-3", "book-4", "book-5");

            Assertions.assertEquals(0, rig.eventsOfType("MaximumNumberOfHoldsReached").size());
        }
    }

    // C# LendingPatronTests / Node patron.test.ts S-3/F1: asking again for a copy the patron holds is rejected,
    // published once as BookHoldFailed, and leaves one hold. No delivery has run, so the copy still lists as available.
    @Test
    @DisplayName("S-3/F1: a second hold on the same copy by the same patron is rejected and published")
    void s3F1ASecondHoldOnTheSameCopyByTheSamePatronIsRejectedAndPublished() {
        try (LendingRig rig = LendingRig.open()) {
            rig.addBook("book-1");
            PatronId patron = rig.createPatron(PatronType.REGULAR);
            Assertions.assertTrue(rig.placeHold(patron, "book-1", 7L).isOk());

            Result<BookPlacedOnHold, PlaceOnHoldRejection> second = rig.placeHold(patron, "book-1", 7L);

            Assertions.assertFalse(second.isOk());
            Assertions.assertEquals(new HoldRejection("patron already holds this book"), second.error());
            List<DomainEvent> failed = rig.eventsOfType("BookHoldFailed");
            Assertions.assertEquals(1, failed.size());
            Assertions.assertEquals(
                LendingRig.payload(
                    "patronId", patron.value(),
                    "bookId", "book-1",
                    "libraryBranchId", "branch-1",
                    "reason", "patron already holds this book"),
                failed.get(0).payload());
            Assertions.assertEquals(1, rig.eventsOfType("BookPlacedOnHold").size());
            Assertions.assertEquals(1, rig.lending.patronHolds(patron).size());
        }
    }

    // C# LendingPatronTests / Node patron.test.ts S4-S12: with five holds and two overdue checkouts a Regular patron is
    // refused first for a restricted book, then for overdue checkouts; a second Regular patron with five holds asking
    // open-ended is refused for the maximum, not for the open end.
    @Test
    @DisplayName("S4-S12: policies run in order and the first rejection wins")
    void s4ToS12PoliciesRunInOrderAndTheFirstRejectionWins() {
        try (LendingRig rig = LendingRig.open()) {
            PatronId regular = rig.createPatron(PatronType.REGULAR);
            rig.holdBooks(regular, "book-1", "book-2", "book-3", "book-4", "book-5");
            rig.addOverdue(regular, 2, "branch-1");
            rig.addBook("book-6", "Restricted", "branch-1");

            Result<BookPlacedOnHold, PlaceOnHoldRejection> restricted = rig.placeHold(regular, "book-6", null);

            Assertions.assertFalse(restricted.isOk());
            Assertions.assertEquals(
                new HoldRejection("Regular patrons cannot hold restricted books"), restricted.error());

            rig.addBook("book-7", "Circulating", "branch-1");
            Result<BookPlacedOnHold, PlaceOnHoldRejection> overdue = rig.placeHold(regular, "book-7", 7L);

            Assertions.assertFalse(overdue.isOk());
            Assertions.assertEquals(
                new HoldRejection("cannot place on hold when there are overdue checkouts"), overdue.error());

            PatronId other = rig.createPatron(PatronType.REGULAR);
            rig.holdBooks(other, "book-8", "book-9", "book-10", "book-11", "book-12");
            rig.addBook("book-13", "Circulating", "branch-1");
            Result<BookPlacedOnHold, PlaceOnHoldRejection> maximum = rig.placeHold(other, "book-13", null);

            Assertions.assertFalse(maximum.isOk());
            Assertions.assertEquals(new HoldRejection("patron cannot hold more books"), maximum.error());
        }
    }

    // C# LendingPatronTests / Node patron.test.ts S11 (J07-3 review R1): 0, -1, 366 and 200_000_000 days are
    // ValidationError on holdDays, checked before the patron is looked up (the patron here does not exist); no event.
    // The Node and C# case 1.5 cannot be written: holdDays is a Long.
    @Test
    @DisplayName("S11: holdDays must be a whole number of at least one")
    void s11HoldDaysMustBeAWholeNumberOfAtLeastOne() {
        try (LendingRig rig = LendingRig.open()) {
            for (long holdDays : List.of(0L, -1L, 366L, 200_000_000L)) {
                Result<BookPlacedOnHold, PlaceOnHoldRejection> result =
                    rig.placeHold(LendingRig.patron("missing"), "book-1", holdDays);

                Assertions.assertFalse(result.isOk(), "holdDays " + holdDays);
                RejectedHoldInput rejected = Assertions.assertInstanceOf(RejectedHoldInput.class, result.error());
                Assertions.assertEquals("holdDays", rejected.error().field());
                Assertions.assertEquals("holdDays must be a whole number from 1 to 365", rejected.error().getMessage());
            }
            Assertions.assertTrue(rig.events().isEmpty());
        }
    }

    // C# LendingPatronTests / Node patron.test.ts F1: an unknown patron is the rejection "patron not found"; no event.
    @Test
    @DisplayName("F1: an unknown patron is rejected without an event")
    void f1AnUnknownPatronIsRejectedWithoutAnEvent() {
        try (LendingRig rig = LendingRig.open()) {
            Result<BookPlacedOnHold, PlaceOnHoldRejection> result =
                rig.placeHold(LendingRig.patron("missing"), "book-1", 7L);

            Assertions.assertFalse(result.isOk());
            Assertions.assertEquals(new HoldRejection("patron not found"), result.error());
            Assertions.assertTrue(rig.events().isEmpty());
        }
    }

    // C# LendingPatronTests / Node patron.test.ts F1: a book lending does not list as available is the rejection
    // "book is not available", published as BookHoldFailed with libraryBranchId null.
    @Test
    @DisplayName("F1: a missing available book publishes BookHoldFailed")
    void f1AMissingAvailableBookPublishesBookHoldFailed() {
        try (LendingRig rig = LendingRig.open()) {
            PatronId patron = rig.createPatron(PatronType.REGULAR);

            Result<BookPlacedOnHold, PlaceOnHoldRejection> result = rig.placeHold(patron, "book-1", 7L);

            Assertions.assertFalse(result.isOk());
            Assertions.assertEquals(new HoldRejection("book is not available"), result.error());
            List<DomainEvent> failed = rig.eventsOfType("BookHoldFailed");
            Assertions.assertEquals(1, failed.size());
            Assertions.assertEquals(
                LendingRig.payload(
                    "patronId", patron.value(),
                    "bookId", "book-1",
                    "libraryBranchId", null,
                    "reason", "book is not available"),
                failed.get(0).payload());
        }
    }

    // C# LendingGapTests G1 / Node patron.ts: the maximum-holds policy applies to Regular patrons only, so a
    // Researcher's sixth hold is placed, with no failure and no warning.
    @Test
    @DisplayName("S6/R1: a researcher with five holds can hold another book")
    void s6R1AResearcherWithFiveHoldsCanHoldAnotherBook() {
        try (LendingRig rig = LendingRig.open()) {
            PatronId patron = rig.createPatron(PatronType.RESEARCHER);
            rig.holdBooks(patron, "book-1", "book-2", "book-3", "book-4", "book-5");
            rig.addBook("book-6");

            Result<BookPlacedOnHold, PlaceOnHoldRejection> result = rig.placeHold(patron, "book-6", 7L);

            Assertions.assertTrue(result.isOk(), "expected the sixth hold to be placed");
            Assertions.assertEquals(6, rig.eventsOfType("BookPlacedOnHold").size());
            Assertions.assertEquals(0, rig.eventsOfType("BookHoldFailed").size());
            Assertions.assertEquals(0, rig.eventsOfType("MaximumNumberOfHoldsReached").size());
            Assertions.assertEquals(6, rig.lending.patronHolds(patron).size());
        }
    }

    // C# LendingGapTests G2 / Node patron.ts S-3: the duplicate check runs before the four policies, so a Regular
    // patron with five holds and two overdue checkouts who asks again for a copy they hold is told so, not told
    // "overdue" or "more books".
    @Test
    @DisplayName("S-3/W4: a patron with five holds and two overdue checkouts asking again for a held copy is told it already holds it")
    void s3W4APatronWithFiveHoldsAndTwoOverdueCheckoutsAskingAgainIsToldItAlreadyHoldsIt() {
        try (LendingRig rig = LendingRig.open()) {
            PatronId patron = rig.createPatron(PatronType.REGULAR);
            rig.holdBooks(patron, "book-1", "book-2", "book-3", "book-4", "book-5");
            rig.addOverdue(patron, 2, "branch-1");

            Result<BookPlacedOnHold, PlaceOnHoldRejection> result = rig.placeHold(patron, "book-1", 7L);

            Assertions.assertFalse(result.isOk(), "expected a rejection");
            Assertions.assertEquals(new HoldRejection("patron already holds this book"), result.error());
            List<DomainEvent> failed = rig.eventsOfType("BookHoldFailed");
            Assertions.assertEquals(1, failed.size());
            Assertions.assertEquals("patron already holds this book", failed.get(0).payload().get("reason"));
        }
    }

    // C# LendingGapTests G11: 365 days is the longest hold, ending 365 days after the clock; 366, the bound where
    // clock + days would reach 2^53 - 1 (and one more), 10^15 and 2^53 - 1 are ValidationError on holdDays and change
    // nothing. The Node and C# values are kept.
    @Test
    @DisplayName("S11/R6: a holdDays whose till would leave the safe-integer range is a ValidationError on holdDays")
    void s11R6AHoldDaysWhoseTillWouldLeaveTheSafeIntegerRangeIsAValidationErrorOnHoldDays() {
        try (LendingRig rig = LendingRig.open()) {
            PatronId patron = rig.createPatron(PatronType.REGULAR);
            rig.addBook("book-1");
            rig.addBook("book-2");

            Result<BookPlacedOnHold, PlaceOnHoldRejection> longest = rig.placeHold(patron, "book-1", 365L);

            Assertions.assertTrue(longest.isOk(), "expected the longest hold to be placed");
            Assertions.assertEquals(LendingRig.tillAfter(365), longest.value().till());
            long safeIntegerBound = (9_007_199_254_740_991L - LendingRig.START) / LendingRig.DAY;
            List<Long> tooLong = List.of(
                366L, safeIntegerBound, safeIntegerBound + 1, 1_000_000_000_000_000L, 9_007_199_254_740_991L);
            for (Long holdDays : tooLong) {
                Result<BookPlacedOnHold, PlaceOnHoldRejection> result = rig.placeHold(patron, "book-2", holdDays);

                Assertions.assertFalse(result.isOk(), "holdDays " + holdDays);
                RejectedHoldInput rejected = Assertions.assertInstanceOf(RejectedHoldInput.class, result.error());
                Assertions.assertEquals("holdDays", rejected.error().field());
            }
            Assertions.assertEquals(1, rig.eventsOfType("BookPlacedOnHold").size());
            Assertions.assertEquals(0, rig.eventsOfType("BookHoldFailed").size());
            Assertions.assertEquals(1, rig.lending.patronHolds(patron).size());
        }
    }

    // C# LendingGapTests G3 / Node create-patron.ts:19-20: createPatron asks the ids supplier for the correlation id
    // first (id-1), then the patron id (id-2), then the event id (id-3); the event has no cause.
    @Test
    @DisplayName("W9: createPatron takes the correlation id, then the patron id, then the event id")
    void w9CreatePatronTakesTheCorrelationIdThenThePatronIdThenTheEventId() {
        try (LendingRig rig = LendingRig.open()) {
            PatronId patron = rig.createPatron(PatronType.REGULAR);

            Assertions.assertEquals("id-2", patron.value());
            Assertions.assertEquals(
                List.of("PatronCreated event=id-3 aggregate=id-2 correlation=id-1 causation=null"),
                LendingRig.trace(rig.events()));
        }
    }

    // C# LendingGapTests G3 / Node place-on-hold.ts:47 and :102-121: each placeOnHold takes one correlation id and gives
    // it to both events of that command (BookPlacedOnHold and MaximumNumberOfHoldsReached); each event has its own id;
    // the aggregate is the patron.
    @Test
    @DisplayName("W9: placeOnHold's events share the command's one correlation id and name the patron as aggregate")
    void w9PlaceOnHoldsEventsShareTheCommandsOneCorrelationIdAndNameThePatronAsAggregate() {
        try (LendingRig rig = LendingRig.open()) {
            PatronId patron = rig.createPatron(PatronType.REGULAR);

            rig.holdBooks(patron, "book-1", "book-2", "book-3", "book-4", "book-5");

            Assertions.assertEquals(
                List.of(
                    "PatronCreated event=id-3 aggregate=id-2 correlation=id-1 causation=null",
                    "BookPlacedOnHold event=id-5 aggregate=id-2 correlation=id-4 causation=null",
                    "BookPlacedOnHold event=id-7 aggregate=id-2 correlation=id-6 causation=null",
                    "BookPlacedOnHold event=id-9 aggregate=id-2 correlation=id-8 causation=null",
                    "BookPlacedOnHold event=id-11 aggregate=id-2 correlation=id-10 causation=null",
                    "BookPlacedOnHold event=id-13 aggregate=id-2 correlation=id-12 causation=null",
                    "MaximumNumberOfHoldsReached event=id-14 aggregate=id-2 correlation=id-12 causation=null"),
                LendingRig.trace(rig.events()));
        }
    }

    // C# LendingGapTests G3 / Node place-on-hold.ts:47: placeOnHold asks for its correlation id before anything can
    // reject it. Four rejections use ids id-4, id-5, id-6 and id-8; only the two that publish (a missing book, a
    // restricted book) take an event id (id-7, id-9).
    @Test
    @DisplayName("W9: placeOnHold takes its correlation id first, also when it rejects the hold")
    void w9PlaceOnHoldTakesItsCorrelationIdFirstAlsoWhenItRejectsTheHold() {
        try (LendingRig rig = LendingRig.open()) {
            PatronId patron = rig.createPatron(PatronType.REGULAR);

            Assertions.assertFalse(rig.placeHold(patron, "book-1", 0L).isOk(), "expected a validation error");
            Assertions.assertFalse(
                rig.placeHold(LendingRig.patron("missing"), "book-1", 7L).isOk(), "expected patron not found");
            Assertions.assertFalse(rig.placeHold(patron, "book-1", 7L).isOk(), "expected book is not available");
            rig.addBook("book-2", "Restricted", "branch-1");
            Assertions.assertFalse(
                rig.placeHold(patron, "book-2", 7L).isOk(), "expected the restricted book rejection");

            Assertions.assertEquals(
                List.of(
                    "PatronCreated event=id-3 aggregate=id-2 correlation=id-1 causation=null",
                    "BookHoldFailed event=id-7 aggregate=id-2 correlation=id-6 causation=null",
                    "BookHoldFailed event=id-9 aggregate=id-2 correlation=id-8 causation=null"),
                LendingRig.trace(rig.events()));
        }
    }

    // C# LendingGapTests G7 / Node patrons.ts:22-35: patronHolds lists holds in book id order, whatever order they
    // were placed in, with the book's branch and the hold's end; an unknown patron has none.
    @Test
    @DisplayName("W1: the facade answers PatronHolds in book id order")
    void w1TheFacadeAnswersPatronHoldsInBookIdOrder() {
        try (LendingRig rig = LendingRig.open()) {
            PatronId patron = rig.createPatron(PatronType.REGULAR);

            rig.holdBooks(patron, "book-2", "book-1");

            Assertions.assertEquals(
                List.of(
                    new Hold(LendingRig.book("book-1"), LendingRig.branch("branch-1"), LendingRig.tillAfter(7)),
                    new Hold(LendingRig.book("book-2"), LendingRig.branch("branch-1"), LendingRig.tillAfter(7))),
                rig.lending.patronHolds(patron));
            Assertions.assertTrue(rig.lending.patronHolds(LendingRig.patron("patron-missing")).isEmpty());
        }
    }

    // C# LendingGapTests G8 (W5) / Node patron.ts:60-70: PatronType.of accepts exactly "Regular" and "Researcher", no
    // trimming and no case folding; anything else is ValidationError on patronType.
    @Test
    @DisplayName("W5: patronTypeOf accepts exactly Regular and Researcher")
    void w5PatronTypeOfAcceptsExactlyRegularAndResearcher() {
        Result<PatronType, ValidationError> regular = PatronType.of("Regular");
        Assertions.assertTrue(regular.isOk(), "Regular");
        Assertions.assertEquals(PatronType.REGULAR, regular.value());
        Assertions.assertEquals("Regular", PatronType.REGULAR.value());
        Result<PatronType, ValidationError> researcher = PatronType.of("Researcher");
        Assertions.assertTrue(researcher.isOk(), "Researcher");
        Assertions.assertEquals(PatronType.RESEARCHER, researcher.value());
        Assertions.assertEquals("Researcher", PatronType.RESEARCHER.value());

        for (String input : List.of(" Regular", "Researcher ", "regular", "Student", "")) {
            Result<PatronType, ValidationError> rejected = PatronType.of(input);

            Assertions.assertFalse(rejected.isOk(), "expected a rejection of '" + input + "'");
            Assertions.assertEquals("patronType", rejected.error().field(), input);
            Assertions.assertEquals("patron type must be Regular or Researcher", rejected.error().getMessage(), input);
        }
    }

    // New (no C# or Node test of its own; Node patron-id.ts uses trimmedNonEmpty like LibraryBranchId.of): a patron id
    // is trimmed, and a blank one is ValidationError on patronId.
    @Test
    @DisplayName("PatronId: a patron id is trimmed and a blank one is rejected")
    void patronIdAPatronIdIsTrimmedAndABlankOneIsRejected() {
        Result<PatronId, ValidationError> trimmed = PatronId.of("  patron-1 ");
        Assertions.assertTrue(trimmed.isOk());
        Assertions.assertEquals("patron-1", trimmed.value().value());
        Assertions.assertEquals(PatronId.of("patron-1").value(), trimmed.value());

        Result<PatronId, ValidationError> blank = PatronId.of("   ");

        Assertions.assertFalse(blank.isOk());
        Assertions.assertEquals("patronId", blank.error().field());
        Assertions.assertEquals("patronId must not be empty", blank.error().getMessage());
    }
}
