package library.tests.lending;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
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

// Scenarios S18, S19 and S24 (docs/java-reference/README.md#scenarios-the-port-must-reproduce), the flow of
// docs/architecture/flows/duplicate-hold.md: two patrons place a hold on one copy before anything is delivered; the
// book component answers the second with BookDuplicateHoldFound and the second patron's hold is canceled as a
// compensation. Delivery is the rig's test pump (a test helper, docs/architecture/faces.md#lending), one event at a
// time or until idle.
final class LendingDuplicateHoldTest {

    // Doc: docs/architecture/flows/duplicate-hold.md#duplicate-hold-detected-and-compensated (S19, README.md "at the
    // clock's time") and events.md#events-and-their-payloads: exactly one BookHoldCanceled with reason `duplicate` for
    // the second patron, created at the clock's time when it is handled (events.md#envelope-rules: `occurredAt` is
    // the clock's time when the event is created), not at the duplicate's time; the book stays on hold by the first
    // patron.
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

    // Doc: docs/architecture/flows/duplicate-hold.md#duplicate-hold-detected-and-compensated (final state: the book is
    // on hold by A; A has the hold, B has none; the sheet shows A active and B canceled; S18, S19, F2), with the real
    // catalogue copy. The sheet is listed by book id, then patron id (data.md#daily-sheet-rows), so the expected rows
    // are sorted by patron id here.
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

    // Doc: docs/architecture/flows/duplicate-hold.md (sequence: both placements, then BookDuplicateHoldFound, then
    // BookHoldCanceled) and docs/architecture/events.md#envelope-rules and #events-and-their-payloads: a handler's event
    // carries the correlation id of the event it reacts to and that event's id as its causation id. The duplicate is
    // caused by the second BookPlacedOnHold and is about the copy; the cancellation is caused by the duplicate and is
    // about the second patron; all event ids are distinct (S19).
    @Test
    @DisplayName("S19: handler events carry the cause's correlation id and event id")
    void s19HandlerEventsCarryTheCausesCorrelationIdAndEventId() {
        try (LendingRig rig = LendingRig.open()) {
            rig.addBook("book-1");
            PatronId first = rig.createPatron(PatronType.REGULAR);
            PatronId second = rig.createPatron(PatronType.REGULAR);
            Assertions.assertTrue(rig.placeHold(first, "book-1", 7L).isOk(), "expected the first hold");
            Assertions.assertTrue(rig.placeHold(second, "book-1", 7L).isOk(), "expected the second hold");

            rig.pump.drain();

            Assertions.assertEquals(
                List.of(
                    "PatronCreated",
                    "PatronCreated",
                    "BookPlacedOnHold",
                    "BookPlacedOnHold",
                    "BookDuplicateHoldFound",
                    "BookHoldCanceled"),
                rig.eventTypes());
            DomainEvent secondPlaced = rig.eventsOfType("BookPlacedOnHold").get(1);
            DomainEvent duplicate = rig.eventsOfType("BookDuplicateHoldFound").get(0);
            DomainEvent cancellation = rig.eventsOfType("BookHoldCanceled").get(0);
            Assertions.assertEquals(second.value(), secondPlaced.aggregateId());
            Assertions.assertEquals("book-1", duplicate.aggregateId());
            Assertions.assertEquals(second.value(), cancellation.aggregateId());
            Assertions.assertEquals(secondPlaced.correlationId(), duplicate.correlationId());
            Assertions.assertEquals(secondPlaced.eventId(), duplicate.causationId());
            Assertions.assertEquals(duplicate.correlationId(), cancellation.correlationId());
            Assertions.assertEquals(duplicate.eventId(), cancellation.causationId());
            Set<String> eventIds = new HashSet<>();
            for (DomainEvent event : rig.events()) {
                Assertions.assertTrue(eventIds.add(event.eventId()), "event ids are distinct: " + event.type());
            }
        }
    }

    // Doc: docs/architecture/events.md#handlers-and-their-ids (handler rules: a missing field is a malformed-event
    // error naming the field, never ignored) and #events-and-their-payloads (BookDuplicateHoldFound has `bookId`,
    // `firstPatronId`, `secondPatronId` and `libraryBranchId`): with any one of them missing the patron handler fails
    // naming that field, and nothing is published. The handler is called directly, so the exception is its own.
    @Test
    @DisplayName("Handler rule: a BookDuplicateHoldFound missing a payload field is malformed on that field")
    void handlerRuleABookDuplicateHoldFoundMissingAPayloadFieldIsMalformedOnThatField() {
        try (LendingRig rig = LendingRig.open()) {
            for (String missing : List.of("bookId", "firstPatronId", "secondPatronId", "libraryBranchId")) {
                Map<String, Object> payload = duplicatePayload("book-1", "patron-first", "patron-second", "branch-1");
                payload.remove(missing);

                MalformedEvent error = Assertions.assertThrows(
                    MalformedEvent.class, () -> deliverDirectToPatron(rig, payload, "duplicate-no-" + missing));

                Assertions.assertEquals(missing, error.field());
            }

            Assertions.assertTrue(rig.events().isEmpty());
        }
    }

    // Doc: docs/architecture/flows/duplicate-hold.md (last paragraph) and events.md#handlers-and-their-ids (handler
    // rules): if the second patron is unknown the compensation does nothing: it changes no record and publishes
    // nothing.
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

    // Doc: docs/architecture/flows/duplicate-hold.md (last paragraph) and events.md#handlers-and-their-ids (handler
    // rules): if the second patron no longer holds the copy the compensation does nothing: it changes no record
    // (the patron's other hold stays) and publishes nothing.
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

    // Doc: docs/architecture/events.md#events-and-their-payloads (rules for these rows: a canceled hold's
    // `libraryBranchId` is the branch of the hold that was removed, as the patron's own record holds it): the patron
    // holds the copy at branch-1, so a BookDuplicateHoldFound that names another branch still cancels with branch-1,
    // and the hold is gone (S19).
    @Test
    @DisplayName("S19: the canceled hold carries the removed hold's branch, not the duplicate event's")
    void s19TheCanceledHoldCarriesTheRemovedHoldsBranchNotTheDuplicateEvents() {
        try (LendingRig rig = LendingRig.open()) {
            PatronId second = rig.createPatron(PatronType.REGULAR);
            rig.holdBooks(second, "book-1");

            rig.deliverToPatron(
                "BookDuplicateHoldFound",
                "duplicate-other-branch",
                duplicatePayload("book-1", "patron-first", second.value(), "branch-9"));

            List<DomainEvent> cancellations = rig.eventsOfType("BookHoldCanceled");
            Assertions.assertEquals(1, cancellations.size());
            Assertions.assertEquals(
                LendingRig.payload(
                    "patronId", second.value(),
                    "bookId", "book-1",
                    "libraryBranchId", "branch-1",
                    "reason", "duplicate"),
                cancellations.get(0).payload());
            Assertions.assertTrue(rig.lending.patronHolds(second).isEmpty());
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
