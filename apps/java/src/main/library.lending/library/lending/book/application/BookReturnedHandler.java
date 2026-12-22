package library.lending.book.application;

import library.catalogue.BookId;
import library.commons.DomainEvent;
import library.commons.Events;
import library.lending.patron.PatronId;

// events.md, Handlers and their ids: book.on-returned reads exactly bookId and patronId.
// event-storming.md, Process: placing a book on hold: only the checking-out patron's return releases the copy.
public final class BookReturnedHandler {

    private final BookStore store;

    public BookReturnedHandler(BookStore store) {
        this.store = store;
    }

    public void handle(DomainEvent event) {
        BookId bookId = Events.eventField(event, "bookId", BookId::of);
        PatronId patronId = Events.eventField(event, "patronId", PatronId::of);
        store.findBy(bookId)
                .flatMap(copy -> copy.returnedBy(patronId))
                .ifPresent(store::save);
    }
}
