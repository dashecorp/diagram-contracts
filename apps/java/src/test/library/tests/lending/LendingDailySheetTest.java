package library.tests.lending;

import java.util.List;
import library.lending.dailysheet.CheckoutStatus;
import library.lending.dailysheet.HoldStatus;
import library.lending.dailysheet.SheetCheckout;
import library.lending.dailysheet.SheetHold;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

// Scenario S22 (docs/java-reference/README.md): the daily sheet follows the patron events. Holds are active, then
// canceled, expired or checked out; checkouts are checked out, then returned or overdue. Events no command produces yet
// (checkout, return, expiry, overdue: later plan steps) are published here directly as the patron component, as the
// Node and C# tests do; the rig then delivers everything pending and the sheet is read through sheetHolds and
// sheetCheckouts. A handler that throws would end the delivery, so "nothing changed" cannot pass by a failure.
final class LendingDailySheetTest {

    private static final String COPY = "copy-1";
    private static final String ANN = "patron-ann";
    private static final String BOB = "patron-bob";
    private static final String BRANCH = "branch-1";

    private static SheetHold hold(String book, String patron, String branch, Long till, HoldStatus status) {
        return new SheetHold(
            LendingRig.book(book), LendingRig.patron(patron), LendingRig.branch(branch), till, status);
    }

    private static SheetCheckout checkout(String book, String patron, String branch, CheckoutStatus status) {
        return new SheetCheckout(LendingRig.book(book), LendingRig.patron(patron), LendingRig.branch(branch), status);
    }

    // C# LendingDailySheetTests / Node dailysheet.test.ts S22: a BookPlacedOnHold is an Active row with its end.
    @Test
    @DisplayName("S22: a placed hold is an active row with its end")
    void s22APlacedHoldIsAnActiveRowWithItsEnd() {
        try (LendingRig rig = LendingRig.open()) {
            rig.publishAsPatron("BookPlacedOnHold", ANN, LendingRig.placedPayload(COPY, ANN, BRANCH, 5_000_000L));

            Assertions.assertEquals(
                List.of(hold(COPY, ANN, BRANCH, 5_000_000L, HoldStatus.ACTIVE)), rig.lending.sheetHolds());
        }
    }

    // C# LendingDailySheetTests / Node dailysheet.test.ts S22: a BookHoldCanceled for Bob cancels Bob's row only.
    @Test
    @DisplayName("S22: a canceled hold is canceled, and only that patron's row changes")
    void s22ACanceledHoldIsCanceledAndOnlyThatPatronsRowChanges() {
        try (LendingRig rig = LendingRig.open()) {
            rig.publishAsPatron("BookPlacedOnHold", ANN, LendingRig.placedPayload(COPY, ANN, BRANCH, 5_000_000L));
            rig.publishAsPatron("BookPlacedOnHold", BOB, LendingRig.placedPayload(COPY, BOB, BRANCH, 5_000_000L));
            rig.publishAsPatron(
                "BookHoldCanceled",
                BOB,
                LendingRig.payload(
                    "bookId", COPY, "patronId", BOB, "libraryBranchId", BRANCH, "reason", "duplicate"));

            Assertions.assertEquals(
                List.of(
                    hold(COPY, ANN, BRANCH, 5_000_000L, HoldStatus.ACTIVE),
                    hold(COPY, BOB, BRANCH, 5_000_000L, HoldStatus.CANCELED)),
                rig.lending.sheetHolds());
        }
    }

    // C# LendingDailySheetTests / Node dailysheet.test.ts S22: a BookHoldExpired makes the row Expired.
    @Test
    @DisplayName("S22: an expired hold is expired")
    void s22AnExpiredHoldIsExpired() {
        try (LendingRig rig = LendingRig.open()) {
            rig.publishAsPatron("BookPlacedOnHold", ANN, LendingRig.placedPayload(COPY, ANN, BRANCH, 5_000_000L));
            rig.publishAsPatron("BookHoldExpired", ANN, LendingRig.bookPatronBranchPayload(COPY, ANN, BRANCH));

            Assertions.assertEquals(
                List.of(hold(COPY, ANN, BRANCH, 5_000_000L, HoldStatus.EXPIRED)), rig.lending.sheetHolds());
        }
    }

