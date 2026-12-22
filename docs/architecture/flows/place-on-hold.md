---
title: "Flow: Placing a book on hold"
kind: contract
status: current
owner: lead
describes: [apps/node/src/lending/patronprofile/web/holds.ts, apps/node/src/lending/patron/application/place-on-hold.ts, apps/node/src/lending/book/application/handlers.ts, apps/node/src/lending/dailysheet/application/handlers.ts, apps/dotnet/src/Library.Lending/PatronProfile/Web/PlaceHold.cs, apps/dotnet/src/Library.Lending/Patron/Application/PlaceOnHold.cs, apps/dotnet/src/Library.Lending/Book/Application/Handlers.cs, apps/dotnet/src/Library.Lending/DailySheet/Application/Handlers.cs, apps/node/test/flows/place-on-hold.test.ts, apps/dotnet/tests/Library.Tests/Flows/PlaceOnHoldTests.cs]
updated: reviewed 2026-11-26
pilot: yes
---

# Placing a book on hold

```mermaid
sequenceDiagram
  %% contract: flow
  %% test: place-on-hold
  actor Member
  participant patronprofile
  participant patron
  participant book
  participant dailysheet
  Member->>patronprofile: POST /profiles/{patronId}/holds
  patronprofile->>patron: PlaceOnHold
  patron->>book: FindAvailableBook
  patron-->>book: BookPlacedOnHold
  patron-->>dailysheet: BookPlacedOnHold
```

**Final state:** the patron has the hold; the book is on hold by that patron until the hold's end;
the sheet shows the hold active. A rejected hold returns `422` with the policy's reason. (In the
original a rejection returns `500` because of F1; without F1 it would return `200`, F7.)

## Checks and reasons

`PlaceOnHold` takes a hold length in days, or none for an open-ended hold, and runs these checks in this order. The
first one that fails ends the command, and every later check is skipped.

| # | Check | Rejection | `BookHoldFailed` published |
|---|---|---|---|
| 1 | The length is none, or a whole number from 1 to 365 | invalid input, naming the field `holdDays`: "holdDays must be a whole number from 1 to 365" | no |
| 2 | The patron exists | "patron not found" | no |
| 3 | The copy is available | "book is not available" | yes, with no branch |
| 4 | The patron does not already hold this copy | "patron already holds this book" | yes, with the copy's branch |
| 5 | The restricted-copy policy | "Regular patrons cannot hold restricted books" | yes, with the copy's branch |
| 6 | The overdue policy | "cannot place on hold when there are overdue checkouts" | yes, with the copy's branch |
| 7 | The maximum-holds policy | "patron cannot hold more books" | yes, with the copy's branch |
| 8 | The open-ended-hold policy | "regular patron cannot place open ended holds" | yes, with the copy's branch |

Checks 5 to 8 are the four policies of the [event storming](../../domain/event-storming.md#process-placing-a-book-on-hold);
the already-held check runs before them. The reasons are the texts a caller and the published `BookHoldFailed`
events carry. A hold's end, when a length is given, is the injected clock's time plus the length in days of
86400000 milliseconds.

A rejected hold changes no patron, copy or sheet. The only thing it can publish is the `BookHoldFailed` of checks 3
to 8, which carries the command's correlation id and a null causation id.

## The HTTP route

The route is `POST /profiles/{patronId}/holds`. Its body is a JSON object with `bookId` and `libraryBranchId` (both
text) and optionally `numberOfDays`. The answers are the same in both apps; the table gives the status and the
`reason` the body carries.

| Status | When | Body |
|---|---|---|
| 200 | The hold was placed | empty |
| 400 | The body is not valid JSON, or not a JSON object | `{"reason":"body must be a JSON object"}` |
| 400 | The body has a field other than `bookId`, `libraryBranchId` and `numberOfDays` | `{"reason":"unknown field: <name>"}` |
| 400 | `bookId` or `libraryBranchId` is missing or not text | `{"reason":"bookId must be a string"}` or `{"reason":"libraryBranchId must be a string"}` |
| 400 | `numberOfDays` is present and is neither a number nor null | `{"reason":"numberOfDays must be a number or null"}` |
| 400 | An id is blank after trimming | `{"reason":"patronId must not be empty"}`, `bookId` or `libraryBranchId` likewise |
| 400 | `numberOfDays` is not a whole number from 1 to 365 | `{"reason":"holdDays must be a whole number from 1 to 365"}` |
| 404 | The patron does not exist | `{"reason":"patron not found"}` |
| 422 | The copy or a policy rejects the hold (checks 3 to 8) | `{"reason":"<the reason of the check>"}` |

- A non-empty body is JSON and is sent with content type `application/json`; the 200 body is empty and has no
  content type.
- Leaving out `numberOfDays`, or sending null, is an open-ended hold. A number such as `2.0` counts as the whole
  number 2: the value is the JSON number's own, so `1e2` is 100.
- The body is JSON text as its grammar defines it: whitespace may stand between tokens, a string may hold escapes,
  and text that the grammar refuses (a trailing comma, a number written `03`, text after the object) is not valid
  JSON. In a body the reason is a JSON string, so a quotation mark in an unknown field's name is escaped.
- When a field appears more than once in the body, the last one counts; every field is still checked for an unknown
  name.
- Deep nesting never changes the status: a body with nested values holds an unknown field, or is refused as not
  valid JSON where an app's reader bounds the depth (64 levels in C#), and both answers are 400. No depth makes
  the route fail.
- The fields are checked in this order: the patron id, then the body as JSON, any unknown field, `bookId` text,
  `libraryBranchId` text, `numberOfDays` type, the blank checks of `bookId` and `libraryBranchId`, then the hold's
  checks above. `libraryBranchId` is validated and not used: lending takes the hold's branch from its own copy of
  the book.
- A path that is not this route answers 404, and another method on the route answers 405 (S23 in the
  [Java reference](../../java-reference/README.md)). The text of those two reasons is not part of the contract.
- A listener reads at most 65,536 bytes of a request body. A larger body is answered 413 with
  `{"reason":"request body too large"}` and does not reach the route.
- The [flow recording](../../verification/flow-recordings.md) of this page checks the message sequence; the answers in
  the table are checked through the route itself, without a socket.
