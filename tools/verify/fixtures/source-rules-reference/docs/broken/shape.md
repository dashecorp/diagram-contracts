---
title: Broken manifests
kind: reference
status: draft
owner: lead
describes: [apps]
---

# Broken manifests

```ts doc:check=g3-manifest
export const manifest = {
  publishes: { patron: [`BookPlacedOnHold`] },
  handles: {},
} as const
```

```ts doc:check=g3-manifest
export const manifest = make({ publishes: {}, handles: {} })
```

```ts doc:check=g3-manifest
export const manifest = {
  publishes: { patron: ['BookPlacedOnHold'] },
  handles: { book: ['Café'] },
} as const
```

```ts doc:check=g3-manifest
export const manifest = {
  publishes: { patron: ['BookPlacedOnHold'], patron: ['BookHoldCanceled'] },
  handles: { book: ['BookPlacedOnHold', 'BookPlacedOnHold'] },
} as const
```

```ts doc:check=g3-manifest
export const manifest = {
  publishes: { patron: ['BookTeleported'] },
  handles: { patron: ['BookPlacedOnHold'] },
} as const
```

```ts doc:check=g3-manifest
export const manifest = {
  publishes: { catalogue: ['BookInstanceAddedToCatalogue'], patron: ['BookPlacedOnHold'] },
  handles: {},
} as const
```

```ts doc:check=g3-manifest
export const manifest = { publishes: {}, handles: {} } as const
```
