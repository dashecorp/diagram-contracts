package library.lending.book.application;

import library.catalogue.BookId;
import library.commons.DomainEvent;
import library.commons.Events;
import library.lending.patron.PatronId;

// events.md, Handlers and their ids: book.on-checked-out reads exactly bookId and patronId.
// event-storming.md, Process: placing a book on hold: only the holder checks out an on-hold copy.
public final class BookCheckedOutHandler {

    private final BookStore store;

    public BookCheckedOutHandler(BookStore store) {
        this.store = store;
    }

    public void handle(DomainEvent event) {
        BookId bookId = Events.eventField(event, "bookId", BookId::of);
        PatronId patronId = Events.eventField(event, "patronId", PatronId::of);
        store.findBy(bookId)
                .flatMap(copy -> copy.checkOut(patronId))
                .ifPresent(store::save);
    }
}
