package library.lending.patron.application;

import java.util.List;
import library.lending.patron.Hold;
import library.lending.patron.PatronId;

// faces.md, lending: a patron's holds are ordered by copy id; an unknown patron has none.
public final class FindPatronHolds {

    private final PatronStore store;

    public FindPatronHolds(PatronStore store) {
        this.store = store;
    }

    public List<Hold> execute(PatronId patronId) {
        return store.holdsOf(patronId);
    }
}
