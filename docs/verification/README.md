---
title: Verification
kind: reference
status: current
owner: lead
describes: [tools/verify/engine/rule-register.ts, tools/verify/all.ts, tools/docs-kit/ci-workflow.ts, tools/docs-kit/standard.ts, tools/docs-kit/plugin.ts, tools/docs-kit/scope.ts, tools/docs-kit/evidence.ts, tools/docs-kit/guides.ts, tools/docs-kit/docs-kit.ts, tools/docs-kit/lock.ts, tools/verify/docs-standard.ts, tools/verify/docs-plugin.ts, tools/verify/docs-generators.ts, tools/verify/docs-guide-checks.ts, tools/verify/docs-guides.ts, tools/verify/docs-evidence.ts, tools/verify/docs-scope.ts, tools/verify/docs-kit-plugin.ts, tools/verify/docs-checks.ts, tools/verify/repository-links.ts, scripts/check-brain.py, scripts/ci/policy-mutations.mjs, .github/workflows/ci.yml, .github/workflows/brain-release.yml]
enforced_by: [DOCS-verified, DOCS-blocks, DOCS-guide]
---

# Verification

The gates read the Node code against the architecture diagrams: a fixture that breaks a diagram fails them with a
finding naming the file and line, and this repository passes them. Each statement on this page ends with the test that
asserts it or is generated. <!-- verified-by: tools/verify/all.test.ts > B: a broken G2 fixture fails with its message --> <!-- verified-by: tools/verify/all.test.ts > F: a broken G3 fixture fails with its message --> <!-- verified-by: tools/verify/all.test.ts > E: the real repository parses its contracts and passes --> <!-- verified-by: tools/verify/verification-readme.test.ts > issue #282: the verification README is a current reference: a checked finding, generated tables and the brain pin as CI runs it -->

## Reading a failure

```text doc:check=gate-finding fixture=g2/domain-uses-fs
G2 src/catalogue/domain/a.ts:1: built-in not allowed in domain: node:fs
```

That is what the gates print for the broken fixture [domain-uses-fs](../../tools/verify/fixtures/g2/domain-uses-fs): the
gate, the file and line, and what broke. `G2` holds the [layer contract](../architecture/layers.md): a domain file may
not import a Node built-in such as `node:fs`. CI runs the block above against that fixture and fails unless it shows exactly the findings the gates print, in their order: no other line, and none left out. <!-- verified-by: tools/verify/all.test.ts > B: a broken G2 fixture fails with its message --> <!-- verified-by: tools/verify/g2-layers.test.ts > B: each broken fixture reports exactly one violation --> <!-- verified-by: tools/verify/docs-guides.test.ts > issue #282: gate-finding fails a line the gates do not print, a fixture they pass and a fixture that does not exist -->

## Gates

Every rule the gates report, by gate, read from the rule register (`tools/verify/engine/rule-register.ts`); each
rule's text is in the [code standards](../code-standards.md). A worker rule is marked.
The `DOCS` rules all fail CI: since issue #321 the six always-on docs checks fail their step on a finding, and only
overdue reviews stay report-only. <!-- verified-by: tools/verify/verification-readme.test.ts > issue #321: the gates table lists every registered rule once, by gate, and the six docs checks with the rules CI fails on --> <!-- verified-by: tools/verify/rules.test.ts > D52: every id a gate emits is in the register, and every registered id is emitted by a gate -->

<!-- generated:verification-gates -->
| Gate | Rules |
|---|---|
| G1 | 10: `G1-scan`, `G1-source-layout`, `G1-loading`, `G1-manifest-import`, `G1-database-import`, `G1-module-edge`, `G1-past-face`, `G1-component-edge`, `G1-cycle`, `G1-container` |
| G2 | 4: `G2-scan`, `G2-builtin`, `G2-own-face`, `G2-layer-edge` |
| G3 | 5: `G3-module-missing`, `G3-manifest-shape`, `G3-manifest-component`, `G3-event-edge`, `G3-publisher-owner` |
| G4 | 5: `G4-scan`, `G4-sql-tag`, `G4-factory-call`, `G4-sql-unreadable`, `G4-table-owner` |
| G6 | 3: `G6-scan`, `G6-clone`, `G6-exception` |
| G7 | 1: `G7-reviewed-install` |
| G8 | 6: `G8-scan`, `G8-cast-reason` (worker), `G8-unused-export` (worker), `G8-assert-in-if` (worker), `G8-flow-log-writer`, `G8-test-reads-only` |
| DOTNET | 14: `CS-layout`, `CS-unknown-name`, `CS-module-edge`, `CS-component-edge`, `CS-event-edge`, `CS-data-edge`, `CS-layer-edge`, `CS-builtin`, `CS-file-types`, `CS-refused-form`, `CS-factory-sql`, `CS-manifest-literal`, `CS-table-list`, `CS-publisher-owner` |
| DOTNET-TESTS | 1: `CS-test-reads-only` |
| PARITY | 3: `PARITY-unreadable`, `PARITY-missing`, `PARITY-exception` |
| BUILD-FILES | 14: `NET-ancestor`, `NET-tree`, `NET-pin`, `NET-project`, `NET-lock`, `CS-sqlite-extension`, `CS-unsafe`, `CS-collection-expressions`, `CS-params-span`, `CS-unreadable-code`, `CS-internals`, `CS-synchronous`, `CS-reflection`, `CS-sql-placement` |
| JAVA | 16: `JAVA-tree`, `JAVA-pin`, `JAVA-test-tree`, `JAVA-module`, `JAVA-files`, `JAVA-reader`, `JAVA-module-edge`, `JAVA-javap`, `JAVA-member`, `JAVA-type`, `JAVA-layer-jdk`, `JAVA-class-root`, `JAVA-class-name`, `JAVA-test-api`, `JAVA-test-run`, `JAVA-sqlite` |
| DOCS, fails CI | 16: `DOCS-frontmatter`, `DOCS-links`, `DOCS-decisions`, `DOCS-generated`, `DOCS-line-numbers`, `DOCS-freshness`, `DOCS-diagrams`, `DOCS-fields`, `DOCS-scope`, `DOCS-current`, `DOCS-exists`, `DOCS-blocks`, `DOCS-guide`, `DOCS-verified`, `DOCS-append-only`, `DOCS-inventory` |
<!-- /generated:verification-gates -->

