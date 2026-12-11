---
title: A current guide
kind: guide
status: current
owner: lead
describes: [tools]
---

# A current guide

Print the greeting. The path `tools/hello.mjs` is a path, not a command, so it may stay in inline code.

```sh doc:run
node tools/hello.mjs
```

```text doc:output
hello from a guide
```

The same through its package script:

```sh doc:run
npm run hello
```

```mermaid doc:illustrative
%% illustrative: owner=lead; checked_on=2026-12-11; review_by=2027-03-11
flowchart LR
  guide --> step
```
