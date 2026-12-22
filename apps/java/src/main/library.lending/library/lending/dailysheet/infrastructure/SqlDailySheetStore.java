package library.lending.dailysheet.infrastructure;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import library.catalogue.BookId;
import library.commons.LibraryBranchId;
import library.commons.OwnerSql;
import library.commons.Results;
import library.commons.SqlResult;
import library.lending.dailysheet.CheckoutStatus;
import library.lending.dailysheet.HoldStatus;
import library.lending.dailysheet.SheetCheckout;
import library.lending.dailysheet.SheetHold;
import library.lending.dailysheet.application.DailySheetStore;
import library.lending.dailysheet.domain.CheckoutStatusPolicy;
import library.lending.dailysheet.domain.HoldStatusPolicy;
import library.lending.dailysheet.domain.StatusTransition;
import library.lending.patron.PatronId;

// data.md "Daily sheet rows": rows are keyed by book and patron; statuses change in one direction
// only. adr 0009 "SQL, files, events": each statement is one literal at its run call.
public final class SqlDailySheetStore implements DailySheetStore {

    private static final String COLUMN_BOOK_ID = "book_id";
    private static final String COLUMN_PATRON_ID = "patron_id";
    private static final String COLUMN_LIBRARY_BRANCH_ID = "library_branch_id";
    private static final String COLUMN_TILL = "till";
    private static final String COLUMN_STATUS = "status";

    private static final String HOLD_STATUS_ACTIVE = "Active";
    private static final String HOLD_STATUS_CANCELED = "Canceled";
    private static final String HOLD_STATUS_EXPIRED = "Expired";
    private static final String HOLD_STATUS_CHECKED_OUT = "CheckedOut";
    private static final String CHECKOUT_STATUS_CHECKED_OUT = "CheckedOut";
    private static final String CHECKOUT_STATUS_RETURNED = "Returned";
    private static final String CHECKOUT_STATUS_OVERDUE = "Overdue";

    private final OwnerSql sql;

    public SqlDailySheetStore(OwnerSql sql) {
        this.sql = sql;
    }

    // data.md "Daily sheet rows": holds, placed on hold: none or any -> Active, overwriting the row.
    @Override
    public void placedOnHold(
            BookId bookId, PatronId patronId, LibraryBranchId libraryBranchId, Long till) {
        sql.run("""
                INSERT OR REPLACE INTO dailysheet_holds
                    (book_id, patron_id, library_branch_id, till, status)
                VALUES (?, ?, ?, ?, ?)
                """,
                bookId.value(),
                patronId.value(),
                libraryBranchId.value(),
                till,
                storedHoldStatus(HoldStatusPolicy.placedOnHold()));
    }

    // data.md "Daily sheet rows": holds, hold canceled: Active -> Canceled.
    @Override
    public void holdCanceled(BookId bookId, PatronId patronId) {
        StatusTransition<HoldStatus> transition = HoldStatusPolicy.holdCanceled();
        sql.run("""
                UPDATE dailysheet_holds
                SET status = ?
                WHERE book_id = ? AND patron_id = ? AND status = ?
                """,
                storedHoldStatus(transition.after()),
                bookId.value(),
                patronId.value(),
                storedHoldStatus(transition.required().get(0)));
    }

    // data.md "Daily sheet rows": holds, hold expired: Active -> Expired.
    @Override
    public void holdExpired(BookId bookId, PatronId patronId) {
        StatusTransition<HoldStatus> transition = HoldStatusPolicy.holdExpired();
        sql.run("""
                UPDATE dailysheet_holds
                SET status = ?
                WHERE book_id = ? AND patron_id = ? AND status = ?
                """,
                storedHoldStatus(transition.after()),
                bookId.value(),
                patronId.value(),
                storedHoldStatus(transition.required().get(0)));
    }

