---
id: "shared-port-contracts"
type: "project-decision"
title: "Node and C# share one set of diagrams"
summary: "Node and C# are checked against the same architecture contracts."
aliases: ["D39", "ADR 0007", "two ports"]
status: "current"
observed_on: "2026-12-22"
sources: [{"path": "../sources/decision-d39.md", "read_on": "2026-12-22"}, {"path": "../sources/decision-d90.md", "read_on": "2026-12-22"}]
links: ["diagrams-are-the-contract", "java-extractor-plan", "java-app-experiment"]
unknowns: []
---

On 2026-11-30, D39 specified that the C# extractor compares module, lending-component, event, and table edges with the same contracts used for Node. The README shows the same arrangement at the flow level for duplicate holds. [D39 and duplicate-hold evidence](../sources/decision-d39.md)

Since D90 a Java app is checked against the same diagrams: its own gates hold its module edges, and the `jdk` job compares its recorded pilot flows with their sequence diagrams. The Java fact reader's event, handler and SQL facts and the component and layer edges between app classes are not built yet; ADR 0009 lists them as later slices. [D90 and ADR 0009 evidence](../sources/decision-d90.md) · [The Java app decision](java-app-experiment.md)
