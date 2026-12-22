package library.lending.dailysheet.application;

import library.catalogue.BookId;
import library.commons.DomainEvent;
import library.commons.Events;
import library.lending.patron.PatronId;

// events.md "Handlers and their ids": dailysheet.on-overdue-registered reads exactly bookId and patronId.
public final class OverdueRegisteredHandler {

    private final DailySheetStore store;

    public OverdueRegisteredHandler(DailySheetStore store) {
        this.store = store;
    }

    public void handle(DomainEvent event) {
        BookId bookId = Events.eventField(event, "bookId", BookId::of);
        PatronId patronId = Events.eventField(event, "patronId", PatronId::of);
        store.overdueRegistered(bookId, patronId);
    }
}
