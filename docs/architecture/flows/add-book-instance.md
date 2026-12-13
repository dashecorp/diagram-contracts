---
title: "Flow: Adding a book instance makes a copy available"
kind: contract
status: current
owner: lead
describes: [apps/node/src/catalogue/application/add-book-instance.ts, apps/node/src/lending/book/application/handlers.ts, apps/dotnet/src/Library.Catalogue/Application/AddBookInstance.cs, apps/dotnet/src/Library.Lending/Book/Application/Handlers.cs, apps/node/test/flows/add-book-instance.test.ts, apps/dotnet/tests/Library.Tests/Flows/AddBookInstanceTests.cs]
updated: reviewed 2026-11-26
pilot: yes
---

# Adding a book instance makes a copy available

```mermaid
sequenceDiagram
  %% contract: flow
  %% test: add-book-instance
  actor Librarian
  participant catalogue
  participant book
  Librarian->>catalogue: AddBookInstance
  catalogue-->>book: BookInstanceAddedToCatalogue
```

**Final state:** `books` has the copy as available at the branch given in `AddBookInstance`.
In the original the event probably never reaches Lending, and the branch is random (F6).
