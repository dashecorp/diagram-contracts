---
title: "J06 rulings: SQLite and the pilot slice, 2026-11-27"
kind: working-paper
status: historical
owner: lead
---

# J06 rulings: SQLite and the pilot slice, 2026-11-27

A dated record: the owner's rulings for job J06 and its plan, moved here from [Event delivery and persistence](runtime.md)
in issue #278, when that page became a current reference, with the known limits recorded at J05. It is not updated. What the SQLite adapters do today is on
that page, each statement with the test that asserts it.

J06 puts the commons ports on SQLite and builds the pilot slice. Rulings (owner, 2026-11-27):

- **One copy of the delivery logic.** Each module's `database.ts` opens its database, creates its
  tables and prepares its statements as string literals naming its own tables (G4 reads them as
  owned by the module). It hands the prepared statements, as a small `Statement` port
  (`run`, `get`, `all`), to commons adapters that implement `OutboxStore`, `ReceiptStore` and
  `Transaction`. Commons holds no SQL text and imports no built-in. The SQLite adapters pass
  `test/support/port-contracts.ts` unchanged.
- **Outbox rows carry their delivery state.** `<module>_outbox` has the event, its publisher, a
  sent flag, the attempts per handler, the next attempt time and the dead letters per handler
  (JSON text columns). `due(now)` reads the unsent rows in `seq` order and applies the ordering
  rules (held aggregates, rows not yet due and the later rows of their aggregate) in commons
  code, so the rules are written once for every adapter. `lending_dead_letters` stays for the
  operator's replay and skip commands (P3).
- **Receipts.** `lending_receipts` serves every lending handler, keyed by `(eventId, handlerId)`
  as its primary key; the adapter maps the key violation to `DuplicateReceiptError`. `catalogue`
  handles no events, so its `ReceiptStore` is commons' refusing store: any call throws
  (`seal()` already guarantees no catalogue handler exists).
- **Transactions.** `BEGIN IMMEDIATE`, `COMMIT`, `ROLLBACK` come from the factory; the commons
  adapter refuses nesting with `NestedTransactionError`. Use cases never open a transaction: the
  dispatcher opens one per handler, and a module's facade opens one per command.
- **Runtime SQL capability.** Each owner (component, or the module for its own tables) gets
  `{ sql }`, a tagged template built by a commons function from the owner's table list. It checks
  every statement at run time with the same rules as G4 (owner's tables only, no `ATTACH`,
  `PRAGMA` or quoted identifiers, one statement, values only in `${}`), then runs it through the
  factory's statement port.
- **Manifests are complete.** G3 compares each module's `module.ts` with that module's whole part
  of the `events` contract, and `seal()` requires a handler for every `handles` entry. So J06
  lists every event, and `book` and `dailysheet` get real handlers for every event they handle
  (small state changes). The publishers of events outside the slice (checkout, return, expiry,
  overdue) come in P4 and P5; until then nothing publishes them.
- **Not in J06:** the `patronprofile` HTTP endpoint and the G5 recorder (J07; J06's flow tests
  drive `patron`'s application API and assert final state only), the two-dispatcher test (J07), and replay or skip of dead letters (P3).

| Job | Builds | Done when |
|---|---|---|
| J06-A | Commons SQLite adapters over the `Statement` port, the refusing receipt store, the runtime SQL capability | The port contract suite passes on SQLite unchanged; the capability refuses `ATTACH` and another owner's table |
| J06-B | `catalogue`: database factory, `AddBookInstance`, `module.ts` | Adding a copy persists it and appends one outbox row in one transaction |
| J06-C | `lending`: database factory, `patron` (`PlaceOnHold`, policies, `CancelDuplicateHold`), `book` (state, `BookDuplicateHoldFound`), `module.ts` | Policy and duplicate tests pass through the ports |
| J06-D | `dailysheet`, `main.ts` wiring, flow tests for the three pilot flows (final state) | Each flow's final state holds; the stale-view duplicate ends with A holding the book |

## Known limits recorded at J05

- The gates check source references that spell out the factory name. A computed Node member name or a publisher passed on after creation needs wiring review.
- A row's next attempt is the latest one scheduled for any of its handlers that is not
  dead-lettered, so backoff is per row; a handler that starts failing late may wait for another
  handler's longer delay.
- After a dead letter the handlers after it in `handlerId` order do not run for that row, and the
  aggregate stays held: replay and skip are operator commands (P3).
- An error from the stores' own bookkeeping (`failed`, `deadLetter`, `markSent`) ends the pass, as
  a crash would; the next pass repeats from the receipts. If `deadLetter` throws, that handler
  runs once more.
- Two components that publish the same `aggregateId` string in one module share a hold, which
  holds more than needed, never less.
