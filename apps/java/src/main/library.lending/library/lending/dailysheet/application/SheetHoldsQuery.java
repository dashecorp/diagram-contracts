package library.lending.dailysheet.application;

import java.util.List;
import library.lending.dailysheet.SheetHold;

// docs/architecture/faces.md "lending": the sheet's holds, ordered by copy id then patron id.
public final class SheetHoldsQuery {

    private final DailySheetStore store;

    public SheetHoldsQuery(DailySheetStore store) {
        this.store = store;
    }

    public List<SheetHold> execute() {
        return store.sheetHolds();
    }
}
