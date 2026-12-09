---
id: "shared-port-contracts"
type: "project-decision"
title: "Node and C# share one set of diagrams"
summary: "Node and C# are checked against the same architecture contracts."
aliases: ["D39", "ADR 0007", "two ports"]
status: "current"
observed_on: "2026-12-09"
sources: [{"path": "../sources/decision-d39.md", "read_on": "2026-12-09"}]
links: ["diagrams-are-the-contract", "java-extractor-plan"]
unknowns: []
---

On 2026-11-30, D39 specified that the C# extractor compares module, lending-component, event, and table edges with the same contracts used for Node. The README shows the same arrangement at the flow level for duplicate holds. [D39 and duplicate-hold evidence](../sources/decision-d39.md)
