package library.lending.patron.domain;

import library.catalogue.BookId;
import library.commons.LibraryBranchId;

// event-storming.md, Process: placing a book on hold: an overdue checkout is registered per branch.
public record OverdueCheckout(BookId bookId, LibraryBranchId libraryBranchId) {
}
