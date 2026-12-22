---
title: Event delivery and persistence
kind: reference
status: current
owner: lead
describes: [apps/node/src/commons, apps/node/test/commons, apps/node/test/support/port-contracts.ts, tools/verify/commons-exports.ts]
enforced_by: [DOCS-verified, DOCS-blocks, DOCS-guide]
---

# Event delivery and persistence (Node)

## Event delivery

- A change and the events it causes are written in **one transaction** in the owning module's database: the outbox
  row holds the event and its publisher, and when the append fails the stored change rolls back with it. <!-- verified-by: apps/node/test/catalogue/catalogue.test.ts > Event delivery: adding an instance appends exactly one outbox row with its event --> <!-- verified-by: apps/node/test/catalogue/catalogue.test.ts > Event delivery: a failed outbox append rolls the stored instance back -->
- Handlers receive events **at least once**. Each handler records a receipt keyed by `(eventId, handlerId)` in its
  own module's receipt store, in the same transaction as its effects and any events it publishes. A repeat with an
  existing receipt is skipped. <!-- verified-by: apps/node/test/commons/dispatcher.test.ts > a repeat after a crash between commit and markSent runs no handler twice --> <!-- verified-by: apps/node/test/commons/dispatcher.test.ts > a crash in failed() before a handler commit rolls its effect back --> <!-- verified-by: apps/node/test/commons/dispatcher.test.ts > a handler-published event waits a pass and rolls back with the receipt --> <!-- verified-by: apps/node/test/commons/dispatcher.test.ts > a crash in failed() between handlers reruns only the handler without a receipt -->
- An outbox row is marked sent when **all** its handlers have committed, and at once when no handler takes its
  event. <!-- verified-by: apps/node/test/commons/dispatcher.test.ts > with maxAttempts 2 the failing handler is dead-lettered and the other receipt stays --> <!-- verified-by: apps/node/test/commons/dispatcher.test.ts > only the failing handler is retried while the successful handler keeps its receipt --> <!-- verified-by: apps/node/test/commons/dispatcher.test.ts > a row with no subscribed handlers is marked sent without a run -->
- A failing handler's transaction rolls back, and only that handler is retried. Each handler's own delay doubles
  with each of its failures, but backoff is per row: the row is due again at the latest next attempt of its failing
  handlers, so a handler may wait for another handler's longer delay. <!-- verified-by: apps/node/test/commons/dispatcher.test.ts > a handler-published event waits a pass and rolls back with the receipt --> <!-- verified-by: apps/node/test/commons/dispatcher.test.ts > only the failing handler is retried while the successful handler keeps its receipt --> <!-- verified-by: apps/node/test/commons/dispatcher.test.ts > a handler that throws twice succeeds on the third due attempt --> <!-- verified-by: apps/node/test/support/port-contracts.ts > MemoryOutbox: a row with two failing handlers is due at the later of their next attempts --> <!-- verified-by: apps/node/test/support/port-contracts.ts > SQLite lending outbox: a row with two failing handlers is due at the later of their next attempts -->
- At a handler's last attempt the event is dead-lettered and the aggregate that published it is held: the
  aggregate's later events stay unsent, while the module's other aggregates carry on. <!-- verified-by: apps/node/test/commons/dispatcher.test.ts > dead letters after five attempts, holding the aggregate but not the module -->
- Crash tests stop the dispatcher after a handler's commit and before marking the row sent, between handlers, and
  before a handler's commit. Each asserts that no effect is lost and none is applied twice. <!-- verified-by: apps/node/test/commons/dispatcher.test.ts > a repeat after a crash between commit and markSent runs no handler twice --> <!-- verified-by: apps/node/test/commons/dispatcher.test.ts > a crash in failed() between handlers reruns only the handler without a receipt --> <!-- verified-by: apps/node/test/commons/dispatcher.test.ts > a crash in failed() before a handler commit rolls its effect back -->
