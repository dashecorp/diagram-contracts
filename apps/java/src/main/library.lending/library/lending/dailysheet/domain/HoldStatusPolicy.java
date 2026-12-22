package library.lending.dailysheet.domain;

import java.util.List;
import library.lending.dailysheet.HoldStatus;

// docs/architecture/data.md "Daily sheet rows": the hold status rules of the daily sheet table.
public final class HoldStatusPolicy {

    private HoldStatusPolicy() {
    }

    // docs/architecture/data.md "Daily sheet rows": holds, placed on hold: none or any -> Active.
    public static HoldStatus placedOnHold() {
        return HoldStatus.ACTIVE;
    }

    // docs/architecture/data.md "Daily sheet rows": holds, hold canceled: Active -> Canceled.
    public static StatusTransition<HoldStatus> holdCanceled() {
        return new StatusTransition<>(List.of(HoldStatus.ACTIVE), HoldStatus.CANCELED);
    }

    // docs/architecture/data.md "Daily sheet rows": holds, hold expired: Active -> Expired.
    public static StatusTransition<HoldStatus> holdExpired() {
        return new StatusTransition<>(List.of(HoldStatus.ACTIVE), HoldStatus.EXPIRED);
    }

    // docs/architecture/data.md "Daily sheet rows": holds, checked out: Active -> CheckedOut.
    public static StatusTransition<HoldStatus> checkedOut() {
        return new StatusTransition<>(List.of(HoldStatus.ACTIVE), HoldStatus.CHECKED_OUT);
    }
}
