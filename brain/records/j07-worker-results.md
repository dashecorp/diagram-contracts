---
id: "j07-worker-results"
type: "project-finding"
title: "J07 worker patches had zero first-pass findings above P3"
summary: "The 2026-11-30 ledger reports zero first-pass findings above P3 across 552 worker lines in J07-3 and J07-4, for $1.18 in model requests."
aliases: ["DeepSeek", "J07", "worker experiment", "first-pass quality"]
status: "current"
observed_on: "2026-12-09"
sources: [{"path": "../sources/j07-ledger.md", "read_on": "2026-12-09"}]
links: []
unknowns: ["What exact DeepSeek model ID served J07-3 and J07-4?", "How would another model perform on the same task under the same conditions?"]
shared_reference: "shared-engineering-brain:provider/deepseek"
---

The November 30 phase summary reports two build jobs, zero rework jobs, and 72 worker model requests for $1.18. The first-pass count covers the worker patches. The J07-3 review reported one P2 defect in the existing use case, which the lead fixed in both ports. J07-4 ported a reviewed design, and the ledger reports that there was no like-for-like baseline. [J07 ledger evidence](../sources/j07-ledger.md)

The project README names DeepSeek in its account of the worker experiment. The shared provider record, observed on 2026-11-11, identifies the provider of the DeepSeek API models. [Project experiment summary](../../README.md#evidence-so-far)
