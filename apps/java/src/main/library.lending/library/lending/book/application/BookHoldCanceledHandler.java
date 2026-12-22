package library.lending.book.application;

import library.catalogue.BookId;
import library.commons.DomainEvent;
import library.commons.Events;
import library.lending.patron.PatronId;

// events.md, Handlers and their ids: book.on-hold-canceled reads exactly bookId and patronId.
// event-storming.md, Process: placing a book on hold: only the holder's cancellation releases the copy.
public final class BookHoldCanceledHandler {

    private final BookStore store;

    public BookHoldCanceledHandler(BookStore store) {
        this.store = store;
    }

    public void handle(DomainEvent event) {
        BookId bookId = Events.eventField(event, "bookId", BookId::of);
        PatronId patronId = Events.eventField(event, "patronId", PatronId::of);
        store.findBy(bookId)
                .flatMap(copy -> copy.releaseHold(patronId))
                .ifPresent(store::save);
    }
}
