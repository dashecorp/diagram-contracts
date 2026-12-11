---
title: "ADR 0002: Packages only from a reviewed, pinned list; none at runtime in the Node app"
kind: decision
status: current
owner: lead
describes: [package.json, package-lock.json, tools/verify/lockfile.ts, apps/dotnet/NuGet.Config, apps/dotnet/Directory.Build.props, apps/dotnet/src/Library.Commons/Library.Commons.csproj, apps/dotnet/tests/Library.Tests/Library.Tests.csproj, tools/verify/config/dotnet-build.json, deploy/package.json, deploy/package-lock.json, brain-site/pins.json, brain-site/render/package.json, brain-site/render/package-lock.json, tools/verify/dotnet-build-files.ts, tools/verify/engine/dotnet-build.ts, tools/verify/engine/build-checks.ts, apps/dotnet/src/Library/packages.lock.json, apps/dotnet/src/Library.Commons/packages.lock.json, apps/dotnet/src/Library.Catalogue/packages.lock.json, apps/dotnet/src/Library.Lending/packages.lock.json, apps/dotnet/tests/Library.Tests/packages.lock.json, apps/dotnet/demo/Library.Demo/packages.lock.json]
enforced_by: [G7-reviewed-install, G1-scan, G2-builtin, NET-project, NET-lock, CS-sqlite-extension, "tools/verify/lockfile.test.ts > 6.15: the real package.json and package-lock.json install exactly the reviewed typescript", "tools/verify/source.test.ts > V-6: exactly one module loads typescript, by its explicit path (addendum 6.12)", "tools/verify/dotnet-build-files.test.ts > the project allow-list refuses imports, targets, conditions, expansions and unreviewed packages", "tools/verify/g1-modules.test.ts > C: each broken fixture reports exactly one violation", "tools/verify/g2-layers.test.ts > B: each broken fixture reports exactly one violation", "tools/verify/g3-events.test.ts > B: each broken fixture reports exactly one violation", "tools/verify/g4-data.test.ts > B: each broken fixture reports exactly one violation"]
decided: accepted (Claude as owner, 2026-11-26; owner may overrule); amended 2026-11-27 (D20) and 2026-11-28 (D24, D27); rewritten to what holds today on 2026-12-11
date: 2026-11-26
---

# ADR 0002: Packages only from a reviewed, pinned list; none at runtime in the Node app

## Context

Our rule: no third-party code without a security review first. A typical Node stack (test runner,
ORM, web framework, architecture linter, clone detector) brings hundreds of transitive packages.

## Decision

Every package tree in the repository is pinned: each package to one version with its hash. What each tree
allows today, and what holds it:

| Where | Allowed | Held by |
|---|---|---|
| Node app, runtime | Nothing: only what ships with Node (`node:test`, `node:sqlite`, `node:http`, type stripping) | G7-reviewed-install (no `dependencies`), G1-scan (no package import or `require`), G2-builtin (each file uses only the built-ins its place allows) |
| Node, development | Exactly one package, **`typescript` 6.0.3**, from the npm registry with its integrity hash; no other package, no `.npmrc`, shrinkwrap or other lockfile | G7-reviewed-install and its test; one module loads it, by its explicit path |
| .NET projects (app, demo, tests) | Only the reviewed packages (MSTest on Microsoft.Testing.Platform, Microsoft.Data.Sqlite with the pinned SQLitePCLRaw bundle), each at its reviewed content hash; no SQLite extension loading | NET-project, NET-lock, CS-sqlite-extension |
| Site deploy tool, `deploy/` | `wrangler` 4.166.0 and its tree from a full lockfile, with `ws` overridden to 8.23.2 ([review](../security/ws-override-review.md)); used only by the site workflow's `deploy-tool` and `deploy` jobs | Site workflow steps, not registered rules: `npm ci --ignore-scripts` from the lockfile in a step with no secret |
| Site diagram renderer, `brain-site/render/` (the vendored kit) | `mermaid` 12.3.0, `@mermaid-js/mermaid-cli` 12.2.0 and `puppeteer` 25.19.0 and their tree from the kit's lockfile; used only in the site workflow's contained `render` job | Site workflow steps, not registered rules: the kit's `svg-gate.mjs check-lock` (the lockfile against `pins.json`), `npm ci --ignore-scripts`, `npm audit signatures` and `npm audit --audit-level=high` |

The last two rows are held by workflow steps, which a current decision cannot name in `enforced_by`; this
decision's `enforced_by` holds the first three rows only.

A new package, or a new version of one, is a pull request that changes the rule holding its row, after its
own review and the owner's approval.

## Consequences

- The Node port uses `node:test`, `node:sqlite` and `node:http` instead of a test runner, ORM or web
  framework, and the architecture gates, clone detection and Mermaid parsing are our own code in
  `tools/verify/`.
- This follows our security policy. It is not a claim that fewer packages is better engineering: in
  a team we would review and adopt dependency-cruiser (imports) and jscpd (clones) instead of
  writing our own. Zero third-party code is this experiment's constraint, not advice (D54).
- We write the gates ourselves. G1-G4 each have a fixture test with broken inputs, named in
  `enforced_by`; the other gates' tests build their broken inputs inline, and nothing checks that every
  gate has one.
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
- **As of 2026-12-11:** D54 dropped the Java port, so the Java packages (JUnit, sqlite-jdbc) are not used.
  The JDK still is: `ci.yml`'s `jdk` job checks the pinned Temurin toolchain for the Java extractor (P10).
  The SDK and JDK pins live in CI's install steps, not in a rule this decision names.
