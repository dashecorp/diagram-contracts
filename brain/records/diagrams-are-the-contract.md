---
id: "diagrams-are-the-contract"
type: "project-decision"
title: "Mermaid diagrams are the architecture contracts"
summary: "CI checks each app against the Mermaid contracts, which change first in any architecture pull request."
aliases: ["ADR 0004", "design first"]
status: "current"
observed_on: "2026-12-09"
sources: [{"path": "../sources/diagram-contracts.md", "read_on": "2026-12-09"}]
links: ["recorded-flow-comparison", "shared-port-contracts"]
unknowns: []
---

On 2026-11-26, ADR 0004 established Mermaid diagrams as the architecture contracts and required updating the diagram first in the same pull request. ADR 0007 says CI checks each app against those contracts. [Diagram contract evidence](../sources/diagram-contracts.md)
