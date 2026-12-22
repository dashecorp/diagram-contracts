package library.lending.dailysheet.application;

import library.catalogue.BookId;
import library.commons.DomainEvent;
import library.commons.Events;
import library.commons.LibraryBranchId;
import library.lending.patron.PatronId;

// events.md "Handlers and their ids": dailysheet.on-checked-out reads exactly bookId, patronId
// and libraryBranchId; data.md "Daily sheet rows": it closes an Active hold and writes a checkout row.
public final class CheckedOutHandler {

    private final DailySheetStore store;

    public CheckedOutHandler(DailySheetStore store) {
        this.store = store;
    }

    public void handle(DomainEvent event) {
        BookId bookId = Events.eventField(event, "bookId", BookId::of);
        PatronId patronId = Events.eventField(event, "patronId", PatronId::of);
        LibraryBranchId libraryBranchId =
                Events.eventField(event, "libraryBranchId", LibraryBranchId::of);
        store.holdCheckedOut(bookId, patronId);
        store.checkoutCheckedOut(bookId, patronId, libraryBranchId);
    }
}
