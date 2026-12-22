---
title: "Contract: data ownership (G4)"
kind: contract
status: current
owner: lead
describes: [apps/node/src/commons/tables.ts, apps/node/src/catalogue/database.ts, apps/node/src/lending/database.ts, apps/node/src/catalogue/infrastructure, apps/node/src/lending/patron/infrastructure, apps/node/src/lending/book/infrastructure, apps/node/src/lending/dailysheet/infrastructure, apps/dotnet/src/Library.Commons/Tables.cs, apps/dotnet/src/Library.Catalogue/CatalogueDatabase.cs, apps/dotnet/src/Library.Lending/LendingDatabase.cs, apps/dotnet/src/Library.Catalogue/Infrastructure, apps/dotnet/src/Library.Lending/Patron/Infrastructure, apps/dotnet/src/Library.Lending/Book/Infrastructure, apps/dotnet/src/Library.Lending/DailySheet/Infrastructure]
updated: reviewed 2026-12-21
---

# Data ownership

`module --> database` means only that module may open the file. `owner --> table` means only that
owner's SQL may name the table; the owner is a component, or the module itself for module-level
tables (outbox, receipts).

```mermaid
flowchart LR
  %% contract: data
  catalogue --> catalogue_db[(catalogue.db)]
  lending --> lending_db[(lending.db)]
  catalogue --> catalogue_book
  catalogue --> catalogue_book_instance
  catalogue --> catalogue_outbox
  patron --> patrons
  patron --> patron_holds
  patron --> patron_overdue_checkouts
  book --> books
  dailysheet --> dailysheet_holds
  dailysheet --> dailysheet_checkouts
  lending --> lending_outbox
  lending --> lending_receipts
  lending --> lending_dead_letters
```

How it is enforced, in two places:

1. **One factory per module** opens its database and hands each owner a capability. Owners can run
   SQL only through it, as a statement's text with its values apart (a tagged template,
   `` sql`...` ``, where the language has one); the capability tokenises every statement at
   runtime and rejects `ATTACH`, unknown tables and tables of another owner
   ([the SQL capability](faces.md#commons)).
2. **G4, statically:** no import of the platform's SQLite binding outside the factories, no `.exec(` or `.prepare(`
   outside them, and every tagged template is checked against this diagram. SQL G4 cannot analyse
   fails the gate.

Notes: `catalogue_book_instance` stores `book_type` and `library_branch_id`, which the original
does not persist. `patrons` and `books` carry a `version` column (the original versions Book only,
F10): a new row has version 0, and every change stores the version it read plus 1 and is written only where the
stored version is still the one it read; a change that finds another version is refused as stale and the stored row
stays ([concurrency](../runtime.md#concurrency-two-different-tests)). An owner that cannot read a stored row back
(a state or status it does not know, an id its value type refuses) fails with an error; it never substitutes a
default. `patronprofile` owns no table. In PostgreSQL (P7) the same diagram becomes one schema and one
role per module, and the database enforces it.

Schemas today: each factory creates its tables with `CREATE TABLE IF NOT EXISTS`, and every test and
demo session starts from an empty database, so there are no migrations yet. Plan step M1 adds them
before P7 (D47, ADR 0006).

## Daily sheet rows

A sheet row is keyed by book and patron, in `dailysheet_holds` and in `dailysheet_checkouts`. Saving a hold or a
checkout for a key that already has a row overwrites that row's branch and status (and a hold's end), so a new
placement of the same copy by the same patron starts the row again. A query for the sheet's holds or checkouts lists
rows ordered by book id, then patron id.

A row's status changes in one direction only, and a change that does not match the row's current status leaves the
row as it is:

| Table | Event | Row status before | Row status after |
|---|---|---|---|
| holds | placed on hold | none, or any | Active |
| holds | hold canceled | Active | Canceled |
| holds | hold expired | Active | Expired |
| holds | checked out | Active | CheckedOut |
| checkouts | checked out | none, or any | CheckedOut |
| checkouts | returned | CheckedOut or Overdue | Returned |
| checkouts | overdue registered | CheckedOut | Overdue |

So a canceled, expired or checked-out hold never becomes Active again except through a new placement, a returned
checkout never becomes overdue, and registering a checkout overdue a second time leaves it Overdue.
