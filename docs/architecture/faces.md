---
title: "Contract: module faces"
kind: contract
status: draft
owner: lead
describes: [apps/node/src/commons/index.ts, apps/node/src/catalogue/index.ts, apps/node/src/lending/index.ts, apps/node/src/main.ts, apps/dotnet/src/Library.Catalogue/CatalogueModule.cs, apps/dotnet/src/Library.Lending/LendingModule.cs, apps/dotnet/src/Library/Main.cs]
updated: reviewed 2026-12-21
---

# Module faces

A module's **face** is the small set of operations, queries, events and ports through which anything outside the
module uses it; [modules](modules.md) says who may import whom, and this page says what each module offers. The rows
are **language-neutral**: every app maps them to their own names, and the tests of every app
check the same rows. Only the [Java names](#java-names) are listed here, because the Java tests are written before the
Java code (D104, #353 step 3); the other apps' names of the rows that are not test seams are in each module's entry point and module files.

Conventions, the same in every module:

- A command that can be refused returns a **result**: the value, or a rejection. A rejection is either *invalid
  input*, which names the field that failed (see [runtime](../runtime.md#rules-the-tests-pin-down)), or a *reason* in
  the words a caller sees. The words that are part of the contract are in the flow pages linked below; an internal
  error's text is not.
- An id is text, trimmed, and not blank after trimming; a value type that holds one refuses a blank. Two values of
  the same type with the same text are the same value, so results that hold them compare by their contents.
- Patron type and copy type are written exactly (`Regular` or `Researcher`; `Circulating` or `Restricted`); any
  other text is invalid input naming `patronType` or `bookType`.
- Every command runs in one transaction of the owning module's database, together with the events it publishes
  ([event delivery](../runtime.md#event-delivery)).
- A **test seam** is a face that exists so a test can read or arrange state without a socket or a file. It is marked
  below, is not part of a use case, and no other module may use it.
  The test seams are new with the Java tests (D107, D109): Node and C# do not have them on their faces today, and
  their tests read the same state through the module's database or its internal repositories instead (`findBook`
  and `instancesOf` by SQL, a copy's state through the book repository, overdue checkouts by inserting rows), and
  they test the SQL capability directly, where the Java tests reach it through the catalogue's database (D124).
- Every event a module publishes or handles, with its payload and handler ids, is in [events](events.md); this page
  does not repeat them.

## commons

The shared kernel; it imports nothing. It publishes and handles no event of its own.

| Face | Takes | Gives | Rules |
|---|---|---|---|
| Make an event | type, aggregate id, payload, event id, time, correlation id, causation id | an event with the [envelope](events.md#envelope-rules) | the event keeps its own copy of the payload, and that payload cannot be changed afterwards (an attempt fails); a payload value other than text, a whole number within plus or minus 2^53 - 1, or null is refused |
| Read an event field | an event, a field name, a parser | the parsed value | missing, not text, or refused by the parser: a malformed-event error naming the field ([reading event fields](../runtime.md#rules-the-tests-pin-down)) |
| Read a nullable whole number | an event, a field name | the number or null | a missing field is malformed, not null |
| Result | a value or a rejection | ok or error, and the value or the rejection | |
| Trim a required text | a field name, a text | the trimmed text, or invalid input naming the field | removes the whitespace at both ends (the exact set is under this table) and nothing inside; refuses a text that is blank after trimming |
| Library branch id | text | the id, or invalid input | trimmed, not blank |
| Bus | the modules' ports | register a handler, seal, get a module's publisher, list handlers, module names and ports | [rules the tests pin down](../runtime.md#rules-the-tests-pin-down): wiring is checked at seal, nothing dispatches before it, a publisher can publish only what its manifest lists |
| Dispatcher | a sealed bus, the clock, the maximum attempts | one pass: how many handler runs it started | [dispatch](../runtime.md#rules-the-tests-pin-down), retries, dead letters, ordering per publishing aggregate |

**Whitespace** is exactly the 25 characters with Unicode's `White_Space` property: U+0009 to U+000D, U+0020,
U+0085, U+00A0, U+1680, U+2000 to U+200A, U+2028, U+2029, U+202F, U+205F and U+3000. So a non-breaking space
(U+00A0) is trimmed, and U+FEFF, U+200B, U+180E and U+001C to U+001F are not whitespace and stay. A platform's own
trim can differ from this set, so a test in each app pins the whole set (D122).

Ports a module hands the bus (all in `ModulePorts`): a **manifest** (the events each component publishes and
handles), an **outbox store** (append, due, mark sent, failed, dead letter), a **receipt store** (has, record) and a
**transaction**. [The stores are held to one contract](../runtime.md#the-stores-held-to-one-contract). The errors
the face names are: wiring (lists every problem), publisher (an event the manifest does not list), malformed event
(names the field), validation (names the field), duplicate receipt (names the event and the handler) and stale
aggregate (names the kind of aggregate, `Book` or `Patron`, and its id: a store throws it for a
[save from an old version](../runtime.md#concurrency-two-different-tests)).

Behind the commons face, and tested through the modules that use them: the SQLite adapters, the SQL capability, row
reading, the table list and the flow recorder (D106: only the small face is tested directly).

**The SQL capability.** A module's database factory hands each owner of the [data page](data.md) a capability, and
the owner's SQL runs only through it. The capability runs one statement at a time on the owner's own tables, with the
values bound to the statement and never written into its text, and gives the rows and the number of rows changed. It
refuses, with a capability error, a statement that names another owner's table or a table the data page does not
list, `ATTACH`, `PRAGMA`, a quoted identifier, two statements in one text, the word `ROLLBACK` (a statement such as
`INSERT OR ROLLBACK` would end the caller's transaction, and what the caller wrote after it would stay), a read of
the connection's counters (`changes()`, `total_changes()`, `last_insert_rowid()`, which count other owners' writes
too), and any statement it cannot analyse; a refused statement does not run. A statement it accepts reaches the
database as it was written. A failure of the database itself, such as a broken constraint or a column that does not
exist, is not a capability error.

## catalogue

Publishes `BookInstanceAddedToCatalogue`; handles nothing. Takes: its own database, the bus, the clock and an id
supplier.

| Face | Takes | Gives | Rejections |
|---|---|---|---|
| AddBook | ISBN, title, author | the book | invalid input naming `isbn`, `title` or `author` ([flow](flows/add-book-instance.md#inputs-and-rejections)); nothing is stored |
| AddBookInstance | ISBN, copy type, library branch | the copy, and the event is published | invalid input naming `isbn`, `bookType` or `libraryBranchId`; unknown ISBN, naming the ISBN; nothing is stored or published |
| Find a book (**test seam**) | ISBN | the book, or none | |
| Instances of a book (**test seam**) | ISBN | the stored copies of that ISBN | |
| The SQL capability (**test seam**) | none | the catalogue's [SQL capability](#commons), on the catalogue's database | a statement the capability refuses fails with a capability error |

The two read queries are test seams: they let a test check that a rejected command stored nothing; the use cases
need neither. The third seam is on the catalogue's database, not on the use cases: it lets a test check what the SQL
capability runs and refuses, which no use case can reach (D124).

## lending

Publishes and handles the events of [events](events.md) for the components `patron`, `book` and `dailysheet`; its
handler ids are the thirteen in [Handlers and their ids](events.md#handlers-and-their-ids). Takes: its own database,
the bus, the clock and an id supplier. It must be created before the bus is sealed, because creating it registers its
handlers.

| Face | Takes | Gives | Rejections |
|---|---|---|---|
| CreatePatron | patron type (`Regular` or `Researcher`) | the new patron's id; `PatronCreated` is published | |
| PlaceOnHold | patron id, copy id, hold length in whole days or none | the hold's event | [checks and reasons](flows/place-on-hold.md#checks-and-reasons): invalid input naming `holdDays`, or the reason of the first failing check |
| Place a hold over HTTP | patron id, request body text | an answer: status and body | [the HTTP route](flows/place-on-hold.md#the-http-route) |
| Find an available copy | copy id | the copy (id, type, branch), or none | |
| Find a copy on hold by a patron | copy id, patron id | the copy (id, type, branch) if that patron holds it, or none | |
| Find a checked-out copy of a patron | copy id, patron id | the copy (id, type, branch) if that patron has it checked out, or none | |
| A patron's holds | patron id | the patron's holds (copy, branch, end), ordered by copy id | |
| The sheet's holds | none | every sheet hold: copy, patron, branch, end, status, ordered by copy id then patron id | [daily sheet rows](data.md#daily-sheet-rows) |
| The sheet's checkouts | none | every sheet checkout: copy, patron, branch, status, same order | [daily sheet rows](data.md#daily-sheet-rows) |
| Find a copy (**test seam**) | copy id | the copy's state (available, on hold, checked out), holder and hold end, or none | |
| Register an overdue checkout (**test seam**) | patron id, copy id, branch | the patron has that overdue checkout | stands in for the scheduler's `RegisterOverdueCheckouts` command until that command is built ([register-overdue](flows/register-overdue.md)) |

Sheet statuses are those of [daily sheet rows](data.md#daily-sheet-rows): holds are Active, Canceled, Expired or
CheckedOut; checkouts are CheckedOut, Returned or Overdue. The queries above are what the flows and the demo read; the two marked test seams are for tests only.

Events reach lending from the catalogue only after they are delivered, so a copy added in the catalogue is
available in lending only after a drain ([events](events.md#handlers-and-their-ids)). A test that runs lending alone
delivers the events with a **test pump** over the bus's handler list; it is a test helper, not a face.

## main

The composition root: it opens both databases, builds the bus, creates the modules, seals the bus and wires the
dispatcher. Takes: the location of the catalogue database, the location of the lending database, the clock, the id
supplier and, optionally, a directory for flow logs.

| Face | Takes | Gives | Rules |
|---|---|---|---|
| The catalogue and lending faces | none | the two faces above | |
| Drain | none | nothing; returns when nothing is due | [draining the outbox](../runtime.md#draining-the-outbox) |
| Record a flow | a flow name | starts that flow's log | [flow recordings](../verification/flow-recordings.md): the name matches `^[a-z][a-z0-9-]*$`; without a log directory it fails |
| HTTP | method, path, body | status and body | only the [hold route](flows/place-on-hold.md#the-http-route) exists; another path is 404 and another method on it is 405 |
| Flow log text (**test seam**) | a flow name | the log written so far | fails when that flow was not recorded |
| Close | none | releases both databases | |

An HTTP listener on a socket is not tested here: the hold route's answers are checked through the HTTP face above,
without a socket, and the flow recordings check the message sequence (D104 and D116 in the
[decisions log](../decisions-log.md)).

## Java names

The names the lead-written Java tests call (one JPMS module per row group, [ADR 0009](../adr/0009-java-gates.md)). A
row here is only a name for a neutral row above; it adds no behaviour. Java types are `final` classes or records, a value type equals another with the same text, a payload's whole number
is a `Long` (any other Java number type is an other value, refused as [events](events.md#envelope-rules) says), and
a result is `Result<T, E>`.

### library.commons (package `library.commons`)

| Neutral row | Java |
|---|---|
| Make an event | `Events.newEvent(type, aggregateId, payload, eventId, occurredAt, correlationId, causationId)` returning `DomainEvent(eventId, type, schemaVersion, occurredAt, aggregateId, causationId, correlationId, payload)`; every `DomainEvent`, however it was built, holds its own unmodifiable copy of the payload map (a change throws `UnsupportedOperationException`) |
| Read an event field | `Events.eventField(event, field, parser)`; error `MalformedEvent` (`eventType()`, `eventId()`, `field()`) |
| Read a nullable whole number | `Events.nullableIntegerField(event, field)` returning `Long`; `Events.MAX_SAFE_INTEGER` |
| Result | `Result<T, E>` with `ok`, `err`, `isOk()`, `value()`, `error()` |
| Trim a required text | `Results.trimmedNonEmpty(field, text)`; `Results.valueOrThrow`; error `ValidationError(field, message)` with `field()` |
| Library branch id | `LibraryBranchId.of(String)` returning `Result`, and `value()` |
| Bus | `Bus.create(Map<String, ModulePorts>)`, `subscribe(HandlerRegistration, Consumer<DomainEvent>)`, `seal()`, `isSealed()`, `publisherFor(module, component)` returning `Publisher`, `handlersFor(type)` returning `RegisteredHandler`s, `moduleNames()`, `ports(module)` |
| Publisher | `Publisher.publish(DomainEvent)`; identity `PublisherIdentity(module, component)`; stored as `OutboxEntry(event, publisher)` |
| Dispatcher | `Dispatcher.create(bus, clock, maxAttempts)` (the clock is a `LongSupplier`) and `int dispatchOnce()`; with a fourth argument, a `FlowRecorder`, it records each delivery |
| The flow recorder (behind the face; main wires it) | `FlowRecorder.record(FlowMessage)`; a `FlowMessage` holds `sender`, `receiver`, `kind` (`call` or `event`), `name` and `publication`, the keys of a [flow recording](../verification/flow-recordings.md) without `flow` and `seq` |
| Ports | `ModulePorts` (interface), `ModulePortSet(manifest, outbox, receipts, transaction)`, `Manifest(publishes, handles)` (maps from a component to its event types), `OutboxStore`, `OutboxRow(seq, event, publisher, attempts)` (`attempts` is a map from a handler id to its latest attempt), `ReceiptStore`, `Transaction` (`call(Supplier)`, `run(Runnable)`); `HandlerRegistration(handlerId, module, component, type)`, `RegisteredHandler(handlerId, module, component, type, handler)` |
| Errors | `WiringError` (`problems()`), `PublisherError`, `DuplicateReceiptError(eventId, handlerId)`, `AggregateRootIsStale(aggregateType, aggregateId)` |
| The SQL capability (behind the face; named for the catalogue's test seam) | `OwnerSql.run(statement, values...)` returning `SqlResult(rows, changes)`: each `?` in the statement takes the next value, and a value is text, a `Long` or null; `rows` is a `List` of `Map`s from a column name to text, a `Long` or null, and `changes` is a `long`; error `SqlCapabilityError` |

### library.catalogue (package `library.catalogue`)

| Neutral row | Java |
|---|---|
| Create the module | `CatalogueModule.create(new CatalogueDependencies(database, bus, clock, ids))`, or with the app's `FlowRecorder` as a fifth component (without it nothing is recorded); `CatalogueDatabase.openInMemory()`, `ports()`, `close()`; the clock is a `LongSupplier`, the ids a `Supplier<String>` |
| AddBook | `Catalogue.addBook(new AddBookInput(isbn, title, author))` returning `Result<Book, ValidationError>`; the input holds the three texts as given; `Book` has `id()` (a `BookId`), `isbn()` (an `Isbn`), `title()`, `author()` |
| AddBookInstance | `Catalogue.addBookInstance(new AddBookInstanceInput(isbn, bookType, libraryBranchId))` returning `Result<BookInstance, AddBookInstanceRejection>`; the input holds the three texts as given; the rejection is `RejectedInput(error())` or `UnknownIsbn(isbn)`, which holds the ISBN as text; `BookInstance` has `id()` (a `BookId`), `isbn()` (an `Isbn`), `bookType()` (a `BookType`), `libraryBranchId()` (a `LibraryBranchId`) |
| Values | `BookId`, `Isbn`, `BookType` (`Circulating`, `Restricted`): each `of(String)` returning `Result`, with `value()` |
| Find a book (test seam) | `Catalogue.findBook(isbn)` returning `Optional<Book>`; the ISBN is text, and a text that is no ISBN finds nothing |
| Instances of a book (test seam) | `Catalogue.instancesOf(isbn)` returning `List<BookInstance>`; the ISBN is text, and a text that is no ISBN finds nothing |
| The SQL capability (test seam) | `CatalogueDatabase.sql()` returning `OwnerSql` |

### library.lending (packages `library.lending`, `.patron`, `.book`, `.dailysheet`, `.patronprofile`)

| Neutral row | Java |
|---|---|
| Create the module | `LendingModule.create(new LendingDependencies(database, bus, clock, ids))`, or with the app's `FlowRecorder` as a fifth component (without it nothing is recorded); `LendingDatabase.openInMemory()`, `ports()`, `close()` |
| CreatePatron | `Lending.createPatron(new CreatePatronInput(PatronType))`, whose result has `patronId()`; `PatronType` is `REGULAR` or `RESEARCHER` with `of(String)` and `value()` |
| PlaceOnHold | `Lending.placeOnHold(new PlaceOnHoldInput(PatronId, BookId, Long holdDays))` returning `Result<BookPlacedOnHold, PlaceOnHoldRejection>`; `holdDays` is null for an open-ended hold; the rejection is `HoldRejection(reason)` or `RejectedHoldInput(error())`; `BookPlacedOnHold.till()` |
| Place a hold over HTTP | `Lending.placeHttpHold(patronId, body)` returning `HoldHttpAnswer(status, body)` of the `patronprofile` component: both arguments are text as the request sent them, `status` is an `int` and `body` the answer's text, empty for 200; `PlaceOnHoldInput` takes a `Long`, so the route itself gives the 400 of the whole-number row to a `numberOfDays` no `Long` from 1 to 365 equals; reached through main's HTTP face |
| Find an available copy | `Lending.findAvailableBook(BookId)` returning `Optional<BookForHold(bookId, bookType, libraryBranchId)>` |
| Find a copy on hold by a patron | `Lending.findBookOnHold(BookId, PatronId)` returning `Optional<BookForHold>` |
| Find a checked-out copy of a patron | `Lending.findCheckedOutBook(BookId, PatronId)` returning `Optional<BookForHold>` |
| A patron's holds | `Lending.patronHolds(PatronId)` returning `List<Hold(bookId, libraryBranchId, till)>`, ordered by copy id |
| The sheet's holds | `Lending.sheetHolds()` returning `List<SheetHold(bookId, patronId, libraryBranchId, till, HoldStatus)>`; `HoldStatus` is `ACTIVE`, `CANCELED`, `EXPIRED`, `CHECKED_OUT` |
| The sheet's checkouts | `Lending.sheetCheckouts()` returning `List<SheetCheckout(bookId, patronId, libraryBranchId, CheckoutStatus)>`; `CheckoutStatus` is `CHECKED_OUT`, `RETURNED`, `OVERDUE` |
| Find a copy (test seam) | `Lending.findBook(BookId)` returning `Optional<LendingBook>` with `state()` (`BookState`: `AVAILABLE`, `ON_HOLD`, `CHECKED_OUT`), `holder()` and `till()` |
| Register an overdue checkout (test seam) | `Lending.registerOverdueCheckout(PatronId, BookId, LibraryBranchId)` |
| Values | `PatronId`, `BookId`, `LibraryBranchId`: each `of(String)` returning `Result`, with `value()` |

### library.main (package `library.main`)

| Neutral row | Java |
|---|---|
| Create the app | `LibraryMain.create(new LibraryDependencies(catalogueDatabase, lendingDatabase, clock, ids, flowLogDirectory))`; the two locations are text (`":memory:"` for an in-memory database), `flowLogDirectory` is text or null; the result is a `LibraryApp` (`AutoCloseable`); a location other than `":memory:"` is refused until the file database is built |
| The catalogue and lending faces | `LibraryApp.catalogue()`, `LibraryApp.lending()` |
| Drain | `LibraryApp.drain()`; `Drain.untilSettled(IntSupplier pass, List<OutboxStore> outboxes, int maxPasses)` is the loop it uses |
| Record a flow | `LibraryApp.recordFlow(flow)`; the log is `<flowLogDirectory>/java/<flow>.jsonl`, and main's `FlowLog` is the only class that touches a file |
| HTTP | `LibraryApp.http(new HttpRequest(method, path, body))` returning `HttpResponse(status, body)`; `path` is the request's path as sent, not decoded; `LibraryApp.httpHandler()` adapts it to the JDK's `com.sun.net.httpserver.HttpHandler` for a listener, which is where the body's size limit of [the HTTP route](flows/place-on-hold.md#the-http-route) is kept |
| Flow log text (test seam) | `LibraryApp.flowLogText(flow)` |
| Close | `LibraryApp.close()` |
