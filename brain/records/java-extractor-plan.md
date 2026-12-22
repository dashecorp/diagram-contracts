---
id: "java-extractor-plan"
type: "project-decision"
title: "P10 reads the original Java with an extractor"
summary: "D54 narrowed P10 to an extractor over the original Java code; D90 later added a Java app built by the worker."
aliases: ["D54", "P10", "Java extractor"]
status: "current"
observed_on: "2026-12-22"
sources: [{"path": "../sources/decision-d54.md", "read_on": "2026-12-22"}, {"path": "../sources/decision-d90.md", "read_on": "2026-12-22"}]
links: ["shared-port-contracts", "java-app-experiment"]
unknowns: []
---

On 2026-11-30, D54 limited P10 to an extractor over the original Java code. It superseded the Java portions of D23 and ADR 0007. [D54 evidence](../sources/decision-d54.md)

On 2026-12-15, D90 superseded D54 for the Java port. P10 now holds both parts: the extractor over the original Java and a Java app that the worker builds from the contracts only. [D90 evidence](../sources/decision-d90.md) · [The Java app decision](java-app-experiment.md)
