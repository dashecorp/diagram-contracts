---
id: "database-per-module"
type: "project-decision"
title: "Each module owns its own SQLite database"
summary: "Catalogue and Lending each own a separate SQLite database and receive only their own connection."
aliases: ["ADR 0003", "data ownership", "SQLite"]
status: "current"
observed_on: "2026-12-09"
sources: [{"path": "../sources/adr-0003.md", "read_on": "2026-12-09"}]
links: []
unknowns: []
---

On 2026-11-26, ADR 0003 assigned Catalogue and Lending separate SQLite files and migrations. Each module receives only its own connection. [ADR 0003 evidence](../sources/adr-0003.md)
