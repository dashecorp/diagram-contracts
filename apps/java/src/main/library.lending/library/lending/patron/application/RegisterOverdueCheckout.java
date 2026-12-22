package library.lending.patron.application;

import library.catalogue.BookId;
import library.commons.LibraryBranchId;
import library.lending.patron.PatronId;

// faces.md, lending: the test seam registers one overdue checkout at the branch and changes nothing else.
public final class RegisterOverdueCheckout {

    private final PatronStore store;

    public RegisterOverdueCheckout(PatronStore store) {
        this.store = store;
    }

    public void execute(PatronId patronId, BookId bookId, LibraryBranchId libraryBranchId) {
        store.addOverdueCheckout(patronId, bookId, libraryBranchId);
    }
}
