---
title: "ADR 0001: One deployable, modules per bounded context"
kind: decision
status: current
owner: lead
describes: [apps/node/src/main.ts, apps/node/src/catalogue/index.ts, apps/node/src/catalogue/module.ts, apps/node/src/lending/index.ts, apps/node/src/lending/module.ts, apps/node/src/commons/bus.ts, apps/node/src/commons/dispatcher.ts, apps/node/src/commons/statement-stores.ts]
enforced_by: [G1-container, G1-source-layout, G1-module-edge, G1-past-face, G1-manifest-import, G3-module-missing, G3-event-edge, G4-table-owner, G2-layer-edge, "apps/node/test/catalogue/catalogue.test.ts > Event delivery: adding an instance appends exactly one outbox row with its event", "apps/node/test/lending/patron.test.ts > Event delivery: placing a hold appends exactly one outbox row from the patron component", "apps/node/test/lending/book.test.ts > Event delivery: a duplicate hold appends exactly one outbox row from the book component", "apps/node/test/commons/dispatcher.test.ts > a repeat after a crash between commit and markSent runs no handler twice", "apps/node/test/lending/book.test.ts > S18: a redelivered BookPlacedOnHold publishes BookDuplicateHoldFound exactly once", "apps/node/test/lending/book.test.ts > S20/F10: saving from a stale version throws AggregateRootIsStale and keeps the stored version", "apps/node/test/flows/duplicate-hold.test.ts > S25: a competing SQLite dispatcher gets busy and completes duplicate-hold compensation on retry"]
decided: accepted (Claude as owner, 2026-11-26; owner may overrule)
date: 2026-11-26
---

# ADR 0001: One deployable, modules per bounded context

## Context

The library domain has two bounded contexts, **Catalogue** and **Lending**, found by Event Storming
in the original project. They change for different reasons and speak different languages: in
Catalogue a book is a title with an ISBN; in Lending a book is a copy that can be available, on hold
or checked out.

## Decision

- Ship **one Node process** with **one module per bounded context**: `catalogue` and `lending`.
- Each module exposes **one public entry point** (`index.ts`) and a **manifest** (`module.ts`)
  declaring what it publishes and subscribes to. Everything else is internal.
- Modules communicate through **domain events** on an in-process bus, delivered through a
  per-module **outbox**. No module calls another module's internals or reads its data.
- Inside a component, code is **hexagonal**: `domain/` (pure), `application/` (use cases, ports),
  `infrastructure/` (SQLite adapters, port implementations) and `web/` (HTTP), see [layers](../architecture/layers.md).

## Consequences

- Transactions stay inside one module; cross-module consistency is eventual, as in the original.
- A module can later become a service: its events already cross a boundary, and its data is
  already separate ([ADR 0003](0003-database-per-module.md)).
- Cost: everything deploys together; one bad module can take the process down. Several instances
  of the one process can run side by side (P7), which is why event handling is idempotent and the
  `books` row is version-guarded. Named tests hold both (see `enforced_by`): a redelivered event runs no
  handler twice, a stale version is refused, and a competing dispatcher completes on retry. Each module's
  outbox append has a named test: Catalogue's, and Lending's from both components that publish (`patron`
  and `book`), each checking exactly one row with its publisher and event.
