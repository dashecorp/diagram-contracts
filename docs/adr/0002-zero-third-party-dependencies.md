---
title: "ADR 0002: Packages only from a reviewed, pinned list; none at runtime in the Node app"
kind: decision
status: current
owner: lead
enforced_by: [G7-reviewed-install, G1-scan, G2-builtin, NET-project, NET-lock, CS-sqlite-extension, "tools/verify/lockfile.test.ts > 6.15: the real package.json and package-lock.json install exactly the reviewed typescript", "tools/verify/source.test.ts > V-6: exactly one module loads typescript, by its explicit path (addendum 6.12)", "tools/verify/dotnet-build-files.test.ts > the project allow-list refuses imports, targets, conditions, expansions and unreviewed packages", "tools/verify/g1-modules.test.ts > C: each broken fixture reports exactly one violation", "tools/verify/g2-layers.test.ts > B: each broken fixture reports exactly one violation", "tools/verify/g3-events.test.ts > B: each broken fixture reports exactly one violation", "tools/verify/g4-data.test.ts > B: each broken fixture reports exactly one violation"]
decided: accepted (Claude as owner, 2026-11-26; owner may overrule); amended 2026-11-27 (D20) and 2026-11-28 (D24, D27); rewritten to what holds today on 2026-12-11
date: 2026-11-26
---

# ADR 0002: Packages only from a reviewed, pinned list; none at runtime in the Node app

## Context

Our rule: no third-party code without a security review first. A typical Node stack (test runner,
ORM, web framework, architecture linter, clone detector) brings hundreds of transitive packages.

## Decision

A package enters the repository only after a security review, pinned to one version by its hash. What
that allows today, and what holds it:

| Where | Allowed | Held by |
|---|---|---|
| Node app, runtime | Nothing: only what ships with Node (`node:test`, `node:sqlite`, `node:http`, type stripping) | G7-reviewed-install (no `dependencies`), G1-scan (no package import or `require`), G2-builtin (each file uses only the built-ins its place allows) |
| Node, development | Exactly one package, **`typescript` 6.0.3**, from the npm registry with its integrity hash; no other package, no `.npmrc`, shrinkwrap or other lockfile | G7-reviewed-install and its test; one module loads it, by its explicit path |
| .NET app and tests | Only the reviewed packages (MSTest on Microsoft.Testing.Platform, Microsoft.Data.Sqlite with the pinned SQLitePCLRaw bundle), each at its reviewed content hash; no SQLite extension loading | NET-project, NET-lock, CS-sqlite-extension |

A new package, or a new version of one, is a pull request that changes the rule holding its row, after its
own review and the owner's approval.

## Consequences

- The Node port uses `node:test`, `node:sqlite` and `node:http` instead of a test runner, ORM or web
  framework, and the architecture gates, clone detection and Mermaid parsing are our own code in
  `tools/verify/`.
- This follows our security policy. It is not a claim that fewer packages is better engineering: in
  a team we would review and adopt dependency-cruiser (imports) and jscpd (clones) instead of
  writing our own. Zero third-party code is this experiment's constraint, not advice (D54).
- We write the gates ourselves, and each is tested with broken inputs. G1-G4 each have a fixture
  test named in `enforced_by`.
- The .NET port has runtime packages and the Node port has none; the title says both.
- **Not adopted:** the linter Biome (approved in D20) is not installed, and G7-reviewed-install refuses it
  like any package but `typescript`, so nothing here runs it. Adopting it is a pull request that changes
  that rule. The PostgreSQL driver `pg` (P7) would take the same path.

## Then (history, not kept current)

- **2026-11-26:** the decision was "no third-party runtime packages; one reviewed dev tool". After V-6 the
  gates were about as large as the app they check; the numbers, counted then, are in
  [the verification budget](../experiments/verification-budget.md) and D54.
- **2026-11-27 (D20):** the owner approved Biome 2.6.9 after reviews of it and of ESLint with
  typescript-eslint ([Biome](../security/biome-review.md), [ESLint](../security/eslint-review.md)), to be
  adopted on or after 2026-12-01 under the review's conditions. As of 2026-12-11 it has not been adopted.
- **2026-11-28 (D24, D27):** the owner approved, after fresh reviews, the .NET SDK 10.0.404 and Temurin JDK
  25.0.5.1+2 toolchains ([.NET](../security/dotnet-sdk-review.md), [Java](../security/java-toolchain-review.md))
  and test and database packages for the .NET and Java ports
  ([.NET packages](../security/nuget-mstest-sqlite-review.md),
  [Java packages](../security/junit-sqlite-jdbc-review.md)). The .NET packages are the ones the table holds.
  D54 dropped the Java port, so the Java packages are not used. The toolchain pins live in CI's install
  steps, not in a rule this decision names.
