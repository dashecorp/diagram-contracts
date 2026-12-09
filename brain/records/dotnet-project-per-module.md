---
id: "dotnet-project-per-module"
type: "project-decision"
title: "The C# port uses one project per module"
summary: "The C# port maps the module diagram's level-1 edges to .NET project references."
aliases: ["ADR 0008", "C# modules", "project references"]
status: "current"
observed_on: "2026-12-09"
sources: [{"path": "../sources/adr-0008.md", "read_on": "2026-12-09"}]
links: ["shared-port-contracts"]
unknowns: []
---

On 2026-11-29, ADR 0008 assigned Catalogue, Lending, and Commons separate projects. Project references implement the module diagram's level-1 edges. [ADR 0008 evidence](../sources/adr-0008.md)