    // C# LendingDailySheetTests / Node dailysheet.test.ts S22: a BookCheckedOut closes the hold as CheckedOut and opens a
    // checkout row.
    @Test
    @DisplayName("S22: a checkout closes the hold as checked out and opens a checkout row")
    void s22ACheckoutClosesTheHoldAsCheckedOutAndOpensACheckoutRow() {
        try (LendingRig rig = LendingRig.open()) {
            rig.publishAsPatron("BookPlacedOnHold", ANN, LendingRig.placedPayload(COPY, ANN, BRANCH, 5_000_000L));
            rig.publishAsPatron("BookCheckedOut", ANN, LendingRig.bookPatronBranchPayload(COPY, ANN, BRANCH));

            Assertions.assertEquals(
                List.of(hold(COPY, ANN, BRANCH, 5_000_000L, HoldStatus.CHECKED_OUT)), rig.lending.sheetHolds());
            Assertions.assertEquals(
                List.of(checkout(COPY, ANN, BRANCH, CheckoutStatus.CHECKED_OUT)), rig.lending.sheetCheckouts());
        }
    }

    // C# LendingDailySheetTests / Node dailysheet.test.ts S22: a BookReturned makes the checkout Returned.
    @Test
    @DisplayName("S22: a returned checkout is returned")
    void s22AReturnedCheckoutIsReturned() {
        try (LendingRig rig = LendingRig.open()) {
            rig.publishAsPatron("BookCheckedOut", ANN, LendingRig.bookPatronBranchPayload(COPY, ANN, BRANCH));
            rig.publishAsPatron("BookReturned", ANN, LendingRig.bookPatronBranchPayload(COPY, ANN, BRANCH));

            Assertions.assertEquals(
                List.of(checkout(COPY, ANN, BRANCH, CheckoutStatus.RETURNED)), rig.lending.sheetCheckouts());
        }
    }

    // C# LendingDailySheetTests / Node dailysheet.test.ts S22/F5: OverdueCheckoutRegistered makes the checkout Overdue,
    // and a second registration leaves it Overdue.
    @Test
    @DisplayName("S22/F5: an overdue checkout is marked once; a second registration changes nothing")
    void s22F5AnOverdueCheckoutIsMarkedOnceASecondRegistrationChangesNothing() {
        try (LendingRig rig = LendingRig.open()) {
            rig.publishAsPatron("BookCheckedOut", ANN, LendingRig.bookPatronBranchPayload(COPY, ANN, BRANCH));
            rig.publishAsPatron(
                "OverdueCheckoutRegistered", ANN, LendingRig.bookPatronBranchPayload(COPY, ANN, BRANCH));
            rig.publishAsPatron(
                "OverdueCheckoutRegistered", ANN, LendingRig.bookPatronBranchPayload(COPY, ANN, BRANCH));

            Assertions.assertEquals(
                List.of(checkout(COPY, ANN, BRANCH, CheckoutStatus.OVERDUE)), rig.lending.sheetCheckouts());
        }
    }

    // C# LendingDailySheetTests / Node dailysheet.test.ts S22/F4: a cancel and a return for rows the sheet does not have
    // create nothing.
    @Test
    @DisplayName("S22/F4: an event for a hold the sheet does not have changes nothing")
    void s22F4AnEventForAHoldTheSheetDoesNotHaveChangesNothing() {
        try (LendingRig rig = LendingRig.open()) {
            rig.publishAsPatron(
                "BookHoldCanceled",
                ANN,
                LendingRig.payload("bookId", COPY, "patronId", ANN, "libraryBranchId", BRANCH, "reason", "patron"));
            rig.publishAsPatron("BookReturned", ANN, LendingRig.bookPatronBranchPayload(COPY, ANN, BRANCH));

            Assertions.assertTrue(rig.lending.sheetHolds().isEmpty());
            Assertions.assertTrue(rig.lending.sheetCheckouts().isEmpty());
        }
    }

    // C# LendingDailySheetTests / Node dailysheet-transitions.test.ts S22/N4: transitions are one-way, so a late
    // BookHoldExpired does not reopen a hold that was checked out.
    @Test
    @DisplayName("S22/N4: a late expiry does not reopen a checked-out hold")
    void s22N4ALateExpiryDoesNotReopenACheckedOutHold() {
        try (LendingRig rig = LendingRig.open()) {
            rig.publishAsPatron("BookPlacedOnHold", ANN, LendingRig.placedPayload(COPY, ANN, BRANCH, 5_000_000L));
            rig.publishAsPatron("BookCheckedOut", ANN, LendingRig.bookPatronBranchPayload(COPY, ANN, BRANCH));
            rig.publishAsPatron("BookHoldExpired", ANN, LendingRig.bookPatronBranchPayload(COPY, ANN, BRANCH));

            Assertions.assertEquals(
                List.of(hold(COPY, ANN, BRANCH, 5_000_000L, HoldStatus.CHECKED_OUT)), rig.lending.sheetHolds());
        }
    }

