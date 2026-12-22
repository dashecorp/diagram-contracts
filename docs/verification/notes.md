---
title: Verification notes
kind: reference
status: draft
owner: lead
describes: [tools/verify]
---

# Verification notes

This page keeps what the [verification README](README.md) does not hold with a test: the explanations, limits,
history and how-tos that were on that page until issue #282 made it current. It is a draft, so CI does not keep it
from drifting; where the two differ, the README is right.

## Gates: what to look for first

| Check | What to look for first |
|---|---|
| G1 · Modules | An import crosses a module boundary or reaches past its public entry point. Check the [module diagram](../architecture/modules.md). |
| G2 · Layers | A layer imports code or a built-in it cannot use. Check the [layer contract](../architecture/layers.md). |
| C4 · Containers | An app directory with committed files is missing from the diagram, a box names an absent app, or its entry file differs from the code. |
| G3 · Events | The publisher or handler in a module’s manifest differs from the [event diagram](../architecture/events.md). A wiring file requests another component’s publisher. At startup, the app also checks the registered handlers. |
| G4 · Data | SQL uses a table owned by another component, or the gate cannot read the statement. Check the [table owners](../architecture/data.md). |
| G5 · Flows | A pilot recording is missing or its first differing message identifies where execution diverged. Open the corresponding [sequence diagram](../architecture/flows/). |
| G6 · Clones | Two source locations repeat 60 or more normalized tokens. The finding points to the pair. Check the [existing waivers](../../tools/verify/duplicates-baseline.json) for scope and expiry. |
| G7 · Types and tests | Read the strict TypeScript error, C# build diagnostic or failing test assertion. See the [domain policy checks](README.md#g7-domain-policy-checks) for coverage and mutation findings. |
| G8 · Code standards | The report gives the file, line and message. Match the message to a G8 row in the [standards table](../code-standards.md#what-the-gates-check) to find the rule ID and its classification. |
| DOCS · Front matter | Every Markdown page under `docs/` needs non-empty, top-level `title` and `status` keys, the two keys the existing pages already use. Run `node tools/verify/frontmatter.ts` to list the pages without them. It was report-only at first (issue #195); since issue #321 the CI docs checks step runs with `--fail` and fails on any listed page. |
| DOCS · Links and anchors | Run `node tools/verify/repository-links.ts` to check relative links, images and reference definitions in `docs/`, in `brain/` and in the Markdown pages at the repository root. The offline check verifies paths and Markdown anchors and skips external URLs. CI reported findings at first (issue #196); since issue #321 the CI docs checks step fails on any finding. Since issue #424 the check also reads the brain pages and the root pages besides the README: until then a link written there was held by nothing here (the Brain Standard kit's content check holds a record's link to its file, not to its heading, and reads no link of a source page). The kit's own check, its `report` command and `node tools/verify/links.ts`, the command the starter copies, still read the page set only. |
| DOCS · Decision records | Run `node tools/verify/decisions.ts` to check unique decision IDs, reciprocal supersession references and the status of superseded ADRs. Its check in CI's docs checks step fails on a finding since issue #321 (it only reported before, issue #197), and the Tests step fails on the same findings: the decisions log's `decision-ledger` check runs this check (issue #286). |
| DOCS · Generated blocks and line numbers | Run `node tools/verify/generated-blocks.ts --check` to compare generated blocks and find line numbers in prose. CI reported findings at first (issue #198); since issue #321 the CI docs checks step fails on any finding. |
| DOCS · Review dates | Run `node tools/verify/freshness.ts` to list structural problems and overdue pages separately. CI ran in report mode at first (issue #199); since issue #321 the CI docs checks step fails on structural problems, and overdue pages are only listed. |
| DOCS diagrams | Run `node tools/verify/diagrams.ts` to check diagram markers, opening types and closing fences. CI reported findings at first (issue #200); since issue #321 the CI docs checks step fails on structural problems, and overdue reviews are only listed. |
| DOCS · Docs Standard | `node tools/verify/all.ts` fails on these, as the CI docs checks step fails on the rows above since issue #321 (issue #239, decision M168). The `DOCS` line names the page, the front matter line and what to change. See [Docs Standard](#docs-standard) for the keys, the kinds and when a page may say `current`. |


The six always-on DOCS checks above are the Docs Standard kit's, in `tools/docs-kit/` (issue #296, the first step
of moving the Docs Standard into a kit other repositories can copy). Each `tools/verify/<check>.ts` command runs the
kit's check and hands it what only this repository has: the generators (`docs-generators.ts`) and the contract reader
(`contracts.ts`). The pages they read come from `docs-kit.config.json` at the repository root. No kit file imports
anything outside `tools/docs-kit/`; the kit's own test, `tools/docs-kit/import-guard.test.ts`, fails when one does. Each command
names the repository root itself, first prints how many pages it read, and fails when the page set matches no page
(unless the config sets `allowEmpty`). Two of them do not read the config's page set, and their count line says so:
`FRONTMATTER` reads every page under `docs/`, `DECISIONS` the ADRs and the decisions log.

The Docs Standard's own rules moved into the kit too (issue #298, the second step): `tools/docs-kit/standard.ts`
holds them, with `ci-workflow.ts` (the workflow reader), `decisions-ledger.ts` and its `decision-ledger` checker.
What is data comes from the `standard` section of `docs-kit.config.json`: the fields file of the root pages, the root
pages, the workflow, the folders a backticked path and a named test may start with, the run allowlist and the guide
runner. What is code comes from this repository's plugin, `tools/verify/docs-plugin.ts`, through the hooks of
`tools/docs-kit/plugin.ts`: the register's rule ids, the six named checkers of `docs-guide-checks.ts`, the generators
(some load the reviewed TypeScript compiler), the contract reader for a page of kind `contract`, the port contract
helpers' tests and the checker files `enforced_by` may name. `tools/verify/docs-standard.ts` binds the two and keeps its
`--check` and `--write` command. The kit itself never loads TypeScript: a test runs its Docs Standard in a fresh Node
that refuses any module outside the kit.

The third step (issue #300) moved the rest of the Docs Standard's commands into the kit: the declared-scope and
append-only check (`tools/docs-kit/scope.ts`), the evidence step (`evidence.ts`) and the guide runner (`guides.ts`).
`tools/verify/docs-scope.ts`, `docs-evidence.ts` and `docs-guides.ts` stayed as this repository's thin commands, so
`ci.yml` ran the same commands as before; the fourth step (below) switched it. The evidence command takes `--junit`
more than once, and the scenario coverage reaches it through the plugin's `provenTests` hook. The guide runner no longer allows folders: the config's
`standard.run` lists (program, script) pairs, and here it names one script, `tools/verify/dotnet-build-files.ts`, the
one a guide runs. The program is `node` (this Node, never a lookup on PATH); the config refuses every other program
until the kit's security review decides how one would be found. No settings list, path or script may name
`node_modules`, `.git` or `.github` (the workflow excepted). A config that has a `standard` section gives every key in
it, and a config without one runs the always-on checks but not the Docs Standard, so the defaults, this repository's
own paths, apply only where there is no config at all (its test fixtures). Only the kit's own `decision-ledger` may
hold a record; a plugin checker that claims one is refused. The workflow reader also reads the `on:` block (below).

The fourth step (issue #302) gave the kit one command, [docs-kit.ts](../../tools/docs-kit/docs-kit.ts), with the
subcommands `check`, `report`, `scope --event`, `evidence --junit`, `write`, `lock print|check|write` and `--version`,
and a version, 0.1.0, which each command prints first. `ci.yml` now runs it for the declared-scope step, one `report`
step in place of the six report-only steps (each check prints the same lines as before; issue #321 replaced it with
`tools/verify/docs-checks.ts --fail`, which fails on a finding), and the evidence step, and
runs `lock check` before the gates. The kit reads this repository's code through one plugin module the config's
`plugin` key names, [docs-kit-plugin.ts](../../tools/verify/docs-kit-plugin.ts): the pilot plugin with the gates'
contracts, the scenario coverage and the contract reader. That module is the one file outside the kit the command
loads, with the one `import()` whose specifier is not a literal that the import guard allows; the TypeScript
cross-check reads `docs-kit.ts` with that call made inert and proves the scanner refuses it as written. The command
refuses to run without a config file, so a vendored kit never takes this repository's defaults. The kit folder holds
a manifest (`docs-kit.sha256`, one SHA-256 per file) and a lock (`docs-kit.lock`: name, version, the manifest's
SHA-256, source repository and commit), as the brain-site kit does; its tests and their fixtures are not shipped or
locked. The kit's own test copies the kit alone into a new folder with a fixture repository and runs every command
there. The [kit's README](../../tools/docs-kit/README.md) says how to vendor it. The starter now carries the kit byte
for byte, lock included, and its decision log moved to `docs/decisions-log.md`, where the kit reads it.

When investigating a failure, `node tools/verify/all.ts --without worker` shows the design findings and reports how many worker findings it dropped. Run repository commands in the worker VM or CI.

## Docs Standard

These rules are a pilot in this repository, not a published standard; they will change.

Every page under `docs/` starts with front matter (issue #239). The root `README.md` and `PRINCIPLES.md` are held to
the same rules, but GitHub renders front matter as a table at the top of a page, so their keys live in
[docs-standard.json](../../tools/verify/config/docs-standard.json) and the pages themselves must have none. `AGENTS.md`
and `SECURITY.md` are instructions for agents and GitHub's security policy, and the Markdown under `apps/`, `brain/`,
`demo/` and `starter/` follows its own rules, so the standard leaves them out. The rules are the docs kit's
[standard.ts](../../tools/docs-kit/standard.ts), run here through [docs-standard.ts](../../tools/verify/docs-standard.ts), with a broken fixture for each finding in
[fixtures/docs-standard](../../tools/verify/fixtures/docs-standard).

| Key | Value | Rule |
|---|---|---|
| `title`, `owner` | Any text; `owner` is a repository role such as `lead` | `DOCS-fields` |
| `kind` | `contract`, `reference`, `guide`, `decision`, `illustration` or `working-paper` | `DOCS-fields` |
| `status` | `draft`, `current`, `superseded` (with `superseded_by`) or `historical` | `DOCS-fields` |
| `describes` | The paths a reference, guide or illustration describes, as `[a, b]`; each must exist | `DOCS-scope` |
| `enforced_by` | Registered rule IDs, tests named as `"<test file> > <title>"` (see below), or existing checker, test or workflow files (`tools/verify/*.ts`, a test file, `.github/workflows/*.yml`); never a directory, doc or fixture. A current decision takes only rule IDs and named tests | `DOCS-scope`, `DOCS-current` |
| `generated_by` | The generator of a generated reference; it must exist | `DOCS-scope` |

Keys are written once each, and a list goes on one line as `[a, b]`: a repeated key or a YAML block list fails
`DOCS-fields`. Quote an entry that holds a comma, such as a test title: `[G1-scan, "tools/verify/x.test.ts > a, b"]`.

A named test counts when reading its file shows node:test would run it: a `test(` or `it(` call with that exact
title as a string literal, outside comments, templates and regular expressions; at the top level or directly in the
callback of a top-level `describe(`, inside no other block; with no options, or an options object without `skip`
or `todo` (an options variable cannot be read, so it does not count), and the same for the enclosing `describe(`; in a file with no `.skip(` or `.todo(` call.
An `expectFailure` option does not count either: node:test reports such a test as passed when it throws.

Reading the file is a fast pre-check that also runs locally; it cannot see every way a test skips itself. In CI the
evidence is the run itself (issue #250): the Tests step in [ci.yml](../../.github/workflows/ci.yml) also writes
node:test's built-in JUnit report to `$RUNNER_TEMP/node-tests.junit.xml`, and the step after G5,
the docs kit's `evidence` command (its [evidence.ts](../../tools/docs-kit/evidence.ts); this repository's
[docs-evidence.ts](../../tools/verify/docs-evidence.ts) runs the same check), fails (`DOCS-current`) unless every test a current decision
names is in that report, under its file, with no `<skipped>` (skipped or todo) and no `<failure>`. A test that was
renamed, skipped itself at run time, failed, or has subtests (the report lists those as a suite, not a test case) does
not count, and an empty report fails the step. Test code runs before the check and could overwrite the report: like
the other gates, the check catches honest drift, and review catches intent. Only node:test tests can be named: a C# test is proven by the dotnet
job's exact MTP count and the `PARITY-*` rules, so an `enforced_by` entry naming a `.cs` test is refused
(`DOCS-scope`). To run the same check locally, add
`--test-reporter=junit --test-reporter-destination=report.xml` to the test command and run
`node tools/docs-kit/docs-kit.ts evidence --junit report.xml`.

**Declared scope on pull requests.** A current page that names paths in `describes` is asked for whenever a
pull request changes one of them (a directory covers everything under it): the pull request changes the page too,
or its body holds a line that is exactly `docs-confirmed: <page path>`, for example
`docs-confirmed: docs/contract-format.md`, saying the page was read and is still right (`DOCS-scope`,
the docs kit's `scope` command, [scope.ts](../../tools/docs-kit/scope.ts), a `ci.yml` step on pull requests; on a
push to main it does nothing). A draft page claims nothing CI keeps true, so it is never asked for: the step lists each draft whose
paths the pull request changes as `draft, not required` in its log and does not fail on it. Asking for drafts made
one comment-only change ask for four confirmations, which teaches confirming without reading; the step still
does not skip comment-only changes, since telling a comment from code would hide real ones. A page counts as
current when it is current at the head or at the merge base, so a pull request cannot demote a page to avoid it.
The root `README.md` and `PRINCIPLES.md` keep their front matter in `tools/verify/config/docs-standard.json`, so a
change to a root page's entry there counts as changing that page. Superseded and
historical pages are records and are never asked for. The changed paths are `git diff --name-only --no-renames` from the merge base of the base and
head commits, so a rename asks for the pages describing either path. The body is untrusted input: the step passes
only `$GITHUB_EVENT_PATH` to the script, which reads the body from that JSON file and matches it line by line against
the one pattern; it is never placed in a shell command or a `${{ }}` expression, and the check prints only page paths
it read from the repository, never text from the body. The check reads the body of the event that started the run:
after adding a `docs-confirmed:` line, push a commit. Editing the body does not re-run CI, and "Re-run jobs" reads the
old body. An empty confirmation does not count (issue #269): a change to the page counts only when it changes the
text beyond spacing, the front matter's `status:` line, HTML comments and invisible format characters (Unicode
category Cf, such as a zero-width space, a word joiner or a byte order mark). An edit of only those, a demotion such as
`current` to `draft` included, leaves the page asked for, and the message and the log say the page has no change in
the text beyond spacing, status or invisible characters; for a root page the same holds for its entry in the docs
config, where a change to `status` alone does not count. A `docs-confirmed:` line that names no page, or a page the pull request does not ask for,
confirms nothing, and the log counts such lines without printing them. A real change is still the author's word that
the page was checked, the same as a body line, and review judges it. A path in `describes` or `enforced_by` is written
in normal form (relative, no `.` or `..` segment, no `//`, no trailing `/`; `DOCS-scope`), so a directory is compared
as a plain prefix and cannot be written a second way that the comparison misses. The root `README.md` describes only
what it states facts about (the `package.json` commands, the two apps' entry files, `all.ts`, the .NET build-file gate
and the expected test count), and `PRINCIPLES.md` the starter README and the ADRs and flow-recording page it links,
so an ordinary pull request does not have to re-confirm them.

A page may say `current` only when CI keeps it from drifting (owner decision M168, `DOCS-current`):

- a **contract** under `docs/architecture/` whose every diagram is one a gate fails on: a contract named in the
  library policy (G1-G4 and the lending components), the containers chart, or a flow whose page says `pilot: yes`
  (G5 fails a run only for pilot flows, so the other flows stay `draft`);
- a **decision** whose `enforced_by` names only what keeps each of its claims true: rule IDs that fail CI (not
  `DOCS-frontmatter`, `DOCS-links`, `DOCS-generated`, `DOCS-line-numbers`, `DOCS-freshness` or `DOCS-diagrams`,
  which the kit counts as report-only even where CI runs them with `--fail`, as here since issue #321) and tests by file and title. A checker or workflow file only says where a check
  lives, not that it covers the decision, so a current decision may not name one. A claim nothing enforces is said
  in the ADR's text (for example ADR 0002's Java rows), or the ADR stays `draft`;
- a **reference** whose `generated_by` generator is listed in `docs-standard.json` with the exact pages its `--check`
  compares and its exact command, when the line under the page's title is the generator's "Generated by ... Do not
  edit; regenerate it." stamp and `ci.yml` has a live step `run:` with that command (the
  [repository map](../repo-map.md)), or, for a page `docs-standard.ts` writes whole, the live all.ts step, which compares
  every line of it (the [code standards](../code-standards.md)). A step or job with any `if:` or `continue-on-error:` is not live: the check does not evaluate expressions, so it trusts none.
  Nor is any step of a workflow that does not run on every pull request (issue #300): it needs a `pull_request`
  trigger with no `paths:`, `paths-ignore:`, `branches:` or `branches-ignore:` filter, whose `types:`, if given, keep
  opened, synchronize and reopened, and no `paths:` or `paths-ignore:` filter on `push`; any form of `on:` the reader
  does not know counts as not running;
- a hand-written **reference** whose every prose block is generated or ends with a `verified-by` marker naming a test
  that asserts it (below, `DOCS-verified`).

The generators map is proven, not believed: a test in `docs-standard.test.ts` copies the repository, changes each
page a generator lists (inside each generated block, or at the end of a stamped page), runs the generator's `--check`
and expects it to fail naming that page, so the map cannot list a page its check never compares.

Numbers and tables are generated, never typed. A `<!-- generated:NAME -->` block on any page the standard covers,
the root README and drafts included, must name a known generator, be closed and match what the generator writes now
(`DOCS-blocks`); all.ts fails on a stale block, and `node tools/verify/docs-standard.ts --check` runs the same check
alone. The map lists `docs-standard.ts` with the pages that hold blocks and the page it writes whole. The README's
[evidence paragraph](../../README.md#evidence-so-far) is the `worker-evidence` block: it sums jobs, requests, cost,
first-pass lines and the rate per 100 lines from the job ledger and first-pass table in
[worker-records.md](../experiments/worker-records.md), and fails its block if the phase summary there disagrees.

**Code standards, written whole (issue #275, slice 4c).** [Code standards](../code-standards.md) is a current
generated reference with no hand-written line: `docs-generators.ts` writes the whole page, front matter included.
It has one row per registered rule (its id, gate and kind from `tools/verify/engine/rule-register.ts`, its rule and
motivation from `tools/verify/config/rule-notes.json`) and the compiler options `tools/verify/tsconfig.json` turns on,
after checking that `npm run typecheck` runs tsc with that file. Its stamp holds the sha256 of those files and
`package.json`, read with LF line endings. Any line that differs from what the generator writes now (a hand edit, a
stale stamp or a stale row; line endings aside) fails all.ts (`DOCS-blocks`) at the first differing line;
`node tools/verify/docs-standard.ts --write` writes the page again. Because all.ts compares every line of a page the
Docs Standard writes whole, the live all.ts step of `ci.yml` keeps such a page current (`DOCS-current`) as a step
running `docs-standard.ts --check` would. That holds only for those pages: another page the map lists under
`docs-standard.ts` has only its blocks compared in all.ts, so it needs the `--check` step itself to be current. The
hand-written review checklist moved to its own page, [review checklist](../review-checklist.md), a draft guide:
review enforces it, not CI.

**Guide steps (issue #252, slice 3).** A guide's fenced block says what CI does with it through the second word of
its info string, `<language> doc:<role> [key=value ...]`; GitHub reads only the first word, so the page renders the
same (`DOCS-guide`, rules in the kit's [standard.ts](../../tools/docs-kit/standard.ts), a broken fixture for each finding
in [fixtures/docs-standard-guides](../../tools/verify/fixtures/docs-standard-guides)):

| Role | What CI does |
|---|---|
| `doc:run` | Runs each line as written; each must exit 0. Options `cwd=<directory>` and `timeout=<seconds>` (60 by default, at most 120) |
| `doc:output` | Directly after a `doc:run` block: the text the run printed, compared exactly, or with `match=lines` each line printed in order |
| `doc:ci` | A command CI runs in `ci.yml`; matched in all.ts, never run. Options `subset`, `job=<id>` and `cwd=<directory>` (below) |
| `doc:server probe=<name>` | Starts a long-running command and runs a named probe against it; no probe is registered yet (slice 3e) |
| `doc:check=<name>` | The block is checked by a named checker: the kit's `decision-ledger` or one of this repository's in [docs-guide-checks.ts](../../tools/verify/docs-guide-checks.ts); also a comment `<!-- doc:check=<name> -->` on its own line right before the paragraph or table it checks |
| `doc:illustrative` | Not run: only on a `mermaid` diagram with its `%% illustrative:` review marker |

A `doc:run` line is one program and its arguments, with no shell: any of ``| & ; < > $ \ ` ( ) { } * ? ~`` (inside
quotes too), a comment or an environment assignment is refused. It is either `node <script> [arguments]`, the script a
file inside the repository named relative to the block's directory that the run allowlist (`standard.run` in
`docs-kit.config.json`) names exactly, never one under `node_modules`, `.git` or `.github`, or `npm run <script>`,
which the runner expands from `package.json` to such a line and runs from the repository root.
`npm test` is refused (it would run the runner), and so is every other program (`dotnet`, `git`, `npm ci`, `curl`): those
belong in a `doc:ci` block, which CI matches and never runs. A block of a command language (`sh`, `bash`, `console`,
`powershell` and the like) is `doc:run`, `doc:ci` or `doc:server`, never illustrative. A reference takes only `doc:ci`
and `doc:check=` (it runs nothing); no other kind takes a role.

The tagged blocks of draft guides are checked and run too (Q2), so a guide is proven before it says `current`. A
`current` guide also tags every fence, puts no command in inline code (a span starting `node`, `npm`, `npx`,
`dotnet`, `git`, `bash` or `sh` and a space) and has at least one `doc:run`, `doc:server` or `doc:check=` step
(`DOCS-current`). Prose facts outside the blocks are held by declared scope (Q10).

**Checkers (issue #256, slice 3c).** A checker holds a snippet to this repository's code, never a copy of it.
`event-envelope` takes a `json` block: the object has exactly the fields `newEvent()` returns (the same fields the
`DomainEvent` type declares and the C# `OutboxJson` writer writes, or the check fails first), each of the declared
type (`string`, a whole `number`, `string | null`, an object for `payload`), `schemaVersion` equal to the version
`newEvent()` publishes, a `type` some module manifest publishes (read by the G3 manifest reader), and payload keys
that are a subset of the publisher's payload type (`export type <event>` in a module's `domain/events.ts`): the page
may abbreviate the payload, never add or misspell a key, and an event with no such type cannot be the example.
`contract-markers` takes the paragraph after its marker: each `%% ...` inline code span is read by the contract
reader (`extractContracts()`) in a minimal diagram (`%% contract:` then `%% test:` as a sequence diagram, otherwise a
flowchart), and a page the paragraph links to must hold a contract with that name (and flow). all.ts refuses an
unknown name, a checker on the wrong kind of snippet and an empty one; the check itself runs as the guide's step in
the Tests step, so the evidence step requires it passed. A verifier module never imports app code, so
docs-guides.test.ts hands `newEvent()` to the runner. [Writing a contract](../contract-format.md) is the first
current guide: its two steps are these checks.

**CI commands (issue #258, slice 3d).** Each line of a `doc:ci` block must be a command a live step of `ci.yml` runs
(a step that, like its job, has no `if:` and no `continue-on-error:`, in a workflow that runs on every pull request). The workflow is read, never run: one-line and
multi-line `run: |` scripts alike are split into commands (quotes removed, `\` continuations joined, comments and
here-document bodies skipped, a new command at each newline, `;`, `&&`, `||` and `|`). A line matches a command when
the words are the same; with `subset` (Q3), when the program is the same and every other word of the line appears in
CI's command in order, so a guide can leave out flags CI adds. The working directory must be the same: the step's
`working-directory` (or its job's or the workflow's default) against the block's `cwd=` (the repository root without
one); after a `cd` in the step, no command matches. `job=<id>` narrows the match to one job. A variable the line sets
(`NAME=value command`) must be set to that value in CI, by the command or by the step's, job's or workflow's `env:`.
`npm test` and `npm run <script>` also match the package script they run, read from `package.json` (refused when npm
would also run a `pre` or `post` script). A program CI runs by path matches its name (`dotnet` for
`"$RUNNER_TEMP/dotnet/dotnet"`), and a `<name>` placeholder matches a CI variable or expression and the path segments
after it (`<artifacts>` for `$RUNNER_TEMP/artifacts`), never literal text. A trailing `# comment` is prose. A CI
command that may not run, or may fail without failing the step, never stands for a line: one after `&&` or `||` (and
the rest of its pipeline), one sent to the background with `&`, and one in or opening a subshell, a `{ ...; }` group, a
function or an `if`/`while`/`until`/`for`/`case` block; a guide line must itself be one plain command. A program name
stands for a program CI runs by path only under a variable (`$RUNNER_TEMP/...`), not for any path ending in that
name. A `subset` line must show each of `--dry-run`, `--help`, `--version`, `-n`, `--check` and `--write` that CI
passes, since those change what the command does. The workflow is read, not evaluated: a `${{ }}` expression, a
matrix value or a variable set earlier in the script is compared as written, so a placeholder or an exact word is
the only way to match one. The
[root README](../../README.md#commands) is current on these blocks and one `doc:run` step; ci.yml is unchanged (Q11).

all.ts only reads the roles; it never runs a block. The steps run in ci.yml's Tests step:
[docs-guides.test.ts](../../tools/verify/docs-guides.test.ts) defines one test per step, titled
`<guide> step <n> (<role>)`, and the kit's [guides.ts](../../tools/docs-kit/guides.ts), through
[docs-guides.ts](../../tools/verify/docs-guides.ts), runs each line as this Node
(`process.execPath`, with `--disallow-code-generation-from-strings`, never a lookup on PATH), with PATH as its only
environment variable, within the timeout (the process group is killed after it) and with at most 1 MiB of output. The
evidence step then requires every step of every draft or current guide to be passed in the run's JUnit report
(`DOCS-guide`), so a step the runner skipped fails as surely as one that broke. A step that writes into the checkout
fails the check job at the clean-checkout proof before G5. The test's own timeout or a cancelled run kills the step's
process group too; a grandchild that leaves the group (`setsid`) can outlive its step until the job ends, as anything
a test file starts can. `npm run <script>` is refused when `package.json` also has `pre<script>` or `post<script>`,
which npm would run and the runner does not.

A pull request that changes only Markdown can still run repository scripts with arguments written in that Markdown.
So the pull request's declared-scope step (the docs kit's `scope` command, its
[scope.ts](../../tools/docs-kit/scope.ts)) prints, under the
heading "DOCS guide steps this pull request runs", every `doc:run` line the pull request adds or changes against the
merge base (guide, line, command, control characters shown as `?`), and, when `package.json` changes, every
`npm run` line with the script it now expands to. Reviewers read that list in the check job's log. Run one guide's steps locally with
`node --test --test-name-pattern="^docs/x.md step" tools/verify/docs-guides.test.ts`.

**Verified references (issue #271, slice 4a).** A hand-written reference states facts, so each statement names the
test that asserts it: a marker `<!-- verified-by: <test file> > <title> -->` at the end of the paragraph, list item
or table row (in a row's last cell or after its closing `|`), on one line, with one space after `<!--` and after the
colon. A block may end with several markers when it states several facts. The test is named as in `enforced_by`: a
`.test.ts` or `.test.mjs` file under `apps/`, `scripts/`, `tools/` or `demo/`, outside fixtures, and the exact title of
a test node:test would run (the same reading as above); a C# test cannot be named. A `current` hand-written reference
needs every paragraph, list item and table row either inside a generated block or ending with a marker. A line of
only code spans is content and needs one too. Exempt are headings, thematic breaks, a table's delimiter row, its
header row when the table has body rows (a table of a header alone states a fact, so its header needs a marker), and
blocks of HTML comments only. A line that only links is exempt when each link's text is its target's file or
directory name (with or without the extension) or the linked page's `title`, and its target is a relative path inside the
repository (not a URL); other link text can state a claim. Also exempt is exactly one paragraph or table after a `<!-- doc:check=<name> -->` marker
(blank lines between them skipped), the snippet its checker holds. The exemption ends at the first blank line after
that block, and at a heading, list item, fence or generated block before it. A table row is written with a leading
`|`: a delimiter row without one is refused, so each row is read as a row. A superseded or historical reference is a
record: its blocks take no `doc:` role, as before. It needs at
least one marker (`DOCS-current`), tags every fence `doc:ci` or `doc:check=` and puts no command in inline code
(`DOCS-guide`). As with draft guides (Q2), the markers of a **draft** reference are checked too: a malformed marker
(`verified_by`, no space, no title, not a test file, spread over two lines), one that does not end its block, or one
naming no test that runs fails `DOCS-verified` on any draft or current reference, but a draft need not mark every
block. In CI the evidence step requires each marker's test passed in the Tests step's JUnit report (`DOCS-verified`),
as for a current decision's tests, and a reference's `doc:check=` blocks run as steps like a guide's. The marker says
which test holds the statement; whether the test really asserts it is for review, as with `enforced_by`. Fixtures:
[fixtures/docs-standard-references](../../tools/verify/fixtures/docs-standard-references) (its test file is stored as
`x.test.ts.txt` so CI never runs it in place). [Reading a flow recording](flow-recordings.md) is the first current
reference: its two G5 commands are `doc:ci` lines (`--app node=full` in the check job, `--app dotnet=full` in the
dotnet job) and each statement ends with the `flows.test.ts` (or app) test that asserts it. Other hand-written
references stay `draft` until each block is verified.

**The Java reference's coverage (issue #273, slice 4b).** [Java reference](../java-reference/README.md) is current:
its hand-written scenario table follows a `<!-- doc:check=scenario-table -->` marker, so the checker holds it and it
needs no marker of its own. The checker requires rows S1, S2, ... in order, each with its header's cells and none
empty or a placeholder (TBD, TODO, -, ?, n/a), and no Node or C# test title citing a scenario the table lacks. The
owner-approved rows are pinned by their count, last id and SHA-256 (each row's trimmed cells) in
`tools/verify/config/scenario-table.json`: a deleted row, a renumbered table or an edited cell fails until the pin
changes in the same pull request, where review sees it. The checker does not hold a row's text to the Java or to the
port's behaviour, and CI does not check who approved the pin. Under it, the `scenario-coverage` generated block lists, per scenario, the tests
that cite it: a test cites a scenario when its title starts with the id, alone or among other ids before the first
`: ` (`S18/S19/F2: ...`), and `S4-S12` cites each id in it. Node titles are read as the parity gate reads them, C#
DisplayNames as literals ([scenario-coverage.ts](../../tools/verify/scenario-coverage.ts)). A scenario no title cites
shows `none`. A stale block, or a title citing a scenario the table lacks, fails all.ts (`DOCS-blocks`), and the
evidence step requires every Node test the block lists passed in the Tests step's JUnit report (`DOCS-blocks`). C#
tests are listed but not proven one by one: the dotnet job writes no JUnit report, and its Test step fails unless every
C# test passed and none was skipped, at the count in `tools/verify/expected-tests.json`. The findings F1 to F14 moved
to a dated record, [findings.md](../java-reference/findings.md) (`historical`). Fixtures:
[fixtures/scenario-coverage](../../tools/verify/fixtures/scenario-coverage) (its test files are stored as `.txt` so CI
never runs or builds them in place).

**Event delivery (issue #278, slice 4d).** [Event delivery and persistence](../runtime.md) is current. Its table of
what the Node commons face exports is the `commons-exports` generated block
([commons-exports.ts](../../tools/verify/commons-exports.ts)): one row per name `apps/node/src/commons/index.ts`
exports, in export order, with its kind, its module and, for an object type, its members. The face may only re-export
whole modules (`export * from './<module>.ts'`). Each module is read through the gates' own token stream, so a comment,
a string or template text is never read as code, and an `export` counts wherever it stands (after a byte order mark,
indented, or after another statement on its line). A face line of another form, an `export` that is not a top-level
`export type|function|class|const <name>` (`export default`, `export enum`, `export { ... }`, one inside a block) or a
name two modules export fails the generator instead of leaving a name out, and a stale block fails all.ts
(`DOCS-blocks`). A test also holds the table's values to what the module exports at run time. The retry numbers follow
a `<!-- doc:check=delivery-attempts -->` marker: every "N attempts" or "attempt N" in that paragraph must be the
number both entry points set (`MAXIMUM_DELIVERY_ATTEMPTS` in `apps/node/src/main.ts`, `MaximumDeliveryAttempts` in
`apps/dotnet/src/Library/Main.cs`) and the dispatcher tests' own dispatcher uses, each entry point must pass its
constant to its dispatcher, every list of delays before `ms` must be the backoff both dispatchers compute for one
handler's attempts after its first, and the C# dispatcher's exponent cap must leave room for the last delay; sources
that disagree fail the step. Every other statement ends with a `verified-by` marker naming the Node test that asserts
it. A marker may also name a port contract test by the title one instance gives it, such as
`SQLite lending outbox: due() skips a sent row` in `apps/node/test/support/port-contracts.ts`. It counts when that
helper, under an app's `test/` directory, calls ``test(`${name}: due() skips a sent row`, ...)`` directly in an
exported function, not skipped; the evidence step then requires exactly that expanded title passed under that file in
the JUnit report, as node:test reports it. Statements no test holds
were dropped or reworded; the J06 rulings and the limits recorded at J05 moved to a dated record,
[runtime-j06.md](../runtime-j06.md) (`historical`), and the test layers to [Test layers](#test-layers) below. Fixtures:
[fixtures/runtime-reference](../../tools/verify/fixtures/runtime-reference) (its source and test files are stored as
`.txt` so CI never runs, builds or type-checks them in place).

An illustration is never current. A working paper (a plan, review, experiment or security
review) is `draft` while open and `historical` once closed, and never current. In a current page, every relative link
and every backticked path of two or more segments that starts with `./` (read from the repository root) or with a
top-level folder git tracks (`apps/`, `tools/`, `demo/` ...) must exist (`DOCS-exists`); code blocks are not read.

## Reading a CI log

The `Java extractor toolchain` job gates `apps/java`, checks the reviewed Temurin archive, compiler version and tree API, compiles the fact reader with no javac plugins and compares the Java modules with the modules diagram (ADR 0009), with its negative controls: broken fixtures and a planted annotation processor and plugin that must not run. It then checks the compiled classes, and runs the pinned Java tests with the JUnit console as `nobody` with no network, at the exact count in `tools/verify/expected-tests.json`, with fixtures that must each fail the run. Its last step, `Flows (G5)`, compares the Java app's pilot flow recordings with the diagrams, from copies the test run made out of its namespace. [JDK review](../security/java-toolchain-review.md) · [JUnit and sqlite-jdbc review](../security/junit-sqlite-jdbc-review.md)

Open the failed job’s log. In `check`, look for the secret scan, architecture gates, strict types, Node tests or flow comparison. In `dotnet`, the build-file gate verifies the protected inputs before the SDK builds the test project. The job then checks the exact test count and compares the C# recordings. Both jobs must pass on the reviewed commit before merge. The worker VM runs the full suite with `repo-tool check all`. [CI workflow](../../.github/workflows/ci.yml) · [Reviewed build policy](../../tools/verify/config/dotnet-build.json)

## Review dates for hand-maintained pages

Add `checked_on` and `review_by` when a page's claims need a human check against their sources; the check starts when
a page has either key.
The scan covers `docs/`, the root README and `AGENTS.md`. In `AGENTS.md` the dates cover
“Where the work stands.”

- `owner` names the repository role responsible for the review, such as `lead`. Every page has one under the
  Docs Standard.
  [CODEOWNERS](../../.github/CODEOWNERS) identifies the repository's merge authority.
- `checked_on` is the recorded date the page was checked against its sources.
- `review_by` defaults to 30 calendar days after `checked_on` for status pages and 90 for reference
  pages. Use `YYYY-MM-DD` for both dates. A page becomes overdue the day after `review_by` in UTC.

`--fail` exits with status 1 only when review metadata is incomplete, a date is invalid, or
`review_by` precedes `checked_on`. Overdue pages are always report-only.

On Mondays at 06:00 UTC, the [freshness workflow](../../.github/workflows/docs-freshness.yml) uses
`--json` to open or update one issue titled **Docs past their review date**. The report includes
overdue pages and illustrative diagrams. To clear an entry, check it against its sources, correct
any outdated claims, and update `checked_on` and `review_by`. The next run closes the issue with a
comment when the list is empty. The workflow can also run on demand from the default branch.

## Diagram markers

The diagram check scans fenced Mermaid blocks in `docs/` and all root Markdown pages.
Gated contracts use `%% contract: <id>` as specified in the [contract format](../contract-format.md).
For other diagrams, add a single comment inside the block using this field order and spacing.

`%% illustrative: owner=lead; checked_on=2026-11-26; review_by=2027-02-24`

Use the same calendar dates and UTC overdue rule as page reviews. The owner is `lead` or `owner`.
Schedule the review 90 calendar days after `checked_on`, or earlier if needed. Base `checked_on`
on a recorded review or check the diagram against its sources before setting it.
Overdue diagrams are report-only, including with `--fail`. The weekly issue gives the comment's line.

## Generated blocks and source references

Put each marker on its own line. Use the same generator name in both markers and leave the body to
the generator. Keep blocks separate.

```markdown
<!-- generated:rule-kinds -->
<!-- /generated:rule-kinds -->
```

- `rule-kinds` counts design and worker rules in the register.
- `architecture-flows` counts the sequence diagrams and their pilot flags using the G5 reader.
- `domain-policy` reads the coverage threshold and mutation scenarios from the policy used by G7.
- `worker-evidence` writes the root README's evidence sentence from the job records (see [Docs Standard](#docs-standard)).
- `scenario-coverage` lists the tests whose titles cite each scenario of the Java reference (see [Docs Standard](#docs-standard)).
- `commons-exports` lists what the Node commons face exports, with the members of each object type (see [Docs Standard](#docs-standard)).
- `verification-gates` and `ci-steps` write the gate table and the list of CI steps on the [verification README](README.md) (issue #282).

Run `node tools/verify/generated-blocks.ts --write` after changing those inputs. It rewrites stale
blocks in place and exits with an error if findings remain. In CI the docs kit's `report` step only reports it;
all.ts fails on a stale block through `DOCS-blocks`. For a table, place the markers
around the whole generated table, including its header.

Use source symbols or Markdown headings in prose. The check scans the root README and `docs/` for
file-and-line references and numbered line phrases. It skips fenced examples, inline code, generated
blocks, front matter, HTML comments and URLs to other repositories. For a historical citation that needs its original line number, add
`<!-- allow-line-number: reason -->` on the same line, with a reason that identifies the record.

## Decision records

ADRs in `docs/adr/` use the four-digit number at the start of the filename, and decisions in
`docs/decisions-log.md` use the D-ID in the first table cell. Use either ID form when referring
to a record in either document.

- In ADR front matter, add `supersedes: [0001, D1]` to name one or more old decisions and
  `superseded_by: D2` to name the decision that replaces this one. Start the old ADR's
  `status` with `superseded`, including for partial changes.
- In the log, append `<br>**Supersedes D1, 0001**`, `<br>**Superseded by D2**` or
  `<br>**Superseded in part by D2 (scope)**` to the **Decision** cell. A `Supersedes` or
  `Superseded in part by` marker can end with a parenthesized scope before the closing bold delimiter; a full
  `Superseded by` takes none. Separate IDs with a comma and space.

Update both records together. The check reads these markers and front matter keys. Historical prose
in the log can still explain which part changed.

The log is append-only (issue #286): on a pull request a new row goes after the last one, and an existing row only
gains a `Superseded by` marker. The rule and the checks that hold it are on the [decisions log](../decisions-log.md)
itself.

## G5: how a flow is compared

Both recordings start at the HTTP request when the diagram includes one. G5 reports the first mismatch with the expected and recorded messages. For example, when a hold publishes an event to two handlers, either handler may receive that publication first. Both deliveries must finish before the next publication starts. The flow test also checks which patron holds the book at the end. [Duplicate-hold diagram](../architecture/flows/duplicate-hold.md) · [Log format and comparison rules](flow-recordings.md)

<a name="making-sure-the-tests-match-the-diagrams-all-three-apps"></a>

### Where the recording comes from

The Node and C# applications write their own recordings during the tests. CI compares the recordings after testing. Each pilot diagram needs a log for each app. The Java original is a reference for the ports. [Flow comparison tests](../../tools/verify/flows.test.ts)

## The shared brain pin

[brain/references.json](../../brain/references.json) pins the shared engineering brain to one commit. On every pull request, the `project-brain` job checks the project records against that pinned commit only, so a new upstream release does not fail unrelated pull requests. On Mondays at 06:00 UTC, and on demand from the Actions tab, the [brain release workflow](../../.github/workflows/brain-release.yml) runs `scripts/check-brain.py --require-current-release`. It fails, and says so in its run summary, when a newer release exists. It opens no pull request, because it has no write token.

The `project-brain` job, and the site workflow's `gather` job before it writes any page, also run the Brain Standard kit's `check brain` on `brain/`: its content check (instruction-like text, personal data such as email addresses, phone and account numbers) over the records, every cited local source, `brain.json` and the brain's root Markdown files, plus the generated map and the local links. Both fetch [dashecorp/brain-standard](https://github.com/dashecorp/brain-standard) at tag `v0.1.3` with no credentials and run the kit only if the tag is commit `d5b15d5d8e2e91adf8562000dd9ea6d16839592d`. Run it locally from the repository root with `python3 <brain-standard clone>/kit/brain.py check brain`.

To bump the pin, in one pull request:

1. Clone the mirror (`git clone --bare https://github.com/dashecorp/shared-engineering-brain.git ../engineering-evidence.git`) and read the release tag from the failed run, or from the `## Release` section of the mirror's `CHANGELOG.md`.
2. Set `revision` in `brain/references.json` to the commit that tag points to (`git -C ../engineering-evidence.git rev-parse <tag>^{commit}`).
3. Move both shared review links in [brain/README.md](../../brain/README.md), the diagram's `click review` target and the reader link, to the same commit.
4. Run `python3 scripts/check-brain.py --require-current-release ../engineering-evidence.git`. If a record's citation no longer matches the pinned review, the error names the record and the reference; update the citation from the pinned record. If it says the pinned commit is not in the mirror clone, clone the mirror again; if it says `brain/references.json` declares no alias, declare it or fix the reference. The checker never prints git's own error output.

## Who may change a contract

If a feature intentionally changes a dependency, event, table owner or flow, change the diagram in the same PR as the code. A contract change needs the owner’s agreement and an independent AI review. [Architecture decisions](../adr/0004-diagrams-are-the-contract.md)

## Test layers

| Layer | Scope | Database |
|---|---|---|
| Domain | One aggregate or policy; no I/O | none |
| Application | One use case through its ports, in-memory adapters | none |
| Module | A module through its `index.ts` | SQLite, temporary file |
| Flow (G5) | Several components; real bus, outbox and dispatcher | SQLite |
| HTTP | Patron profile routes over `node:http` | SQLite |
| Gates | G1–G4, G6 and G8 (all.ts) against `src/` and their fixtures; G5 compares the flow recordings and G7 is the type check and these tests | — |

Every ported test names its Java source in a comment.

## Reference

| When you need… | Read |
|---|---|
| <a name="contract-grammar-v1"></a>The accepted diagram syntax | [Contract grammar](source-rules.md#contract-grammar-v1) |
| <a name="source-layout-what-g1-and-g2-read"></a>Where to put a Node file | [Source layout](source-rules.md#source-layout-what-g1-and-g2-read) |
| <a name="the-c-app-p9-6"></a>C# layout, test permissions or test-name parity | [The C# app](source-rules.md#the-c-app-p9-6) |
| <a name="code-shapes-g3-and-g4-read"></a>Manifest and SQL examples | [Code shapes G3 and G4 read](source-rules.md#code-shapes-g3-and-g4-read) |
| <a name="event-delivery"></a>How a failed handler retries | [Event delivery](../runtime.md#event-delivery) |
| <a name="commons-bus-outbox-dispatcher"></a>How receipts prevent duplicate effects | [Bus, outbox and dispatcher](../runtime.md#commons-bus-outbox-dispatcher) |
| What the SQLite adapters refuse | [SQLite adapters](../runtime.md#sqlite-adapters) |
| <a name="sqlite-and-the-pilot-slice-j06"></a>Who owns the transaction for a hold | [Who opens the transaction](../runtime.md#who-opens-the-transaction); the J06 rulings are a [dated record](../runtime-j06.md) |
| <a name="concurrency-two-different-tests"></a>How the tests reproduce a duplicate hold and SQLite writer contention | [Concurrency tests](../runtime.md#concurrency-two-different-tests) |
| Which tests use a real database | [Test layers](#test-layers) |

The [V-7 evidence](v7-baseline.md) records how the configurable gates were checked against the originals.
