---
title: "Contract: modules and components (G1)"
kind: contract
status: current
owner: lead
describes: [apps/node/src/main.ts, apps/node/src/commons/index.ts, apps/node/src/catalogue/index.ts, apps/node/src/lending/index.ts, apps/node/src/lending/patron/index.ts, apps/node/src/lending/book/index.ts, apps/node/src/lending/dailysheet/index.ts, apps/node/src/lending/patronprofile/index.ts, apps/dotnet/src/Library/Library.csproj, apps/dotnet/src/Library.Commons/Library.Commons.csproj, apps/dotnet/src/Library.Catalogue/Library.Catalogue.csproj, apps/dotnet/src/Library.Lending/Library.Lending.csproj]
updated: reviewed 2026-11-26
---

# Modules and components

G1 compares these two diagrams with the resolved import graph of each app's `src/` (ADR 0007). It fails on an import that
is not an edge, on any import past a module's or component's entry point (the one file that publishes its face), and on any cycle.

## Level 1: modules

```mermaid
flowchart LR
  %% contract: modules
  main --> catalogue
  main --> lending
  main --> commons
  catalogue --> commons
  lending --> catalogue
  lending --> commons
```

- `commons` is the shared kernel: event bus, outbox, `Version`, `AggregateRootIsStale`, `Result`,
  and the `LibraryBranchId` value type that both contexts use. It imports nothing.
- `lending --> catalogue` reaches only Catalogue's published language at its entry point:
  `BookInstanceAddedToCatalogue`, `BookId` and `BookType`. Catalogue never imports Lending.

## Level 2: components inside lending

```mermaid
flowchart TB
  %% contract: lending-components
  root --> patron
  root --> book
  root --> dailysheet
  root --> patronprofile
  book --> patron
  dailysheet --> patron
  patronprofile --> patron
  patronprofile --> dailysheet
  patron --> catalogue
  book --> catalogue
  dailysheet --> catalogue
  patronprofile --> catalogue
  patron --> commons
  book --> commons
  dailysheet --> commons
  patronprofile --> commons
```

`root` is the lending module's entry point, the module's composition root. **`patron` depends on no other lending
component.** Where it needs something, it declares a port and the other component implements it:

| Port (declared in `patron`) | Implemented by | Replaces in the original |
|---|---|---|
| `FindAvailableBook`, `FindBookOnHold`, `FindCheckedOutBook` (patron-side views) | `book` | Patron importing Book's state classes: a `patron ⇄ book` cycle |
| `HoldsToExpire`, `CheckoutsToOverdue` | `dailysheet` | `patron.application` importing `DailySheet`: a `patron ⇄ dailysheet` cycle |

`patronprofile` queries `dailysheet` through its query API; in the original it reads the sheet
tables directly. The original's structure would fail G1 on all three points.

What each module offers through its entry point (operations, queries, events, ports, and the names the Java app uses) is in [module faces](faces.md).
