package library.tests.lending;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import library.catalogue.BookId;
import library.commons.DomainEvent;
import library.commons.Events;
import library.commons.MalformedEvent;
import library.commons.RegisteredHandler;
import library.lending.book.BookState;
import library.lending.dailysheet.HoldStatus;
import library.lending.dailysheet.SheetHold;
import library.lending.patron.Hold;
import library.lending.patron.PatronId;
import library.lending.patron.PatronType;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

// Scenarios S18, S19 and S24 (docs/java-reference/README.md): two patrons place a hold on one copy before anything is
// delivered; the book component answers the second with BookDuplicateHoldFound and the second patron's hold is
// canceled as a compensation. Delivery is the rig's test pump, one event at a time or until idle.
final class LendingDuplicateHoldTest {

    // C# LendingPatronTests / Node patron.test.ts S19: both holds are placed, the clock moves 5000 ms, events are
    // delivered one at a time until BookDuplicateHoldFound exists, the clock moves 3000 ms more and the rest is
    // delivered. Exactly one BookHoldCanceled (reason duplicate) for the second patron, stamped with the clock at its
    // handling, not the duplicate's; the book stays on hold by the first patron.
    @Test
    @DisplayName("S19: real path duplicate holds are compensated for the second patron")
    void s19RealPathDuplicateHoldsAreCompensatedForTheSecondPatron() {
        try (LendingRig rig = LendingRig.open()) {
            rig.addBook("book-1");
            PatronId first = rig.createPatron(PatronType.REGULAR);
            PatronId second = rig.createPatron(PatronType.REGULAR);
            Assertions.assertTrue(rig.placeHold(first, "book-1", 7L).isOk(), "expected the first hold");
            Assertions.assertTrue(rig.placeHold(second, "book-1", 7L).isOk(), "expected the second hold");
            rig.clock.advance(5_000L);

            boolean more = true;
            while (more && rig.eventsOfType("BookDuplicateHoldFound").isEmpty()) {
                more = rig.pump.deliverNext();
            }
            List<DomainEvent> duplicates = rig.eventsOfType("BookDuplicateHoldFound");
            Assertions.assertEquals(1, duplicates.size());
            DomainEvent duplicate = duplicates.get(0);
            rig.clock.advance(3_000L);
            rig.pump.drain();

            List<DomainEvent> cancellations = rig.eventsOfType("BookHoldCanceled");
            Assertions.assertEquals(1, cancellations.size());
            DomainEvent cancellation = cancellations.get(0);
            Assertions.assertEquals(
                LendingRig.payload(
                    "patronId", second.value(),
                    "bookId", "book-1",
                    "libraryBranchId", "branch-1",
                    "reason", "duplicate"),
                cancellation.payload());
            Assertions.assertEquals(LendingRig.START + 8_000L, cancellation.occurredAt());
            Assertions.assertEquals(LendingRig.START + 5_000L, duplicate.occurredAt());
            rig.assertBook("book-1", BookState.ON_HOLD, first.value());
            Assertions.assertEquals(1, rig.lending.patronHolds(first).size());
            Assertions.assertTrue(rig.lending.patronHolds(second).isEmpty());
        }
    }

    // C# DuplicateHoldTests / Node flows/duplicate-hold.test.ts S18/S19/F2, with the real catalogue copy: two patrons
    // place a hold while nothing is delivered, then everything is delivered. Patron A holds the book; B holds nothing;
    // the sheet shows A active and B canceled, both with the same till (clock + 3 days). The sheet is listed by book
    // id, then patron id, so the expected rows are sorted by patron id here.
    @Test
    @DisplayName("S18/S19/F2: after a stale-view duplicate, A holds the book, B holds nothing, and the sheet shows A active and B canceled")
    void s18S19F2AfterAStaleViewDuplicateAHoldsTheBookBHoldsNothingAndTheSheetShowsAActiveAndBCanceled() {
        try (LibraryRig rig = LibraryRig.open()) {
            BookId copy = rig.addCopy("0321125215", "Circulating", "branch-1");
            rig.pump.drain();
            PatronId first = rig.createPatron(PatronType.REGULAR);
            PatronId second = rig.createPatron(PatronType.REGULAR);
            rig.pump.drain();
            Assertions.assertTrue(rig.placeHold(first, copy, 3L).isOk());
            Assertions.assertTrue(rig.placeHold(second, copy, 3L).isOk());

            rig.pump.drain();

            Long till = LibraryRig.START + 3 * LendingRig.DAY;
            Assertions.assertTrue(rig.lending.findBookOnHold(copy, first).isPresent());
            Assertions.assertTrue(rig.lending.findBookOnHold(copy, second).isEmpty());
            Assertions.assertEquals(
                List.of(new Hold(copy, LendingRig.branch("branch-1"), till)), rig.lending.patronHolds(first));
            Assertions.assertTrue(rig.lending.patronHolds(second).isEmpty());
            List<SheetHold> expected = new ArrayList<>(List.of(
                new SheetHold(copy, first, LendingRig.branch("branch-1"), till, HoldStatus.ACTIVE),
                new SheetHold(copy, second, LendingRig.branch("branch-1"), till, HoldStatus.CANCELED)));
            expected.sort(Comparator.comparing((SheetHold hold) -> hold.patronId().value()));
            Assertions.assertEquals(expected, rig.lending.sheetHolds());
        }
    }

