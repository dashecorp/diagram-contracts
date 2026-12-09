---
id: "java-f2-duplicate-hold"
type: "project-finding"
title: "In Java, canceling a duplicate hold made the book available"
summary: "In the original Java code, canceling the second patron's duplicate hold made the book available while the first patron still held it."
aliases: ["F2", "duplicate hold", "findBookOnHold"]
status: "current"
observed_on: "2026-12-09"
sources: [{"path": "../sources/java-f2.md", "read_on": "2026-12-09"}]
links: []
unknowns: []
---

The Java reference marks F2 as confirmed by reading on 2026-11-26 at revision `5225ff7`. The repository lookup `findBookOnHold` ignores the patron ID, and the `BookOnHold` handlers omit the patron check. [F2 evidence](../sources/java-f2.md)