    // C# LendingDailySheetTests / Node dailysheet-transitions.test.ts S22/N4: an overdue registration after the return
    // leaves the checkout Returned.
    @Test
    @DisplayName("S22/N4: an overdue registration after a return changes nothing")
    void s22N4AnOverdueRegistrationAfterAReturnChangesNothing() {
        try (LendingRig rig = LendingRig.open()) {
            rig.publishAsPatron("BookCheckedOut", ANN, LendingRig.bookPatronBranchPayload(COPY, ANN, BRANCH));
            rig.publishAsPatron("BookReturned", ANN, LendingRig.bookPatronBranchPayload(COPY, ANN, BRANCH));
            rig.publishAsPatron(
                "OverdueCheckoutRegistered", ANN, LendingRig.bookPatronBranchPayload(COPY, ANN, BRANCH));

            Assertions.assertEquals(
                List.of(checkout(COPY, ANN, BRANCH, CheckoutStatus.RETURNED)), rig.lending.sheetCheckouts());
        }
    }

    // C# LendingGapTests G4 / Node sheets.ts:130 and :138 (ORDER BY book_id, patron_id): holds and checkouts are listed
    // by book id, then patron id, whatever order they arrived in.
    @Test
    @DisplayName("S22/W10: the sheet lists holds and checkouts by book id, then patron id")
    void s22W10TheSheetListsHoldsAndCheckoutsByBookIdThenPatronId() {
        try (LendingRig rig = LendingRig.open()) {
            rig.publishAsPatron("BookPlacedOnHold", BOB, LendingRig.placedPayload("book-2", BOB, BRANCH, 5_000_000L));
            rig.publishAsPatron("BookPlacedOnHold", BOB, LendingRig.placedPayload("book-1", BOB, BRANCH, 5_000_000L));
            rig.publishAsPatron("BookPlacedOnHold", ANN, LendingRig.placedPayload("book-1", ANN, BRANCH, 5_000_000L));

            Assertions.assertEquals(
                List.of(
                    hold("book-1", ANN, BRANCH, 5_000_000L, HoldStatus.ACTIVE),
                    hold("book-1", BOB, BRANCH, 5_000_000L, HoldStatus.ACTIVE),
                    hold("book-2", BOB, BRANCH, 5_000_000L, HoldStatus.ACTIVE)),
                rig.lending.sheetHolds());

            rig.publishAsPatron("BookCheckedOut", BOB, LendingRig.bookPatronBranchPayload("book-2", BOB, BRANCH));
            rig.publishAsPatron("BookCheckedOut", BOB, LendingRig.bookPatronBranchPayload("book-1", BOB, BRANCH));
            rig.publishAsPatron("BookCheckedOut", ANN, LendingRig.bookPatronBranchPayload("book-1", ANN, BRANCH));

            Assertions.assertEquals(
                List.of(
                    checkout("book-1", ANN, BRANCH, CheckoutStatus.CHECKED_OUT),
                    checkout("book-1", BOB, BRANCH, CheckoutStatus.CHECKED_OUT),
                    checkout("book-2", BOB, BRANCH, CheckoutStatus.CHECKED_OUT)),
                rig.lending.sheetCheckouts());
        }
    }

    // C# LendingGapTests G6 (S22/R3) / Node sheets.ts:72-81 (upsert by book and patron): a hold placed again after a
    // cancel is Active again with the new till and the new branch, and the other row is unchanged.
    @Test
    @DisplayName("S22/R3: a hold placed again after a cancel is active again with the new till and branch")
    void s22R3AHoldPlacedAgainAfterACancelIsActiveAgainWithTheNewTillAndBranch() {
        try (LendingRig rig = LendingRig.open()) {
            rig.publishAsPatron("BookPlacedOnHold", ANN, LendingRig.placedPayload("book-1", ANN, "branch-1", 5_000_000L));
            rig.publishAsPatron("BookPlacedOnHold", ANN, LendingRig.placedPayload("book-2", ANN, "branch-1", 5_000_000L));
            rig.publishAsPatron(
                "BookHoldCanceled",
                ANN,
                LendingRig.payload("bookId", "book-1", "patronId", ANN, "libraryBranchId", "branch-1", "reason", "patron"));
            rig.publishAsPatron("BookPlacedOnHold", ANN, LendingRig.placedPayload("book-1", ANN, "branch-2", 9_000_000L));

            Assertions.assertEquals(
                List.of(
                    hold("book-1", ANN, "branch-2", 9_000_000L, HoldStatus.ACTIVE),
                    hold("book-2", ANN, "branch-1", 5_000_000L, HoldStatus.ACTIVE)),
                rig.lending.sheetHolds());
        }
    }
}