    // C# LendingGapTests G3 (W9/S19): the events of the S19 run in append order with their ids. BookDuplicateHoldFound
    // is caused by the second BookPlacedOnHold (id-10) in its correlation (id-9); BookHoldCanceled is caused by the
    // duplicate (id-11) in the same correlation, and is about the second patron.
    @Test
    @DisplayName("W9/S19: handler events carry the cause's correlation id and event id")
    void w9S19HandlerEventsCarryTheCausesCorrelationIdAndEventId() {
        try (LendingRig rig = LendingRig.open()) {
            rig.addBook("book-1");
            PatronId first = rig.createPatron(PatronType.REGULAR);
            PatronId second = rig.createPatron(PatronType.REGULAR);
            Assertions.assertTrue(rig.placeHold(first, "book-1", 7L).isOk(), "expected the first hold");
            Assertions.assertTrue(rig.placeHold(second, "book-1", 7L).isOk(), "expected the second hold");

            rig.pump.drain();

            Assertions.assertEquals("id-2", first.value());
            Assertions.assertEquals("id-5", second.value());
            Assertions.assertEquals(
                List.of(
                    "PatronCreated event=id-3 aggregate=id-2 correlation=id-1 causation=null",
                    "PatronCreated event=id-6 aggregate=id-5 correlation=id-4 causation=null",
                    "BookPlacedOnHold event=id-8 aggregate=id-2 correlation=id-7 causation=null",
                    "BookPlacedOnHold event=id-10 aggregate=id-5 correlation=id-9 causation=null",
                    "BookDuplicateHoldFound event=id-11 aggregate=book-1 correlation=id-9 causation=id-10",
                    "BookHoldCanceled event=id-12 aggregate=id-5 correlation=id-9 causation=id-11"),
                LendingRig.trace(rig.events()));
        }
    }

    // C# LendingGapTests G5 (Q3/R2) / Node patron/application/events.ts:36-45: a BookDuplicateHoldFound without
    // firstPatronId, or without libraryBranchId, is MalformedEvent naming that field, and nothing is published. The
    // patron handler is called directly, so the exception is the handler's own.
    @Test
    @DisplayName("Q3/R2: a BookDuplicateHoldFound missing firstPatronId or libraryBranchId is malformed")
    void q3R2ABookDuplicateHoldFoundMissingFirstPatronIdOrLibraryBranchIdIsMalformed() {
        try (LendingRig rig = LendingRig.open()) {
            Map<String, Object> noFirst = duplicatePayload("book-1", "patron-first", "patron-second", "branch-1");
            noFirst.remove("firstPatronId");
            MalformedEvent first = Assertions.assertThrowsExactly(
                MalformedEvent.class, () -> deliverDirectToPatron(rig, noFirst, "duplicate-no-first"));
            Assertions.assertEquals("BookDuplicateHoldFound", first.eventType());
            Assertions.assertEquals("duplicate-no-first", first.eventId());
            Assertions.assertEquals("firstPatronId", first.field());

            Map<String, Object> noBranch = duplicatePayload("book-1", "patron-first", "patron-second", "branch-1");
            noBranch.remove("libraryBranchId");
            MalformedEvent branch = Assertions.assertThrowsExactly(
                MalformedEvent.class, () -> deliverDirectToPatron(rig, noBranch, "duplicate-no-branch"));
            Assertions.assertEquals("BookDuplicateHoldFound", branch.eventType());
            Assertions.assertEquals("duplicate-no-branch", branch.eventId());
            Assertions.assertEquals("libraryBranchId", branch.field());

            Assertions.assertTrue(rig.events().isEmpty());
        }
    }

