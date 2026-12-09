---
id: "node-runtime-dependencies"
type: "project-decision"
title: "The Node port uses zero third-party runtime packages"
summary: "The Node runtime uses only what ships with Node 24, including its built-in SQLite."
aliases: ["ADR 0002", "zero dependencies", "node:sqlite"]
status: "current"
observed_on: "2026-12-09"
sources: [{"path": "../sources/adr-0002.md", "read_on": "2026-12-09"}]
links: []
unknowns: []
---

ADR 0002 established the Node runtime policy on 2026-11-26. Its 2026-11-28 test and database package amendment retained that policy for Node while documenting runtime packages for the other planned ports. TypeScript is a development dependency. [ADR 0002 and package evidence](../sources/adr-0002.md)
