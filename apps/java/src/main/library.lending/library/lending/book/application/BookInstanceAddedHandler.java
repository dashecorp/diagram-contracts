package library.lending.book.application;

import library.catalogue.BookId;
import library.catalogue.BookType;
import library.commons.DomainEvent;
import library.commons.Events;
import library.commons.LibraryBranchId;
import library.lending.book.domain.BookCopy;

// events.md, Handlers and their ids: book.on-instance-added reads exactly bookId, bookType and libraryBranchId.
// event-storming.md, Process: placing a book on hold: an added instance becomes an available copy at the event branch.
public final class BookInstanceAddedHandler {

    private final BookStore store;

    public BookInstanceAddedHandler(BookStore store) {
        this.store = store;
    }

    public void handle(DomainEvent event) {
        BookId bookId = Events.eventField(event, "bookId", BookId::of);
        BookType bookType = Events.eventField(event, "bookType", BookType::of);
        LibraryBranchId libraryBranchId =
                Events.eventField(event, "libraryBranchId", LibraryBranchId::of);
        store.add(BookCopy.added(bookId, bookType, libraryBranchId));
    }
}