<!-- generated:rule-kinds -->
**Rule kinds (D52):** 95 design and 3 worker rules.
<!-- /generated:rule-kinds -->

With `--without worker`, all.ts leaves out the worker rules' findings, says how many it dropped, and still fails on a
design rule's finding. <!-- verified-by: tools/verify/all.test.ts > D52: --without worker drops a worker rule's violation and keeps a design rule's --> <!-- verified-by: tools/verify/all.test.ts > D52: --without worker takes a worker rule's violation out of the exit code --> <!-- verified-by: tools/verify/all.test.ts > D52: the switch takes --without worker or nothing; it cannot turn the design rules off -->

The `JAVA` rules check `apps/java` before any JDK command runs ([ADR 0009](../adr/0009-java-gates.md)), with
text reads only: the tree's allow-list, the pins of the lead's build files and tests, each `module-info.java` against
the modules diagram, and the committed javac file list against the one `tools/verify/java-build-files.ts --files`
generates. all.ts prints a `JAVA: N violation(s)` line; a missing `apps/java` fails as `JAVA-pin`, and a linked one as `JAVA-tree`. <!-- verified-by: tools/verify/java-build-files.test.ts > JAVA report: all.ts prints each finding under apps/java and a JAVA count; a missing or linked apps/java fails -->

`JAVA-reader` and `JAVA-module-edge` need the JDK, so they run only in CI's `jdk` job, never in all.ts or on a Mac
(D24): the job compiles `tools/verify/java/FactReader.java` with no javac plugins, and `tools/verify/java-extract.ts`
runs it on the javac file list with a time limit, refuses output that fails, is too large or does not match the
schema, and prints `design vs code: java modules N/M edges built` and a `java facts: N violation(s)` line. A designed
edge not built fails, unlike the Node and C# lines, because the Java slice is built at once. <!-- verified-by: tools/verify/java-extract.test.ts > ADR 0009: a designed module edge that is not built fails; the whole slice is built at once --> <!-- verified-by: tools/verify/java-extract.test.ts > ADR 0009: the reader's output is refused on a non-zero exit, a timeout, too much output or bad JSON -->

`JAVA-javap`, `JAVA-member` and `JAVA-type` also run only in the `jdk` job: it compiles `apps/java` with the reviewed
flags, and `tools/verify/java-classes.ts` reads every class's constant pool through `javap -v -p` and refuses, by owner
and name, the members and types ADR 0009 lists (exit, getenv, reflection, `java.lang.invoke` beyond the javac
bootstraps, threads, executors, class loaders, processes, `finalize` and the rest). A javap error or a pool line it
cannot read fails. Grants, none yet, live in `tools/verify/config/java-classes.json`. <!-- verified-by: tools/verify/java-classes.test.ts > ADR 0009: each refused member fails by owner and name; its neighbours pass --> <!-- verified-by: tools/verify/java-classes.test.ts > ADR 0009: javap output the reader does not know fails closed -->

With `--test-classes`, the same command judges the app's main output: `JAVA-layer-jdk` grants each layer only the JDK
types `tools/verify/config/java-layers.json` lists (annotation types included), `JAVA-class-root` keeps every main
class in a `library.<module>` package, and `JAVA-class-name` refuses a type name in both the main and the test output.
`JAVA-module` lets a module require the JDK and library modules `tools/verify/config/java-build.json` grants it. <!-- verified-by: tools/verify/java-classes.test.ts > ADR 0009: each class may name only its layer's JDK types, from its module packages; main and test share no type name -->

The same job then runs the Java tests (ADR 0009, "Test runs"): the pinned tests compiled against the main output, the
class check on them (`JAVA-test-api`: a test names only JUnit's `Test`, `Assertions`, `DisplayName` and function
types, so no `@Disabled`, assumption or extension), and the JUnit console as `nobody` with no network. `JAVA-test-run`
(`tools/verify/java-tests.ts`) reads the console's last summary and requires exit 0 and exactly the Java count in
`tools/verify/expected-tests.json` found, started and successful, with nothing failed, aborted or skipped; fixtures in
`tools/verify/fixtures/java-tests` show a failing, disabled, aborted, networked and native test each fail. <!-- verified-by: tools/verify/java-tests.test.ts > ADR 0009: a run passes only with exit 0 and exactly the expected tests found, started and successful --> <!-- verified-by: tools/verify/java-classes.test.ts > ADR 0009: a test names only JUnit's Test, Assertions, DisplayName and function types (JAVA-test-api) -->

## G7 domain policy checks

<!-- generated:domain-policy -->
Each Node domain file needs 90% line coverage. The 4 patron policy checks cover restricted-book (S4), five-hold (S6), overdue-at-branch (S7), open-ended-hold (S9).
<!-- /generated:domain-policy -->

Each domain file is held to that threshold, and a file missing from Node's coverage report counts as zero. <!-- verified-by: scripts/ci/domain-quality.test.mjs > G7 checks the threshold per file and counts absent reports as zero -->

```sh doc:ci subset
npm test
```

In the mutation smoke test each policy scenario must pass on the original and, on its mutant, fail with an assertion
of its own test: a mutant that survives, a missing test or any other failure fails the check. <!-- verified-by: scripts/ci/domain-quality.test.mjs > G7 accepts a mutant kill only from the active scenario’s failed assertion -->

```sh doc:ci
npm run test:policies
```

## Intended vs actual (D13)

A line such as `design vs code: modules 6/6 edges built` counts the connections of a diagram that the code
implements; a designed connection may wait for a later feature, but an implemented one the diagram lacks fails its
gate. <!-- verified-by: tools/verify/all.test.ts > E: the real repository parses its contracts and passes --> <!-- verified-by: tools/verify/all.test.ts > A: the good project passes every gate --> <!-- verified-by: tools/verify/g1-modules.test.ts > C: each broken fixture reports exactly one violation --> <!-- verified-by: tools/verify/g3-events.test.ts > B: each broken fixture reports exactly one violation -->

[not-built.ts](../../tools/verify/not-built.ts) names, for both apps, each designed connection the code does not
have yet, one line each and then their count, and never one outside the design. <!-- verified-by: tools/verify/not-built.test.ts > not built: one line per designed edge the code lacks, never one for an edge outside the design --> <!-- verified-by: tools/verify/not-built.test.ts > not built: the repository lines name exactly the edges each count line leaves unbuilt -->

## In CI

