package library.lending.dailysheet.application;

import java.util.List;
import library.lending.dailysheet.SheetCheckout;

// docs/architecture/faces.md "lending": the sheet's checkouts, ordered by copy id then patron id.
public final class SheetCheckoutsQuery {

    private final DailySheetStore store;

    public SheetCheckoutsQuery(DailySheetStore store) {
        this.store = store;
    }

    public List<SheetCheckout> execute() {
        return store.sheetCheckouts();
    }
}
