package library.lending.dailysheet.domain;

import java.util.List;
import library.lending.dailysheet.CheckoutStatus;

// docs/architecture/data.md "Daily sheet rows": the checkout status rules of the daily sheet table.
public final class CheckoutStatusPolicy {

    private CheckoutStatusPolicy() {
    }

    // docs/architecture/data.md "Daily sheet rows": checkouts, checked out: none or any -> CheckedOut.
    public static CheckoutStatus checkedOut() {
        return CheckoutStatus.CHECKED_OUT;
    }

    // docs/architecture/data.md "Daily sheet rows": checkouts, returned: CheckedOut or Overdue -> Returned.
    public static StatusTransition<CheckoutStatus> returned() {
        return new StatusTransition<>(
                List.of(CheckoutStatus.CHECKED_OUT, CheckoutStatus.OVERDUE),
                CheckoutStatus.RETURNED);
    }

    // docs/architecture/data.md "Daily sheet rows": checkouts, overdue registered: CheckedOut -> Overdue.
    public static StatusTransition<CheckoutStatus> overdueRegistered() {
        return new StatusTransition<>(
                List.of(CheckoutStatus.CHECKED_OUT),
                CheckoutStatus.OVERDUE);
    }
}
