---
title: Runtime
kind: reference
status: draft
owner: lead
describes: [apps]
---

# Runtime

<!-- doc:check=delivery-attempts -->
A handler gets up to 5 attempts. Between them the dispatcher waits 100, 200, 400 and 800 ms, and a failure at
attempt 5 dead-letters the event. A code span such as `9 attempts` and a comment are not read. <!-- 7 attempts -->

<!-- generated:commons-exports -->
| Export | Kind | Module | Members |
|---|---|---|---|
| `Clock` | type | `event.ts` | `now`, `label`, `nested`, `tick` |
| `Publisher` | type | `event.ts` |  |
| `newEvent` | function | `event.ts` |  |
| `WiringError` | class | `bus.ts` |  |
| `noBus` | const | `bus.ts` |  |
<!-- /generated:commons-exports -->
