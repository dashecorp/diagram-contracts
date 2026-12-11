---
title: Malformed tags
kind: guide
status: draft
owner: lead
describes: [tools]
---

# Malformed tags

```sh doc:bogus
node tools/hello.mjs
```

```sh doc:run doc:ci
node tools/hello.mjs
```

```sh extra doc:run
node tools/hello.mjs
```

```sh doc:run color=red
node tools/hello.mjs
```

```sh doc:run timeout=500
node tools/hello.mjs
```

```sh doc:run cwd=gone
node tools/hello.mjs
```

```sh doc:run
```

An output block must follow its run block directly:

```text doc:output
orphan
```

```sh doc:ci
npm ci
```

```sh doc:server probe=live-hold
node tools/hello.mjs
```

```json doc:check=event-envelope
{}
```

<!-- doc:check=nothing -->

<!-- doc:run -->

```mermaid doc:illustrative
flowchart LR
```

```sh doc:run
node tools/hello.mjs
```

```text doc:output match=words
hello from a guide
```

```sh doc:output
hello from a guide
```

```text doc:check
```

```text doc:run=x
```

```text doc:check=event-envelope
{}
```

```json doc:check=contract-markers
{}
```

<!-- doc:check=contract-markers -->
