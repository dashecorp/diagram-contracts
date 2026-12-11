---
title: Java reference — scenarios and coverage
kind: reference
status: current
owner: lead
describes: [tools/verify/config/scenario-table.json, apps/node/test/catalogue, apps/node/test/flows, apps/node/test/lending, apps/dotnet/tests/Library.Tests/Scenarios, apps/dotnet/tests/Library.Tests/Flows, tools/verify/scenario-coverage.ts]
enforced_by: [DOCS-verified, DOCS-blocks, DOCS-guide]
updated: 2026-12-11 (slice 4b, issue #273; scenarios fact-checked against the source on 2026-11-26)
source: ddd-by-examples/library @ 5225ff7 (read only; nothing was built or run)
---

# Java reference

[Covered by](#covered-by) lists the Node and C# tests that cite each scenario below. CI fails when a test cites a
scenario the table does not list, when the table's ids are not S1, S2, ... in order, when a cell is empty or a
placeholder (TBD, TODO, -, ?, n/a), when the rows differ from the approved pin, and when the coverage table differs
from the test titles. <!-- verified-by: tools/verify/scenario-coverage.test.ts > slice 4b: the scenario-table check refuses rows out of order, a wrong number of cells, an empty or placeholder cell and a test citing a scenario the table lacks --> <!-- verified-by: tools/verify/scenario-coverage.test.ts > slice 4b: a deleted last row, a deleted and renumbered row and emptied or TBD cells each fail the scenario-table check against the pin --> <!-- verified-by: tools/verify/scenario-coverage.test.ts > slice 4b: a stale scenario-coverage block fails all.ts, and a test citing an unlisted scenario fails its generator -->

## Scenarios the port must reproduce

The owner approves this table before a module is ported. The approved rows are pinned by their count, last id and
SHA-256 in `tools/verify/config/scenario-table.json`, so a change to any row fails CI until the pin changes with it in
the same pull request, where review sees it. CI does not check who approved the pin, and it does not hold a row's text
to the Java or to the port's behaviour: the pin holds the rows to what was approved, and the coverage table shows which
tests cite each one. <!-- verified-by: tools/verify/scenario-coverage.test.ts > slice 4b: a deleted last row, a deleted and renumbered row and emptied or TBD cells each fail the scenario-table check against the pin -->

<!-- doc:check=scenario-table -->

| # | Java source (roots in [findings](findings.md)) | Scenario | Expected in the port |
|---|---|---|---|
| S1 | `catalogue/BookTitleAuthorISBNTest` | Title and author non-empty; ISBN matches `^\d{9}[\d\|X]$` | Invalid input rejected, **including whitespace-only** title or author (F13) and an ISBN ending in `\|` (F14) |
| S2 | `catalogue/AddBookToCatalogueTest` | Instance for an unknown ISBN | Rejection |
| S3 | `lending/book/application/CreatingAvailableBookForLendingTest` | `BookInstanceAddedToCatalogue` arrives | Available copy in Lending, at the given branch |
| S4 | `lending/patron/model/RegularPatronRequestingRestrictedBooksTest` | Regular patron, restricted book | `BookHoldFailed`: "Regular patrons cannot hold restricted books" |
| S5 | `lending/patron/model/ResearcherPatronRequestingCirculatingBookTest` | Researcher holds a book | `BookPlacedOnHold` |
| S6 | `lending/patron/model/RegularPatronRequestingCirculatingBooksTest` | Regular patron with 5 holds asks for a 6th | `BookHoldFailed`: "patron cannot hold more books" |
| S7 | same | 2 overdue checkouts at the book's branch | `BookHoldFailed`: "cannot place on hold when there are overdue checkouts" |
| S8 | same | Overdue checkouts at another branch | Hold allowed |
| S9 | `lending/patron/model/PatronRequestingOpenEndedHoldTest` | Regular patron, open-ended hold | `BookHoldFailed`: "regular patron cannot place open ended holds" |
| S10 | same | Researcher, open-ended hold | `BookPlacedOnHold` with no end date |
| S11 | `lending/patron/model/PatronRequestingCloseEndedHoldTest` | Close-ended hold of N days | Ends N days after it starts; N is a whole number from 1 to 365 (D49: the original has no bound, and a hold of millions of days broke the patron's record) |
| S12 | `lending/patron/model/PatronRequestingLastPossibleHoldTest` | The hold that makes exactly 5 | `BookPlacedOnHold` plus `MaximumNumberOfHoldsReached(5)` |
| S13 | `lending/patron/model/PatronCancelingHoldTest` | Cancel own hold / a hold not held | `BookHoldCanceled` / `BookHoldCancelingFailed` |
| S14 | `lending/patron/model/PatronCheckingOutBookTest` | Check out a book held by the patron / by someone else | `BookCheckedOut` / `BookCheckingOutFailed` |
| S15 | same | Checkout of 1 to 60 days allowed; 0 or less rejected | As original, **plus** more than 60 rejected (untested in the original) |
| S16 | `lending/book/model/BookPlacingOnHoldTest` | Available book receives `BookPlacedOnHold` | On hold by that patron until the hold's end |
| S17 | `lending/book/model/Book{HoldCanceled,HoldExpired,CheckingOut,Returning}Test` | State transitions | As original, **plus** the patron check (F2) |
| S18 | `lending/book/application/DuplicateHoldFoundTest` | Book held by A receives B's `BookPlacedOnHold` | `BookDuplicateHoldFound(first A, second B)`; same patron twice → nothing. **Port addition** (review S-3, lead's ruling; approved by the owner with the J06 merge, #28, 2026-11-27): a patron placing a second hold on a copy they already hold is rejected ("patron already holds this book") and the rejection is published as `BookHoldFailed`, as every rejection is (F1) |
| S19 | `lending/patron/application/hold/HandleDuplicateHoldTest` | `BookDuplicateHoldFound` | Compensation for the second patron at the clock's time (`CancelDuplicateHold` in the port) |
| S20 | IT `lending/book/infrastructure/OptimisticLockingBookAggregateIT` | Save from a stale version | `AggregateRootIsStale`; stored version unchanged |
| S21 | `lending/dailysheet/model/{HoldsToExpire,CheckoutsToOverdue}SheetTest` | Sheets turn rows into events | One event per row |
| S22 | IT `lending/dailysheet/infrastructure/*IT` | Sheet tables follow events | Holds: active → canceled / expired / checked out; checkouts: checked out → returned |
| S23 | IT `lending/patronprofile/web/PatronProfileControllerIT` (JUnit) | The seven HTTP routes | Same routes and payloads; status codes per F7. Built so far (J07-3): `POST /profiles/{patronId}/holds` with the original's body fields (an unknown field is refused, any content type is read as JSON, and the patron id segment is used as sent, not URL-decoded), 200 on success, 422 with the policy's reason, 404 for an unknown patron or route, 405 for another method, 400 for malformed input; `libraryBranchId` is validated and not used, because lending takes the branch from its own copy of the book (ADR 0003) |
| S24 | IT `lending/eventspropagation/*IT` | Aggregates and read models agree after delivery | Patron, book and sheet agree |
| S25 | new | Two SQLite dispatchers compete for the lending writer | The contender receives `SQLITE_BUSY`, retries, and completes duplicate-hold compensation |
| S26 | new | Outbox crash points | Re-delivered; no double effect |

## Covered by

A test covers a scenario when its title starts with the scenario's id, alone or among other ids before the first
colon (`S18/S19/F2: ...`); a range such as `S4-S12` covers each id in it. Node titles are read from
`apps/node/test`, C# DisplayNames from `apps/dotnet/tests/Library.Tests`. A scenario that no title cites shows
`none`. <!-- verified-by: tools/verify/scenario-coverage.test.ts > slice 4b: a title cites the scenario ids before its colon, a range covers each id in it, and a scenario no title cites shows none -->

The table between the markers is generated, and all.ts fails when it differs from the test titles. <!-- verified-by: tools/verify/scenario-coverage.test.ts > slice 4b: a stale scenario-coverage block fails all.ts, and a test citing an unlisted scenario fails its generator -->

In CI, every Node test the table lists must have passed in the Tests step's own JUnit report: a listed test that
failed, was skipped or did not run fails the evidence step. <!-- verified-by: tools/verify/scenario-coverage.test.ts > slice 4b: a Node test the scenario-coverage block lists that failed, was skipped or did not run fails the evidence step -->

The C# tests are listed by their DisplayName but are not checked one by one: the dotnet job writes no JUnit report,
and the evidence step reads only the Node one. The dotnet job's Test step fails unless its summary says the run
passed with every test succeeded, none failed and none skipped, at the exact count in
`tools/verify/expected-tests.json`. <!-- verified-by: tools/verify/scenario-coverage.test.ts > slice 4b: the dotnet job passes only when every C# test passed and none was skipped; the evidence step reads only the Node report -->

<!-- generated:scenario-coverage -->
| Scenario | Test title | Node test | C# test |
|---|---|---|---|
| **S1** | S1: adding a book persists it | `apps/node/test/catalogue/catalogue.test.ts` | `apps/dotnet/tests/Library.Tests/Scenarios/CatalogueTests.cs` |
| **S1** | S1: an invalid ISBN is rejected | `apps/node/test/catalogue/catalogue.test.ts` | `apps/dotnet/tests/Library.Tests/Scenarios/CatalogueTests.cs` |
| **S1** | S1: a blank title or author is rejected | `apps/node/test/catalogue/catalogue.test.ts` | `apps/dotnet/tests/Library.Tests/Scenarios/CatalogueTests.cs` |
| **S2** | S2: adding an instance stores it with its type and branch | `apps/node/test/catalogue/catalogue.test.ts` | `apps/dotnet/tests/Library.Tests/Scenarios/CatalogueTests.cs` |
| **S2** | S2: an unknown copy type is rejected without adding an instance | `apps/node/test/catalogue/catalogue.test.ts` | `apps/dotnet/tests/Library.Tests/Scenarios/CatalogueTests.cs` |
| **S2** | S2: an instance for an unknown ISBN is rejected | `apps/node/test/catalogue/catalogue.test.ts` | `apps/dotnet/tests/Library.Tests/Scenarios/CatalogueTests.cs` |
| **S3** | S3/F6: a copy added to the catalogue becomes available in lending at the branch it was added to | `apps/node/test/flows/add-book-instance.test.ts` | `apps/dotnet/tests/Library.Tests/Flows/AddBookInstanceTests.cs` |
| **S3** | S3: BookInstanceAddedToCatalogue stores an available copy at the event branch | `apps/node/test/lending/book.test.ts` | `apps/dotnet/tests/Library.Tests/Scenarios/LendingBookTests.cs` |
| **S4** | S4/F1: a rejected hold changes no state anywhere | `apps/node/test/flows/place-on-hold.test.ts` | `apps/dotnet/tests/Library.Tests/Flows/PlaceOnHoldTests.cs` |
| **S4** | S4/F1: a regular patron cannot hold a restricted book | `apps/node/test/lending/patron.test.ts` | `apps/dotnet/tests/Library.Tests/Scenarios/LendingPatronTests.cs` |
| **S4** | S4-S12: policies run in order and the first rejection wins | `apps/node/test/lending/patron.test.ts` | `apps/dotnet/tests/Library.Tests/Scenarios/LendingPatronTests.cs` |
| **S5** | S5/S16: a hold leaves the patron holding it, the book on hold by that patron, and the sheet showing it active | `apps/node/test/flows/place-on-hold.test.ts` | `apps/dotnet/tests/Library.Tests/Flows/PlaceOnHoldTests.cs` |
| **S5** | S5: a researcher can hold a circulating book | `apps/node/test/lending/patron.test.ts` | `apps/dotnet/tests/Library.Tests/Scenarios/LendingPatronTests.cs` |
| **S5** | S4-S12: policies run in order and the first rejection wins | `apps/node/test/lending/patron.test.ts` | `apps/dotnet/tests/Library.Tests/Scenarios/LendingPatronTests.cs` |
| **S6** | S6: a regular patron with five holds cannot hold another book | `apps/node/test/lending/patron.test.ts` | `apps/dotnet/tests/Library.Tests/Scenarios/LendingPatronTests.cs` |
| **S6** | S4-S12: policies run in order and the first rejection wins | `apps/node/test/lending/patron.test.ts` | `apps/dotnet/tests/Library.Tests/Scenarios/LendingPatronTests.cs` |
| **S6** | S6/R1: a researcher with five holds can hold another book | none | `apps/dotnet/tests/Library.Tests/Scenarios/LendingGapTests.cs` |
| **S7** | S7: two overdue checkouts at the book branch block a hold | `apps/node/test/lending/patron.test.ts` | `apps/dotnet/tests/Library.Tests/Scenarios/LendingPatronTests.cs` |
| **S7** | S4-S12: policies run in order and the first rejection wins | `apps/node/test/lending/patron.test.ts` | `apps/dotnet/tests/Library.Tests/Scenarios/LendingPatronTests.cs` |
| **S8** | S8: overdue checkouts at another branch do not block a hold | `apps/node/test/lending/patron.test.ts` | `apps/dotnet/tests/Library.Tests/Scenarios/LendingPatronTests.cs` |
| **S8** | S4-S12: policies run in order and the first rejection wins | `apps/node/test/lending/patron.test.ts` | `apps/dotnet/tests/Library.Tests/Scenarios/LendingPatronTests.cs` |
| **S9** | S9: a regular patron cannot place an open ended hold | `apps/node/test/lending/patron.test.ts` | `apps/dotnet/tests/Library.Tests/Scenarios/LendingPatronTests.cs` |
| **S9** | S4-S12: policies run in order and the first rejection wins | `apps/node/test/lending/patron.test.ts` | `apps/dotnet/tests/Library.Tests/Scenarios/LendingPatronTests.cs` |
| **S10** | S10: a researcher can place an open ended hold | `apps/node/test/lending/patron.test.ts` | `apps/dotnet/tests/Library.Tests/Scenarios/LendingPatronTests.cs` |
| **S10** | S4-S12: policies run in order and the first rejection wins | `apps/node/test/lending/patron.test.ts` | `apps/dotnet/tests/Library.Tests/Scenarios/LendingPatronTests.cs` |
| **S11** | S11: a close ended hold of N days ends N days after it starts | `apps/node/test/lending/patron.test.ts` | `apps/dotnet/tests/Library.Tests/Scenarios/LendingPatronTests.cs` |
| **S11** | S4-S12: policies run in order and the first rejection wins | `apps/node/test/lending/patron.test.ts` | `apps/dotnet/tests/Library.Tests/Scenarios/LendingPatronTests.cs` |
| **S11** | S11: holdDays must be a whole number of at least one | `apps/node/test/lending/patron.test.ts` | `apps/dotnet/tests/Library.Tests/Scenarios/LendingPatronTests.cs` |
| **S11** | S11/R6: a holdDays whose till would leave the safe-integer range is a ValidationError on holdDays | none | `apps/dotnet/tests/Library.Tests/Scenarios/LendingGapTests.cs` |
| **S12** | S12: the hold that makes exactly five also reaches the maximum | `apps/node/test/lending/patron.test.ts` | `apps/dotnet/tests/Library.Tests/Scenarios/LendingPatronTests.cs` |
| **S12** | S4-S12: policies run in order and the first rejection wins | `apps/node/test/lending/patron.test.ts` | `apps/dotnet/tests/Library.Tests/Scenarios/LendingPatronTests.cs` |
| **S13** | none | none | none |
| **S14** | none | none | none |
| **S15** | none | none | none |
| **S16** | S5/S16: a hold leaves the patron holding it, the book on hold by that patron, and the sheet showing it active | `apps/node/test/flows/place-on-hold.test.ts` | `apps/dotnet/tests/Library.Tests/Flows/PlaceOnHoldTests.cs` |
| **S16** | S16: BookPlacedOnHold puts an available copy on hold until the event till | `apps/node/test/lending/book.test.ts` | `apps/dotnet/tests/Library.Tests/Scenarios/LendingBookTests.cs` |
| **S17** | S17/F2: BookHoldCanceled releases the book only when the holder cancels | `apps/node/test/lending/book.test.ts` | `apps/dotnet/tests/Library.Tests/Scenarios/LendingBookTests.cs` |
| **S17** | S17/F2: BookHoldExpired releases the book only when the holder expires | `apps/node/test/lending/book.test.ts` | `apps/dotnet/tests/Library.Tests/Scenarios/LendingBookTests.cs` |
| **S17** | S17/F2: BookCheckedOut and BookReturned follow only the holding patron | `apps/node/test/lending/book.test.ts` | `apps/dotnet/tests/Library.Tests/Scenarios/LendingBookTests.cs` |
| **S18** | S18/S19/F2: after a stale-view duplicate, A holds the book, B holds nothing, and the sheet shows A active and B canceled | `apps/node/test/flows/duplicate-hold.test.ts` | `apps/dotnet/tests/Library.Tests/Flows/DuplicateHoldTests.cs` |
| **S18** | S18: a redelivered BookPlacedOnHold publishes BookDuplicateHoldFound exactly once | `apps/node/test/lending/book.test.ts` | `apps/dotnet/tests/Library.Tests/Scenarios/LendingBookTests.cs` |
| **S18** | S18: a repeat hold by the same patron publishes nothing | `apps/node/test/lending/book.test.ts` | `apps/dotnet/tests/Library.Tests/Scenarios/LendingBookTests.cs` |
| **S19** | S18/S19/F2: after a stale-view duplicate, A holds the book, B holds nothing, and the sheet shows A active and B canceled | `apps/node/test/flows/duplicate-hold.test.ts` | `apps/dotnet/tests/Library.Tests/Flows/DuplicateHoldTests.cs` |
| **S19** | S19: real path duplicate holds are compensated for the second patron | `apps/node/test/lending/patron.test.ts` | `apps/dotnet/tests/Library.Tests/Scenarios/LendingPatronTests.cs` |
| **S19** | W9/S19: handler events carry the cause's correlation id and event id | none | `apps/dotnet/tests/Library.Tests/Scenarios/LendingGapTests.cs` |
| **S19** | S19/G10: a duplicate hold naming an unknown second patron publishes and saves nothing | none | `apps/dotnet/tests/Library.Tests/Scenarios/LendingGapTests.cs` |
| **S19** | S19/G10: a duplicate hold naming a second patron without that hold publishes and saves nothing | none | `apps/dotnet/tests/Library.Tests/Scenarios/LendingGapTests.cs` |
| **S19** | S19/G12: the compensation saves the second patron one version up | none | `apps/dotnet/tests/Library.Tests/Scenarios/LendingGapTests.cs` |
| **S20** | S20/F10: saving from a stale version throws AggregateRootIsStale and keeps the stored version | `apps/node/test/lending/book.test.ts` | `apps/dotnet/tests/Library.Tests/Scenarios/LendingBookTests.cs` |
| **S21** | none | none | none |
| **S22** | S22/N4: a late expiry does not reopen a checked-out hold | `apps/node/test/lending/dailysheet-transitions.test.ts` | `apps/dotnet/tests/Library.Tests/Scenarios/LendingDailySheetTests.cs` |
| **S22** | S22/N4: an overdue registration after a return changes nothing | `apps/node/test/lending/dailysheet-transitions.test.ts` | `apps/dotnet/tests/Library.Tests/Scenarios/LendingDailySheetTests.cs` |
| **S22** | S22: a placed hold is an active row with its end | `apps/node/test/lending/dailysheet.test.ts` | `apps/dotnet/tests/Library.Tests/Scenarios/LendingDailySheetTests.cs` |
| **S22** | S22: a canceled hold is canceled, and only that patron's row changes | `apps/node/test/lending/dailysheet.test.ts` | `apps/dotnet/tests/Library.Tests/Scenarios/LendingDailySheetTests.cs` |
| **S22** | S22: an expired hold is expired | `apps/node/test/lending/dailysheet.test.ts` | `apps/dotnet/tests/Library.Tests/Scenarios/LendingDailySheetTests.cs` |
| **S22** | S22: a checkout closes the hold as checked out and opens a checkout row | `apps/node/test/lending/dailysheet.test.ts` | `apps/dotnet/tests/Library.Tests/Scenarios/LendingDailySheetTests.cs` |
| **S22** | S22: a returned checkout is returned | `apps/node/test/lending/dailysheet.test.ts` | `apps/dotnet/tests/Library.Tests/Scenarios/LendingDailySheetTests.cs` |
| **S22** | S22/F5: an overdue checkout is marked once; a second registration changes nothing | `apps/node/test/lending/dailysheet.test.ts` | `apps/dotnet/tests/Library.Tests/Scenarios/LendingDailySheetTests.cs` |
| **S22** | S22/F4: an event for a hold the sheet does not have changes nothing | `apps/node/test/lending/dailysheet.test.ts` | `apps/dotnet/tests/Library.Tests/Scenarios/LendingDailySheetTests.cs` |
| **S22** | S22/W10: the sheet lists holds and checkouts by book id, then patron id | none | `apps/dotnet/tests/Library.Tests/Scenarios/LendingGapTests.cs` |
| **S22** | S22/R3: a hold placed again after a cancel is active again with the new till and branch | none | `apps/dotnet/tests/Library.Tests/Scenarios/LendingGapTests.cs` |
| **S22** | S22/G9: a stored hold or checkout status outside its set is a RowShapeError | none | `apps/dotnet/tests/Library.Tests/Scenarios/LendingGapTests.cs` |
| **S23** | none | none | none |
| **S24** | none | none | none |
| **S25** | S25: a competing SQLite dispatcher gets busy and completes duplicate-hold compensation on retry | `apps/node/test/flows/duplicate-hold.test.ts` | `apps/dotnet/tests/Library.Tests/Flows/DuplicateHoldTests.cs` |
| **S26** | none | none | none |
<!-- /generated:scenario-coverage -->

## Findings

[Findings in the Java original, 2026-11-26](findings.md)
