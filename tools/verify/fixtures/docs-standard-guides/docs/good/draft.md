---
title: A draft guide
kind: guide
status: draft
owner: lead
describes: [tools]
---

# A draft guide

A draft guide may keep untagged blocks and commands such as `node tools/hello.mjs` in inline code. Its tagged blocks
are read and run all the same (Q2).

```sh
dotnet build
```

```sh doc:run cwd=tools timeout=10
node hello.mjs
```

```text doc:output match=lines
hello from a guide
```
