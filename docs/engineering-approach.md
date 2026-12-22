---
title: Engineering approach
kind: reference
status: draft
owner: lead
describes: [tools/verify, .github/workflows/ci.yml]
updated: updated by hand, 2026-12-15 (#342: two principles and what the contracts do not check); before that 2026-11-28 (after J06, #28, and CI, #32)
---

# Engineering approach

Nine principles shape this repo. For each one, the table says what it means here, what holds the
code to it, and where to check. A **gate** is a check that fails the build. **Review** is a second
model or a person reading the diff. A principle that only review holds is weaker, and the table
says which is which. Words such as *outbox* and *receipt* are explained in
[Event delivery](runtime.md#event-delivery).

| Principle | What it means here | Held by | Check it |
|---|---|---|---|
| **Design first** | Module, layer, event, data and flow diagrams are approved before the code. They are the contract the code is checked against | Gates G1–G4 parse the diagrams in `docs/architecture/` | [Gates](verification/README.md#gates): each fails on its broken fixture |
| **Explicit ownership** | Each table, event and module has one owner. Code may name only its own component's tables. A module publishes only the events its diagram lists | G4 for tables: a static check, and at runtime each owner's SQL capability refuses any other table. G3 for events: manifests must match the diagram, and the bus refuses an unlisted event when it is published. Both source gates check which wiring file requests each publisher | [data](architecture/data.md), [events](architecture/events.md) |
| **Modular by default** | One deployable. Each module has one public entry file (`index.ts`) and its own database. No cycles of value imports | G1 (imports follow the diagram and go through the entry file), G2 (layers), G4 and [ADR 0003](adr/0003-database-per-module.md) (own database) | [ADR 0001](adr/0001-modular-monolith.md) |
| **Discover before creating** | From J05 on, every worker job lists what it reuses before it writes. Shared plumbing goes in `commons` | Review checks the reuse plan against the diff; the clone gate G6 fails copies of 60 or more tokens | [Plan](00-plan.md#evidence-features-d13), [job ledger](experiments/worker.md#job-ledger) |
| **Independent verification** | The model that writes the code cannot change the checks it runs. A patch that touches the gates, the contracts or a ported test's expected values needs the owner's approval. A second model reviews every patch; only the owner merges | The worker VM's boundary and the protected paths in [ADR 0005](adr/0005-ai-worker-under-review.md) | [Worker boundary](experiments/worker.md#boundary), [review findings](reviews/README.md) |
| **Evidence over memory** | Decisions, findings and costs are written where the next reader, person or model, finds them | Review findings per job, the job ledger, the decisions log | [Decisions](decisions-log.md), [ledger](experiments/worker.md#job-ledger) |
| **Pragmatic complexity** | No runtime packages. Events go through an in-process bus and an outbox in each module's own database, with no broker | G1 fails a bare package import; [ADR 0002](adr/0002-zero-third-party-dependencies.md); review | [Plan](00-plan.md#phases): PostgreSQL only in P7 |
| **Contracts in domain terms** | The scenario table, the flow diagrams and every brief state a rule in the domain's words ("a hold is 1 to 365 whole days"), not in one app's types. Each app chooses its own types for the rule | Review, with the [review checklist](review-checklist.md#what-every-review-checks) | [#342](https://github.com/dashecorp/diagram-contracts/issues/342) |
| **Each app from the contracts** | A second app is built from the diagrams, the scenario table and the tests written first, not from the first app's source; its brief names no file of the other app. The C# port did not: its brief gave every type, member, step order and message of the Node code (P9-5), and its code read like TypeScript until pull requests #341 and #344. The Java app was built this way (P10): no copy of the repository its worker had held a file of another app. Its briefs were written by a lead who knows all three apps and quoted the runtime page's rules | The brief, then review | [Worker records](experiments/worker-records.md#summary-per-phase) · [The Java experiment's result](experiments/worker-records.md#the-java-experiments-result) · [Briefing the worker](experiments/worker-briefs.md) |

## Intended, extracted, observed

Three views of the architecture are compared with each other:

- **Intended:** the approved diagrams.
- **Extracted:** `node tools/verify/extract.ts` writes the diagrams as the code has them, stamped
  with the commit, and their difference from the intended ones. Built.
- **Observed:** G5 compares recorded calls and event deliveries against the sequence diagram for each pilot flow in Node, C# and Java. Each flow test also asserts the final state. [How to read a recording](verification/flow-recordings.md)

The two ports share the contract. [Intended and actual diagrams](verification/README.md#intended-vs-actual-d13)

## Durable delivery without extra infrastructure

- A change and the events it causes commit in **one transaction**: the events go into an outbox
  table in the same database.
- Delivery is **at least once**; exactly once is not promised. Each handler records a receipt per
  `(eventId, handlerId)` in the same transaction as its effects, so a repeat changes nothing.
- A failing handler is retried with backoff, then moved to a dead-letter table. Later events from
  the same source record wait until an operator replays or skips it.

These rules are built and tested in `commons`, in memory and over SQLite. The replay and skip
commands are planned for P3. Details:
[Event delivery](runtime.md#event-delivery).

## Failure paths are part of the design

The flow diagrams include what happens when things go wrong. A duplicate hold is found after the
fact and undone by its own command ([duplicate hold](architecture/flows/duplicate-hold.md),
decision D8). Failure events the original never publishes are a finding to fix, not to port
([F1](java-reference/findings.md)).

## Trade-offs

- The gates are a **detector, not a sandbox**. A deliberately obfuscated patch can still slip past
  the scanner, so review reads every patch. Generated code runs only in the worker VM.
- A database per module gives up foreign keys across modules. Data crosses a boundary only as
  events, and each module keeps its own copy of what it needs.
- One deployable means one release: the modules ship together, by design.

## What the contracts do not check

The gates hold structure and messages: which module, layer and component may use which, who publishes and handles
each event, who owns each table, and the calls and deliveries of each pilot flow. They do not judge whether code is
natural in its language, whether a name or a comment is right, performance, or behaviour under real concurrency: the
flow tests are deterministic (the duplicate-hold flow pauses the dispatcher instead of racing). Review holds those,
with the [review checklist](review-checklist.md).

## Not built here

| Topic | State |
|---|---|
| Metrics, health checks, feature flags | Designed in [ADR 0006](adr/0006-runtime-safety.md), planned for P3 and later |
| HTTP API, PostgreSQL | [Plan](00-plan.md#phases) phases P6 and P7 |
| Deployment | Out of scope: this repo shows the code, not how it is operated |
