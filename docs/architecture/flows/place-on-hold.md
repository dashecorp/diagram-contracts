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