- Two dispatchers can see the same outbox row. A dispatcher on a second SQLite connection that tries to deliver
  while another holds the lending writer gets `SQLITE_BUSY` before it records a delivery, and when it is run again it
  delivers the pending work. If a receipt check still misses, recording the receipt fails with
  `DuplicateReceiptError`: the handler's effects roll back and the delivery counts as done. <!-- verified-by: apps/node/test/flows/duplicate-hold.test.ts > S25: a competing SQLite dispatcher gets busy and completes duplicate-hold compensation on retry --> <!-- verified-by: apps/node/test/commons/dispatcher.test.ts > a receipt whose has() missed once still delivers once and marks the row sent -->

<!-- doc:check=delivery-attempts -->
Both apps give a handler up to 5 attempts at an event: `MAXIMUM_DELIVERY_ATTEMPTS` in `apps/node/src/main.ts` and
`MaximumDeliveryAttempts` in `apps/dotnet/src/Library/Main.cs`, each passed to its dispatcher. After a handler's
first, second, third and fourth failures its own next attempt is due 100, 200, 400 and 800 ms later, and a failure at
attempt 5 dead-letters the event. These numbers are the only part of this page held for the C# port; every other
statement is asserted by a Node test. The Java app gives the same 5 attempts with the same delays (D104, its tests
written first): its dispatcher holds the first delay and the doubling since #402, its composition root passes the
number 5 since #414, and no check reads the Java constants yet. <!-- verified-by: apps/node/test/commons/dispatcher.test.ts > dead letters after five attempts, holding the aggregate but not the module -->

## Commons: bus, outbox, dispatcher

`apps/node/src/commons` imports no Node built-in: G2 refuses one in a commons file, and the real source passes G2.
Storage and time come in through ports (`OutboxStore`, `ReceiptStore`, `Transaction`, `Clock`), so the dispatcher's
rules run in memory, on an injected clock, in the tests. <!-- verified-by: tools/verify/g2-layers.test.ts > B: each broken fixture reports exactly one violation --> <!-- verified-by: tools/verify/all.test.ts > E: the real repository parses its contracts and passes --> <!-- verified-by: apps/node/test/commons/dispatcher.test.ts > a handler that throws twice succeeds on the third due attempt -->

The face `apps/node/src/commons/index.ts` re-exports whole modules. The table lists every name it exports, in export
order, with the members of each object type; it is generated from the face and its modules. <!-- verified-by: tools/verify/commons-exports.test.ts > slice 4d: the commons export table lists every name the face re-exports, in order, with the members of object types -->

