package library.lending.book.domain;

import java.util.Optional;
import library.catalogue.BookId;
import library.catalogue.BookType;
import library.commons.LibraryBranchId;
import library.lending.book.BookState;
import library.lending.patron.PatronId;

// event-storming.md, Process: placing a book on hold (copy state table): the copy aggregate keeps state,
// holder, hold end and version; events are applied by the pure transition methods below.
public record BookCopy(
        BookId bookId,
        BookType bookType,
        LibraryBranchId libraryBranchId,
        BookState state,
        Optional<PatronId> holder,
        Optional<Long> till,
        long version) {

    private static final long INITIAL_VERSION = 0L;

    // event-storming.md, Process: placing a book on hold: an added instance starts available with no holder.
    // data.md, Notes: a new copy is stored with version 0.
    public static BookCopy added(BookId bookId, BookType bookType, LibraryBranchId libraryBranchId) {
        return new BookCopy(
                bookId,
                bookType,
                libraryBranchId,
                BookState.AVAILABLE,
                Optional.empty(),
                Optional.empty(),
                INITIAL_VERSION);
    }

    // event-storming.md, Process: placing a book on hold (copy state table): available becomes on hold by the
    // event's patron with its till; on hold by the same patron, held by another or checked out changes nothing.
    public Optional<BookCopy> placeOnHold(PatronId patronId, Long holdTill) {
        if (state != BookState.AVAILABLE) {
            return Optional.empty();
        }
        return Optional.of(new BookCopy(
                bookId,
                bookType,
                libraryBranchId,
                BookState.ON_HOLD,
                Optional.of(patronId),
                Optional.ofNullable(holdTill),
                version));
    }

    // event-storming.md, Process: placing a book on hold (copy state table): a hold on a copy held by
    // another patron is the duplicate-hold case.
    public boolean isOnHoldByAnotherPatron(PatronId patronId) {
        return state == BookState.ON_HOLD
                && holder.isPresent()
                && !holder.get().equals(patronId);
    }

    // event-storming.md, Process: placing a book on hold (copy state table): a canceled or expired hold
    // releases the copy only when the event's patron is the holder; any other state is unchanged.
    public Optional<BookCopy> releaseHold(PatronId patronId) {
        if (state == BookState.ON_HOLD && holder.equals(Optional.of(patronId))) {
            return Optional.of(new BookCopy(
                    bookId,
                    bookType,
                    libraryBranchId,
                    BookState.AVAILABLE,
                    Optional.empty(),
                    Optional.empty(),
                    version));
        }
        return Optional.empty();
    }

    // event-storming.md, Process: placing a book on hold (copy state table): a checkout changes an on-hold
    // copy only for the holder and clears the hold end; any other state is unchanged.
    public Optional<BookCopy> checkOut(PatronId patronId) {
        if (state == BookState.ON_HOLD && holder.equals(Optional.of(patronId))) {
            return Optional.of(new BookCopy(
                    bookId,
                    bookType,
                    libraryBranchId,
                    BookState.CHECKED_OUT,
                    holder,
                    Optional.empty(),
                    version));
        }
        return Optional.empty();
    }

    // event-storming.md, Process: placing a book on hold (copy state table): a return changes only a copy
    // checked out by that patron to available; a return of an on-hold copy is ignored.
    public Optional<BookCopy> returnedBy(PatronId patronId) {
        if (state == BookState.CHECKED_OUT && holder.equals(Optional.of(patronId))) {
            return Optional.of(new BookCopy(
                    bookId,
                    bookType,
                    libraryBranchId,
                    BookState.AVAILABLE,
                    Optional.empty(),
                    Optional.empty(),
                    version));
        }
        return Optional.empty();
    }
}
