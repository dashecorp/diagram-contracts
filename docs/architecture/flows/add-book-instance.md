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

## Inputs and rejections

`AddBook` takes an ISBN, a title and an author. The ISBN is exactly ten characters: nine digits, then a digit or `X`.
It is not trimmed, so surrounding blanks make it invalid. The title and the author are trimmed and stored trimmed;
one that is blank after trimming is refused. The checks run in the order ISBN, title, author, and a rejected add
stores nothing.

`AddBookInstance` takes an ISBN, a copy type and a library branch, and runs these checks in this order. The first
that fails ends the command.

| # | Check | Rejection |
|---|---|---|
| 1 | The ISBN is valid | invalid input, field `isbn` |
| 2 | The copy type is `Circulating` or `Restricted`, spelt exactly so | invalid input, field `bookType` |
| 3 | The library branch is not blank after trimming (the branch is stored trimmed) | invalid input, field `libraryBranchId` |
| 4 | A book with this ISBN exists in the catalogue | unknown ISBN, naming the ISBN |

A rejected `AddBookInstance` stores no copy and publishes nothing. A copy that is added and its event are written in
one transaction, so a failure to publish the event leaves no copy behind: the command ends in an error, not a
rejection, and stores nothing.

Every invalid-input rejection names the field that failed: `isbn`, `title`, `author`, `bookType`, `libraryBranchId`
or `bookId` for an id. The payload of the event is in [the event flow](../events.md#events-and-their-payloads).
