---
id: "java-worker-results"
type: "project-finding"
title: "The worker built a working Java app without seeing another app's code"
summary: "The 2026-12-22 result reports a Java app the worker built from the docs, the lead's tests and the lead's briefs: 230 tests pass, with 14 first-pass findings above P3 in 7,307 lines, for $5.70 in model requests."
aliases: ["DeepSeek", "P10", "Java experiment", "worker experiment", "first-pass quality", "tests first"]
status: "current"
observed_on: "2026-12-22"
sources: [{"path": "../sources/java-experiment-result.md", "read_on": "2026-12-22"}]
links: ["java-app-experiment", "j07-worker-results"]
unknowns: ["What did the lead's own work cost in tokens and time?", "Would another model, another slice or another lead give the same result?", "How much of the last four jobs' clean first pass came from smaller jobs, and how much from briefs that named what to read?", "What exact DeepSeek model ID served the P10 jobs?"]
shared_reference: "shared-engineering-brain:provider/deepseek"
---

The lead's result of 2026-12-22 answers D90's question with yes, when the lead's work is counted with it. The Java app has four modules. Its 230 tests, written first by the lead, pass in the `jdk` job, and the three pilot flows it records match their diagrams in CI. No copy of the repository the worker had held a file of the Node or C# app; each job also had a brief written by a lead who knows all three apps. [Java result evidence](../sources/java-experiment-result.md)

The worker's 24 jobs, 11 of them rework, took 295 model requests for $5.70. Their first pass had 14 findings above P3 in 7,307 lines, 0.19 per 100 lines. The C# port, whose briefs gave the shape of the Node code, had 20 in 5,367 lines, 0.37 per 100 lines. Both phases used the same model, so the figures do not compare models. [Java result evidence](../sources/java-experiment-result.md)

What a page did not say, the worker could not know: the differences from the other apps that reviews found were each a rule missing from a page. One independent read of the finished app found 24 points of idiom beyond the pull requests' follow-up lists, six of them above P3, and no shape taken from another app. It is one run with one model, one slice and one lead, and the lead's own cost was not measured. [Java result evidence](../sources/java-experiment-result.md)

The project README names DeepSeek in its account of the worker experiment. The shared provider record, observed on 2026-11-11, identifies the provider of the DeepSeek API models. [Project experiment summary](../../README.md#evidence-so-far)
