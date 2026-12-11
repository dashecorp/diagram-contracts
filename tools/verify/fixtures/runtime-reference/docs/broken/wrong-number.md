---
title: Wrong number
kind: reference
status: draft
owner: lead
describes: [apps]
---

# Wrong number

<!-- doc:check=delivery-attempts -->
A handler gets up to 6 attempts. Between them the dispatcher waits 100, 200, 400, 800 and 1600 ms, and a failure at
attempt 6 dead-letters the event.