    // C# LendingGapTests G5 (Q3/R2) / Node patron/application/events.ts:40-43: bookId is the first field read, so a
    // payload missing both bookId and secondPatronId is malformed on "bookId".
    @Test
    @DisplayName("Q3/R2: a BookDuplicateHoldFound is parsed bookId first, then the patrons, then the branch")
    void q3R2ABookDuplicateHoldFoundIsParsedBookIdFirstThenThePatronsThenTheBranch() {
        try (LendingRig rig = LendingRig.open()) {
            Map<String, Object> payload = duplicatePayload("book-1", "patron-first", "patron-second", "branch-1");
            payload.remove("bookId");
            payload.remove("secondPatronId");

            MalformedEvent error = Assertions.assertThrowsExactly(
                MalformedEvent.class, () -> deliverDirectToPatron(rig, payload, "duplicate-no-book"));

            Assertions.assertEquals("bookId", error.field());
        }
    }

    // C# LendingGapTests G10 / Node patron/application/handlers.ts:12-13: a BookDuplicateHoldFound naming a second
    // patron lending does not know publishes nothing and stores nothing.
    @Test
    @DisplayName("S19/G10: a duplicate hold naming an unknown second patron publishes and saves nothing")
    void s19G10ADuplicateHoldNamingAnUnknownSecondPatronPublishesAndSavesNothing() {
        try (LendingRig rig = LendingRig.open()) {
            rig.deliverToPatron(
                "BookDuplicateHoldFound",
                "duplicate-unknown",
                duplicatePayload("book-1", "patron-first", "patron-missing", "branch-1"));

            Assertions.assertTrue(rig.events().isEmpty());
            Assertions.assertTrue(rig.lending.patronHolds(LendingRig.patron("patron-missing")).isEmpty());
        }
    }

    // C# LendingGapTests G10 / Node patron/application/handlers.ts:15-16: a BookDuplicateHoldFound naming a second
    // patron who does not hold that book publishes nothing and leaves that patron's other hold alone.
    @Test
    @DisplayName("S19/G10: a duplicate hold naming a second patron without that hold publishes and saves nothing")
    void s19G10ADuplicateHoldNamingASecondPatronWithoutThatHoldPublishesAndSavesNothing() {
        try (LendingRig rig = LendingRig.open()) {
            PatronId second = rig.createPatron(PatronType.REGULAR);
            rig.holdBooks(second, "book-2");
            Assertions.assertEquals(2, rig.events().size());

            rig.deliverToPatron(
                "BookDuplicateHoldFound",
                "duplicate-not-held",
                duplicatePayload("book-1", "patron-first", second.value(), "branch-1"));

            Assertions.assertEquals(2, rig.events().size());
            Assertions.assertEquals(
                List.of(new Hold(LendingRig.book("book-2"), LendingRig.branch("branch-1"), LendingRig.tillAfter(7))),
                rig.lending.patronHolds(second));
        }
    }

    // The payload of BookDuplicateHoldFound as the book component publishes it, as a map a test can remove keys from.
    private static Map<String, Object> duplicatePayload(
        String bookId, String firstPatronId, String secondPatronId, String branchId) {
        Map<String, Object> payload = new HashMap<>();
        payload.put("bookId", bookId);
        payload.put("firstPatronId", firstPatronId);
        payload.put("secondPatronId", secondPatronId);
        payload.put("libraryBranchId", branchId);
        return payload;
    }

    // Calls the patron handler for BookDuplicateHoldFound at once, outside any transaction, so a MalformedEvent comes
    // out of the handler itself.
    private static void deliverDirectToPatron(LendingRig rig, Map<String, Object> payload, String eventId) {
        DomainEvent event = Events.newEvent(
            "BookDuplicateHoldFound", "book-1", payload, eventId, LendingRig.START, "correlation-" + eventId, null);
        RegisteredHandler handler = rig.handlerOf("BookDuplicateHoldFound", "patron");
        handler.handler().accept(event);
    }
}
