package library.lending.patron.application;

import java.util.HashMap;
import java.util.Map;
import java.util.Optional;
import java.util.function.LongSupplier;
import java.util.function.Supplier;
import library.catalogue.BookId;
import library.commons.DomainEvent;
import library.commons.Events;
import library.commons.Publisher;
import library.commons.Result;
import library.commons.ValidationError;
import library.lending.patron.BookForHold;
import library.lending.patron.BookPlacedOnHold;
import library.lending.patron.FindAvailableBook;
import library.lending.patron.HoldRejection;
import library.lending.patron.PatronId;
import library.lending.patron.PlaceOnHoldInput;
import library.lending.patron.PlaceOnHoldRejection;
import library.lending.patron.RejectedHoldInput;
import library.lending.patron.domain.HoldDecision;
import library.lending.patron.domain.HoldPlaced;
import library.lending.patron.domain.HoldRefused;
import library.lending.patron.domain.Patron;

// docs/architecture/flows/place-on-hold.md "Checks and reasons": the use case runs the hold-length,
// patron and copy checks, then asks the patron aggregate to decide the hold.
// docs/architecture/events.md "Events and their payloads": BookPlacedOnHold,
// MaximumNumberOfHoldsReached and BookHoldFailed payloads.
public final class PlaceOnHold {

    private static final long MINIMUM_HOLD_DAYS = 1L;
    private static final long MAXIMUM_HOLD_DAYS = 365L;
    private static final long MILLISECONDS_PER_DAY = 86_400_000L;

    private static final String FIELD_HOLD_DAYS = "holdDays";
    private static final String INVALID_HOLD_DAYS =
            "holdDays must be a whole number from 1 to 365";
    private static final String PATRON_NOT_FOUND = "patron not found";
    private static final String BOOK_NOT_AVAILABLE = "book is not available";

    private static final String BOOK_PLACED_ON_HOLD = "BookPlacedOnHold";
    private static final String MAXIMUM_NUMBER_OF_HOLDS_REACHED = "MaximumNumberOfHoldsReached";
    private static final String BOOK_HOLD_FAILED = "BookHoldFailed";
    private static final String FIELD_PATRON_ID = "patronId";
    private static final String FIELD_BOOK_ID = "bookId";
    private static final String FIELD_LIBRARY_BRANCH_ID = "libraryBranchId";
    private static final String FIELD_TILL = "till";
    private static final String FIELD_NUMBER_OF_HOLDS = "numberOfHolds";
    private static final String FIELD_REASON = "reason";

    private final PatronStore store;
    private final FindAvailableBook availableBooks;
    private final Publisher publisher;
    private final LongSupplier clock;
    private final Supplier<String> ids;

    public PlaceOnHold(
            PatronStore store,
            FindAvailableBook availableBooks,
            Publisher publisher,
            LongSupplier clock,
            Supplier<String> ids) {
        this.store = store;
        this.availableBooks = availableBooks;
        this.publisher = publisher;
        this.clock = clock;
        this.ids = ids;
    }

    public Result<BookPlacedOnHold, PlaceOnHoldRejection> execute(PlaceOnHoldInput input) {
        String correlationId = ids.get();
        Optional<ValidationError> invalidHoldDays = checkHoldDays(input.holdDays());
        if (invalidHoldDays.isPresent()) {
            return Result.err(new RejectedHoldInput(invalidHoldDays.get()));
        }
        Optional<Patron> foundPatron = checkPatronExists(input.patronId());
        if (foundPatron.isEmpty()) {
            return Result.err(new HoldRejection(PATRON_NOT_FOUND));
        }
        Patron patron = foundPatron.get();
        Optional<BookForHold> foundCopy = checkCopyAvailable(input.bookId());
        if (foundCopy.isEmpty()) {
            publishHoldFailed(correlationId, input, null, BOOK_NOT_AVAILABLE);
            return Result.err(new HoldRejection(BOOK_NOT_AVAILABLE));
        }
        BookForHold copy = foundCopy.get();
        Long till = holdEnd(input.holdDays());
        HoldDecision decision = patron.decideHold(copy, till);
        if (decision instanceof HoldRefused refused) {
            return rejected(correlationId, input, copy, refused.reason());
        }
        HoldPlaced placed = (HoldPlaced) decision;
        store.saveAddedHold(placed.patron(), placed.hold());
        publishPlacedOnHold(correlationId, input.patronId(), copy, placed.hold().till());
        if (placed.reachedMaximum()) {
            publishMaximumNumberOfHoldsReached(
                    correlationId, input.patronId(), placed.patron().numberOfHolds());
        }
        return Result.ok(new BookPlacedOnHold(
                input.patronId(), input.bookId(), copy.libraryBranchId(), placed.hold().till()));
    }

