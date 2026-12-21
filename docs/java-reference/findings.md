---
title: Findings in the Java original, 2026-11-26
kind: working-paper
status: historical
owner: lead
source: ddd-by-examples/library @ 5225ff7 (read only; nothing was built or run)
---

# Findings in the Java original, 2026-11-26

A dated record: what reading the Java original at `5225ff7` found on 2026-11-26 (F14 was added in the J06 review,
round 3). The original does not change, so this page is not updated. The port's tests are listed by scenario in the
[Java reference](README.md#covered-by).

Paths are relative to `src/main/java/io/pillopl/library/` (main), `src/test/groovy/io/pillopl/library/` (unit specs)
and `src/integration-test/groovy/io/pillopl/library/` (integration tests, marked IT); the scenario table of the
[Java reference](README.md) uses the same roots. Java packages map to port folders one to one
(`lending/patron/model` → the patron's `domain` folder); Vavr's `Either`/`Try` become `Result` unions;
H2 becomes the platform's SQLite binding; Spock becomes the platform's test runner; ArchUnit becomes gates G1 and G2.

## Findings

From reading the code; the Java was not run. "Confirmed" means the code shows it directly; "likely"
means the outcome depends on runtime behaviour. Each finding gets a port test for the intended
behaviour, and all are fixed (decision D5).

| # | Finding | Where | Status |
|---|---|---|---|
| F1 | A policy rejection probably fails instead of returning a rejection: the patron repository has no case for `BookHoldFailed`, `BookCheckingOutFailed` or `BookHoldCancelingFailed`, so Vavr's `Match` throws before anything is published | `lending/patron/infrastructure/PatronDatabaseEntity.java:38-49`, `PatronsDatabaseRepository.java:42-45` | Confirmed by reading |
| F2 | After a duplicate hold, cancelling the second patron's hold makes the book **available** although the first patron still holds it: `findBookOnHold` ignores the patron id, and `BookOnHold`'s handlers never check the patron | `lending/book/infrastructure/BookDatabaseRepository.java:140-146`, `lending/book/model/BookOnHold.java:50-69` | Confirmed by reading |
| F3 | Open-ended holds fail: the hold's end is `null`, but the hold table's `till` is `NOT NULL` (hit first), `BookOnHold.holdTill` is non-null and the profile read model calls `.toInstant()` on it | `create_patron_db.sql:3`, `BookOnHold.java:34-35`, `PatronProfileReadModel.java:51-53` | Confirmed; exact failure point runtime-dependent |
| F4 | The daily sheet's `BookHoldCanceled` handler has no `@EventListener`, so it never runs; the `BookReturned` fallback insert names a column that does not exist and writes status `CHECKEDOUT` | `lending/dailysheet/infrastructure/SheetsReadModel.java:113, 174-183` | Confirmed |
| F5 | Nothing triggers expiring holds or registering overdue checkouts, and a second run would register the same overdue checkout again | `lending/patron/application/hold/ExpiringHolds.java`, `.../checkout/RegisteringOverdueCheckout.java` | Confirmed |
| F6 | Catalogue's event probably never reaches Lending (sibling Spring contexts), and new lending copies get a random branch | `LibraryApplication.java:16-20`, `lending/book/application/CreateAvailableBookOnInstanceAddedEventHandler.java:24-27` | Likely |
| F7 | A rejected hold or cancel returns **500** in practice (because of F1); if F1 were fixed it would return 200/204. The checkouts collection's self link points to holds | `lending/patronprofile/web/PatronProfileController.java:89, 112, 120` | Confirmed by reading |
| F8 | No command produces `BookReturned`, and checkout has no HTTP route | — | Confirmed |
| F9 | Three of the six hexagonal ArchUnit rules target a `ui` package that does not exist (the web package is `web`), so they check nothing | `lending/architecture/LendingHexagonalArchitectureTest.java:34-67` (test tree) | Confirmed |
| F10 | Only Book is versioned, and `AggregateRootIsStale` is never handled or retried | `lending/book/infrastructure/BookDatabaseRepository.java:51-91` | Confirmed |
| F11 | `MaximumNumberOhHoldsReached` typo; it is also emitted for researchers; the README says "more than two" overdue checkouts (the code rejects at two) and "title and price" (no price exists) | `lending/patron/model/PatronEvent.java:92`, original `README.md:41, 53` | Confirmed |
| F12 | Commands carry `timestamp` and `libraryId` that the services ignore; durations use `Instant.now()` | `lending/patron/application/hold/PlaceOnHoldCommand.java:29-34` | Confirmed |
| F13 | A whitespace-only title or author is accepted: `isEmpty()` runs before `trim()` | `catalogue/Book.java:33, 47` | Confirmed |
| F14 | An ISBN ending in `\|` is accepted: inside the character class of `^\d{9}[\d\|X]$` the `\|` is a literal pipe, not an alternative | The ISBN pattern quoted in S1 | Confirmed by reading the pattern; the port rejects it (found in the J06 review, round 3; approved by the owner with the J06 merge, #28) |

A straight port would copy these into a new codebase with green tests. In the port, the enforced
event contract would catch F4 at start-up (G3), and the final-state assertions of the flow tests
would catch F2 and F6 (G5).
