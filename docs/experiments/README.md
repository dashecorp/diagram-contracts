---
title: Experiments
kind: working-paper
status: historical
owner: lead
---

# Experiments

The project used a metered AI worker to port a library to two languages and to build a third version, in Java, from the contracts, the lead's tests and the lead's briefs, without the code of the other two. Its VM, model choice, spending cap and verification costs describe this particular trial.

- [Worker and VM boundary](worker.md#boundary) — what the worker could change and who could accept it.
- [Job ledger and cost](worker-records.md#job-ledger) — measured attempts, rework and model requests.
- [The Java experiment's result](worker-records.md#the-java-experiments-result) — what the worker built from the contracts, the lead's tests and the lead's briefs, without another app's code; beside the C# port, with its limits.
- [Briefing the worker](worker-briefs.md) — the rules the Java jobs taught, each with the job or the result behind it.
- [Verification budget](verification-budget.md) — gate size and runtime as the two ports grew.
- [Plain JavaScript pilot](plain-javascript.md) — what another repository would need to exercise the verifier.

For practices to adopt in another project, start with the [principles](../../PRINCIPLES.md) and [starter](../../starter/README.md).
