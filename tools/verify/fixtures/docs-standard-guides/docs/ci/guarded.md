---
title: CI commands that may not run
kind: guide
status: draft
owner: lead
describes: [tools]
---

# CI commands that may not run

A command after `&&` or `||`, one in the background, and one inside a subshell, a group or an `if` never stands for
a guide's line:

```sh doc:ci
node tools/after-and.mjs
node tools/after-or.mjs
node tools/in-background.mjs
node tools/in-subshell.mjs
node tools/in-group.mjs
node tools/in-if.mjs
(node tools/hello.mjs)
```

A shortened line may not drop a word that changes what the command does, and a bare program name stands only for a
program under a CI variable:

```sh doc:ci subset
node tools/format.mjs
dotnet test app.csproj
```

The same lines written in full match:

```sh doc:ci
node tools/format.mjs --check
/usr/local/bin/dotnet test app.csproj
```
