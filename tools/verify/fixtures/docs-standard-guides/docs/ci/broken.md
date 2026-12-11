---
title: CI commands CI does not run
kind: guide
status: draft
owner: lead
describes: [tools]
---

# CI commands CI does not run

```sh doc:ci
npm ci --ignore-scripts
node tools/skipped.mjs
node tools/flaky.mjs
node tools/after-cd.mjs
node tools/in-a-here-document.mjs
NODE_DISABLE_COMPILE_CACHE=0 node --disallow-code-generation-from-strings tools/hello.mjs --strict
npm run missing
npm run lint
# only a comment
node tools/a.mjs && node tools/b.mjs
```

```sh doc:ci subset
npm ci --frozen-lockfile
node 'tools/**/*.test.mjs' --test
dotnet build app.csproj
node <script> --strict
```

```sh doc:ci subset job=build
npm ci --ignore-scripts
```

```sh doc:ci subset cwd=tools
dotnet exec <artifacts>/bin/other.dll
```

```sh doc:ci cwd=gone
node tools/hello.mjs
```

```sh doc:ci
```
