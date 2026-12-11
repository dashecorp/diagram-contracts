---
title: Good manifest
kind: reference
status: draft
owner: lead
describes: [apps]
---

# Good manifest

```ts doc:check=g3-manifest
export const manifest = {
  publishes: { patron: ['BookPlacedOnHold', 'BookHoldCanceled'], book: ['BookDuplicateHoldFound'] },
  handles: { book: ['BookPlacedOnHold', 'BookHoldCanceled'], patron: ['BookDuplicateHoldFound'] },
} as const
```