<!-- generated:commons-exports -->
| Export | Kind | Module | Members |
|---|---|---|---|
| `DomainEvent` | type | `event.ts` | `eventId`, `type`, `schemaVersion`, `occurredAt`, `aggregateId`, `causationId`, `correlationId`, `payload` |
| `Manifest` | type | `event.ts` | `publishes`, `handles` |
| `PublisherIdentity` | type | `event.ts` | `module`, `component` |
| `OutboxRow` | type | `event.ts` | `seq`, `event`, `publisher`, `attempts` |
| `OutboxEntry` | type | `event.ts` | `event`, `publisher` |
| `OutboxStore` | type | `event.ts` | `append`, `due`, `markSent`, `failed`, `deadLetter` |
| `ReceiptStore` | type | `event.ts` | `has`, `record` |
| `Transaction` | type | `event.ts` |  |
| `ModulePorts` | type | `event.ts` | `manifest`, `outbox`, `receipts`, `transaction` |
| `Clock` | type | `event.ts` | `now` |
| `IdGenerator` | type | `event.ts` | `next` |
| `Publisher` | type | `event.ts` |  |
| `newEvent` | function | `event.ts` |  |
| `nullableIntegerField` | function | `event.ts` |  |
| `eventField` | function | `event.ts` |  |
| `DuplicateReceiptError` | class | `errors.ts` |  |
| `NestedTransactionError` | class | `errors.ts` |  |
| `AggregateRootIsStale` | class | `errors.ts` |  |
| `MalformedEvent` | class | `errors.ts` |  |
| `Bus` | type | `bus.ts` | `subscribe`, `seal`, `isSealed`, `publisherFor`, `handlersFor`, `moduleNames`, `ports` |
| `WiringError` | class | `bus.ts` |  |
| `PublisherError` | class | `bus.ts` |  |
| `createBus` | function | `bus.ts` |  |
| `Dispatcher` | type | `dispatcher.ts` | `dispatchOnce` |
| `createDispatcher` | function | `dispatcher.ts` |  |
| `FlowRecorder` | type | `flow-recorder.ts` | `record` |
| `noFlowRecorder` | const | `flow-recorder.ts` |  |
| `HttpRequest` | type | `http.ts` | `host`, `origin`, `lastEventId`, `method`, `path`, `body` |
| `HttpResponse` | type | `http.ts` | `contentType`, `status`, `body` |
| `HttpHandler` | type | `http.ts` |  |
| `HttpListener` | type | `http.ts` | `port`, `close` |
| `SqlValue` | type | `statement.ts` |  |
| `Row` | type | `statement.ts` |  |
| `Statement` | type | `statement.ts` | `run`, `get`, `all` |
| `TransactionControls` | type | `statement.ts` | `begin`, `commit`, `rollback`, `isActive` |
| `SqliteHandle` | type | `statement.ts` | `exec`, `prepare`, `isTransaction`, `close` |
| `isConstraintError` | function | `statement-stores.ts` |  |
| `createStatementOutbox` | function | `statement-stores.ts` |  |
| `createStatementReceiptStore` | function | `statement-stores.ts` |  |
| `createRefusingReceiptStore` | function | `statement-stores.ts` |  |
| `createControlledTransaction` | function | `statement-stores.ts` |  |
| `OwnerSql` | type | `owner-sql.ts` | `sql` |
| `SqlCapabilityError` | class | `owner-sql.ts` |  |
| `createOwnerSql` | function | `owner-sql.ts` |  |
| `Result` | type | `result.ts` |  |
| `ok` | function | `result.ts` |  |
| `err` | function | `result.ts` |  |
| `trimmedNonEmpty` | function | `result.ts` |  |
| `valueOrThrow` | function | `result.ts` |  |
| `ValidationError` | class | `result.ts` |  |
| `RowShapeError` | class | `rows.ts` |  |
| `readText` | function | `rows.ts` |  |
| `readInteger` | function | `rows.ts` |  |
| `readNullableInteger` | function | `rows.ts` |  |
| `LibraryBranchId` | type | `library-branch-id.ts` |  |
| `libraryBranchIdOf` | function | `library-branch-id.ts` |  |
| `ALL_TABLES` | const | `tables.ts` |  |
<!-- /generated:commons-exports -->

### Rules the tests pin down

- **Wiring is checked at start-up.** `seal()` throws `WiringError` listing every difference between the registered
  handlers and the manifests' `handles`, in both directions, and any `handlerId` used twice. <!-- verified-by: apps/node/test/commons/bus.test.ts > seal lists missing, extra and duplicate handlers -->
- `seal()` also refuses the same `(module, component, type)` registered twice
  (`duplicate registration: <Event> -> <component> (<module>)`), a handler for a module not in `modules`, and a
  module whose ports are incomplete (`missing port: <port> (<module>)`). <!-- verified-by: apps/node/test/commons/bus.test.ts > seal rejects the same registration twice --> <!-- verified-by: apps/node/test/commons/bus.test.ts > seal rejects a handler for an unknown module --> <!-- verified-by: apps/node/test/commons/bus.test.ts > seal reports every missing port -->
- `subscribe` after `seal()` throws. Nothing dispatches before `seal()` has passed: `handlersFor`, `moduleNames` and
  `ports` throw until then, and `createDispatcher` refuses an unsealed bus and marks nothing sent. <!-- verified-by: apps/node/test/commons/bus.test.ts > subscribe after seal throws --> <!-- verified-by: apps/node/test/commons/bus.test.ts > handlersFor, moduleNames and ports throw before seal --> <!-- verified-by: apps/node/test/commons/bus.test.ts > createDispatcher refuses an unsealed bus and marks nothing sent -->
- A `seal()` that throws leaves the bus unsealed, so a later `subscribe` and a second `seal()` can still succeed. The
  bus copies the module map it is given, so a module added to the caller's map afterwards is not part of the bus. <!-- verified-by: apps/node/test/commons/bus.test.ts > a seal() that throws leaves the bus unsealed --> <!-- verified-by: apps/node/test/commons/bus.test.ts > a module added to the caller map after createBus is not seen -->
