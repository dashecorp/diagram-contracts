---
title: "Contract: event flow (G3)"
kind: contract
status: current
owner: lead
describes: [apps/node/src/catalogue/module.ts, apps/node/src/lending/module.ts, apps/dotnet/src/Library.Catalogue/CatalogueModule.cs, apps/dotnet/src/Library.Lending/LendingModule.cs, tools/verify/config/library.json]
updated: reviewed 2026-12-21
---

# Event flow

`component --> Event` means the component publishes it; `Event --> component` means the component
handles it. G3 compares this with each module's manifest and, at start-up, with the
handlers actually registered; at publish time the bus refuses an event the manifest does not list
for the publisher it names. Both ports also check which source file requests each publisher.
The [publisher grants](../../tools/verify/config/library.json) pair each wiring file with its module and component.

```mermaid
flowchart LR
  %% contract: events
  catalogue --> BookInstanceAddedToCatalogue{{BookInstanceAddedToCatalogue}}
  BookInstanceAddedToCatalogue --> book

  patron --> PatronCreated{{PatronCreated}}

  patron --> BookPlacedOnHold{{BookPlacedOnHold}}
  BookPlacedOnHold --> book
  BookPlacedOnHold --> dailysheet

  patron --> BookHoldCanceled{{BookHoldCanceled}}
  BookHoldCanceled --> book
  BookHoldCanceled --> dailysheet

  patron --> BookCheckedOut{{BookCheckedOut}}
  BookCheckedOut --> book
  BookCheckedOut --> dailysheet

  patron --> BookReturned{{BookReturned}}
  BookReturned --> book
  BookReturned --> dailysheet

  patron --> BookHoldExpired{{BookHoldExpired}}
  BookHoldExpired --> book
  BookHoldExpired --> dailysheet

  patron --> OverdueCheckoutRegistered{{OverdueCheckoutRegistered}}
  OverdueCheckoutRegistered --> dailysheet

  book --> BookDuplicateHoldFound{{BookDuplicateHoldFound}}
  BookDuplicateHoldFound --> patron

  patron --> MaximumNumberOfHoldsReached{{MaximumNumberOfHoldsReached}}
  patron --> BookHoldFailed{{BookHoldFailed}}
  patron --> BookHoldCancelingFailed{{BookHoldCancelingFailed}}
  patron --> BookCheckingOutFailed{{BookCheckingOutFailed}}
```

- Events without a handler are published on purpose: they feed audit and metrics (rejections by
  reason). In the original, the three failure events are never published, because the patron
  repository throws before publishing (F1).
- `BookHoldCanceled` carries a `reason`: `patron` or `duplicate`. The duplicate case comes from
  the compensation command in the [duplicate-hold flow](flows/duplicate-hold.md).
- Every event carries `eventId`, `type`, `schemaVersion`, `occurredAt`, `aggregateId`,
  `causationId` and `correlationId` (ADR 0006).
- Changes from the original: catalogue's event is actually delivered (F6), the sheet handles
  cancellations (F4), `BookReturned` gets a producer (F8), overdue registration is recorded once
  (F5), and the `MaximumNumberOhHoldsReached` typo is fixed (F11).

## Envelope rules

These rules hold in every app: the same event has the same envelope in Node and in C#.

- `schemaVersion` is `1` for every event today.
- `eventId` is distinct for every event. `occurredAt` is the injected clock's time, in Unix milliseconds, when the
  event is created.
- Every event a command publishes carries the command's correlation id as `correlationId`, and has `causationId`
  null. The exception is the catalogue's event, which has no earlier message: its `correlationId` is its own
  `eventId` and its `causationId` is null. The order in which an app draws its ids is not part of the contract.
- An event a handler publishes carries the `correlationId` of the event it reacts to, and that event's `eventId`
  as its `causationId`.
