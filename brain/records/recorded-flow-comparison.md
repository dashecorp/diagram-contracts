---
id: "recorded-flow-comparison"
type: "project-decision"
title: "Flow checks compare recorded traces with sequence diagrams"
summary: "G5 compares recorded calls and event deliveries with the pilot flow's sequence diagram."
aliases: ["G5", "trace", "D45"]
status: "current"
observed_on: "2026-12-09"
sources: [{"path": "../sources/flow-comparison.md", "read_on": "2026-12-09"}]
links: ["diagrams-are-the-contract", "shared-port-contracts"]
unknowns: []
---

On 2026-11-30, D45 specified a comparison step after the app tests. The engineering approach describes the recorded calls and event deliveries in both apps and says each flow test also asserts the final state. [Flow comparison evidence](../sources/flow-comparison.md)