Every step of `.github/workflows/ci.yml`, in order, read from the workflow; a step name is shown as YAML reads it (a
` #` starts a comment). A step is marked not live when it or its job has an `if:` or `continue-on-error:`, or its job
needs, directly or through other jobs, one that has or that the workflow lacks; the reader evaluates no expression and
knows no other way a step is skipped. all.ts fails when this table is stale. <!-- verified-by: tools/verify/verification-readme.test.ts > issue #282: the CI table lists every step of ci.yml in order by job, and marks a step that may not run --> <!-- verified-by: tools/verify/verification-readme.test.ts > issue #282: a stale gates or CI table fails all.ts -->

<!-- generated:ci-steps -->
| Job | Step |
|---|---|
| `jdk` (Java extractor toolchain) | `actions/checkout` |
|  | `actions/setup-node` |
|  | Gate the Java tree before any JDK command (ADR 0009) |
|  | Verify the reviewed Temurin runtime, compiler and tree API |
|  | Compile the fact reader with no javac plugins (ADR 0009) |
|  | Read apps/java and compare its modules with the modules diagram (ADR 0009) |
|  | The reader prints exactly the expected facts for the good fixture |
|  | The reader and adapter refuse each broken fixture |
|  | A planted annotation processor and javac plugin never run (ADR 0009) |
|  | Compile apps/java with the reviewed flags and check its classes (ADR 0009) |
|  | The class check refuses each listed member and type, and passes a clean class (ADR 0009) |
|  | The layer allow-lists and the main and test names refuse their fixtures (ADR 0009) |
|  | Fetch the reviewed JUnit 6.1.3 and sqlite-jdbc 3.54.1.0 and its native library by hash (D27) |
|  | Compile the pinned Java tests with the reviewed flags and check their classes (ADR 0009) |
|  | Run the Java tests as nobody with no network (ADR 0009) |
|  | The Java test run refuses a failing, skipped, aborted, networked or native test (ADR 0009) |
|  | Flows (G5) |
| `project-brain` | `actions/checkout` |
|  | Check project brain against pinned public evidence |
|  | Brain Standard kit 0.1.3 content check (pinned by commit) |
| `check` | `actions/checkout` |
|  | Secret scan (gitleaks 8.30.1, sha256-pinned) |
|  | `actions/setup-node` |
|  | Check the install is exactly the reviewed typescript 6.0.3 |
|  | Install the reviewed typescript 6.0.3 only, running no install scripts |
|  | Check the compiler files against the hashes the review pinned |
|  | Check the docs kit against its lock |
|  | Gates G1-G4, G6 and G8 |
|  | Gate the .NET build files (dotnet-sdk-review.md C8, D30, D31) |
|  | Check the repository map |
|  | Check the generated starter docs kit |
|  | Docs Standard, declared scope of the pull request |
|  | Docs checks (front matter, links, decisions, generated blocks, freshness, diagrams) |
|  | Types (tsc --strict) |
|  | Patron policy mutation smoke (G7) |
|  | Tests |
|  | Flows (G5) |
|  | Docs Standard, the named tests passed in this run |
| `dotnet` | `actions/checkout` |
|  | `actions/setup-node` |
|  | Gate the .NET build files before any dotnet command (C8, D30, D31) |
|  | Install the reviewed .NET SDK 10.0.404 (SHA-512-checked tarball) |
|  | Fetch exactly the 15 reviewed packages (SHA-512 each) into the build files' local feed |
|  | Build (C5's command line, locked restore, nothing found above apps/dotnet) |
|  | The reviewed native SQLite 3.54.0 is the one built in (6.2.4) |
|  | Place a live hold against both backends |
|  | Test (MSTest on MTP with dotnet exec; the exact count from tools/verify/expected-tests.json) |
|  | Flows (G5) |
<!-- /generated:ci-steps -->

The step "Docs checks" runs the six always-on docs checks with
[`tools/verify/docs-checks.ts`](../../tools/verify/docs-checks.ts) and `--fail`: it runs the same six checks as the
kit's report command, with this repository's plugin, prints the same lines and exits 1 on any finding, so the step
fails (issue #319; the step since issue #321). Overdue reviews stay report-only; the weekly freshness workflow lists
them. <!-- verified-by: tools/verify/docs-checks.test.ts > issue #319: docs-checks.ts prints what the kit report prints after its version line, but for the pages the link check reads (issue #424) --> <!-- verified-by: tools/verify/docs-checks.test.ts > issue #319: with --fail a finding of any of the six fails the run; without it the same finding is only listed -->

One of the six reads more pages here than in the kit's report. The link check
([`tools/verify/repository-links.ts`](../../tools/verify/repository-links.ts)) reads the page set, every other Markdown page at the
repository root and every page under `brain/`, so a link to a missing file or to a missing heading fails the step
wherever it is written in those pages (issue #424). Its first line names the pages it read. The pages under
`starter/` and the README pages under `brain-site/` and `tools/docs-kit/` are not read. <!-- verified-by: tools/verify/repository-links.test.ts > issue #424: the link check also reads the brain pages and the other root pages, for files and heading anchors --> <!-- verified-by: tools/verify/repository-links.test.ts > issue #424: in this repository the link check reads the root pages and the brain, besides the page set --> <!-- verified-by: tools/verify/docs-checks.test.ts > issue #424: with --fail a broken link in a brain page or another root page fails the run; without it the finding is only listed -->

## Docs Standard

These rules are a pilot in this repository, not a published standard, and every page here passes them. The
explanations, limits and history behind them are in the [verification notes](notes.md#docs-standard), a draft page. <!-- verified-by: tools/verify/docs-standard.test.ts > M168: every doc in this repository follows the standard --> <!-- verified-by: tools/verify/verification-readme.test.ts > issue #282: the verification README is a current reference: a checked finding, generated tables and the brain pin as CI runs it -->

| Key | Value | Rule |
|---|---|---|
| `title`, `owner` | Required and not empty | `DOCS-fields` | <!-- verified-by: tools/verify/docs-standard.test.ts > M168: each broken fixture fails its rule; good pages of every kind, drafts and historical papers pass -->
| `kind` | `contract`, `reference`, `guide`, `decision`, `illustration` or `working-paper` | `DOCS-fields` | <!-- verified-by: tools/verify/docs-standard.test.ts > M168: each broken fixture fails its rule; good pages of every kind, drafts and historical papers pass -->
| `status` | `draft`, `current`, `superseded` (with `superseded_by`) or `historical` | `DOCS-fields` | <!-- verified-by: tools/verify/docs-standard.test.ts > M168: each broken fixture fails its rule; good pages of every kind, drafts and historical papers pass -->
| `describes` | The paths a reference, guide or illustration describes, in normal form; each must exist | `DOCS-scope` | <!-- verified-by: tools/verify/docs-standard.test.ts > M168: each broken fixture fails its rule; good pages of every kind, drafts and historical papers pass --> <!-- verified-by: tools/verify/docs-standard.test.ts > slice 2b review L2: describes and enforced_by paths are in normal form, or declared scope could miss them -->
| `enforced_by` | Registered rule ids, tests as `<test file> > <title>` that run, or existing checker, test or workflow files; an unknown rule, a test that never runs, a directory, a doc or another file is refused | `DOCS-scope` | <!-- verified-by: tools/verify/docs-standard.test.ts > M168: each broken fixture fails its rule; good pages of every kind, drafts and historical papers pass --> <!-- verified-by: tools/verify/docs-standard.test.ts > slice 2b review L2: describes and enforced_by paths are in normal form, or declared scope could miss them --> <!-- verified-by: tools/verify/docs-standard.test.ts > N2: a current decision names rule ids or tests by file and exact title; a missing title fails -->
| `generated_by` | The generator of a generated reference; it must exist | `DOCS-scope` | <!-- verified-by: tools/verify/docs-standard.test.ts > M168: each broken fixture fails its rule; good pages of every kind, drafts and historical papers pass -->

- **Covered pages.** Every page under `docs/`, the root `README.md` and `PRINCIPLES.md`, and nothing else at the
  root. The two root pages keep their keys in `tools/verify/config/docs-standard.json`; front matter in them, or a
  missing entry there, fails `DOCS-fields`. <!-- verified-by: tools/verify/docs-standard.test.ts > the standard covers docs/, the root README and PRINCIPLES, and nothing else at the root --> <!-- verified-by: tools/verify/docs-standard.test.ts > a root README takes its keys from the config: front matter in the page or no config entry fails -->
- **Keys.** A page needs `title`, `kind`, `status` and `owner`, each written once, lists on one line; an unknown kind
  or status, a superseded page without `superseded_by`, or `superseded_by` on another status fails `DOCS-fields`. <!-- verified-by: tools/verify/docs-standard.test.ts > M168: each broken fixture fails its rule; good pages of every kind, drafts and historical papers pass -->
- **v0.2 keys (kit 0.2.0-pre, #328).** A page may instead use the v0.2 vocabulary: `title`, `owner`, `type` (a kit record type or one registered in `standard.types`) and `lifecycle` (`draft`, `active`, `archived`), with optional `form` (Diátaxis), `audience`, `maintenance` and `compliance_refs`, and `status` only on an `adr` (MADR: `proposed`, `accepted`, `rejected`, `deprecated`, `superseded`). Each v0.2 page gets the checks of its v0.1 equivalent (table in the kit README). A page with `kind` stays a v0.1 page; `kind` with `lifecycle` fails `DOCS-fields`. <!-- verified-by: tools/docs-kit/schema.test.ts > required v0.2 keys and enumerations name the field and the allowed values --> <!-- verified-by: tools/docs-kit/schema.test.ts > v0.1 pages keep their rules and cannot mix either vocabulary --> <!-- verified-by: tools/docs-kit/schema.test.ts > mapped record types receive the same findings and evidence as the corresponding legacy kind -->
- **Check inventory (kit 0.2.0-pre, #329).** With `standard.inventory` set, the claims CI must check live in one reviewed JSON file (`contract-diagram`, `guide-steps`, `describes`, `generated`, `enforced`, `verified-by`). Each claim must find its target and pass, each checkable target found in a page needs a claim, and a contract page needs at least one, or the kit's inventory rule fails; removing a marker cannot switch its check off. Without the setting nothing changes. This repository has no inventory yet. <!-- verified-by: tools/docs-kit/inventory.test.ts > absent inventory preserves the legacy findings and report exactly --> <!-- verified-by: tools/docs-kit/inventory.test.ts > removing each target leaves a failing obligation even when the remaining page is valid Markdown --> <!-- verified-by: tools/docs-kit/inventory.test.ts > every checkable addition needs a declaration, including enforcement on a current decision --> <!-- verified-by: tools/docs-kit/inventory.test.ts > both contract vocabularies require at least one claim, including sidecar fields -->
- **Owner rulings and the v0.2 fix (kit 0.2.0-pre, #330, #331).** With `standard.rulings` set, the owner rulings log is one table (Id, Date, Speaker, Words, Source): each row is well formed with ids in order, an `adr` or a `proposal` may name rulings that must exist (the field is refused on other types), and on a pull request rows are only appended. `docs-kit.ts fix --to v0.2` plans the mechanical move of v0.1 pages, lists the human calls it cannot make, and with `--write` rewrites only the mechanical pages. Without the setting nothing changes; this repository has no log yet and its pages are not moved. <!-- verified-by: tools/docs-kit/rulings.test.ts > check validates the configured table, row shape, chronological id order and correction targets --> <!-- verified-by: tools/docs-kit/rulings.test.ts > a proposal may cite rulings that must exist, and any other type may not carry the field (#335) --> <!-- verified-by: tools/docs-kit/rulings.test.ts > PR scope allows appends and protects the merge-base rows against edits, removals, insertions and moves --> <!-- verified-by: tools/docs-kit/fix.test.ts > fix plans and writes mechanical pages, preserves body bytes and keys, and check passes on a second run --> <!-- verified-by: tools/docs-kit/fix.test.ts > fix lists every outstanding human call and leaves those pages untouched -->
- **Re-review fixes, part 1 (kit 0.2.0-pre, #352: H1, M2, M4).** A rulings log is held as a whole file: one heading, introductory prose and one pipe-led table that ends it, with no HTML or comment, and on a pull request the head's text must start with the base's. The decisions log refuses a comment or raw HTML that opens outside a row. A page that was current and at the head maps to no check, or lost a described path, needs its `docs-confirmed:` line; `check` lists every active page that no check holds; `verified-by` markers are read on every live page. A change of `kind`, `type`, `status` or `lifecycle` alone does not count as updating a page. <!-- verified-by: tools/docs-kit/rulings.test.ts > #352 H1 G1, D6b: check and scope refuse a hidden log, a substitute table and a note withdrawing a ruling --> <!-- verified-by: tools/docs-kit/rulings.test.ts > #352 H1 G2: the real decisions log passes, but opening a comment or raw HTML outside its rows fails --> <!-- verified-by: tools/docs-kit/docs-kit.test.ts > #352 M2 A3, A4, A12c: losing a check or any described path requires confirmation even after a real edit --> <!-- verified-by: tools/docs-kit/schema.test.ts > #352 M2 A3, A4: check lists unheld active pages once in path order without failing them --> <!-- verified-by: tools/docs-kit/docs-kit.test.ts > #352 M4 A12, A12b and G3: unchanged, migrated and demoted pages still need an update in either vocabulary -->
- **Re-review fixes, part 2 (kit 0.2.0-pre, #352: M1, M3, M5).** An inventory loosens nothing on a current page: a current guide still takes a role on every fence and no inline command, and each prose block of a current hand-written reference still needs its marker. On a pull request `scope` compares the inventory at the merge base with the one at the head and lists every lost claim, a claim on a page that left the page set included; each needs its exact body line `docs-claim-removed: <page> <check> <target>`, and removing `standard.inventory` fails. Plain `check` runs before the tests and reports a claim that needs a test run as `pending`, never `verified`; `check --junit` runs after the clean-checkout proof; `evidence` also fails a pending claim that no report proves. <!-- verified-by: tools/docs-kit/inventory.test.ts > #352 M1 B5 and B1b: adding an unmarked paragraph fails even with evidence for the original reference --> <!-- verified-by: tools/docs-kit/inventory.test.ts > #352 M1 B5: an active guide with a claimed step still rejects an untagged fence and inline command --> <!-- verified-by: tools/docs-kit/docs-kit.test.ts > #352 M3 B1: removing a marker and claim together needs its exact body line, even with other edits --> <!-- verified-by: tools/docs-kit/docs-kit.test.ts > #352 M3 B3: repointing the inventory to an empty file requires every lost claim --> <!-- verified-by: tools/docs-kit/docs-kit.test.ts > #352 M3 B4: a page excluded at the head loses its claims even if the inventory is unchanged --> <!-- verified-by: tools/docs-kit/docs-kit.test.ts > #352 M3 B8: removing standard.inventory fails even if the body confirms all the claims --> <!-- verified-by: tools/docs-kit/inventory.test.ts > #352 M5 B6: pending evidence defers only the run, never a missing target or a static error --> <!-- verified-by: tools/docs-kit/inventory.test.ts > #352 M5: evidence holds a deferred claim that no other evidence rule reads, so skipping check --junit cannot pass -->
- **Coverage (kit 0.2.0-pre, #359).** `docs-kit.ts coverage` prints the pages held by CI out of all pages under the standard, the decision records enforced out of all that can be in force (draft or current; D94), and the active pages no check holds, counted by the loop of `check` itself. With `standard.coverage` naming a generated block, `coverage` and `write` write the figure into it, `check` fails a stale block, and `coverage --check` fails a stale, unclosed or missing one; both fail a block on a Markdown file the standard does not cover. Without the setting nothing changes; this repository shows no figure yet. <!-- verified-by: tools/docs-kit/coverage.test.ts > #359: the counts are the judging check's own: held pages, enforced decisions and the unheld list --> <!-- verified-by: tools/docs-kit/coverage.test.ts > #359: a stale coverage block fails check and coverage --check, and coverage writes it again --> <!-- verified-by: tools/docs-kit/coverage.test.ts > #359: a configured block that no page holds, or that is not closed, is a problem of the command --> <!-- verified-by: tools/docs-kit/coverage.test.ts > #359 D94: only a decision record that can be in force counts: superseded, historical and archived ones do not --> <!-- verified-by: tools/docs-kit/coverage.test.ts > #359: a coverage block on a Markdown file the standard does not cover fails check and coverage --check -->
- **A named test** counts only when reading its file shows node:test would run it: a top-level `test(` or `it(` (or
  one directly in a top-level `describe(`) with that exact title, not in a comment, template or regular expression,
  without `skip`, `todo` or `expectFailure` options or an options variable, in a file with no `.skip(` or `.todo(`. <!-- verified-by: tools/verify/docs-standard.test.ts > N2: a current decision names rule ids or tests by file and exact title; a missing title fails --> <!-- verified-by: tools/verify/docs-standard.test.ts > N1 of the re-review: a named test that never runs does not count (the review probe, a fixture) -->
- **Evidence.** In CI the step after G5 requires every test a current decision names, every `verified-by` marker's
  test and every guide step passed in the Tests step's JUnit report: skipped, todo, failed, absent or a test with
  subtests fails it. <!-- verified-by: tools/verify/docs-evidence.test.ts > slice 2b: a named test must have passed; skipped, todo, failed, absent and a test with subtests do not count --> <!-- verified-by: tools/verify/docs-evidence.test.ts > slice 4a: a verified-by marker whose test failed, was skipped or did not run fails the evidence step --> <!-- verified-by: tools/verify/docs-guides.test.ts > slice 3b: end to end, every guide step is a test in the JUnit report, and docs-evidence.ts requires each passed -->
- Every test this repository's current decisions and markers name is a node:test test; the C# tests are proven by
  the dotnet job, which fails unless every one passed and none was skipped. <!-- verified-by: tools/verify/docs-evidence.test.ts > slice 2b: every test this repository's current decisions name is a node:test file and title, never C# --> <!-- verified-by: tools/verify/docs-evidence.test.ts > slice 4a: every verified-by marker in this repository names a node:test file and title --> <!-- verified-by: tools/verify/scenario-coverage.test.ts > slice 4b: the dotnet job passes only when every C# test passed and none was skipped; the evidence step reads only the Node report -->
- **Declared scope.** On a pull request, a current page whose `describes` paths it changes (a directory covers what
  is under it) is changed in its text too, or confirmed by a body line `docs-confirmed: <page>`; a draft is only
  listed as not required. <!-- verified-by: tools/verify/docs-scope.test.ts > slice 2b: a change under a described path asks for the doc; changing the doc or confirming it answers --> <!-- verified-by: tools/verify/docs-scope.test.ts > only a current doc is required: a draft the change touches is listed as not required and never fails -->
- A page current at the merge base or the head is asked for; a root page counts as changed when its config entry
  changes. <!-- verified-by: tools/verify/docs-scope.test.ts > the stricter of base and head status: a doc current at the merge base stays required after a demotion --> <!-- verified-by: tools/verify/docs-scope.test.ts > a root page counts as changed when its entry in the docs config changes, and only then -->
- A change of only spacing, the `status:` line, HTML comments or invisible characters does not count as changing the
  page, and a confirmation line naming no page, or one not asked for, confirms nothing. <!-- verified-by: tools/verify/docs-scope.test.ts > issue #269: only a text change counts as updating a doc; spacing, status, comment and invisible-character edits do not --> <!-- verified-by: tools/verify/docs-scope.test.ts > issue #269: a confirmation line naming no doc, or a doc not in scope, confirms nothing and is counted as unused -->
- The changed paths come from git, from the merge base to the head, a rename as both paths, and the body is read as
  text only. <!-- verified-by: tools/verify/docs-scope.test.ts > slice 2b: the changed paths come from git, from the merge base to the head, renames as both paths --> <!-- verified-by: tools/verify/docs-scope.test.ts > slice 2b: a hostile pull request body is only text: no expression, command or extra line gets through -->
- **Current by kind** (`DOCS-current`) fails a contract outside `docs/architecture/`, one with no diagram a gate
  reads, or a flow that is not a pilot; a decision whose `enforced_by` is empty or names a file or a report-only rule;
  a generated reference without its generator's stamp, on a page its generator does not list, or whose `--check` is
  no live step of `ci.yml`; a hand-written reference with no `verified-by` marker; and any illustration or working
  paper. <!-- verified-by: tools/verify/docs-standard.test.ts > M168: each broken fixture fails its rule; good pages of every kind, drafts and historical papers pass -->
- A step counts as live only when neither it nor its job has an `if:` or `continue-on-error:`, and every job its job
  needs is live; and a workflow's steps count for a page or a `doc:ci` line only when the workflow runs on every pull
  request, read from its `on:` block: a `pull_request` trigger with no `paths:`, `paths-ignore:`, `branches:` or
  `branches-ignore:` filter, `types:` (if given) keeping opened, synchronize and reopened, and no `paths:` or
  `paths-ignore:` on `push`. The security review S1 ([report](../security/docs-kit-review.md)) closed the forms the
  reader read as live but GitHub skips, prints or lets fail: a step also counts only when every key of it, its job and
  the workflow is a plain `key:` (no quoted or complex key, no flow mapping), and every `shell:` that applies to it is
  absent or exactly `bash`; `standard.workflow` must name a file directly under `.github/workflows/`. <!-- verified-by: tools/docs-kit/security.test.ts > issue #304 (S1 M1): a step GitHub skips, prints or lets fail is not live, and no command after an exit, exec or set +e counts --> <!-- verified-by: tools/verify/docs-standard.test.ts > a CI step counts only when it is live: any if: or continue-on-error: on it or its job, and a block run, do not --> <!-- verified-by: tools/verify/verification-readme.test.ts > issue #282: the CI table lists every step of ci.yml in order by job, and marks a step that may not run -->
- **The generators map is proven:** each page it lists, changed, fails its generator's check, and it lists every page
  holding a block. <!-- verified-by: tools/verify/docs-standard.test.ts > N1: the generators map is proven: each listed page, changed, fails its generator check --> <!-- verified-by: tools/verify/docs-standard.test.ts > N1: the proof catches a map that lists a page its check never compares -->
- **Generated blocks** (`DOCS-blocks`): a block names a known generator, is closed and matches what its generator
  writes now, on every covered page, drafts and the root README included; a generator that cannot derive its
  numbers fails its block. <!-- verified-by: tools/verify/docs-standard.test.ts > M168: each broken fixture fails its rule; good pages of every kind, drafts and historical papers pass --> <!-- verified-by: tools/verify/docs-standard.test.ts > item 4: the README evidence block fails all.ts when it is stale or its records disagree -->
- [Code standards](../code-standards.md) is written whole: any line that differs from what the generator writes now
  fails `DOCS-blocks`, and the all.ts step keeps only such a page current, not another page with blocks. <!-- verified-by: tools/verify/docs-standard.test.ts > issue #275: a hand edit, a stale stamp or a stale table in code-standards.md fails all.ts, and --write mends it --> <!-- verified-by: tools/verify/docs-standard.test.ts > issue #275 review H1: the all.ts step keeps only a whole page current, not another page docs-standard.ts lists -->
- **Guide steps** (`DOCS-guide`): a fence takes a role as the second word of its info string (`doc:run`,
  `doc:output`, `doc:ci`, `doc:server`, `doc:check=<name>`, `doc:illustrative`) with known options; a current guide
  tags every fence, keeps commands out of inline code and has a step CI runs. <!-- verified-by: tools/verify/docs-standard.test.ts > slice 3a: DOCS-guide fails each broken guide fixture; the good current and draft guides pass -->
- A `doc:run` line is `node` on a script the run allowlist of `docs-kit.config.json` names exactly (here only
  `tools/verify/dotnet-build-files.ts`; never one under `node_modules`, `.git` or `.github`), or npm's `run` of a
  package script that is one, with no shell character; anything else belongs in a `doc:ci` block. all.ts only reads
  the roles and never runs a block. An allowlist entry may pin the exact `args` and the `cwd` a line runs its script
  with, and a block holds at most 20 lines, the blocks of a page at most 600 s together. <!-- verified-by: tools/docs-kit/security.test.ts > issue #304 (S1 M4): a run entry may pin the exact arguments and the directory of its script --> <!-- verified-by: tools/docs-kit/security.test.ts > issue #304 (S1 L3): a run block holds at most 20 commands, the blocks of a page at most 600 s, and the workflow reader is linear --> <!-- verified-by: tools/verify/docs-standard.test.ts > slice 3b: a run line plans to this Node on a repository script, never a shell, and npm run expands from package.json --> <!-- verified-by: tools/verify/docs-standard.test.ts > slice 3a: all.ts reads a guide's blocks and never runs one -->
- The Tests step runs each step as one test: every line must exit 0 within its timeout and 1 MiB of output, and print
  what its `doc:output` block shows; a step that writes into the checkout fails at the clean-checkout proof. <!-- verified-by: tools/verify/docs-guides.test.ts > slice 3b: a step passes when each line exits 0 and its output is what the doc:output block shows --> <!-- verified-by: tools/verify/docs-guides.test.ts > slice 3b: a failing line, a timeout, too much output and a wrong output each fail the step, naming the line --> <!-- verified-by: tools/verify/docs-guides.test.ts > slice 3b: a step that writes into the checkout is caught by ci.yml's clean-checkout proof after the Tests step -->
- Kit 0.1.1 can run `python3`, but only through an interpreter entry in the config, which this repository does not
  have. The entry gives an absolute path, the real path that path must resolve to, the exact version and the run
  roots. Every `python3` allowlist entry pins its script, `args` and `cwd`. The kit adds `-I -B`, and a line with any
  other option or other arguments is refused. Without an entry, the bare word `python3` is refused. <!-- verified-by: tools/docs-kit/interpreter.test.ts > issue #315: an interpreter entry is absolute paths, a version and run roots, and a python3 run entry pins script, args and cwd under a run root --> <!-- verified-by: tools/docs-kit/interpreter.test.ts > issue #315: a python3 run line runs only an allowlisted (script, args, cwd) entry, with -I -B added and no other option -->
- Before it starts an interpreter, the runner requires `-I -B` first and a script whose real path lies under a run
  root. The interpreter gets `PATH`, `HOME` and `TMPDIR` alone. <!-- verified-by: tools/docs-kit/interpreter.test.ts > issue #315: the runner starts an interpreter only with -I -B first and a script whose real path is under a run root --> <!-- verified-by: tools/docs-kit/interpreter.test.ts > issue #315: the environment of the interpreter is PATH, HOME and TMPDIR alone: PYTHONPATH and the rest of the parent environment are not passed -->
- A generated block may take its text from an allowlisted command (`generatedCommands`). The judging check only plans
  the command and fails one the runner refuses. The Tests step runs it with a guide step's limits and fails a stale
  block, a non-zero exit, a timeout and an output overrun. <!-- verified-by: tools/docs-kit/interpreter.test.ts > issue #315: the judging check plans the command of a command block and refuses one the run allowlist does not allow, without running it --> <!-- verified-by: tools/docs-kit/interpreter.test.ts > issue #315: the Tests step runs the command of a command block with the runner and its limits, and fails a stale block, an exit, a timeout and an overrun -->
- Each JUnit report the evidence step reads vouches only for its own runner's tests: a node:test report (`--junit`)
  never for a Python test, a Python runner's report (`--junit-python`) only for a Python test the config allows. A case
  on the wrong side fails the run. <!-- verified-by: tools/docs-kit/interpreter.test.ts > issue #315 (re-review H1): a Python report cannot vouch for a Node test, nor a node:test report for a Python test -->
- The declared-scope step lists every `doc:run` line a pull request adds or changes, and the lines that run a package
  script through npm when `package.json` changes. <!-- verified-by: tools/verify/docs-scope.test.ts > slice 3b review L1: the log lists every doc:run line the pull request adds or changes, and npm run lines when package.json changes -->
- **`doc:ci` lines** match a command a live step of `ci.yml` runs, one-line and multi-line scripts alike, in the same
  job and directory, exactly or with `subset` in order; a command after `&&` or `||`, in the background or in a
  compound command never stands for one, nor does one after a command that may end the script or stop it failing
  (`exit` but with a literal non-zero status, `exec`, `return`, `trap`, `eval`, `source`, `.`, a `set` other than
  `-euxv` and `-o pipefail`), also as the condition of `if`, `elif`, `while` or `until`; after a program word that is an
  expansion (which does not count itself either, unless it is a path under a runner variable the step leaves alone,
  without `.` or `..`); after a nameref or a write into a variable named by an expansion; after `alias`, `unalias`, `shopt`, `hash`, `enable` or a change to `PATH`, `IFS`, `BASH_ENV` or `ENV`; or
  one that calls a shell function the step defined. <!-- verified-by: tools/docs-kit/security.test.ts > issue #304 (S1 M1): a step GitHub skips, prints or lets fail is not live, and no command after an exit, exec or set +e counts --> <!-- verified-by: tools/verify/docs-standard.test.ts > slice 3d: the live commands of a workflow, from one-line and multi-line runs, with their job, directory and environment --> <!-- verified-by: tools/verify/docs-standard.test.ts > slice 3d: the shell reader keeps quotes, substitutions and expressions whole and never splits a redirection --> <!-- verified-by: tools/verify/docs-standard.test.ts > slice 3a: DOCS-guide fails each broken guide fixture; the good current and draft guides pass -->
- **Checkers** (`doc:check=<name>`) hold a snippet to this repository's code: `event-envelope` to `newEvent()`,
  `contract-markers` to the contract reader, `scenario-table` to its pin and the citing tests, `delivery-attempts` to
  both apps' constants, `gate-finding` to what the gates print for its `fixture=`, and `g3-manifest` (a `ts` block) to G3's
  manifest reader and the modules' real manifests; `decision-ledger` holds the decisions log's table to its numbering
  and markers and runs `DOCS-decisions` on it. <!-- verified-by: tools/verify/docs-guides.test.ts > slice 3c: event-envelope fails a missing field, a wrong type, an unknown field, a wrong version or type, and bad JSON --> <!-- verified-by: tools/verify/docs-guides.test.ts > slice 3c: contract-markers fails a marker the contract reader refuses or no linked page holds --> <!-- verified-by: tools/verify/scenario-coverage.test.ts > slice 4b: the scenario-table check refuses rows out of order, a wrong number of cells, an empty or placeholder cell and a test citing a scenario the table lacks --> <!-- verified-by: tools/verify/scenario-coverage.test.ts > slice 4b: a deleted last row, a deleted and renumbered row and emptied or TBD cells each fail the scenario-table check against the pin --> <!-- verified-by: tools/verify/commons-exports.test.ts > slice 4d: the delivery-attempts check refuses a wrong number of attempts, wrong delays and sources that disagree --> <!-- verified-by: tools/verify/docs-guides.test.ts > issue #282: gate-finding fails a line the gates do not print, a fixture they pass and a fixture that does not exist --> <!-- verified-by: tools/verify/source-rules.test.ts > slice 4f: the g3-manifest check reads the example with the G3 reader and holds it to a real manifest --> <!-- verified-by: tools/verify/decisions-ledger.test.ts > issue #286: the decision-ledger check refuses rows out of order, a wrong number of cells, a row that is not a decision, a non-marker after <br>, a row outside the table and a one-ended supersession -->
- **Decisions log** (`DOCS-append-only`): on a pull request the declared-scope step compares the log's rows at the
  merge base and the head; rows are only appended after the last one, and an existing row changes only by an appended
  `Superseded by` marker. A deleted, reordered, inserted or edited row fails. <!-- verified-by: tools/verify/decisions-ledger.test.ts > issue #286: a deleted row fails the append-only check --> <!-- verified-by: tools/verify/decisions-ledger.test.ts > issue #286: a reordered row fails the append-only check --> <!-- verified-by: tools/verify/decisions-ledger.test.ts > issue #286: an edited row fails the append-only check --> <!-- verified-by: tools/verify/decisions-ledger.test.ts > issue #286: an appended marker in the wrong form fails the append-only check --> <!-- verified-by: tools/verify/decisions-ledger.test.ts > issue #286: a row inserted before the last row fails the append-only check --> <!-- verified-by: tools/verify/decisions-ledger.test.ts > issue #286: the declared-scope step compares the log at the merge base and the head, and fails a rewritten row -->
- The log's table is a record of the owner's words: the inline-command, path and rule-id rules skip it, and no other
  page may hold a `decision-ledger` table. <!-- verified-by: tools/verify/decisions-ledger.test.ts > issue #286: the decision-ledger table is a record: its quoted paths, commands and rule ids are not read, and only the decisions log may hold one -->
- A checker takes only the options it names: `gate-finding` needs `fixture=`, a plain directory name under
  `tools/verify/fixtures`, and no other checker takes one. <!-- verified-by: tools/verify/docs-standard.test.ts > slice 3a: DOCS-guide fails each broken guide fixture; the good current and draft guides pass -->
- **Verified references** (`DOCS-verified`): in a current hand-written reference every paragraph, list item and table
  row is generated or ends with a `verified-by` marker naming a test that runs; headings, link-only lines,
  comment-only blocks and the one paragraph or table after a `doc:check=` marker are exempt. A draft's markers are
  checked too. <!-- verified-by: tools/verify/docs-standard.test.ts > slice 4a: DOCS-verified fails each broken reference fixture; the good current and draft references pass --> <!-- verified-by: tools/verify/docs-standard.test.ts > slice 4a: a generated block and a doc:check= paragraph need no marker, and a marker inside a generated block is misplaced -->
- A draft or current guide's markers are held and proven the same way, though a guide need not mark every block. <!-- verified-by: tools/docs-kit/consumer.test.ts > issue #312: a guide's verified-by markers are read, held and proven, and a guide need not mark every block -->
- A marker may name a port contract test by the title an instance gives it; the evidence step requires that expanded
  title passed. <!-- verified-by: tools/verify/docs-evidence.test.ts > slice 4d: a verified-by marker names a port contract test by its expanded title, and the evidence step requires that title passed -->
- **Existence** (`DOCS-exists`): in a current page a relative link to a missing file or anchor, or a backticked
  repository path that does not exist, fails, and so does a backticked rule id the register does not hold. A
  backticked span is a repository path when it holds only letters, digits, `.`, `_`, `-` and `/`, has at least two
  segments and starts with `./`, read from the repository root, or with `apps/`, `tools/`, `docs/`, `scripts/` or any
  other top-level folder git tracks at check time (`demo/`, `starter/`, `.github/` ...), read from the git index; the
  directory is listed only where there is no index the check can read (none, an unreadable one, version 4, a split
  index or a corrupt one). Not read: a single segment after `./` (`./gradlew`), `./.`, `./..` and `./../x`, a first
  folder `.git` or `node_modules` (with or without `./`), and a span under a folder the repository lacks, such as
  `src/x.ts`. <!-- verified-by: tools/verify/docs-standard.test.ts > issue #294: DOCS-exists reads a ./ span and a span under any top-level folder there is; one under a missing folder is not a path --> <!-- verified-by: tools/verify/docs-standard.test.ts > issue #294 review M1: ./ is read from the repository root; a single segment, ./., ./.. and ./../ are not read --> <!-- verified-by: tools/verify/docs-standard.test.ts > issue #294 review M2: .git and node_modules are no root, after ./ too; a hidden folder and a fixed root are read --> <!-- verified-by: tools/verify/docs-standard.test.ts > issue #294 review: in a git work tree the top-level folders come from git's index, so an untracked folder is no root --> <!-- verified-by: tools/verify/docs-standard.test.ts > issue #294 re-review: a v3 index and a .git file are read; a split, v4 or corrupt index falls back to the directory --> <!-- verified-by: tools/verify/docs-standard.test.ts > M168: each broken fixture fails its rule; good pages of every kind, drafts and historical papers pass --> <!-- verified-by: tools/verify/source-rules.test.ts > slice 4f: a backticked rule id on a current page must be in the rule register -->

## The shared brain pin

`brain/references.json` pins the shared engineering brain to one commit. In `ci.yml`, on every pull request, the
`project-brain` job checks the project records against that pin without `--require-current-release`, so a newer upstream release
fails no pull request there; the Brain release workflow, weekly and on demand, passes that switch. The same job
fetches the Brain Standard kit at its tag, stops unless the tag is the pinned commit, checks that commit out and runs
the kit's check on `brain/`. <!-- verified-by: tools/verify/verification-readme.test.ts > issue #282: ci.yml checks the brain at its pinned revision and kit commit; the Brain release workflow requires the latest release -->

```sh doc:ci job=project-brain
python3 -I scripts/check-brain.py <evidence>
KIT_TAG=v0.1.3 KIT_COMMIT=d5b15d5d8e2e91adf8562000dd9ea6d16839592d python3 -I <kit>/kit/brain.py check brain
```

How to bump the pin, in one pull request: [verification notes](notes.md#the-shared-brain-pin). <!-- verified-by: tools/verify/verification-readme.test.ts > issue #282: the verification README is a current reference: a checked finding, generated tables and the brain pin as CI runs it -->

## See also

- [Reading a flow recording](flow-recordings.md)
- [How the gates read source code](source-rules.md)
- [Event delivery and persistence](../runtime.md)
- [Verification notes](notes.md)
- [V-7 migration evidence](v7-baseline.md)
