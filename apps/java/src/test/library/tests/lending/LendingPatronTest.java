package library.tests.lending;

import java.util.HashSet;
import java.util.List;
import java.util.Set;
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

// Scenarios S4-S12, S-3 and F1 (docs/java-reference/README.md#scenarios-the-port-must-reproduce): a patron's hold is
// accepted or rejected by the checks of docs/architecture/flows/place-on-hold.md#checks-and-reasons, in that order, and
// the outcome is published as an event (docs/architecture/events.md). State is read through the lending face
// (docs/architecture/faces.md#lending: patronHolds, findBook), events through the rig's recording outbox. No event is
// delivered unless a test says so, so every copy stays available in the book component while a patron places holds.
final class LendingPatronTest {

    // Doc: docs/architecture/flows/place-on-hold.md#checks-and-reasons check 5: the reason "Regular patrons cannot hold
    // restricted books" is returned and published once as BookHoldFailed with the copy's branch (payload fields in
    // docs/architecture/events.md#events-and-their-payloads); no hold is placed or stored (S4, F1).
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

    // Doc: docs/java-reference/README.md S5 and place-on-hold.md#checks-and-reasons (a hold's end is the clock's time
    // plus the length in days of 86400000 ms): a researcher's hold on a circulating copy publishes BookPlacedOnHold.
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

    // Doc: docs/architecture/events.md#events-and-their-payloads: BookPlacedOnHold is published by the patron component
    // (module lending) with the patron's id as aggregate id, and one placement appends one event.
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

    // Doc: place-on-hold.md#checks-and-reasons check 7 (S6): a regular patron with five holds is refused a sixth with
    // "patron cannot hold more books"; five BookPlacedOnHold events and five stored holds remain.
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

    // Doc: place-on-hold.md#checks-and-reasons check 6 (S7): two overdue checkouts at the copy's branch block the hold;
    // the published BookHoldFailed carries the copy's branch. The overdue checkouts come from the faces.md#lending test
    // seam "register an overdue checkout".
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

    // Doc: docs/java-reference/README.md S8: overdue checkouts at another branch do not block a hold.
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

    // Doc: place-on-hold.md#checks-and-reasons check 8 (S9): a regular patron's open-ended hold (no length) is refused
    // with "regular patron cannot place open ended holds".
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

    // Doc: docs/java-reference/README.md S10 and events.md#events-and-their-payloads (`till` is null for an open-ended
    // hold): a researcher's open-ended hold is published with no end.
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

    // Doc: place-on-hold.md#checks-and-reasons (a hold's end is the clock's time plus the length in days of 86400000
    // ms) and README.md S11: a hold of 3 days ends 3 days after it starts.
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

    // Doc: events.md#events-and-their-payloads (rules for these rows): a regular patron's fifth hold publishes
    // BookPlacedOnHold and then MaximumNumberOfHoldsReached with numberOfHolds 5 (README.md S12).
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

    // Doc: events.md#events-and-their-payloads (rules for these rows: only a regular patron's fifth hold publishes the
    // maximum event) and findings.md F11: a researcher reaching five holds gets no maximum warning.
    @Test
    @DisplayName("F11: a researcher reaching five holds gets no maximum warning")
    void f11AResearcherReachingFiveHoldsGetsNoMaximumWarning() {
        try (LendingRig rig = LendingRig.open()) {
            PatronId patron = rig.createPatron(PatronType.RESEARCHER);

            rig.holdBooks(patron, "book-1", "book-2", "book-3", "book-4", "book-5");

            Assertions.assertEquals(0, rig.eventsOfType("MaximumNumberOfHoldsReached").size());
        }
    }

    // Doc: place-on-hold.md#checks-and-reasons check 4 (README.md S18, S-3 port addition): asking again for a copy the
    // patron holds is rejected with "patron already holds this book", published once as BookHoldFailed with the copy's
    // branch, and leaves one hold. No delivery has run, so the copy still lists as available.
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

    // Doc: place-on-hold.md#checks-and-reasons checks 5 to 8 run in that order and the first failing check wins: a
    // regular patron with five holds and two overdue checkouts is refused first for a restricted copy, then for the
    // overdue checkouts; another regular patron with five holds asking open-ended is refused for the maximum, not for
    // the open end (S4-S12).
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

