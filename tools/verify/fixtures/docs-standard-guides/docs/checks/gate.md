---
title: Gate findings
kind: guide
status: draft
owner: lead
describes: [tools]
---

# Gate findings (issue #282)

A line the gates do not print for the fixture: they print node:fs, not node:path.

```text doc:check=gate-finding fixture=g2/domain-uses-fs
G2 src/catalogue/domain/a.ts:1: built-in not allowed in domain: node:path
```

A fixture the gates pass.

```text doc:check=gate-finding fixture=good
G2 src/catalogue/domain/a.ts:1: built-in not allowed in domain: node:fs
```

A fixture that does not exist.

```text doc:check=gate-finding fixture=g2/no-such-fixture
G2 src/catalogue/domain/a.ts:1: built-in not allowed in domain: node:fs
```

The finding the gates print for the fixture.

```text doc:check=gate-finding fixture=g2/domain-uses-fs
G2 src/catalogue/domain/a.ts:1: built-in not allowed in domain: node:fs
```

No fixture.

```text doc:check=gate-finding
G2 src/catalogue/domain/a.ts:1: built-in not allowed in domain: node:fs
```

An option the checker does not take.

```text doc:check=gate-finding fixture=g2/domain-uses-fs colour=red
G2 src/catalogue/domain/a.ts:1: built-in not allowed in domain: node:fs
```

Not a text block.

```json doc:check=gate-finding fixture=g2/domain-uses-fs
{}
```

A fixture outside tools/verify/fixtures.

```text doc:check=gate-finding fixture=../g2
G2 src/catalogue/domain/a.ts:1: built-in not allowed in domain: node:fs
```

Another checker takes no fixture.

```json doc:check=event-envelope fixture=g2/domain-uses-fs
{}
```

A fixture named through `..`, even one that exists.

```text doc:check=gate-finding fixture=g2/../g2/domain-uses-fs
G2 src/catalogue/domain/a.ts:1: built-in not allowed in domain: node:fs
```

A finding left out: the gates also print a G3 finding for this fixture.

```text doc:check=gate-finding fixture=g1/commons-imports-catalogue
G1 src/commons/index.ts:1: import not in modules: commons -> catalogue
```

A line the gates print that is not a finding.

```text doc:check=gate-finding fixture=g2/domain-uses-fs
G2 src/catalogue/domain/a.ts:1: built-in not allowed in domain: node:fs
G1: 0 violation(s); G2: 1 violation(s); G3: 0 violation(s); G4: 0 violation(s)
```

The findings in another order.

```text doc:check=gate-finding fixture=g1/commons-imports-catalogue
G3 src/catalogue/index.ts:1: module.ts missing for catalogue
G1 src/commons/index.ts:1: import not in modules: commons -> catalogue
```

An option given twice.

```text doc:check=gate-finding fixture=g2/domain-uses-fs fixture=good
G2 src/catalogue/domain/a.ts:1: built-in not allowed in domain: node:fs
```
