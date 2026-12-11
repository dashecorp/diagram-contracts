---
title: A verified reference
kind: reference
status: current
owner: lead
describes: [tools]
---

# A verified reference

A paragraph whose statement a test asserts, across
two lines, with the grammar `<!-- verified-by: <file> > <title> -->` in code. <!-- verified-by: tools/verify/x.test.ts > passes -->

- A list item. <!-- verified-by: tools/verify/x.test.ts > passes -->
- A list item that runs
  onto a second line and names two tests. <!-- verified-by: tools/verify/x.test.ts > passes --> <!-- verified-by: tools/verify/x.test.ts > also passes -->

| Key | Value |
|---|---|
| marker in the last cell | yes <!-- verified-by: tools/verify/x.test.ts > a row --> |
| marker after the row | yes | <!-- verified-by: tools/verify/x.test.ts > a row -->

## Commands

```sh doc:ci job=check
node tools/verify/x.mjs --logs <logs> --app node=full
```

<!-- A plain comment is not prose. -->

- [A draft reference](draft.md)
[draft](draft.md), [draft.md](draft.md#a-draft-reference).
