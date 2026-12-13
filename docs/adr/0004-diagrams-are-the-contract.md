---
title: "ADR 0004: Diagrams are the contract"
kind: decision
status: current
owner: lead
describes: [tools/verify/contracts.ts, tools/verify/g1-modules.ts, tools/verify/g2-layers.ts, tools/verify/g3-events.ts, tools/verify/g4-data.ts, tools/verify/flows.ts, tools/verify/engine/containers.ts, tools/verify/repository-node.ts, tools/verify/configured-node.ts, tools/verify/engine/node-model.ts, tools/verify/engine/node-events.ts, tools/verify/engine/node-data.ts, tools/verify/engine/node-structure.ts, tools/verify/engine/sql-ownership.ts, tools/verify/engine/sql-statement.ts, tools/verify/engine/flows.ts, tools/verify/engine/model-edges.ts, tools/verify/config/library.json]
enforced_by: [G1-module-edge, G1-component-edge, G2-layer-edge, G3-event-edge, G4-table-owner, G1-container, DOCS-current, "tools/verify/flows.test.ts > G5: a pilot flow without a log fails", "tools/verify/flows.test.ts > G5: an empty log, an unknown flow, a malformed log, a difference and a stray file each fail", "tools/verify/contracts.test.ts > B: every broken fixture is rejected at the expected line"]
decided: accepted (Claude as owner, 2026-11-26; owner may overrule)
date: 2026-11-26
---

# ADR 0004: Diagrams are the contract

## Context

Architecture diagrams usually go stale, because nothing connects them to the code.

## Decision

- Diagrams are **Mermaid** blocks in Markdown files under `docs/architecture/`. GitHub renders them;
  the gates parse the same block (grammar v1 in [How the gates read source code](../verification/source-rules.md#contract-grammar-v1)).
- Each enforceable diagram has one gate (G1–G5); the mapping is in [Verification](../verification/README.md).
- The C4 context presents the people who use the system. The container diagram names the shipped apps and their entry files. V-11 checks its app boxes against the committed tree under `apps/` and the configured composition roots.
- **Changing the architecture means changing the diagram first**, in the same pull request. The
  diff of the diagram is the architecture review.
- **Ownership at scale (planned, not in force):** once there is more than one owner, each module's
  contract file gets a CODEOWNERS entry for that module's team, the platform team owns the gates, and an
  architecture change needs both. Today CODEOWNERS has a single owner and nothing checks this.

## Consequences

Diagrams outside the code gates carry an `illustrative` comment with an owner and review dates.
The [verification notes](../verification/notes.md#diagram-markers) define the marker and how
overdue reviews are reported. That check (DOCS-diagrams) fails CI on a structural problem since issue
#321, but an overdue review is only reported, so this ADR does not claim review dates are enforced.

- A stale contract diagram fails CI: the module, layer, event, data and container diagrams on every run,
  and a flow diagram when its flow is a pilot (`pilot: yes`). A flow that is not a pilot does not fail a run.
- We support a small Mermaid subset (flowchart edges, sequence messages, class tags). The parser
  rejects anything else rather than guessing.