    // data.md "Daily sheet rows": holds, checked out: Active -> CheckedOut.
    @Override
    public void holdCheckedOut(BookId bookId, PatronId patronId) {
        StatusTransition<HoldStatus> transition = HoldStatusPolicy.checkedOut();
        sql.run("""
                UPDATE dailysheet_holds
                SET status = ?
                WHERE book_id = ? AND patron_id = ? AND status = ?
                """,
                storedHoldStatus(transition.after()),
                bookId.value(),
                patronId.value(),
                storedHoldStatus(transition.required().get(0)));
    }

    // data.md "Daily sheet rows": checkouts, checked out: none or any -> CheckedOut, overwriting the row.
    @Override
    public void checkoutCheckedOut(
            BookId bookId, PatronId patronId, LibraryBranchId libraryBranchId) {
        sql.run("""
                INSERT OR REPLACE INTO dailysheet_checkouts
                    (book_id, patron_id, library_branch_id, status)
                VALUES (?, ?, ?, ?)
                """,
                bookId.value(),
                patronId.value(),
                libraryBranchId.value(),
                storedCheckoutStatus(CheckoutStatusPolicy.checkedOut()));
    }

    // data.md "Daily sheet rows": checkouts, returned: CheckedOut or Overdue -> Returned.
    @Override
    public void returned(BookId bookId, PatronId patronId) {
        StatusTransition<CheckoutStatus> transition = CheckoutStatusPolicy.returned();
        sql.run("""
                UPDATE dailysheet_checkouts
                SET status = ?
                WHERE book_id = ? AND patron_id = ? AND status IN (?, ?)
                """,
                storedCheckoutStatus(transition.after()),
                bookId.value(),
                patronId.value(),
                storedCheckoutStatus(transition.required().get(0)),
                storedCheckoutStatus(transition.required().get(1)));
    }

    // data.md "Daily sheet rows": checkouts, overdue registered: CheckedOut -> Overdue.
    @Override
    public void overdueRegistered(BookId bookId, PatronId patronId) {
        StatusTransition<CheckoutStatus> transition = CheckoutStatusPolicy.overdueRegistered();
        sql.run("""
                UPDATE dailysheet_checkouts
                SET status = ?
                WHERE book_id = ? AND patron_id = ? AND status = ?
                """,
                storedCheckoutStatus(transition.after()),
                bookId.value(),
                patronId.value(),
                storedCheckoutStatus(transition.required().get(0)));
    }

    // data.md "Daily sheet rows": ordered by book id, then patron id, in the statement itself.
    @Override
    public List<SheetHold> sheetHolds() {
        SqlResult result = sql.run("""
                SELECT book_id, patron_id, library_branch_id, till, status
                FROM dailysheet_holds
                ORDER BY book_id, patron_id
                """);
        List<SheetHold> holds = new ArrayList<>();
        for (Map<String, Object> row : result.rows()) {
            holds.add(holdFromRow(row));
        }
        return holds;
    }

    // data.md "Daily sheet rows": ordered by book id, then patron id, in the statement itself.
    @Override
    public List<SheetCheckout> sheetCheckouts() {
        SqlResult result = sql.run("""
                SELECT book_id, patron_id, library_branch_id, status
                FROM dailysheet_checkouts
                ORDER BY book_id, patron_id
                """);
        List<SheetCheckout> checkouts = new ArrayList<>();
        for (Map<String, Object> row : result.rows()) {
            checkouts.add(checkoutFromRow(row));
        }
        return checkouts;
    }

    // data.md "Notes": a stored row that cannot be read back is an error, never a default.
    private static SheetHold holdFromRow(Map<String, Object> row) {
        BookId bookId = Results.valueOrThrow(BookId.of(requiredText(row, COLUMN_BOOK_ID)));
        PatronId patronId = Results.valueOrThrow(PatronId.of(requiredText(row, COLUMN_PATRON_ID)));
        LibraryBranchId libraryBranchId = Results.valueOrThrow(
                LibraryBranchId.of(requiredText(row, COLUMN_LIBRARY_BRANCH_ID)));
        Long till = nullableLong(row, COLUMN_TILL);
        HoldStatus status = holdStatusFromStored(requiredText(row, COLUMN_STATUS));
        return new SheetHold(bookId, patronId, libraryBranchId, till, status);
    }

