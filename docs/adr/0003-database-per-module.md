---
title: "ADR 0003: One database per module"
kind: decision
status: current
owner: lead
describes: [apps/node/src/commons/owner-sql.ts, apps/node/src/catalogue/database.ts, apps/node/src/lending/database.ts, apps/dotnet/src/Library.Commons/OwnerSql.cs, apps/dotnet/src/Library.Commons/SqliteDatabase.cs, apps/dotnet/src/Library.Catalogue/CatalogueDatabase.cs, apps/dotnet/src/Library.Lending/LendingDatabase.cs, apps/node/src/commons/tables.ts, tools/verify/engine/node-data.ts, tools/verify/engine/sql-ownership.ts, tools/verify/engine/sql-statement.ts, tools/verify/engine/dotnet-extraction.ts]
enforced_by: [G4-table-owner, G4-factory-call, G4-sql-unreadable, G1-database-import, CS-factory-sql, CS-data-edge, CS-module-edge, "apps/node/test/commons/owner-sql.test.ts > the capability refuses ATTACH", "apps/node/test/commons/owner-sql.test.ts > the capability refuses another owner's table"]
decided: accepted (Claude as owner, 2026-11-26; owner may overrule)
date: 2026-11-26
---

# ADR 0003: One database per module

## Context

The most common way a modular monolith decays is a quick join across another module's tables.

## Decision

- Each module owns **one SQLite database file** (for example `data/catalogue.db` and `data/lending.db`;
  the caller chooses the paths and nothing checks their names) and its own migrations. A module receives only its own connection; there is no shared connection object.
- Cross-module data moves only as events. Lending keeps its own copy of what it needs from
  Catalogue (book id, type, branch), built from `BookInstanceAddedToCatalogue`. `LibraryBranchId`
  lives in `commons`, because both contexts use it.
- Enforcement is in two places, detailed in [data.md](../architecture/data.md): a per-owner SQL
  capability that checks every statement at runtime, and gate G4 statically.

## Consequences

- SQLite *can* attach another database file, so separate files alone do not make a cross-module join
  impossible. The guarantee is a convention enforced twice: by the gate and by the connection
  wrapper, and a test proves both reject an `ATTACH`.
- Production path: PostgreSQL with **one schema and one role per module**, each role granted only
  its own schema. There the database itself enforces the rule.
- `node:sqlite` is marked experimental in Node 24/25; acceptable for the pilot. Storage sits behind
  repository ports, so the PostgreSQL adapter (P7) replaces it without touching domain code.