    // Doc: place-on-hold.md#checks-and-reasons check 1 (README.md S11, D49): a length outside 1 to 365 is invalid input
    // naming `holdDays` with the text "holdDays must be a whole number from 1 to 365", checked before the patron is
    // looked up (check 2; the patron here does not exist) and publishing no event.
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

    // Doc: place-on-hold.md#checks-and-reasons check 2: an unknown patron is rejected with "patron not found" and no
    // BookHoldFailed is published (F1).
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

    // Doc: place-on-hold.md#checks-and-reasons check 3 and events.md#events-and-their-payloads: a copy lending does not
    // list as available is rejected with "book is not available" and published as BookHoldFailed with a null branch
    // (F1).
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

    // Doc: place-on-hold.md#checks-and-reasons check 7 and event-storming.md#process-placing-a-book-on-hold (the maximum
    // applies to regular patrons): a researcher's sixth hold is placed, with no failure and no warning.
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

    // Doc: place-on-hold.md#checks-and-reasons ("the already-held check runs before" the four policies; check 4 before
    // checks 5 to 8): a regular patron with five holds and two overdue checkouts who asks again for a copy they hold
    // is told "patron already holds this book", not "overdue" or "more books".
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

    // Doc: place-on-hold.md#checks-and-reasons check 1 (README.md S11, D49): 365 days is the longest hold and ends 365
    // days after the clock; one day more is invalid input naming `holdDays` and changes nothing.
    @Test
    @DisplayName("S11: a hold of 365 days, the longest, ends 365 days after it starts")
    void s11AHoldOf365DaysTheLongestEnds365DaysAfterItStarts() {
        try (LendingRig rig = LendingRig.open()) {
            PatronId patron = rig.createPatron(PatronType.REGULAR);
            rig.addBook("book-1");
            rig.addBook("book-2");

            Result<BookPlacedOnHold, PlaceOnHoldRejection> longest = rig.placeHold(patron, "book-1", 365L);

            Assertions.assertTrue(longest.isOk(), "expected the longest hold to be placed");
            Assertions.assertEquals(LendingRig.tillAfter(365), longest.value().till());
            Result<BookPlacedOnHold, PlaceOnHoldRejection> tooLong = rig.placeHold(patron, "book-2", 366L);

            Assertions.assertFalse(tooLong.isOk());
            RejectedHoldInput rejected = Assertions.assertInstanceOf(RejectedHoldInput.class, tooLong.error());
            Assertions.assertEquals("holdDays", rejected.error().field());
            Assertions.assertEquals(1, rig.eventsOfType("BookPlacedOnHold").size());
            Assertions.assertEquals(0, rig.eventsOfType("BookHoldFailed").size());
            Assertions.assertEquals(1, rig.lending.patronHolds(patron).size());
        }
    }

    // Doc: docs/architecture/events.md#events-and-their-payloads and #envelope-rules: createPatron publishes one
    // PatronCreated whose aggregate id is the new patron's id, with the patron's id and type in the payload, the
    // command's correlation id and a null causation id.
    @Test
    @DisplayName("createPatron publishes PatronCreated for the new patron with no cause")
    void createPatronPublishesPatronCreatedForTheNewPatronWithNoCause() {
        try (LendingRig rig = LendingRig.open()) {
            PatronId patron = rig.createPatron(PatronType.REGULAR);

            List<DomainEvent> created = rig.eventsOfType("PatronCreated");
            Assertions.assertEquals(1, created.size());
            DomainEvent event = created.get(0);
            Assertions.assertEquals(patron.value(), event.aggregateId());
            Assertions.assertEquals(
                LendingRig.payload("patronId", patron.value(), "patronType", PatronType.REGULAR.value()),
                event.payload());
            Assertions.assertNotNull(event.eventId());
            Assertions.assertNotNull(event.correlationId());
            Assertions.assertNull(event.causationId());
        }
    }

