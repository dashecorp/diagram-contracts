package library.tests.main;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Optional;
import library.catalogue.BookId;
import library.lending.dailysheet.HoldStatus;
import library.lending.dailysheet.SheetHold;
import library.lending.patron.BookForHold;
import library.lending.patron.Hold;
import library.lending.patron.PatronId;
import library.lending.patron.PatronType;
import library.lending.patron.PlaceOnHoldInput;
import library.main.HttpResponse;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

// The flows of docs/architecture/flows through the whole application as main wires it, with the real dispatcher:
// LibraryApp.drain() delivers what the modules appended. The three pilot flows (add-book-instance, place-on-hold,
// duplicate-hold) record their log to /tmp/library-flow-logs through recordFlow (G5): CI compares it with the diagram
// (flows.ts --app java=full); the tests assert the final state only and never read the log. The place-on-hold flow
// enters through the HTTP request, as its diagram does. Every title carries G5 in its id list so it does not collide
// with the same scenario's title in the lending tests.
final class MainFlowTest {

    // C# AddBookInstanceTests / Node flows/add-book-instance.test.ts S3/F6: AddBook is setup (the diagram starts at
    // AddBookInstance); the copy added at branch-7 is available in lending at that branch, as its type, after delivery.
    @Test
    @DisplayName("S3/F6/G5: a copy added to the catalogue becomes available in lending at the branch it was added to")
    void s3F6G5ACopyAddedToTheCatalogueBecomesAvailableInLendingAtTheBranchItWasAddedTo() {
        try (MainRig rig = MainRig.open(MainRig.SHARED_FLOW_LOGS)) {
            rig.addBook("0321125215");

            rig.app.recordFlow("add-book-instance");
            BookId copy = rig.addInstance("0321125215", "Restricted", "branch-7");
            rig.app.drain();

            Assertions.assertEquals(
                Optional.of(new BookForHold(copy, MainRig.bookType("Restricted"), MainRig.branch("branch-7"))),
                rig.app.lending().findAvailableBook(copy));
        }
    }

    // C# AddBookInstanceTests / Node flows/add-book-instance.test.ts Event delivery: before drain() lending does not
    // know the copy.
    @Test
    @DisplayName("Event delivery/G5: a copy is not available in lending before its event is delivered")
    void eventDeliveryG5ACopyIsNotAvailableInLendingBeforeItsEventIsDelivered() {
        try (MainRig rig = MainRig.open(null)) {
            BookId copy = rig.addCopy("0321125215", "Circulating", "branch-1");

            Assertions.assertTrue(rig.app.lending().findAvailableBook(copy).isEmpty());
        }
    }

    // C# PlaceOnHoldTests / Node flows/place-on-hold.test.ts S5/S16: the hold arrives as POST /profiles/{patronId}/holds
    // (200, empty body); after drain() the patron holds the copy until clock + 3 days, the book is on hold by that
    // patron and no longer available, and the sheet shows the hold active.
    @Test
    @DisplayName("S5/S16/G5: a hold leaves the patron holding it, the book on hold by that patron, and the sheet showing it active")
    void s5S16G5AHoldLeavesThePatronHoldingItTheBookOnHoldByThatPatronAndTheSheetShowingItActive() {
        try (MainRig rig = MainRig.open(MainRig.SHARED_FLOW_LOGS)) {
            BookId copy = rig.addCopy("0321125215", "Circulating", "branch-1");
            rig.app.drain();
            PatronId patron = rig.createPatron(PatronType.REGULAR);

            rig.app.recordFlow("place-on-hold");
            HttpResponse response = rig.hold(patron.value(), MainRig.holdBody(copy.value(), "3"));
            rig.app.drain();

            Assertions.assertEquals(new HttpResponse(200, ""), response);
            Long till = MainRig.START + 3 * MainRig.DAY;
            Assertions.assertEquals(
                List.of(new Hold(copy, MainRig.branch("branch-1"), till)), rig.app.lending().patronHolds(patron));
            Assertions.assertTrue(rig.app.lending().findBookOnHold(copy, patron).isPresent());
            Assertions.assertTrue(rig.app.lending().findAvailableBook(copy).isEmpty());
            Assertions.assertEquals(
                List.of(new SheetHold(copy, patron, MainRig.branch("branch-1"), till, HoldStatus.ACTIVE)),
                rig.app.lending().sheetHolds());
        }
    }

