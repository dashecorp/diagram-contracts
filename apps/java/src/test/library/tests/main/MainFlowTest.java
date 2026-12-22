package library.tests.main;

import library.catalogue.BookId;
import library.lending.patron.PatronId;
import library.lending.patron.PatronType;
import library.lending.patron.PlaceOnHoldInput;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

// The flows of docs/architecture/flows through the whole application as main wires it, with the real dispatcher:
// LibraryApp.drain() delivers what the modules appended (docs/runtime.md#draining-the-outbox). These two need no
// recording; the three pilot flows, which record their log, join this class with the flow recorder.
final class MainFlowTest {

    // Doc: docs/architecture/faces.md#lending: events reach lending from the catalogue only after they are delivered,
    // so a copy added in the catalogue is available in lending only after a drain.
    @Test
    @DisplayName("Event delivery/G5: a copy is not available in lending before its event is delivered")
    void eventDeliveryG5ACopyIsNotAvailableInLendingBeforeItsEventIsDelivered() {
        try (MainRig rig = MainRig.open(null)) {
            BookId copy = rig.addCopy("0321125215", "Circulating", "branch-1");

            Assertions.assertTrue(rig.app.lending().findAvailableBook(copy).isEmpty());
        }
    }

    // Doc: docs/architecture/flows/place-on-hold.md#checks-and-reasons: a rejected hold (check 5, a Regular patron on
    // a restricted copy) changes no patron, copy or sheet (S4, F1).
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
}
