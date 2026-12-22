package library.lending.dailysheet;

import java.util.List;
import library.commons.Bus;
import library.commons.HandlerRegistration;
import library.commons.OwnerSql;
import library.lending.dailysheet.application.CheckedOutHandler;
import library.lending.dailysheet.application.DailySheetStore;
import library.lending.dailysheet.application.HoldCanceledHandler;
import library.lending.dailysheet.application.HoldExpiredHandler;
import library.lending.dailysheet.application.OverdueRegisteredHandler;
import library.lending.dailysheet.application.PlacedOnHoldHandler;
import library.lending.dailysheet.application.ReturnedHandler;
import library.lending.dailysheet.application.SheetCheckoutsQuery;
import library.lending.dailysheet.application.SheetHoldsQuery;
import library.lending.dailysheet.infrastructure.SqlDailySheetStore;

// faces.md "lending"; events.md "Handlers and their ids": the sheet's entry point wires its store
// and queries, subscribes its six handlers, and publishes nothing.
public final class DailySheetComponent {

    private static final String MODULE_NAME = "lending";
    private static final String COMPONENT_NAME = "dailysheet";

    private final SheetHoldsQuery holdsQuery;
    private final SheetCheckoutsQuery checkoutsQuery;

    private DailySheetComponent(
            SheetHoldsQuery holdsQuery, SheetCheckoutsQuery checkoutsQuery) {
        this.holdsQuery = holdsQuery;
        this.checkoutsQuery = checkoutsQuery;
    }

    public static DailySheetComponent create(OwnerSql sql, Bus bus) {
        DailySheetStore store = new SqlDailySheetStore(sql);
        PlacedOnHoldHandler placedOnHold = new PlacedOnHoldHandler(store);
        HoldCanceledHandler holdCanceled = new HoldCanceledHandler(store);
        HoldExpiredHandler holdExpired = new HoldExpiredHandler(store);
        CheckedOutHandler checkedOut = new CheckedOutHandler(store);
        ReturnedHandler returned = new ReturnedHandler(store);
        OverdueRegisteredHandler overdueRegistered = new OverdueRegisteredHandler(store);

        // events.md "Handlers and their ids": one registration per dailysheet handler, with its row's id and type.
        bus.subscribe(
                new HandlerRegistration(
                        "dailysheet.on-placed-on-hold", MODULE_NAME, COMPONENT_NAME,
                        "BookPlacedOnHold"),
                placedOnHold::handle);
        bus.subscribe(
                new HandlerRegistration(
                        "dailysheet.on-hold-canceled", MODULE_NAME, COMPONENT_NAME,
                        "BookHoldCanceled"),
                holdCanceled::handle);
        bus.subscribe(
                new HandlerRegistration(
                        "dailysheet.on-hold-expired", MODULE_NAME, COMPONENT_NAME,
                        "BookHoldExpired"),
                holdExpired::handle);
        bus.subscribe(
                new HandlerRegistration(
                        "dailysheet.on-checked-out", MODULE_NAME, COMPONENT_NAME,
                        "BookCheckedOut"),
                checkedOut::handle);
        bus.subscribe(
                new HandlerRegistration(
                        "dailysheet.on-returned", MODULE_NAME, COMPONENT_NAME,
                        "BookReturned"),
                returned::handle);
        bus.subscribe(
                new HandlerRegistration(
                        "dailysheet.on-overdue-registered", MODULE_NAME, COMPONENT_NAME,
                        "OverdueCheckoutRegistered"),
                overdueRegistered::handle);

        return new DailySheetComponent(
                new SheetHoldsQuery(store), new SheetCheckoutsQuery(store));
    }

    public List<SheetHold> sheetHolds() {
        return holdsQuery.execute();
    }

    public List<SheetCheckout> sheetCheckouts() {
        return checkoutsQuery.execute();
    }
}
