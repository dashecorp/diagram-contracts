package library.lending.patron.application;

import java.util.List;
import java.util.Optional;
import library.catalogue.BookId;
import library.commons.LibraryBranchId;
import library.lending.patron.Hold;
import library.lending.patron.PatronId;
import library.lending.patron.domain.Patron;

// data.md, Notes: the patron store reads and writes the patron's three tables through the capability.
public interface PatronStore {

    void add(Patron patron);

    Optional<Patron> findBy(PatronId patronId);

    void saveAddedHold(Patron patron, Hold hold);

    void saveRemovedHold(Patron patron, Hold hold);

    List<Hold> holdsOf(PatronId patronId);

    void addOverdueCheckout(PatronId patronId, BookId bookId, LibraryBranchId libraryBranchId);
}