- A payload value is text, a whole number within plus or minus 9007199254740991 (2^53 - 1), or null. Every payload
  field below has one of these types, and a field that is read must be present: a missing field is as malformed as
  a wrong one (see [reading event fields](../runtime.md#rules-the-tests-pin-down)).
- Any other payload value (a fraction, a number beyond that range, a boolean, a list or an object) is refused when an
  event is made or published, and an event keeps its own copy of its payload, so changing the map that was passed in
  afterwards does not change the event. This is what keeps the events stored by every app identical. The C# and Java
  apps enforce it; Node does not yet (#387).
- An event is a fact: its payload cannot be changed after the event is made, and an attempt to change it fails
  (D123). In the C# and Java apps every event holds its own read-only copy of its payload, however the event was
  built (made, read back from an outbox, or handed to a handler), so the change is refused when it is tried; Node
  marks the payload read-only for its compiler only (#387).
- A handler's id is its receipt key: a receipt is recorded per `(eventId, handlerId)` in the handler's own
  module (see [Event delivery](../runtime.md#event-delivery)).

## Events and their payloads

Every publisher below is a component of the module `lending`, except `catalogue` (module `catalogue`) and `book` as
the publisher of `BookDuplicateHoldFound`. The aggregate id is the `aggregateId` of the envelope; the dispatcher
holds later events of the same publishing aggregate behind an unfinished one.

| Event | Publisher | Aggregate id | Payload fields (type) |
|---|---|---|---|
| `BookInstanceAddedToCatalogue` | catalogue (module catalogue) | the new copy's id | `bookId` (text, the copy's id), `isbn` (text), `bookType` (`Circulating` or `Restricted`), `libraryBranchId` (text) |
| `PatronCreated` | patron | the patron's id | `patronId` (text), `patronType` (`Regular` or `Researcher`) |
| `BookPlacedOnHold` | patron | the patron's id | `patronId` (text), `bookId` (text), `libraryBranchId` (text), `till` (whole number of Unix milliseconds, or null for an open-ended hold) |
| `MaximumNumberOfHoldsReached` | patron | the patron's id | `patronId` (text), `numberOfHolds` (whole number) |
| `BookHoldFailed` | patron | the patron's id | `patronId` (text), `bookId` (text), `libraryBranchId` (text, or null when the copy was not available), `reason` (text) |
| `BookHoldCanceled` | patron | the patron's id | `patronId` (text), `bookId` (text), `libraryBranchId` (text), `reason` (`patron` or `duplicate`) |
| `BookDuplicateHoldFound` | book (module lending) | the copy's id | `bookId` (text), `firstPatronId` (text), `secondPatronId` (text), `libraryBranchId` (text) |

Rules for these rows:

- `BookPlacedOnHold` and `MaximumNumberOfHoldsReached` come from one placement and share its correlation id. A
  regular patron's fifth hold publishes both, in that order; no other placement publishes the second.
- `BookHoldFailed` is published for a rejection that names a copy: "book is not available" (with a null
  `libraryBranchId`) and the five policy reasons of the [place-on-hold flow](flows/place-on-hold.md) (with the
  copy's branch). It is not published for an invalid hold length or an unknown patron.
- `BookHoldCanceled` is published today only by the compensation for a duplicate hold, with `reason` `duplicate`
  (see the [duplicate-hold flow](flows/duplicate-hold.md)); the value `patron` is reserved for a cancellation by
  the patron, which no app publishes yet. Its `libraryBranchId` is the branch of the hold that was removed, as
  the patron's own record holds it.
- `BookDuplicateHoldFound` is published by the copy's book component when a hold arrives for a copy another patron
  already holds. Its `firstPatronId` is the holder and its `secondPatronId` the patron whose hold arrived; its
  `libraryBranchId` is the copy's branch as the book component stores it, not the branch of the hold that arrived.

No app publishes `BookCheckedOut`, `BookReturned`, `BookHoldExpired`, `OverdueCheckoutRegistered`,
`BookHoldCancelingFailed` or `BookCheckingOutFailed` yet; the manifest lists them for patron, so the bus would
accept them. Their handlers read these payload fields, and a publisher must supply them:

| Event | Fields the handlers read (type) |
|---|---|
| `BookCheckedOut` | `bookId` (text), `patronId` (text), `libraryBranchId` (text) |
| `BookReturned` | `bookId` (text), `patronId` (text) |
| `BookHoldExpired` | `bookId` (text), `patronId` (text) |
| `OverdueCheckoutRegistered` | `bookId` (text), `patronId` (text) |
| `BookHoldCancelingFailed`, `BookCheckingOutFailed` | no handler; payload not defined yet |

## Handlers and their ids

A handler's id is `<component>.on-<event>`, and the ids below are the whole set: the registered handlers must equal
the arrows in the diagram, and the bus refuses to start otherwise. All handlers belong to the module `lending`.

| Handler id | Component | Handles |
|---|---|---|
| `book.on-instance-added` | book | `BookInstanceAddedToCatalogue` |
| `book.on-placed-on-hold` | book | `BookPlacedOnHold` |
| `book.on-hold-canceled` | book | `BookHoldCanceled` |
| `book.on-checked-out` | book | `BookCheckedOut` |
| `book.on-returned` | book | `BookReturned` |
| `book.on-hold-expired` | book | `BookHoldExpired` |
| `dailysheet.on-placed-on-hold` | dailysheet | `BookPlacedOnHold` |
| `dailysheet.on-hold-canceled` | dailysheet | `BookHoldCanceled` |
| `dailysheet.on-hold-expired` | dailysheet | `BookHoldExpired` |
| `dailysheet.on-checked-out` | dailysheet | `BookCheckedOut` |
| `dailysheet.on-returned` | dailysheet | `BookReturned` |
| `dailysheet.on-overdue-registered` | dailysheet | `OverdueCheckoutRegistered` |
| `patron.on-duplicate-hold-found` | patron | `BookDuplicateHoldFound` |

Handler rules, the same in both apps:

- An event about an aggregate the handler does not hold is ignored without an error: the book component ignores a
  change for an unknown copy, a sheet status change (cancel, expire, return, overdue, or a hold becoming checked out) touches only a row that is
  there and creates none, and the patron component
  ignores `BookDuplicateHoldFound` when the second patron is unknown or no longer holds the copy. That last case
  publishes nothing.
- A handler that cannot read a field of its event, because the field is missing, is not text where text is expected,
  or fails its own check (a blank id, an unknown copy type), fails with a malformed-event error naming the field.
  It never ignores the event.
- A copy added in the catalogue is available in lending only after its event is delivered.
- A handler reads exactly the fields of its row below, and a field it does not read may be missing:

| Handler | Fields it reads |
|---|---|
| `book.on-instance-added` | `bookId`, `bookType`, `libraryBranchId` |
| `book.on-placed-on-hold`, `dailysheet.on-placed-on-hold` | `bookId`, `patronId`, `libraryBranchId`, `till` |
| `book.on-hold-canceled`, `book.on-hold-expired`, `book.on-checked-out`, `book.on-returned` | `bookId`, `patronId` |
| `dailysheet.on-hold-canceled`, `dailysheet.on-hold-expired`, `dailysheet.on-returned`, `dailysheet.on-overdue-registered` | `bookId`, `patronId` |
| `dailysheet.on-checked-out` | `bookId`, `patronId`, `libraryBranchId` |
| `patron.on-duplicate-hold-found` | `bookId`, `firstPatronId`, `secondPatronId`, `libraryBranchId` |