    // C# PlaceOnHoldTests / Node flows/place-on-hold.test.ts S4/F1: a Regular patron's hold on a restricted copy,
    // placed at the use case, is rejected; after drain() nothing changed anywhere.
    @Test
    @DisplayName("S4/F1/G5: a rejected hold changes no state anywhere")
    void s4F1G5ARejectedHoldChangesNoStateAnywhere() {
        try (MainRig rig = MainRig.open(null)) {
            BookId copy = rig.addCopy("0321125215", "Restricted", "branch-1");
            rig.app.drain();
            PatronId patron = rig.createPatron(PatronType.REGULAR);

            Assertions.assertFalse(rig.app.lending().placeOnHold(new PlaceOnHoldInput(patron, copy, 3L)).isOk());
            rig.app.drain();

            Assertions.assertTrue(rig.app.lending().patronHolds(patron).isEmpty());
            Assertions.assertTrue(rig.app.lending().findAvailableBook(copy).isPresent());
            Assertions.assertTrue(rig.app.lending().sheetHolds().isEmpty());
        }
    }

    // C# DuplicateHoldTests / Node flows/duplicate-hold.test.ts S18/S19/F2: two patrons place a hold while nothing is
    // delivered, so both decisions see the copy as available; after drain() A holds the book, B holds nothing, and the
    // sheet shows A active and B canceled, both with the same till. The sheet is listed by book id, then patron id, so
    // the expected rows are sorted by patron id here. The recorded log cannot tell A's publication from B's; the
    // assertion that A holds the book is what catches a swap.
    @Test
    @DisplayName("S18/S19/F2/G5: after a stale-view duplicate, A holds the book, B holds nothing, and the sheet shows A active and B canceled")
    void s18S19F2G5AfterAStaleViewDuplicateAHoldsTheBookBHoldsNothingAndTheSheetShowsAActiveAndBCanceled() {
        try (MainRig rig = MainRig.open(MainRig.SHARED_FLOW_LOGS)) {
            BookId copy = rig.addCopy("0321125215", "Circulating", "branch-1");
            rig.app.drain();
            PatronId first = rig.createPatron(PatronType.REGULAR);
            PatronId second = rig.createPatron(PatronType.REGULAR);
            rig.app.drain();

            rig.app.recordFlow("duplicate-hold");
            Assertions.assertTrue(rig.app.lending().placeOnHold(new PlaceOnHoldInput(first, copy, 3L)).isOk());
            Assertions.assertTrue(rig.app.lending().placeOnHold(new PlaceOnHoldInput(second, copy, 3L)).isOk());
            rig.app.drain();

            Long till = MainRig.START + 3 * MainRig.DAY;
            Assertions.assertTrue(rig.app.lending().findBookOnHold(copy, first).isPresent());
            Assertions.assertTrue(rig.app.lending().findBookOnHold(copy, second).isEmpty());
            Assertions.assertEquals(
                List.of(new Hold(copy, MainRig.branch("branch-1"), till)), rig.app.lending().patronHolds(first));
            Assertions.assertTrue(rig.app.lending().patronHolds(second).isEmpty());
            List<SheetHold> expected = new ArrayList<>(List.of(
                new SheetHold(copy, first, MainRig.branch("branch-1"), till, HoldStatus.ACTIVE),
                new SheetHold(copy, second, MainRig.branch("branch-1"), till, HoldStatus.CANCELED)));
            expected.sort(Comparator.comparing((SheetHold hold) -> hold.patronId().value()));
            Assertions.assertEquals(expected, rig.app.lending().sheetHolds());
        }
    }
}