    // Doc: docs/architecture/events.md#envelope-rules: every event of one command carries that command's correlation id
    // and a null causation id; each event has its own id; the aggregate is the patron. A regular patron's fifth hold
    // publishes BookPlacedOnHold and then MaximumNumberOfHoldsReached in one correlation (events.md, rules for these
    // rows); a new command has a new correlation id.
    @Test
    @DisplayName("placeOnHold's events share the command's correlation id and name the patron as aggregate")
    void placeOnHoldsEventsShareTheCommandsCorrelationIdAndNameThePatronAsAggregate() {
        try (LendingRig rig = LendingRig.open()) {
            PatronId patron = rig.createPatron(PatronType.REGULAR);

            rig.holdBooks(patron, "book-1", "book-2", "book-3", "book-4", "book-5");

            List<DomainEvent> events = rig.events();
            Assertions.assertEquals(
                List.of(
                    "PatronCreated",
                    "BookPlacedOnHold",
                    "BookPlacedOnHold",
                    "BookPlacedOnHold",
                    "BookPlacedOnHold",
                    "BookPlacedOnHold",
                    "MaximumNumberOfHoldsReached"),
                rig.eventTypes());
            Set<String> eventIds = new HashSet<>();
            Set<String> placementCorrelations = new HashSet<>();
            for (DomainEvent event : events) {
                Assertions.assertEquals(patron.value(), event.aggregateId(), event.type());
                Assertions.assertNull(event.causationId(), event.type());
                Assertions.assertNotNull(event.correlationId(), event.type());
                Assertions.assertTrue(eventIds.add(event.eventId()), "event ids are distinct: " + event.type());
                if (event.type().equals("BookPlacedOnHold")) {
                    Assertions.assertTrue(
                        placementCorrelations.add(event.correlationId()), "one correlation id per command");
                }
            }
            Assertions.assertEquals(
                events.get(5).correlationId(), events.get(6).correlationId(), "the maximum shares its placement's id");
        }
    }

    // Doc: docs/architecture/flows/place-on-hold.md#checks-and-reasons (a rejected hold can publish only the
    // BookHoldFailed of checks 3 to 8, which carries the command's correlation id and a null causation id) and
    // events.md#envelope-rules: of four rejected holds only the two that name a copy publish; each has its own event
    // id and its own correlation id.
    @Test
    @DisplayName("placeOnHold's rejections publish BookHoldFailed with the command's own correlation id and no cause")
    void placeOnHoldsRejectionsPublishBookHoldFailedWithTheCommandsOwnCorrelationIdAndNoCause() {
        try (LendingRig rig = LendingRig.open()) {
            PatronId patron = rig.createPatron(PatronType.REGULAR);

            Assertions.assertFalse(rig.placeHold(patron, "book-1", 0L).isOk(), "expected a validation error");
            Assertions.assertFalse(
                rig.placeHold(LendingRig.patron("missing"), "book-1", 7L).isOk(), "expected patron not found");
            Assertions.assertFalse(rig.placeHold(patron, "book-1", 7L).isOk(), "expected book is not available");
            rig.addBook("book-2", "Restricted", "branch-1");
            Assertions.assertFalse(
                rig.placeHold(patron, "book-2", 7L).isOk(), "expected the restricted book rejection");

            Assertions.assertEquals(List.of("PatronCreated", "BookHoldFailed", "BookHoldFailed"), rig.eventTypes());
            List<DomainEvent> failed = rig.eventsOfType("BookHoldFailed");
            DomainEvent notAvailable = failed.get(0);
            DomainEvent restricted = failed.get(1);
            for (DomainEvent event : failed) {
                Assertions.assertEquals(patron.value(), event.aggregateId());
                Assertions.assertNull(event.causationId());
                Assertions.assertNotNull(event.correlationId());
            }
            Assertions.assertNotEquals(notAvailable.eventId(), restricted.eventId());
            Assertions.assertNotEquals(notAvailable.correlationId(), restricted.correlationId());
        }
    }

    // Doc: docs/architecture/faces.md#lending ("A patron's holds": copy, branch and end, ordered by copy id): the holds
    // are listed in copy id order whatever order they were placed in; an unknown patron has none.
    @Test
    @DisplayName("A patron's holds are listed in book id order")
    void aPatronsHoldsAreListedInBookIdOrder() {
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

    // Doc: docs/domain/event-storming.md#process-placing-a-book-on-hold ("The patron's type is written `Regular` or
    // `Researcher` exactly; anything else is refused") and faces.md#lending (`PatronType` with `of(String)` and
    // `value()`): PatronType.of accepts exactly those two texts, with no trimming and no case folding.
    @Test
    @DisplayName("PatronType accepts exactly Regular and Researcher")
    void patronTypeAcceptsExactlyRegularAndResearcher() {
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
        }
    }

    // Doc: docs/architecture/faces.md#module-faces (conventions): an id is text, trimmed, and not blank after trimming;
    // a value type that holds one refuses a blank, naming the field.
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
    }
}
