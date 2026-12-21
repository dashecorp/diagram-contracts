---
title: "Contract: layers (G2)"
kind: contract
status: current
owner: lead
describes: [apps/node/src/catalogue, apps/node/src/lending, apps/dotnet/src/Library.Catalogue, apps/dotnet/src/Library.Lending]
updated: reviewed 2026-11-26
---

# Layers

G2 applies this inside every component. An import between layers that is not an edge fails.

```mermaid
flowchart LR
  %% contract: layers
  application --> domain
  infrastructure --> application
  infrastructure --> domain
  web --> application
  web --> domain
```

| Layer | Contains | Built-ins allowed |
|---|---|---|
| `domain/` | Aggregates, value objects, events, policies; pure functions | none |
| `application/` | Use cases, commands, the ports they need | none |
| `infrastructure/` | Repositories, port implementations, handler wiring | the platform's SQLite binding via the module's database factory only |
| `web/` | HTTP adapter (`patronprofile` only) | the platform's HTTP server |
| the application's composition root (no layer) | Wiring both modules; the G5 flow log writer | the platform's file API only (D46) |

The original's equivalent ArchUnit test has three rules for a `ui` package that does not exist (its
web package is `web`), so they check nothing (F9). G2 names the real folders.
