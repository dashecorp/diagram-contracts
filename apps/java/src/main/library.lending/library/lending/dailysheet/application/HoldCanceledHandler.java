package library.lending.dailysheet.application;

import library.catalogue.BookId;
import library.commons.DomainEvent;
import library.commons.Events;
import library.lending.patron.PatronId;

// events.md "Handlers and their ids": dailysheet.on-hold-canceled reads exactly bookId and patronId.
public final class HoldCanceledHandler {

    private final DailySheetStore store;

    public HoldCanceledHandler(DailySheetStore store) {
        this.store = store;
    }

    public void handle(DomainEvent event) {
        BookId bookId = Events.eventField(event, "bookId", BookId::of);
        PatronId patronId = Events.eventField(event, "patronId", PatronId::of);
        store.holdCanceled(bookId, patronId);
    }
}