- **Payload values.** A payload value is text, a whole number within plus or minus 2^53 - 1, or null. Making an event
  or publishing one with any other value is refused, and the event keeps its own copy of the payload it was made
  from, so a later change to the caller's map does not reach it ([envelope rules](architecture/events.md#envelope-rules)).
  C# and Java enforce this; Node does not yet (#387), and only its reading side is asserted here: a
  payload field that is a fraction is malformed when read. <!-- verified-by: apps/node/test/commons/event.test.ts > nullableIntegerField accepts null and safe integers, rejects anything else -->
- **Reading event fields.** `eventField` reads a payload field that must be text and runs the given parser on that
  text. A field that is missing, is not text, or is text the parser refuses is a `MalformedEvent` that names the
  field; it is never read as empty or skipped. <!-- verified-by: apps/node/test/commons/event.test.ts > eventField returns the parsed value of a good field --> <!-- verified-by: apps/node/test/commons/event.test.ts > eventField throws MalformedEvent naming a missing field --> <!-- verified-by: apps/node/test/commons/event.test.ts > eventField throws MalformedEvent naming a non-string field --> <!-- verified-by: apps/node/test/commons/event.test.ts > eventField throws MalformedEvent naming a field whose parse fails -->
- `nullableIntegerField` returns null for a null field and the number for a whole number. A field that is missing, is
  text, or is a fractional number is a `MalformedEvent` naming the field: a missing field is malformed, not null. <!-- verified-by: apps/node/test/commons/event.test.ts > nullableIntegerField accepts null and safe integers, rejects anything else -->
