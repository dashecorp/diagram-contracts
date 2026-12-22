package library.tests.main;

import library.catalogue.AddBookInput;
import library.catalogue.AddBookInstanceInput;
import library.catalogue.AddBookInstanceRejection;
import library.catalogue.Book;
import library.catalogue.BookId;
import library.catalogue.BookInstance;
import library.catalogue.BookType;
import library.commons.LibraryBranchId;
import library.commons.Result;
import library.commons.ValidationError;
import library.lending.patron.CreatePatronInput;
import library.lending.patron.PatronId;
import library.lending.patron.PatronType;
import library.main.HttpRequest;
import library.main.HttpResponse;
import library.main.LibraryApp;
import library.main.LibraryDependencies;
import library.main.LibraryMain;
import org.junit.jupiter.api.Assertions;

// Lead-owned test helper: the whole application as main wires it: both modules in memory, a clock that stands still at 1_000_000, ids "id-1", "id-2", ... and a flow
// log directory the test chooses. The three pilot flow tests pass SHARED_FLOW_LOGS, the one directory the compare step
// reads (J07-5, D45): main writes each log as java/<flow>.jsonl in it. Every other test passes null (no directory) or
// ownFlowLogs(name), a directory of its own below the shared one, because a test run may write nowhere else; the
// compare step reads only the java directory, so no stray recording reaches it. Main writes the logs; no test reads,
// writes or deletes a file. Each test closes its rig with try-with-resources, because tests may not use lifecycle
// hooks.
final class MainRig implements AutoCloseable {

    static final String SHARED_FLOW_LOGS = "/tmp/library-flow-logs";
    static final long START = 1_000_000L;
    static final long DAY = 86_400_000L;

    final LibraryApp app;

    private MainRig(LibraryApp app) {
        this.app = app;
    }

    // A log directory of one test's own, below the shared one.
    static String ownFlowLogs(String name) {
        return SHARED_FLOW_LOGS + "/own/" + name;
    }

    static MainRig open(String flowLogDirectory) {
        return new MainRig(LibraryMain.create(new LibraryDependencies(
            ":memory:", ":memory:", new StillClock(START), new NumberedIds(), flowLogDirectory)));
    }

    // Value objects from text, checked to be valid.
    static BookType bookType(String value) {
        return BookType.of(value).value();
    }

    static LibraryBranchId branch(String value) {
        return LibraryBranchId.of(value).value();
    }

    // The body of a hold request with the original's field names; numberOfDays is JSON text, so a test can send "3",
    // 1.5 or "\"3\"" (a string).
    static String holdBody(String bookId, String numberOfDays) {
        return "{\"bookId\":\"" + bookId + "\",\"libraryBranchId\":\"branch-1\",\"numberOfDays\":" + numberOfDays + "}";
    }

    // AddBook: catalogue a book, the setup before a copy of it can be added.
    void addBook(String isbn) {
        Result<Book, ValidationError> book =
            app.catalogue().addBook(new AddBookInput(isbn, "Domain-Driven Design", "Eric Evans"));
        Assertions.assertTrue(book.isOk());
    }

    // AddBookInstance: add one copy of a catalogued book; returns the copy's id.
    BookId addInstance(String isbn, String bookType, String branch) {
        Result<BookInstance, AddBookInstanceRejection> instance =
            app.catalogue().addBookInstance(new AddBookInstanceInput(isbn, bookType, branch));
        Assertions.assertTrue(instance.isOk());
        return instance.value().id();
    }

    // Catalogue a book and one copy of it; returns the copy's id.
    BookId addCopy(String isbn, String bookType, String branch) {
        addBook(isbn);
        return addInstance(isbn, bookType, branch);
    }

    PatronId createPatron(PatronType type) {
        return app.lending().createPatron(new CreatePatronInput(type)).patronId();
    }

    // POST /profiles/{patronId}/holds with the given body, through the application's HTTP entry.
    HttpResponse hold(String patronId, String body) {
        return app.http(new HttpRequest("POST", "/profiles/" + patronId + "/holds", body));
    }

    @Override
    public void close() {
        app.close();
    }
}
