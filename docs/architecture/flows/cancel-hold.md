---
title: "Flow: Cancelling a hold"
kind: contract
status: current
owner: lead
updated: reviewed 2026-11-26
pilot: no
---

# Cancelling a hold

```mermaid
sequenceDiagram
  %% contract: flow
  %% test: cancel-hold
  actor Member
  participant patronprofile
  participant patron
  participant book
  participant dailysheet
  Member->>patronprofile: DELETE /profiles/{patronId}/holds/{bookId}
  patronprofile->>patron: CancelHold
  patron->>book: FindBookOnHold
  patron-->>book: BookHoldCanceled
  patron-->>dailysheet: BookHoldCanceled
```

`FindBookOnHold` returns the book only if it is on hold by this patron; the original ignores the
patron id (F2).
