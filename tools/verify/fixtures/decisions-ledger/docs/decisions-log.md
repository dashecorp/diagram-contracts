---
title: Decisions log
kind: reference
status: current
owner: lead
describes: [tools/verify/decisions.ts]
---

# Decisions log

Every decision is a row.

<!-- doc:check=decision-ledger -->
| # | Decision | Decided | By |
|---|---|---|---|
| D1 | Repo home | The owner chose `apps/java` and said to run `npm ci` first; `G9-nothing` was its rule | **Owner**, 2026-11-26 |
| D2 | Old rule<br>**Superseded by D3** | Keep the old rule | Claude as owner |
| D3 | New rule<br>**Supersedes D2, 0001** | Replace the old rule and ADR 0001 | **Owner**, 2026-11-27 |
| D4 | Pinned compiler | Pin it exactly | Claude as owner |
