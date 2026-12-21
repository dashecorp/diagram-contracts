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
// bus (S3, S4, S5, S16, S24). The flow recordings (G5, docs/verification/flow-recordings.md) check the message
// sequence; the final state is asserted here. The place-on-hold flow starts at the face, not at the HTTP route
// (docs/architecture/faces.md#lending). The duplicate-hold flow is in LendingDuplicateHoldTest.
final class LendingFlowTest {

    // Doc: docs/architecture/flows/add-book-instance.md (final state: the copy is available at the branch given in
    // AddBookInstance; S3, F6): a copy added in the catalogue reaches lending when its event is delivered.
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

    // Doc: docs/architecture/events.md#handlers-and-their-ids (a copy added in the catalogue is available in lending
    // only after its event is delivered) and flows/add-book-instance.md (the event is delivered asynchronously).
    @Test
    @DisplayName("Event delivery: a copy is not available in lending before its event is delivered")
    void eventDeliveryACopyIsNotAvailableInLendingBeforeItsEventIsDelivered() {
        try (LibraryRig rig = LibraryRig.open()) {
            BookId copy = rig.addCopy("0321125215", "Circulating", "branch-1");

            Assertions.assertTrue(rig.lending.findAvailableBook(copy).isEmpty());
        }
    }

    // Doc: docs/architecture/flows/place-on-hold.md (final state: the patron has the hold; the copy is on hold by that
    // patron until the hold's end; the sheet shows the hold active; S5, S16).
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

    // Doc: docs/architecture/flows/place-on-hold.md ("A rejected hold changes no patron, copy or sheet"; S4, F1): a
    // regular patron's hold on a restricted copy is rejected and, after delivery, nothing changed.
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
