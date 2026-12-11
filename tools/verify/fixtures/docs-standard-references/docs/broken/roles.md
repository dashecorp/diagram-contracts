---
title: Roles a reference does not take
kind: reference
status: current
owner: lead
describes: [tools]
---

# Roles a reference does not take

A reference runs nothing; `node tools/verify/x.mjs` belongs in a block. <!-- verified-by: tools/verify/x.test.ts > passes -->

```sh doc:run
node tools/verify/x.mjs
```

```sh
node tools/verify/x.mjs
```

```sh doc:ci
node tools/verify/x.mjs --app dotnet=full
```
