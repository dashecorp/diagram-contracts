---
title: CI commands a guide shows
kind: guide
status: draft
owner: lead
describes: [tools]
---

# CI commands a guide shows

Exact: the same words. A package script expands from package.json, and a variable it sets must be set alike in CI.

```sh doc:ci
npm ci --ignore-scripts --no-audit
WORKFLOW_WIDE=yes npm ci --ignore-scripts --no-audit
npm run typecheck
node --disallow-code-generation-from-strings tools/hello.mjs --strict   # a trailing comment is prose
```

In short: every word in order, also inside a multi-line run.

```sh doc:ci subset
npm ci --ignore-scripts
npm test
node --test 'tools/**/*.test.mjs'
```

A job's default working directory, a program CI runs by path, and a placeholder for a directory CI picks:

```sh doc:ci subset cwd=tools job=build
dotnet build app.csproj -c Release -p:Locked=true
dotnet exec <artifacts>/bin/app.dll
```

```sh doc:ci cwd=tools
dotnet exec <artifacts>/bin/app.dll --minimum 3
```

A step's own working directory overrides its job's:

```sh doc:ci job=build
node --disallow-code-generation-from-strings tools/hello.mjs --from-root
```