- `trimmedNonEmpty` trims the surrounding whitespace of a text and refuses a text that is empty after trimming, so the
  ids built with it (`bookId`, `libraryBranchId`) are stored trimmed and a whitespace-only id is refused.
  Whitespace is exactly the 25 characters of Unicode's `White_Space` set, listed on the
  [faces page](architecture/faces.md#commons), in every app (D122): a non-breaking space is trimmed, and U+FEFF and
  U+001C are not whitespace and stay. <!-- verified-by: apps/node/test/lending/book.test.ts > Q7: libraryBranchIdOf and bookIdOf trim and reject whitespace-only input --> <!-- verified-by: apps/node/test/commons/result.test.ts > trimmedNonEmpty removes exactly the characters of Unicode's White_Space set -->
- **Publisher identity.** `publisherFor(module, component)` returns `publish(event)`, which throws `PublisherError`
  unless the module's manifest lists `event.type` under that component's `publishes`. Otherwise it appends the event
  and its publisher to that module's outbox, inside the caller's transaction. Module and component names are looked
  up as own keys only, so `constructor` is an unknown name, not a crash. <!-- verified-by: apps/node/test/commons/bus.test.ts > publisherFor appends allowed events and refuses the rest --> <!-- verified-by: apps/node/test/commons/dispatcher.test.ts > a handler-published event waits a pass and rolls back with the receipt --> <!-- verified-by: apps/node/test/commons/bus.test.ts > publisherFor treats constructor as an ordinary unknown name -->
- **Dispatch.** `dispatchOnce()` visits the modules in name order and takes, in each module's append order, the rows
  due when the pass starts, so an event a handler publishes waits for the next pass. For each row it runs the
  subscribed handlers in `handlerId` order, and it returns how many handler runs it started. <!-- verified-by: apps/node/test/commons/dispatcher.test.ts > modules run in name order with FIFO within each module --> <!-- verified-by: apps/node/test/commons/dispatcher.test.ts > an event a handler publishes is not dispatched in the same pass --> <!-- verified-by: apps/node/test/commons/dispatcher.test.ts > dispatches events in append order and handlers in handlerId order -->
- **Receipts.** Inside the handler's transaction the dispatcher checks the receipt: with one, the handler is skipped;
  otherwise it runs and its receipt is recorded. A `DuplicateReceiptError` for this same `(eventId, handlerId)` means
  another dispatcher got there first: the effects roll back and it counts as delivered, not as a failure. One a
  handler raises for any other pair is an ordinary failure. <!-- verified-by: apps/node/test/commons/dispatcher.test.ts > a repeat after a crash between commit and markSent runs no handler twice --> <!-- verified-by: apps/node/test/commons/dispatcher.test.ts > a receipt whose has() missed once still delivers once and marks the row sent --> <!-- verified-by: apps/node/test/commons/dispatcher.test.ts > a handler raising a DuplicateReceiptError for another pair is a failure -->
- **Retries belong to the dispatcher.** It computes the attempt number from the row's `attempts` and the handler's
  next attempt time from the injected clock, read when the failure is recorded and not at the start of the pass,
  doubling the handler's delay after each of its failures (the numbers are in the paragraph under
  [Event delivery](#event-delivery)). At attempt `maxAttempts` it calls `deadLetter` instead of `failed`, and the
  event's later handlers are not run, in that pass or a later one. A retry reruns only the handlers with no receipt. <!-- verified-by: apps/node/test/commons/dispatcher.test.ts > a dead letter stops the event's later handlers --> <!-- verified-by: apps/node/test/commons/dispatcher.test.ts > a retry is due its delay after the failure, not after the start of the pass --> <!-- verified-by: apps/node/test/commons/dispatcher.test.ts > a handler that throws twice succeeds on the third due attempt --> <!-- verified-by: apps/node/test/commons/dispatcher.test.ts > with maxAttempts 2 the failing handler is dead-lettered and the other receipt stays --> <!-- verified-by: apps/node/test/commons/dispatcher.test.ts > only the failing handler is retried while the successful handler keeps its receipt -->
- **Ordering is per publishing aggregate.** A row that did not complete holds its aggregate (publishing module plus
  `aggregateId`) for the rest of the pass, so no event overtakes an earlier one from the same aggregate; other
  aggregates carry on. A dead letter keeps the aggregate held in later passes. <!-- verified-by: apps/node/test/commons/dispatcher.test.ts > a row waiting for a retry holds later rows of its aggregate only --> <!-- verified-by: apps/node/test/commons/dispatcher.test.ts > dead letters after five attempts, holding the aggregate but not the module -->
- **A failing store ends the pass.** An error from the outbox's own bookkeeping (`failed`, `markSent`) ends the pass,
  as a crash would, and reaches the caller of `dispatchOnce()` as it was thrown. The next pass starts again from the
  receipts. <!-- verified-by: apps/node/test/commons/dispatcher.test.ts > a repeat after a crash between commit and markSent runs no handler twice --> <!-- verified-by: apps/node/test/commons/dispatcher.test.ts > a crash in failed() between handlers reruns only the handler without a receipt -->

### The stores, held to one contract

The memory and SQLite stores run the same contract suite, `apps/node/test/support/port-contracts.ts`; each rule below
cites the SQLite lending store's run of it and a memory store's. <!-- verified-by: apps/node/test/support/port-contracts.ts > SQLite lending outbox: append order is due() order --> <!-- verified-by: apps/node/test/support/port-contracts.ts > MemoryOutbox: append order is due() order -->

- `due()` returns the unsent rows in append order. It skips a sent row, a dead-lettered row, every row of a held
  aggregate, and a row waiting for its next attempt together with the later rows of its aggregate. <!-- verified-by: apps/node/test/support/port-contracts.ts > SQLite lending outbox: append order is due() order --> <!-- verified-by: apps/node/test/support/port-contracts.ts > SQLite lending outbox: due() skips a sent row --> <!-- verified-by: apps/node/test/support/port-contracts.ts > SQLite lending outbox: due() skips a dead-lettered row --> <!-- verified-by: apps/node/test/support/port-contracts.ts > SQLite lending outbox: due() skips every row of a held aggregate --> <!-- verified-by: apps/node/test/support/port-contracts.ts > SQLite lending outbox: due() skips a backoff row and the later rows of its aggregate --> <!-- verified-by: apps/node/test/support/port-contracts.ts > MemoryOutbox: due() skips a backoff row and the later rows of its aggregate -->
- An unknown `eventId` throws in `markSent`, `failed` and `deadLetter`. <!-- verified-by: apps/node/test/support/port-contracts.ts > SQLite lending outbox: unknown eventIds throw in markSent, failed and deadLetter --> <!-- verified-by: apps/node/test/support/port-contracts.ts > MemoryOutbox: unknown eventIds throw in markSent, failed and deadLetter -->
- A row is due again at exactly the next attempt time that `failed()` was given, not after it. <!-- verified-by: apps/node/test/support/port-contracts.ts > SQLite lending outbox: a row is due again at exactly nextAttemptAt --> <!-- verified-by: apps/node/test/support/port-contracts.ts > MemoryOutbox: a row is due again at exactly nextAttemptAt -->
- A row's `attempts` has one entry for each handler that has failed, holding that handler's latest attempt number, and
  none for a handler that never failed. <!-- verified-by: apps/node/test/support/port-contracts.ts > SQLite lending outbox: failed() attempts appear in the due row's attempts --> <!-- verified-by: apps/node/test/support/port-contracts.ts > MemoryOutbox: failed() attempts appear in the due row's attempts --> <!-- verified-by: apps/node/test/commons/dispatcher.test.ts > only the failing handler is retried while the successful handler keeps its receipt -->
- `deadLetter` records the attempt number it is given for that handler, as `failed` does. <!-- verified-by: apps/node/test/commons/dispatcher.test.ts > with maxAttempts 2 the failing handler is dead-lettered and the other receipt stays --> <!-- verified-by: apps/node/test/commons/dispatcher.test.ts > dead letters after five attempts, holding the aggregate but not the module -->
- A second `record` of the same `(eventId, handlerId)` throws `DuplicateReceiptError` and keeps the receipt; the
  SQLite store maps its primary-key error to it. <!-- verified-by: apps/node/test/support/port-contracts.ts > SQLite lending receipts: a second record of the same pair throws DuplicateReceiptError --> <!-- verified-by: apps/node/test/support/port-contracts.ts > MemoryReceiptStore: a second record of the same pair throws DuplicateReceiptError -->
- A transaction gives back the value its work returns. A throw inside rolls back what the work wrote, and its
  error reaches the caller as it was thrown. <!-- verified-by: apps/node/test/support/port-contracts.ts > SQLite lending transaction: a value returned from work is returned --> <!-- verified-by: apps/node/test/support/port-contracts.ts > memory transaction: a value returned from work is returned --> <!-- verified-by: apps/node/test/support/port-contracts.ts > SQLite lending transaction: a throw inside rolls back an append and a record --> <!-- verified-by: apps/node/test/support/port-contracts.ts > memory transaction: a throw inside rolls back an append and a record -->
- A transaction is not reentrant: calling it while it runs throws `NestedTransactionError`, and the outer
  transaction still commits. <!-- verified-by: apps/node/test/support/port-contracts.ts > SQLite lending transaction: a nested call throws NestedTransactionError and the outer commits --> <!-- verified-by: apps/node/test/support/port-contracts.ts > memory transaction: a nested call throws NestedTransactionError and the outer commits -->

### Draining the outbox

An app's `drain` repeats dispatch passes until a pass runs no handler. It gives up with an error when the last of its
allowed passes (100 in both apps) still ran a handler, because a delivery loop that never settles is a bug to report.
When the passes have settled it reads every outbox's due rows at the largest time, and a row still due fails the
drain, naming its event type and id. A dead-lettered row is not reported, because it holds its aggregate and is
therefore not due. <!-- verified-by: apps/node/test/support/port-contracts.ts > SQLite lending outbox: due() skips a dead-lettered row --> <!-- verified-by: apps/node/test/main.test.ts > S-2: drain throws when deliveries never settle --> <!-- verified-by: apps/node/test/main.test.ts > S-2: drain throws naming an event that is still due --> <!-- verified-by: apps/node/test/main.test.ts > S-2: drain returns when nothing is due -->

### Who opens the transaction

The dispatcher runs each handler in its own module's transaction, and a module's command runs in one transaction, so
a failed outbox append rolls the stored change back. Because a transaction is not reentrant, a use case a handler or
a command calls cannot open one of its own: the duplicate-hold flow runs handlers that call lending's use cases and
completes. <!-- verified-by: apps/node/test/commons/dispatcher.test.ts > a crash in failed() before a handler commit rolls its effect back --> <!-- verified-by: apps/node/test/catalogue/catalogue.test.ts > Event delivery: a failed outbox append rolls the stored instance back --> <!-- verified-by: apps/node/test/support/port-contracts.ts > SQLite lending transaction: a nested call throws NestedTransactionError and the outer commits --> <!-- verified-by: apps/node/test/flows/duplicate-hold.test.ts > S18/S19/F2: after a stale-view duplicate, A holds the book, B holds nothing, and the sheet shows A active and B canceled -->

## SQLite adapters

- The SQLite outbox refuses a second row with the same `eventId`, naming the event, and a dead letter also holds the
  earlier rows of its aggregate. <!-- verified-by: apps/node/test/commons/sqlite-adapters.test.ts > SQLite outbox: a duplicate append names the event --> <!-- verified-by: apps/node/test/commons/sqlite-adapters.test.ts > SQLite outbox: a later dead letter holds an earlier row of its aggregate -->
- A SQLite transaction refuses to commit when its work ended the transaction, and refuses asynchronous work, rolling
  it back. <!-- verified-by: apps/node/test/commons/sqlite-adapters.test.ts > a transaction refuses to commit when its work ended the transaction --> <!-- verified-by: apps/node/test/commons/sqlite-adapters.test.ts > a transaction refuses asynchronous work and rolls it back -->
- `createRefusingReceiptStore(module)` is the receipt store for a module that handles no events: `has` and `record`
  throw. <!-- verified-by: apps/node/test/commons/sqlite-adapters.test.ts > createRefusingReceiptStore refuses has and record -->
- **Runtime SQL capability.** `createOwnerSql` gives an owner a `sql` tagged template that runs one statement on the
  owner's own tables, with values bound, not spliced into the text. It refuses another owner's table, `ATTACH`,
  `PRAGMA`, a quoted identifier and two statements. <!-- verified-by: apps/node/test/commons/owner-sql.test.ts > values are bound, not spliced into the statement text --> <!-- verified-by: apps/node/test/commons/owner-sql.test.ts > the capability refuses another owner's table --> <!-- verified-by: apps/node/test/commons/owner-sql.test.ts > the capability refuses ATTACH --> <!-- verified-by: apps/node/test/commons/owner-sql.test.ts > the capability refuses PRAGMA --> <!-- verified-by: apps/node/test/commons/owner-sql.test.ts > the capability refuses a quoted identifier --> <!-- verified-by: apps/node/test/commons/owner-sql.test.ts > the capability refuses two statements -->

[J06 rulings: SQLite and the pilot slice, 2026-11-27](runtime-j06.md)

## Concurrency: two different tests

1. **Running today: duplicate hold.** Two patrons place a hold while nothing is delivered. Once the dispatcher
   drains, the first patron keeps the hold and the second patron’s hold is canceled. The flow is recorded and
   compared with the [duplicate-hold diagram](architecture/flows/duplicate-hold.md). <!-- verified-by: apps/node/test/flows/duplicate-hold.test.ts > S18/S19/F2: after a stale-view duplicate, A holds the book, B holds nothing, and the sheet shows A active and B canceled -->
2. **Two SQLite dispatchers (J07-6).** One dispatcher holds the lending writer while handling the second patron’s
   hold. The other tries to drain the same file through a separate connection. SQLite returns error 5
   (`SQLITE_BUSY`) before it records a delivery, and the error reaches the caller. The first
   finishes its pass, leaving `BookDuplicateHoldFound` pending. The caller retries, which cancels the second patron’s
   hold and leaves the first patron’s hold active. [Node test](../apps/node/test/flows/duplicate-hold.test.ts) · [C# test](../apps/dotnet/tests/Library.Tests/Flows/DuplicateHoldTests.cs) <!-- verified-by: apps/node/test/flows/duplicate-hold.test.ts > S25: a competing SQLite dispatcher gets busy and completes duplicate-hold compensation on retry -->

The book repository also rejects a save that supplies an old version: it throws `AggregateRootIsStale` and keeps the
stored version. [Node stale-save test](../apps/node/test/lending/book.test.ts) · [C# stale-save test](../apps/dotnet/tests/Library.Tests/Scenarios/LendingBookTests.cs) <!-- verified-by: apps/node/test/lending/book.test.ts > S20/F10: saving from a stale version throws AggregateRootIsStale and keeps the stored version -->
