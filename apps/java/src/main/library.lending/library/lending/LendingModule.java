package library.lending;

import library.commons.OwnerSql;
import library.lending.book.BookComponent;

// faces.md, lending and Java names: the module entry point takes the book capability from the database,
// gives it to BookComponent, and does not seal the bus.
public final class LendingModule {

    private LendingModule() {
    }

    public static Lending create(LendingDependencies dependencies) {
        OwnerSql bookSql = dependencies.database().bookSql();
        BookComponent book = BookComponent.create(
                bookSql, dependencies.bus(), dependencies.clock(), dependencies.ids());
        return new Lending(book);
    }
}
