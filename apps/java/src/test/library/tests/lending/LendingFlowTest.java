package library.tests.lending;

import java.util.List;
import java.util.Optional;
import library.catalogue.BookId;
import library.lending.dailysheet.HoldStatus;
import library.lending.dailysheet.SheetHold;
import library.lending.patron.BookForHold;
import library.lending.patron.Hold;
import library.lending.patron.PatronId;
import library.lending.patron.PatronType;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

// The flows of docs/architecture/flows (add-book-instance, place-on-hold) across the real catalogue and lending on one
// bus (S3, S4, S5, S16, S24). The flow recordings (G5) come with main; the final state is asserted here. The place-on-hold
// flow starts at the face, not at the HTTP route. The duplicate-hold flow is in LendingDuplicateHoldTest.
final class LendingFlowTest {

    // C# AddBookInstanceTests / Node flows/add-book-instance.test.ts S3/F6: a copy added in the catalogue reaches
    // lending's book component when the BookInstanceAddedToCatalogue event is delivered, at the branch it was added to.
    @Test
    @DisplayName("S3/F6: a copy added to the catalogue becomes available in lending at the branch it was added to")
    void s3F6ACopyAddedToTheCatalogueBecomesAvailableInLendingAtTheBranchItWasAddedTo() {
        try (LibraryRig rig = LibraryRig.open()) {
            BookId copy = rig.addCopy("0321125215", "Restricted", "branch-7");

            rig.pump.drain();

            Assertions.assertEquals(
                Optional.of(new BookForHold(copy, LendingRig.bookType("Restricted"), LendingRig.branch("branch-7"))),
                rig.lending.findAvailableBook(copy));
        }
    }

    // C# AddBookInstanceTests / Node flows/add-book-instance.test.ts Event delivery: before the event is delivered
    // lending does not know the copy.
    @Test
    @DisplayName("Event delivery: a copy is not available in lending before its event is delivered")
    void eventDeliveryACopyIsNotAvailableInLendingBeforeItsEventIsDelivered() {
        try (LibraryRig rig = LibraryRig.open()) {
            BookId copy = rig.addCopy("0321125215", "Circulating", "branch-1");

            Assertions.assertTrue(rig.lending.findAvailableBook(copy).isEmpty());
        }
    }

    // C# PlaceOnHoldTests / Node flows/place-on-hold.test.ts S5/S16: after the hold and the delivery the patron holds
    // the copy until clock + 3 days, the book is on hold by that patron and no longer available, and the sheet shows
    // the hold active.
    @Test
    @DisplayName("S5/S16: a hold leaves the patron holding it, the book on hold by that patron, and the sheet showing it active")
    void s5S16AHoldLeavesThePatronHoldingItTheBookOnHoldByThatPatronAndTheSheetShowingItActive() {
        try (LibraryRig rig = LibraryRig.open()) {
            BookId copy = rig.addCopy("0321125215", "Circulating", "branch-1");
            rig.pump.drain();
            PatronId patron = rig.createPatron(PatronType.REGULAR);

            Assertions.assertTrue(rig.placeHold(patron, copy, 3L).isOk());
            rig.pump.drain();

            Long till = LibraryRig.START + 3 * LendingRig.DAY;
            Assertions.assertEquals(
                List.of(new Hold(copy, LendingRig.branch("branch-1"), till)), rig.lending.patronHolds(patron));
            Assertions.assertTrue(rig.lending.findBookOnHold(copy, patron).isPresent());
            Assertions.assertTrue(rig.lending.findAvailableBook(copy).isEmpty());
            Assertions.assertEquals(
                List.of(new SheetHold(copy, patron, LendingRig.branch("branch-1"), till, HoldStatus.ACTIVE)),
                rig.lending.sheetHolds());
        }
    }

    // C# PlaceOnHoldTests / Node flows/place-on-hold.test.ts S4/F1: a Regular patron's hold on a restricted copy is
    // rejected and, after delivery, nothing changed: no hold, the copy still available, an empty sheet.
    @Test
    @DisplayName("S4/F1: a rejected hold changes no state anywhere")
    void s4F1ARejectedHoldChangesNoStateAnywhere() {
        try (LibraryRig rig = LibraryRig.open()) {
            BookId copy = rig.addCopy("0321125215", "Restricted", "branch-1");
            rig.pump.drain();
            PatronId patron = rig.createPatron(PatronType.REGULAR);

            Assertions.assertFalse(rig.placeHold(patron, copy, 3L).isOk());
            rig.pump.drain();

            Assertions.assertTrue(rig.lending.patronHolds(patron).isEmpty());
            Assertions.assertTrue(rig.lending.findAvailableBook(copy).isPresent());
            Assertions.assertTrue(rig.lending.sheetHolds().isEmpty());
        }
    }
}