    // Check 1: the length is none, or a whole number from 1 to 365.
    private Optional<ValidationError> checkHoldDays(Long holdDays) {
        if (holdDays == null) {
            return Optional.empty();
        }
        if (holdDays < MINIMUM_HOLD_DAYS || holdDays > MAXIMUM_HOLD_DAYS) {
            return Optional.of(new ValidationError(FIELD_HOLD_DAYS, INVALID_HOLD_DAYS));
        }
        return Optional.empty();
    }

    // Check 2: the patron exists.
    private Optional<Patron> checkPatronExists(PatronId patronId) {
        return store.findBy(patronId);
    }

    // Check 3: the copy is available, asked through the FindAvailableBook port.
    private Optional<BookForHold> checkCopyAvailable(BookId bookId) {
        return availableBooks.findAvailableBook(bookId);
    }

    private Long holdEnd(Long holdDays) {
        if (holdDays == null) {
            return null;
        }
        return clock.getAsLong() + holdDays * MILLISECONDS_PER_DAY;
    }

    private Result<BookPlacedOnHold, PlaceOnHoldRejection> rejected(
            String correlationId, PlaceOnHoldInput input, BookForHold copy, String reason) {
        publishHoldFailed(
                correlationId, input, copy.libraryBranchId().value(), reason);
        return Result.err(new HoldRejection(reason));
    }

    // docs/architecture/events.md "Events and their payloads": BookHoldFailed's branch is null only
    // when the copy was not available; a missing branch or end is a null value under its key.
    // docs/architecture/events.md "Envelope rules": the command's correlation id and no cause.
    private void publishHoldFailed(
            String correlationId, PlaceOnHoldInput input, String libraryBranchId, String reason) {
        Map<String, Object> payload = new HashMap<>();
        payload.put(FIELD_PATRON_ID, input.patronId().value());
        payload.put(FIELD_BOOK_ID, input.bookId().value());
        payload.put(FIELD_LIBRARY_BRANCH_ID, libraryBranchId);
        payload.put(FIELD_REASON, reason);
        DomainEvent event = Events.newEvent(
                BOOK_HOLD_FAILED,
                input.patronId().value(),
                payload,
                ids.get(),
                clock.getAsLong(),
                correlationId,
                null);
        publisher.publish(event);
    }

    private void publishPlacedOnHold(
            String correlationId, PatronId patronId, BookForHold copy, Long till) {
        Map<String, Object> payload = new HashMap<>();
        payload.put(FIELD_PATRON_ID, patronId.value());
        payload.put(FIELD_BOOK_ID, copy.bookId().value());
        payload.put(FIELD_LIBRARY_BRANCH_ID, copy.libraryBranchId().value());
        payload.put(FIELD_TILL, till);
        DomainEvent event = Events.newEvent(
                BOOK_PLACED_ON_HOLD,
                patronId.value(),
                payload,
                ids.get(),
                clock.getAsLong(),
                correlationId,
                null);
        publisher.publish(event);
    }

    private void publishMaximumNumberOfHoldsReached(
            String correlationId, PatronId patronId, int numberOfHolds) {
        Map<String, Object> payload = new HashMap<>();
        payload.put(FIELD_PATRON_ID, patronId.value());
        payload.put(FIELD_NUMBER_OF_HOLDS, Long.valueOf(numberOfHolds));
        DomainEvent event = Events.newEvent(
                MAXIMUM_NUMBER_OF_HOLDS_REACHED,
                patronId.value(),
                payload,
                ids.get(),
                clock.getAsLong(),
                correlationId,
                null);
        publisher.publish(event);
    }
}
