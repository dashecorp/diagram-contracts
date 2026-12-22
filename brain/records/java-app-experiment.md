---
id: "java-app-experiment"
type: "project-decision"
title: "The worker builds a Java app from the contracts only"
summary: "D90 reopens the Java port as an experiment: the worker builds it from the diagrams, the scenarios and tests written first, and never sees the Node or C# code."
aliases: ["D90", "P10", "ADR 0009", "Java app", "Java experiment"]
status: "current"
observed_on: "2026-12-22"
sources: [{"path": "../sources/decision-d90.md", "read_on": "2026-12-22"}]
links: ["java-extractor-plan", "shared-port-contracts", "java-worker-results"]
unknowns: []
---

On 2026-12-15, D90 reopened the Java port that D54 had dropped, as an experiment. The worker builds the pilot slice in Java from the diagrams, the scenarios in domain terms and tests written first, and never sees the Node or C# code. D90 says the Java app is frozen afterwards as the experiment's record unless it earns its upkeep. ADR 0009 records the app's layout and gates. [D90 and ADR 0009 evidence](../sources/decision-d90.md) · [The result](java-worker-results.md)
