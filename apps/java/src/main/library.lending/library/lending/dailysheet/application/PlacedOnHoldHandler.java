package library.lending.dailysheet.application;

import library.catalogue.BookId;
import library.commons.DomainEvent;
import library.commons.Events;
import library.commons.LibraryBranchId;
import library.lending.patron.PatronId;

// events.md "Handlers and their ids": dailysheet.on-placed-on-hold reads exactly bookId,
// patronId, libraryBranchId and till; data.md "Daily sheet rows": the hold row is Active.
public final class PlacedOnHoldHandler {

    private final DailySheetStore store;

    public PlacedOnHoldHandler(DailySheetStore store) {
        this.store = store;
    }

    public void handle(DomainEvent event) {
        BookId bookId = Events.eventField(event, "bookId", BookId::of);
        PatronId patronId = Events.eventField(event, "patronId", PatronId::of);
        LibraryBranchId libraryBranchId =
                Events.eventField(event, "libraryBranchId", LibraryBranchId::of);
        Long till = Events.nullableIntegerField(event, "till");
        store.placedOnHold(bookId, patronId, libraryBranchId, till);
    }
}
