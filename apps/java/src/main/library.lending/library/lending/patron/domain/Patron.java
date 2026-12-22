package library.lending.patron.domain;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import library.catalogue.BookId;
import library.commons.LibraryBranchId;
import library.lending.patron.BookForHold;
import library.lending.patron.Hold;
import library.lending.patron.PatronId;
import library.lending.patron.PatronType;

// docs/domain/event-storming.md "Process: placing a book on hold": a patron has a type, holds and
// overdue checkouts; the already-held check and the four policies decide a hold in order.
// docs/architecture/data.md "Notes": a new patron is stored with version 0.
public final class Patron {

    private static final long INITIAL_VERSION = 0L;
    private static final int MAXIMUM_HOLDS = 5;
    private static final long OVERDUE_CHECKOUTS_LIMIT = 2L;
    private static final String RESTRICTED_BOOK_TYPE = "Restricted";
    private static final String PATRON_ALREADY_HOLDS = "patron already holds this book";
    private static final String RESTRICTED_BOOK = "Regular patrons cannot hold restricted books";
    private static final String OVERDUE_CHECKOUTS =
            "cannot place on hold when there are overdue checkouts";
    private static final String MAXIMUM_HOLDS_REASON = "patron cannot hold more books";
    private static final String OPEN_ENDED_HOLD = "regular patron cannot place open ended holds";

    private final PatronId patronId;
    private final PatronType patronType;
    private final List<Hold> holds;
    private final List<OverdueCheckout> overdueCheckouts;
    private final long version;

    public Patron(
            PatronId patronId,
            PatronType patronType,
            List<Hold> holds,
            List<OverdueCheckout> overdueCheckouts,
            long version) {
        this.patronId = patronId;
        this.patronType = patronType;
        this.holds = List.copyOf(holds);
        this.overdueCheckouts = List.copyOf(overdueCheckouts);
        this.version = version;
    }

    public static Patron newPatron(PatronId patronId, PatronType patronType) {
        return new Patron(patronId, patronType, List.of(), List.of(), INITIAL_VERSION);
    }

    public PatronId patronId() {
        return patronId;
    }

    public PatronType patronType() {
        return patronType;
    }

    public List<Hold> holds() {
        return holds;
    }

    public long version() {
        return version;
    }

    public int numberOfHolds() {
        return holds.size();
    }

    public Optional<Hold> holdFor(BookId bookId) {
        for (Hold hold : holds) {
            if (hold.bookId().equals(bookId)) {
                return Optional.of(hold);
            }
        }
        return Optional.empty();
    }

    // docs/domain/event-storming.md "Process: placing a book on hold": the overdue policy counts
    // checkouts at the copy's branch only.
    public long overdueCheckoutsAt(LibraryBranchId libraryBranchId) {
        long count = 0L;
        for (OverdueCheckout overdue : overdueCheckouts) {
            if (overdue.libraryBranchId().equals(libraryBranchId)) {
                count++;
            }
        }
        return count;
    }

    public Patron addHold(Hold hold) {
        List<Hold> nextHolds = new ArrayList<>(holds);
        nextHolds.add(hold);
        return new Patron(patronId, patronType, nextHolds, overdueCheckouts, version);
    }

    public Patron removeHold(BookId bookId) {
        List<Hold> nextHolds = new ArrayList<>();
        for (Hold hold : holds) {
            if (!hold.bookId().equals(bookId)) {
                nextHolds.add(hold);
            }
        }
        return new Patron(patronId, patronType, nextHolds, overdueCheckouts, version);
    }

    public List<OverdueCheckout> overdueCheckouts() {
        return overdueCheckouts;
    }

    // docs/architecture/flows/place-on-hold.md "Checks and reasons": runs checks 4 to 8 in order.
    public HoldDecision decideHold(BookForHold copy, Long till) {
        Optional<HoldRefused> alreadyHeld = checkNotAlreadyHeld(copy);
        if (alreadyHeld.isPresent()) {
            return alreadyHeld.get();
        }
        Optional<HoldRefused> restricted = restrictedBookPolicy(copy);
        if (restricted.isPresent()) {
            return restricted.get();
        }
        Optional<HoldRefused> overdue = overduePolicy(copy);
        if (overdue.isPresent()) {
            return overdue.get();
        }
        Optional<HoldRefused> maximum = maximumHoldsPolicy();
        if (maximum.isPresent()) {
            return maximum.get();
        }
        Optional<HoldRefused> openEnded = openEndedHoldPolicy(till);
        if (openEnded.isPresent()) {
            return openEnded.get();
        }
        Hold hold = new Hold(copy.bookId(), copy.libraryBranchId(), till);
        Patron changed = addHold(hold);
        boolean reachedMaximum = changed.patronType() == PatronType.REGULAR
                && changed.numberOfHolds() == MAXIMUM_HOLDS;
        return new HoldPlaced(changed, hold, reachedMaximum);
    }

    // Check 4: the patron does not already hold this copy.
    private Optional<HoldRefused> checkNotAlreadyHeld(BookForHold copy) {
        if (holdFor(copy.bookId()).isPresent()) {
            return Optional.of(new HoldRefused(PATRON_ALREADY_HOLDS));
        }
        return Optional.empty();
    }

    // Policy 1: only researchers hold restricted books.
    private Optional<HoldRefused> restrictedBookPolicy(BookForHold copy) {
        if (patronType == PatronType.REGULAR
                && RESTRICTED_BOOK_TYPE.equals(copy.bookType().value())) {
            return Optional.of(new HoldRefused(RESTRICTED_BOOK));
        }
        return Optional.empty();
    }

    // Policy 2: rejects when the patron has two or more overdue checkouts at the copy's branch.
    private Optional<HoldRefused> overduePolicy(BookForHold copy) {
        if (overdueCheckoutsAt(copy.libraryBranchId()) >= OVERDUE_CHECKOUTS_LIMIT) {
            return Optional.of(new HoldRefused(OVERDUE_CHECKOUTS));
        }
        return Optional.empty();
    }

    // Policy 3: a regular patron already holding five books is refused another.
    private Optional<HoldRefused> maximumHoldsPolicy() {
        if (patronType == PatronType.REGULAR && numberOfHolds() >= MAXIMUM_HOLDS) {
            return Optional.of(new HoldRefused(MAXIMUM_HOLDS_REASON));
        }
        return Optional.empty();
    }

    // Policy 4: a regular patron cannot place an open-ended hold.
    private Optional<HoldRefused> openEndedHoldPolicy(Long till) {
        if (patronType == PatronType.REGULAR && till == null) {
            return Optional.of(new HoldRefused(OPEN_ENDED_HOLD));
        }
        return Optional.empty();
    }
}
