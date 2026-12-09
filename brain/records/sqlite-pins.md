---
id: "sqlite-pins"
type: "project-decision"
title: "Why the C# library pins two SQLite packages"
summary: "Library.Commons pins the SQLite provider and its reviewed native bundle."
aliases: ["SQLite pins"]
status: "current"
observed_on: "2026-12-08"
sources: [{"path": "../sources/library-commons.md", "read_on": "2026-12-08"}]
links: []
unknowns: []
shared_reference: "shared-engineering-brain:tool/nuget/microsoft.data.sqlite/10.0.15"
---

Library.Commons pins Microsoft.Data.Sqlite 10.0.15 and SQLitePCLRaw.bundle_e_sqlite3 2.1.14 directly. The [project declaration](../sources/library-commons.md) identifies both versions. The shared review recorded this on 2026-11-28:

> Microsoft.Data.Sqlite 10.0.15: the ADO.NET SQLite provider. As published it resolves SQLitePCLRaw 2.1.13 (SQLite 3.53.3); reviewed only with SQLitePCLRaw 2.1.14 pinned.

[Follow the evidence diagram](../README.md)
