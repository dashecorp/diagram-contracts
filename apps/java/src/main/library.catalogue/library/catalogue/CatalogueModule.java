package library.catalogue;

import library.catalogue.application.AddBook;
import library.catalogue.application.AddBookInstance;
import library.catalogue.application.BookInstanceStore;
import library.catalogue.application.BookStore;
import library.catalogue.application.FindBook;
import library.catalogue.application.InstancesOf;
import library.catalogue.infrastructure.SqlBookInstanceStore;
import library.catalogue.infrastructure.SqlBookStore;
import library.commons.OwnerSql;
import library.commons.Publisher;
import library.commons.Transaction;

// faces.md, catalogue and Java names: the module's entry point wiring its ports to its SQL stores.
public final class CatalogueModule {

    private static final String MODULE_NAME = "catalogue";
    private static final String COMPONENT_NAME = "catalogue";

    private CatalogueModule() {
    }

    public static Catalogue create(CatalogueDependencies dependencies) {
        OwnerSql sql = dependencies.database().sql();
        BookStore books = new SqlBookStore(sql);
        BookInstanceStore instances = new SqlBookInstanceStore(sql);
        // docs/architecture/events.md "Envelope rules": the event goes through the catalogue publisher so the bus appends the outbox.
        Publisher publisher = dependencies.bus().publisherFor(MODULE_NAME, COMPONENT_NAME);
        AddBook addBook = new AddBook(books, dependencies.ids());
        AddBookInstance addBookInstance = new AddBookInstance(
                books, instances, publisher, dependencies.ids(), dependencies.clock());
        FindBook findBook = new FindBook(books);
        InstancesOf instancesOf = new InstancesOf(instances);
        Transaction transaction = dependencies.database().ports().transaction();
        return new Catalogue(
                addBook, addBookInstance, findBook, instancesOf, transaction, dependencies.recorder());
    }
}
