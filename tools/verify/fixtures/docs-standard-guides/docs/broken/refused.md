---
title: Refused run lines
kind: guide
status: draft
owner: lead
describes: [tools]
---

# Refused run lines

```sh doc:run
node tools/hello.mjs | tr a-z A-Z
node tools/hello.mjs > out.txt
node tools/hello.mjs $HOME
node ../outside.mjs
node /etc/hostname
node docs/broken/refused.md
node tools/missing.mjs
node -e 1
node
npm run nope
npm run env
npm run shell
npm run nested
npm run hello extra
npm test
npm run test
npm ci
dotnet build
git status
curl https://example.com
FOO=1 node tools/hello.mjs
node "tools/hello.mjs
# a comment
node tools/hello.mjs \
```

```sh doc:run cwd=tools
npm run hello
node ../tools/hello.mjs
```