    // data.md "Notes": a stored row that cannot be read back is an error, never a default.
    private static SheetCheckout checkoutFromRow(Map<String, Object> row) {
        BookId bookId = Results.valueOrThrow(BookId.of(requiredText(row, COLUMN_BOOK_ID)));
        PatronId patronId = Results.valueOrThrow(PatronId.of(requiredText(row, COLUMN_PATRON_ID)));
        LibraryBranchId libraryBranchId = Results.valueOrThrow(
                LibraryBranchId.of(requiredText(row, COLUMN_LIBRARY_BRANCH_ID)));
        CheckoutStatus status = checkoutStatusFromStored(requiredText(row, COLUMN_STATUS));
        return new SheetCheckout(bookId, patronId, libraryBranchId, status);
    }

    // data.md "Notes" and "Daily sheet rows": one stored text per hold status, never name() or valueOf().
    private static String storedHoldStatus(HoldStatus status) {
        if (status == HoldStatus.ACTIVE) {
            return HOLD_STATUS_ACTIVE;
        }
        if (status == HoldStatus.CANCELED) {
            return HOLD_STATUS_CANCELED;
        }
        if (status == HoldStatus.EXPIRED) {
            return HOLD_STATUS_EXPIRED;
        }
        if (status == HoldStatus.CHECKED_OUT) {
            return HOLD_STATUS_CHECKED_OUT;
        }
        throw new IllegalStateException("unknown hold status");
    }

    // data.md "Notes": a stored status that is not a known hold status is an error, never a default.
    private static HoldStatus holdStatusFromStored(String text) {
        if (HOLD_STATUS_ACTIVE.equals(text)) {
            return HoldStatus.ACTIVE;
        }
        if (HOLD_STATUS_CANCELED.equals(text)) {
            return HoldStatus.CANCELED;
        }
        if (HOLD_STATUS_EXPIRED.equals(text)) {
            return HoldStatus.EXPIRED;
        }
        if (HOLD_STATUS_CHECKED_OUT.equals(text)) {
            return HoldStatus.CHECKED_OUT;
        }
        throw new IllegalStateException("column " + COLUMN_STATUS + " is not a known hold status");
    }

    // data.md "Notes" and "Daily sheet rows": one stored text per checkout status, never name() or valueOf().
    private static String storedCheckoutStatus(CheckoutStatus status) {
        if (status == CheckoutStatus.CHECKED_OUT) {
            return CHECKOUT_STATUS_CHECKED_OUT;
        }
        if (status == CheckoutStatus.RETURNED) {
            return CHECKOUT_STATUS_RETURNED;
        }
        if (status == CheckoutStatus.OVERDUE) {
            return CHECKOUT_STATUS_OVERDUE;
        }
        throw new IllegalStateException("unknown checkout status");
    }

    // data.md "Notes": a stored status that is not a known checkout status is an error, never a default.
    private static CheckoutStatus checkoutStatusFromStored(String text) {
        if (CHECKOUT_STATUS_CHECKED_OUT.equals(text)) {
            return CheckoutStatus.CHECKED_OUT;
        }
        if (CHECKOUT_STATUS_RETURNED.equals(text)) {
            return CheckoutStatus.RETURNED;
        }
        if (CHECKOUT_STATUS_OVERDUE.equals(text)) {
            return CheckoutStatus.OVERDUE;
        }
        throw new IllegalStateException("column " + COLUMN_STATUS + " is not a known checkout status");
    }

    private static Long nullableLong(Map<String, Object> row, String column) {
        Object value = row.get(column);
        if (value == null) {
            return null;
        }
        if (value instanceof Long number) {
            return number;
        }
        throw new IllegalStateException("column " + column + " is not a whole number");
    }

    private static String requiredText(Map<String, Object> row, String column) {
        Object value = row.get(column);
        if (value instanceof String text) {
            return text;
        }
        throw new IllegalStateException("column " + column + " is not text");
    }
}
