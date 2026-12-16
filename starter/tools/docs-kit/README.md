---
title: Docs kit
kind: reference
status: draft
owner: lead
describes: [tools/docs-kit]
---

# Docs kit

The Docs Standard as one folder of code: the checks that hold a repository's docs to the
[Docs Standard](https://www.dashecorp.com/rig/docs-standard.md) (v0.1.1, a pilot) in CI. A doc may say it is
`current` only when CI has a mechanism that keeps it true; the kit reads the docs, the workflow and the test reports
and fails a pull request whose docs claim more than CI holds.

- **Version:** 0.2.0-pre. Every command prints it first; the lock records it.
- **Runtime:** Node 24 (tested on 24.22.3), which runs the `.ts` files by stripping their types. No package, no
  build step, no install: the kit imports only `node:` built-ins and its own files.
- **Canonical copy:** `tools/docs-kit/` in dashecorp/diagram-contracts, where every fix is made and `tsc --strict`
  runs on it. Other repositories vendor a copy at a pinned commit (below).

## Compatibility

| Kit | Docs Standard guide | Node | Python |
|---|---|---|---|
| 0.1.0 | 0.1.1 | 24.22.3 | never started |
| 0.1.1 | 0.1.1 | 24.22.3 | only through `standard.interpreters.python3`: an absolute path, its real path and its exact `--version` output, checked before every run, started with `-I -B`; tested with `/usr/bin/python3` -> `/usr/bin/python3.12`, `Python 3.12.3` (ubuntu-24.04) |

Kit 0.1.1 starts Python, so a consumer re-pins to it only after the security re-review of condition C8 approves it
(`docs/security/docs-kit-review-0.1.1-changes.md` lists what that review covers).

### 0.2.0-pre release notes

The prerelease adds record types, Diataxis form, MADR decision status and lifecycle.
For one version, pages can keep the complete v0.1 field set. Migrate one page at a time,
including pages whose fields live in the repository's JSON sidecar.

| v0.2 field | Required | Values |
|---|---|---|
| `title`, `owner` | Always | Page title and responsible person or team |
| `type` | Always | A type in the mapping below or in `standard.types` |
| `lifecycle` | Always | `draft`, `active`, `archived` |
| `description` | Optional | Text |
| `form` | Optional | `tutorial`, `how-to`, `reference`, `explanation` |
| `status` | Required and allowed only on an `adr` | `proposed`, `accepted`, `rejected`, `deprecated`, `superseded` |
| `superseded_by` | On a superseded ADR or an archived page with a replacement | Successor path or decision ID |
| `audience` | Optional | `human`, `agent`, `both` |
| `maintenance` | Optional | `manual`, `generated` |
| `compliance_refs` | Optional | List of register entry IDs, e.g. `[A1, A2]` |
| `checked_on`, `review_by` | On an active page marked manual | Dates in `YYYY-MM-DD` format |
| `describes`, `enforced_by`, `generated_by` | As required by the existing checks | Paths described, enforcement targets, generator |

| v0.2 type | Checks inherited from v0.1 |
|---|---|
| `adr` | `decision`. Use `status: accepted` when migrating a v0.1 decision. |
| `guide`, `runbook` | `guide` |
| `reference`, `contract`, `illustration`, `working-paper` | Corresponding v0.1 kind |
| `architecture`, `use-case`, `security`, `register` | `reference` when `describes` is present. Otherwise only general page checks apply. |
| `proposal`, `research`, `postmortem` | `working-paper`, which cannot be current |
| Repository-registered type | General page checks, including scope for any declared paths |

The checks read `draft` as v0.1 draft and `active` as current. An archived page with a
successor corresponds to superseded, and one without a successor to historical.
ADR status records the decision independently of the page's lifecycle.

A page with `kind` is read as v0.1, even when it carries other keys such as an older `type` or `audience`.
A page with both `kind` and `lifecycle` fails `DOCS-fields`: it must be one vocabulary or the other.

## Check inventory (v0.2)

Set `standard.inventory` in `docs-kit.config.json` to the repository-relative path of a reviewed JSON file,
for example `"inventory": "docs-claims.json"`. Omit the setting to keep the v0.1 check selection and output.
The inventory can bind checks to any standard page, including root and nested pages with sidecar fields.

```json
{
  "version": 1,
  "claims": [
    { "page": "docs/loans.md", "check": "contract-diagram", "target": "loans" },
    { "page": "docs/quickstart.md", "check": "guide-steps" },
    { "page": "docs/quickstart.md", "check": "describes", "target": "bin/library.mjs" },
    { "page": "docs/limits.md", "check": "generated", "target": "loan-limits" },
    { "page": "docs/limits.md", "check": "verified-by", "target": "tests/loans.test.ts > rejects a sixth loan" },
    { "page": "docs/adr/limits.md", "check": "enforced", "target": "LOAN-limit" }
  ]
}
```

| Check ID | Target | What must pass |
|---|---|---|
| `contract-diagram` | Name after `%% contract:` in a Mermaid fence | The fence passes the diagram checker and the plugin's `contractReader`. On a current contract, the plugin's page-level contract check also applies when provided. |
| `guide-steps` | Omit, or use `"steps"` | The page has a runnable step. Its guide blocks pass validation and every runnable step passes in the configured guide runner's JUnit report. |
| `describes` | One path in the page's `describes` field | The path is in normal form and exists in the repository. |
| `generated` | Generator ID in a generated block | Every matching block equals the plugin generator's output. A `generatedCommands` block requires a passing guide runner case. A claim can also bind `generated_by` to the plugin's whole-page comparison. |
| `enforced` | Rule ID or full `<file> > <title>` in `enforced_by` | The enforcement checker resolves the rule ID and rejects report-only rules. A named test must have a runnable definition and passing JUnit evidence. |
| `verified-by` | Full test reference as written in the marker | The marker ends the prose block, names a runnable test and has passing evidence from that test's runner. |

| Rule ID | Failure |
|---|---|
| `DOCS-inventory` | Invalid or duplicate claim, missing or out-of-scope page, missing target, failed check, missing run, undeclared target or contract page without a claim. |

`check` compares the file and the pages in both directions. Each listed claim must find its target and pass.
Each marked contract diagram, runnable step set, described path, generated block, verified-by marker and current
decision's enforcement entry needs a matching claim. A `type: contract` or `kind: contract` page needs at least one.
One claim covers all occurrences of its target on that page. Keep marker changes and their inventory edits together
for review. Current guides still require a role on every fence and forbid inline commands. Every non-exempt prose
block of a current hand-written reference still needs its own `verified-by` marker.

1. Run plain `check` before the tests or any other repository code. It checks every static obligation and reports
   each claim awaiting a JUnit result as `pending`. Pending evidence alone does not fail this step. A page with
   pending claims says `claims pending evidence` unless a finding makes it `failed`.
2. Run the tests and prove the checkout is clean (Vendor it, step 6).
3. After that proof, run `check --junit` beside `evidence` with the same reports for any claims that need evidence.
   For example, run `node --disallow-code-generation-from-strings tools/docs-kit/docs-kit.ts check --junit node.xml`.
   Use `--junit-python python.xml` for the Python runner. Either flag can repeat. An absent case or any skipped,
   todo or failed run fails the claim. Static claims need no report.

With an inventory, `evidence` also fails each claim whose run is absent or did not pass, on any page, as
`[DOCS-inventory]`. A workflow that leaves out `check --junit` therefore cannot stay green on a pending claim.
Only `check --junit` prints the page results, and only it lets a page say `verified`.

The output lists pages and claims in stable order, with the UTC check date and the commit from `GITHUB_SHA`
when available. A page earns `verified` only when it has claims, they all pass and the page has no findings.

## Coverage

`coverage` prints how much of the repository's docs CI holds:

```text
DOCS coverage: 41 of 76 page(s) held by CI
DOCS coverage: 9 of 12 decision record(s) enforced
DOCS coverage: 3 active page(s) that no check holds
DOCS coverage: 0 problem(s)
```

The counts come from the loop of `check` itself, so the figure cannot disagree with the check:

- A page is every page the standard covers (the page set, the root pages and the nested pages).
- A page is held when it is current (v0.2: `active`), its kind has a check, and `DOCS-current` finds nothing on it.
- A decision record is a page of kind `decision` (v0.2: `type: adr`) that can be in force: its status is `draft` or
  `current` (v0.2: lifecycle `draft` or `active`). A superseded or historical one (v0.2: `archived`) is not counted.
  It is enforced when it is current and `DOCS-current` finds nothing on it, so its `enforced_by` names a rule CI fails
  on or a named test. The rows of a decisions log are not decision records and are not counted.
- An active page that no check holds is a page on the `DOCS unheld` list of `check`.

To show the figure on a page, set `standard.coverage` to a block name and put the block on a covered page, such as
the README:

```markdown
<!-- generated:docs-coverage -->
CI holds 41 of 76 pages and enforces 9 of 12 decision records; 3 active pages have no check.
<!-- /generated:docs-coverage -->
```

`coverage` writes the block on every covered page, root and nested pages included, and so does `write`. The block
cannot drift: `check` fails a stale one, or none on any covered page, with `DOCS-blocks`, and `coverage --check` fails
when a block is stale, is not closed, or is on no page. A block on a
Markdown file the standard does not cover is compared by no check, so both fail it too: put the block on a covered page. The text has no
date and no commit, so it changes only when what CI holds changes. With an inventory, the block needs a `generated`
claim like any other block. Run `coverage --check` beside `check`, before any step that runs repository code.

## Commands

Run every command from the repository root, where `docs-kit.config.json` lies:

```sh
node --disallow-code-generation-from-strings <kit>/docs-kit.ts <command>
```

| Command | What it does | Exit |
|---|---|---|
| `--version` | prints `docs-kit 0.2.0-pre` | 0 |
| `lock check` | holds the kit folder to its manifest and lock (below); reads no config, loads no plugin | 1 on any problem |
| `lock check --vendored` | the same, for a vendored copy: also fails a lock whose `commit` is `null` | 1 on any problem |
| `lock print` | prints the lock the kit's files give now | 0 |
| `lock write` | writes the manifest and the lock again, in the canonical copy after a change; refused in a copy whose lock names a commit | 1 when refused |
| `check` | the Docs Standard rules on every page the config covers; always ends with `DOCS: <n> violation(s) in <m> page(s)` | 1 on any finding, or when the page set matches no page (unless `allowEmpty`) |
| `check --junit <file>... [--junit-python <file>...]` | with `standard.inventory`, repeat the checks after the clean-checkout proof and require passing evidence for every pending claim | 1 on any finding or missing evidence |
| `report` | the six always-on checks (front matter, links, decision records, generated blocks, review dates, diagrams), report-only | 1 only when a page set matches no page |
| `write` | the pages the plugin writes whole, then every stale generated block, written again; a block of `generatedCommands` from its command's output, run by the guide runner's code; the `standard.coverage` block as `coverage` writes it | 1 when a block problem is left or a command is refused or fails |
| `scope --event <file>` | on a pull request (the GitHub event file): each current doc whose `describes` paths it changes is changed too or re-confirmed by a body line `docs-confirmed: <doc>`; the decisions log only gains rows; the guide steps it adds are listed | 1 on any problem; 0 on a push |
| `evidence --junit <file>... [--junit-python <file>...]` | every test a current decision names, every guide step, every `verified-by` marker on a live page and the plugin's proven tests passed in the JUnit reports given. Use `--junit` for Node tests and `--junit-python` for the Python tests `pythonTests` allows (Markers, below). With `standard.inventory`, also every claim that plain `check` reports as `pending` | 1 on any problem, a case on the wrong side, or an empty report |
| `coverage` | prints the pages held by CI out of all pages under the standard, the decision records enforced out of all that can be in force, and the active pages no check holds (Coverage, below); with `standard.coverage`, writes the figure into its generated block | 1 when the configured block is on no page, is not closed, or stands on a page the standard does not cover |
| `coverage --check` | the same counts, and compares the block with them; writes nothing | 1 when a block is stale, missing, not closed or on a page the standard does not cover; 2 without `standard.coverage` |

Each command prints `docs-kit 0.2.0-pre <command>` first and ends with a count line. Exit 2 is misuse: unknown
arguments, no config file, or a config or plugin the kit refuses (the message goes to stderr).

For each active page whose type maps to `record`, `check` prints
`DOCS unheld: <page>: active, and no check holds it` in path order. These lines do not change the violation
count or exit code. General checks and the checks on individual markers still apply.

### Pull request scope

When a pull request changes a path a current or active page describes, update the page or put
`docs-confirmed: <page>` on its own line in the pull request body. Use the repository-relative page path.
Changes to `kind`, `type`, `status` and `lifecycle` alone do not count as an update, whether in front matter or
the fields file. This includes a migration by `fix --to v0.2 --write` and a demotion to draft.

If a page was current or active at the merge base and now maps to `record` or loses any `describes` path,
`scope` reports the loss. It requires the confirmation line even if the page's text also changed or the pull
request left the described code untouched. A missing confirmation fails `DOCS-scope`.

With an inventory, `scope` compares the claims at the merge base and head using each commit's configured file.
It lists every lost claim, including claims on pages that leave the standard page set. For each one, put
`docs-claim-removed: <page> <check> <target>` on its own line in the pull request body, exactly as shown in the
log. For `guide-steps` the target is `steps`. A missing line or removal of the `standard.inventory` setting fails
`DOCS-scope`. A `docs-confirmed:` line confirms only the page.

The decisions log also fails `DOCS-append-only` if a comment or raw HTML opens outside a decision row.
The kit's complete, single-line `verified-by` and `doc:check=decision-ledger` markers are allowed.

## Config

`docs-kit.config.json` at the repository root. Every path is relative to the root, `/`-separated, and never passes
through `node_modules`, `.git` or `.github` (the workflow excepted). A key given twice is refused.

```json
{
  "version": 1,
  "plugin": "tools/docs-plugin.ts",
  "pages": { "include": ["docs/**/*.md", "README.md"], "exclude": [] },
  "standard": {
    "fields": "tools/docs-fields.json",
    "rootPages": ["README.md"],
    "workflow": ".github/workflows/ci.yml",
    "pathRoots": ["docs", "tools"],
    "testRoots": ["tools"],
    "run": [{ "program": "node", "script": "tools/hello.mjs" }],
    "guideRunner": "tools/docs-guides.test.ts",
    "nestedPages": ["spec/v0.1/standard.md"],
    "pythonTests": { "roots": ["kit"], "files": ["test_*.py"] }
  }
}
```

A consumer that runs a Python script adds an interpreter entry, pinned `python3` run entries and, for a block whose
text a command prints, a `generatedCommands` entry (kit 0.1.1):

```json
{
  "standard": {
    "interpreters": {
      "python3": { "path": "/usr/bin/python3", "realPath": "/usr/bin/python3.12", "version": "Python 3.12.3", "runRoots": ["kit"] }
    },
    "run": [
      { "program": "python3", "script": "kit/brain.py", "args": ["check", "examples/night-garden"], "cwd": "." },
      { "program": "python3", "script": "kit/brain.py", "args": ["fields"], "cwd": "." }
    ],
    "generatedCommands": { "spec-fields": { "command": "python3 kit/brain.py fields", "timeout": 30 } }
  }
}
```

- `pages`: the Markdown pages the checks read: `include` and `exclude` patterns, where `*` is any characters of one
  segment and `**` any number of folders. An empty set fails `check` and `report` unless `"allowEmpty": true`, which a
  consumer never sets (condition C4 below).
- `plugin` (optional): the repository's plugin module (below).
- `standard` supplies the settings for `check`, `scope`, `evidence` and `write`. Supply every required key.
  - `types` (optional) registers extra record types, for example `"types": ["user-story", "whitepaper"]`.
    Use unique lowercase kebab-case names distinct from the kit types.
  - `fields`: a JSON file with the root pages' fields (`pages`) and the generators whose `--check` keeps a generated
    page current (`generators`).
  - `rootPages`: pages GitHub shows every visitor, whose fields live in `fields` instead of front matter.
  - `nestedPages` (optional, none when absent): pages below the root whose fields also live in `fields`, for a page
    that cannot carry front matter (one exported as it is). Each is a relative path of a `.md` page with at least one
    folder, held as `rootPages` is: plain segments with no trailing dot, never through `node_modules`, `.git` or
    `.github` in any letter case, listed once (compared in lower case), and a regular file under real folders when it
    exists. The standard reads each such
    page even where `pages` leaves it out, with its fields from `fields`, and `scope` reads a change to its entry there
    as a change to the page. A page listed here that has front matter is refused (`DOCS-fields`), with or without an
    entry: its fields live in one place.
  - `workflow`: the workflow whose live steps keep generated pages and `doc:ci` lines true: a `.yml` or `.yaml` file
    directly under `.github/workflows/`, the only place GitHub runs one, and a regular file, never a folder or a link.
    It counts only when it runs on every pull request: a `pull_request` trigger without `paths`, `paths-ignore`,
    `branches` or `branches-ignore`. A step counts as live only when the reader reads all of it: no `if:` or
    `continue-on-error:` on it or its job (or a job it needs), every key a plain `key:` (a quoted key, a complex key or
    a flow mapping is not read), and every `shell:` that applies to it (the step's, the job's or the workflow's
    `defaults: run:`) absent or exactly `bash`. In a `run:` script, a command after `exit` (unless with a literal
    non-zero status, which fails the step), `exec`, `return`, `trap`, `eval`, `source`, `.`, or a `set` other than
    `-e`, `-u`, `-x`, `-v` and `-o errexit|nounset|pipefail|xtrace|verbose` does not count, nor does one that calls a
    shell function the step defined. The same holds when that command is the condition of `if`, `elif`, `while` or
    `until`, after a program word that is an expansion (`$CMD`, a backtick; `$RUNNER_TEMP/<path>`,
    `$RUNNER_TOOL_CACHE/<path>` and `$GITHUB_WORKSPACE/<path>` without `.` or `..` are read while the step leaves the
    variable alone; a program word the reader cannot name does not count itself either), after a nameref
    (`declare -n`) or a `printf -v`, `read`, `mapfile`, `readarray` or `getopts` into an expansion or a runner variable,
    after `alias`, `unalias`, `shopt`, `hash`
    or `enable`, and after a change to `PATH`, `IFS`, `BASH_ENV` or `ENV` (an assignment, or `export`, `declare`,
    `typeset`, `local`, `readonly` or `unset` of one); a command run with one of those set before it does not count.
  - `pathRoots`, `testRoots`: the first folders a backticked path and a named test file may start with.
  - `pythonTests` (optional; without it no marker names a Python test): `roots`, the first folders a Python test file
    named by a `verified-by` marker may start with (names at the root, as in `testRoots`), and `files`, the patterns its
    file name matches (one segment ending in `.py` with at most one `*`; `*.py` alone is refused so the config names
    its pattern, which narrows nothing, since `*y.py` matches the same files). Both lists are given and not empty; the
    kit has no default for either, so how narrow they are is the config's choice (Markers, below).
  - `run`: the run allowlist. A guide's `doc:run` line runs only `node <script>` (this Node, never a program found on
    `PATH`) or, with an interpreter entry, `python3 <script>` (below), for a script listed here exactly, a regular file
    and never a folder or a link. No other program is allowed. An entry may pin `args`, the exact arguments a line passes (`[]` for none), and `cwd`, the one
    directory a block runs it from (`.` for the root); a line with other arguments or a block elsewhere is refused.
    Pin both whenever the script does more than check: `{ "program": "node", "script": "pipeline/brain-check.mjs",
    "args": [] }`. A script may be listed more than once, one entry per argument set, when every entry of it pins
    `args`; a line runs when one entry allows exactly its arguments from its directory. Two entries of one script with
    the same `args` are refused unless each pins its own `cwd`.
  - `guideRunner`: the test file that runs the guide steps (below); the evidence step looks for each step there.
  - `interpreters` (optional, kit 0.1.1; without it nothing starts Python): `python3`, the only key, with four keys,
    all required. `path` is the absolute path the runner starts from, never a name looked up on `PATH`. `realPath` is
    the absolute path `path` must resolve to (realpath). `version` is the exact `--version` output, such as
    `Python 3.12.3`. `runRoots` are the folders its scripts must lie under, by real path. Paths are in normal form,
    with no `.` or `..`. A `python3` entry of `run` pins `args` and `cwd`, runs a `.py` script under a run root, and is
    refused without this entry, as a `python3` line is. Before every run the runner checks four things. `path`
    resolves to exactly `realPath`, a regular file. That file lies outside the repository, the temporary folder and
    `RUNNER_TEMP`, each by real path. On POSIX it is owned by root with no group or other write bit. Started with
    `-I -B --version`, it prints exactly `version`. The runner then starts `realPath` with `-I -B` before the script.
    A line may write `-I` and `-B` or leave them out; any other option before the script is refused. The script's real
    path must be the path the line names, with no link on the way, under a run root. The environment is `PATH`, plus
    `HOME` and `TMPDIR` set to a new empty folder that is removed after the run. No `PYTHON*` variable and nothing
    else of the test's environment passes. One exception comes from Node: while a test run collects coverage, Node
    adds `NODE_V8_COVERAGE` to every child's environment, `node` steps included. The timeout, the process-group kill
    and the 1 MiB output cap are this Node's. After a kill the runner waits at most half a second for the output
    pipes, so a process that left the group cannot hold the step open. A failure names the real path and the version.
  - The cleaned environment is hygiene, not a boundary. It keeps Python's behaviour from being steered (`PYTHON*`
    variables, the user site, a startup file). It does not hide the parent's environment: a child of the same user can
    read `/proc/<ppid>/environ`, and `NODE_V8_COVERAGE` reaches it as above. Secrecy rests on the job carrying no
    secret (C2).
  - The kit runs interpreters on POSIX runners only (Linux; `ubuntu-24.04` as tested). On Windows the ownership and
    write-bit checks are skipped, so a consumer enables `interpreters` only on a Linux runner (C11).
  - `generatedCommands` (optional, kit 0.1.1; none when absent): generated blocks whose text a command prints, by name,
    `{ "command": "<run line>", "timeout": <seconds, 1 to 120, default 60> }`. A block `<!-- generated:<name> -->` ...
    `<!-- /generated:<name> -->` names one, as it names a plugin generator. A name may not be both. The command is
    one run line, run from the repository root with the plan, runner, limits and environment of a guide's `doc:run`
    line. `check` never runs it: it plans the command, fails a block whose command the runner would refuse, and allows
    at most 20 such blocks on a page. Each block counts its command's timeout in the page's 600 s budget, with the
    page's `doc:run` blocks. In the Tests step each distinct command (its program, arguments, directory and timeout)
    runs once, and its output serves every block that names it. The runner starts at most 20 such commands in one run.
    A script is written in one spelling, with no `./`, `//` or `.` segment, for `node` and `python3` alike. The Tests step runs it: each block is a step of the guide runner, titled
    `<page> generated block <n> (<name>)`, which passes only when the command exits 0 within its timeout and under the
    output cap and prints the block's text (line endings and trailing newlines aside). `evidence` requires each one
    passed, as it does a guide step. `write` runs each command once and writes its blocks; a refused or failed command
    leaves them as they are. `report` knows the names and leaves the comparison to the Tests step. `scope` prints the
    interpreter entry and every command on each pull request.
  - `coverage` (optional; none when absent): the name of the generated block that holds the coverage figure
    (Coverage, above): letters, digits, `.`, `_` and `-`. It may not also be a `generatedCommands` name or a plugin
    generator. Without it a block of that name is an unknown generator, and `coverage --check` is misuse.

## The plugin

What a repository's own code knows comes in through one module, the config's `plugin`: a `.ts` or `.mjs` file inside
the repository, a regular file under real folders. It exports `docsPlugin()`, which returns an object (or a promise of
one) with any of these hooks; the kit fills in the rest as empty.

| Hook | What it gives |
|---|---|
| `ruleIds` | rule ids the repository's own gates report, besides the kit's `DOCS-*` ids |
| `checkers` | named checkers a guide calls with `doc:check=<name>` |
| `generated` | the generators of generated blocks (`source.generators`, a `Map` of name to function), and the command that writes stale blocks again |
| `wholePages` | pages a generator writes whole |
| `contract` | why a page of kind `contract` may not be current |
| `contractReader` | the reader a `%% contract:` diagram is held to |
| `extraTests`, `checkerFiles` | other test forms a `verified-by` marker may name, and other files `enforced_by` may name |
| `provenTests` | tests the evidence step requires passed besides those the docs name |

The plugin is the one file outside its folder the kit loads, and only `docs-kit.ts` loads it, for the commands that
read the docs. It is the repository's code and runs as such: review it as code. Without a `plugin` key the kit runs
with no hooks.

## Markers

On every draft, current or active page, each `verified-by` marker must be well formed, end its
block and name a test that runs. Write `<!-- verified-by: <test> -->` on one line at the end of the paragraph,
list item or table row the test asserts. Only a current hand-written reference must mark every non-exempt block.
The `check` command reads the test definition. The `evidence` command requires a passing case in the report from
the corresponding runner, and every reported run of that case must pass.

A marker names a test in one of these forms:

- `<file>.test.ts > <title>` or `<file>.test.mjs > <title>`, the file under a `testRoots` folder: a node:test test whose
  title is exactly `<title>`.
- `<file>.py > <Class>.<method>` names a Python unittest test when the config sets `standard.pythonTests`. The file lies under a
  `pythonTests.roots` folder, its name matches a `pythonTests.files` pattern, and its path is in normal form (no `.` or
  `..`, no `//`, no segment with a trailing dot), never through `node_modules`, `.git` or `.github` in any letter case
  and never under a `fixtures` folder. The method starts with `test`. The kit never runs Python here: it reads the file
  as text, with strings and comments blanked, and requires exactly one top-level `class <Class>` whose own body
  defines `def <method>(` (or `async def`) at the body's indent, with no `skip`, `skipIf`, `skipUnless` or
  `expectedFailure` decorator on either (a decorator may span lines; its brackets are followed). A method the class
  inherits is named by the class that defines it. This reading only confirms the test exists: a skip through a name
  (`S = unittest.skip(...)`, then `@S`), a later `test_x = None` or `del test_x`, or a skip inside the method passes
  `check`. The `evidence` command is what proves the test ran and passed.
- a form the plugin adds (`extraTests`).

For a Python test, `evidence` reads a JUnit report in node:test's dialect: one `<testcase>` per test with `name` (the
method), `classname` (the class) and `file` (the module's path from the repository root), empty when passed,
`<skipped>` when skipped and `<failure>` otherwise. A test case of a `.py` file with a `classname` is keyed
`<file> > <classname>.<name>`, the form the marker names. The repository's own runner writes that report in its test
step; pass it to `evidence` with `--junit-python`, never `--junit`. Each report vouches only for its own runner's
tests. A case of a `.py` file in a `--junit` report is refused. So is any case in a `--junit-python` report that is not
a `.py` file with a `classname` whose `<file> > <Class>.<method>` `pythonTests` allows. A refused case counts for
nothing and fails the run, so a Python test that writes into its report cannot vouch for a Node test (security
re-review of kit 0.1.1, finding H1).

## The guide runner

The guide steps run in the repository's own test step, never in the judging check. Put a file like this at the path
`standard.guideRunner` names, inside the test glob, and run the tests with node:test's JUnit reporter:

```ts
import path from 'node:path'
import test from 'node:test'

import { loadPlugin } from '../vendor/docs-kit/docs-kit.ts'
import { guideTest, isGuideRunner } from '../vendor/docs-kit/guides.ts'
import { guideSteps } from '../vendor/docs-kit/standard.ts'

const repo = path.resolve(import.meta.dirname, '..')
test('this file is the guide runner the config names', () => {
  if (!isGuideRunner(repo, import.meta.filename)) throw new Error('standard.guideRunner names another file')
})
const plugin = await loadPlugin(repo)
for (const step of guideSteps(repo, plugin)) test(...guideTest(repo, plugin, step))
```

Each step runs with `PATH` as its only environment variable, no shell, a timeout and a 1 MiB output cap; a timeout
kills its whole process group. A `python3` step adds `HOME` and `TMPDIR`, a new empty folder (Config, `interpreters`). A `doc:run` block holds at most 20 lines, and the blocks of one page take at most
600 s together (each block's `timeout` times its lines). A step that writes into the checkout is caught only by the
clean-checkout proof after the tests (Vendor it, step 6), so that proof is required.

## Lock and manifest

The kit folder holds two files of its own:

- `docs-kit.sha256`, the manifest: one line `<SHA-256>  <path>` per file of the kit, sorted by path, the form
  `sha256sum --check` reads.
- `docs-kit.lock`: the kit's name and version, the SHA-256 of the manifest's bytes, the repository the copy came from
  (`source`) and the commit it was copied at (`commit`; `null` in the canonical copy).

```json
{
  "kit": "docs-kit",
  "version": "0.2.0-pre",
  "sha256": "<SHA-256 of docs-kit.sha256>",
  "source": "dashecorp/diagram-contracts",
  "commit": null
}
```

The files of the kit are every file of its folder except these two, its own tests (`*.test.ts`) and their
`fixtures/` folder, which stay in the canonical copy. `lock check` fails on a file that is changed, added or missing,
a symbolic link, a manifest out of order, a lock whose `sha256` is not the manifest's, or a version that is not the
code's; in a copy whose lock names a commit, also on any test or fixture file, which a vendored copy does not ship.
`lock check --vendored`, the form a consumer runs, also fails a lock whose `commit` is `null`: without it a copy that
skipped step 2 below would carry an unhashed test file unnoticed. `lock write` runs only where `commit` is `null`: a
vendored copy that changed can rewrite its own manifest only by pretending to be the canonical copy, which the
upstream comparison below catches.

A copy cannot vouch for itself: anyone who can edit its files can edit its manifest and lock to match. What holds a
vendored copy is its whole lock compared with the canonical one at the pinned commit (Vendor it, step 3), and in CI
the SHA-256 of that lock and of the manifest pinned in the workflow, which a pull request cannot change without a
gated workflow edit.

## Vendor it into another project

1. **Pin.** Pick a commit of dashecorp/diagram-contracts at or after the one that fixed the S1 security review
   (`docs/security/docs-kit-review.md`; later a release tag of dashecorp/brain-standard, with its commit). Copy the
   kit's files at that commit, as listed in `docs-kit.sha256`, plus `docs-kit.sha256` and `docs-kit.lock`, into one
   folder, for example `vendor/docs-kit/`. Leave out the tests and `fixtures/`.
2. **Record the pin.** In the copy's `docs-kit.lock`, set `source` to the repository and `commit` to the full commit
   id. The lock is not part of the manifest, so this changes no file hash, but it changes the lock's own hash, which
   step 3 pins.
3. **Verify against upstream.** The copy's lock must be the canonical lock at the pinned commit with that commit
   filled in, its manifest the canonical manifest byte for byte, and every file must match it. With `COMMIT` the
   pinned commit and a clone of the canonical repository at `$UPSTREAM`:

   ```sh
   git -C "$UPSTREAM" cat-file -e "$COMMIT^{commit}"
   git -C "$UPSTREAM" show "$COMMIT:tools/docs-kit/docs-kit.sha256" | cmp - vendor/docs-kit/docs-kit.sha256
   git -C "$UPSTREAM" show "$COMMIT:tools/docs-kit/docs-kit.lock" \
     | sed "s/\"commit\": null/\"commit\": \"$COMMIT\"/" | cmp - vendor/docs-kit/docs-kit.lock
   (cd vendor/docs-kit && sha256sum --check --strict docs-kit.sha256)
   node --disallow-code-generation-from-strings vendor/docs-kit/docs-kit.ts lock check --vendored
   sha256sum vendor/docs-kit/docs-kit.lock vendor/docs-kit/docs-kit.sha256
   ```

   The last line prints the two hashes to pin in the workflow. Do this when vendoring and in review of every pull
   request that touches the folder. In CI, without fetching upstream, the workflow itself pins the SHA-256 of the
   copy's `docs-kit.lock` (which binds `source`, `commit` and the manifest's hash together) and of its manifest, and
   checks both before any kit code runs, so a pull request that edits the copy must also edit the workflow:

   ```sh
   printf '%s  %s\n' \
     <SHA-256 of the copy's docs-kit.lock> vendor/docs-kit/docs-kit.lock \
     <SHA-256 of docs-kit.sha256, the lock's "sha256"> vendor/docs-kit/docs-kit.sha256 \
     | sha256sum --check --strict
   (cd vendor/docs-kit && sha256sum --check --strict docs-kit.sha256)
   node --disallow-code-generation-from-strings vendor/docs-kit/docs-kit.ts lock check --vendored
   ```

   `lock check` runs the code it checks, so it counts only after the two pinned `sha256sum` checks; it then adds what
   `sha256sum` cannot see, a file added to the folder. Never edit the copy and never run `lock write` in it (it is
   refused once `commit` is set): a fix goes to the canonical copy and comes back as a new pin.
4. **Configure.** Add `docs-kit.config.json` and, if the repository has code for the kit, the plugin module.
5. **Run the guide steps.** Add the guide runner file (above) to the test glob. The test glob must not reach the
   vendor folder: a test file planted there would run in the Tests step, and the lock does not hash tests.
6. **Wire CI.** The order is a requirement, not a suggestion: the kit judges the working tree, and only this order
   keeps the tree the commit.
   1. Check out with `fetch-depth: 0` (`scope` needs the merge base) and `persist-credentials: false`; give the job
      `permissions: contents: read`; pin Node to a patch release of 24 (24.22.3 today). The kit's steps set no `env:`.
   2. The pinned `sha256sum` checks and `lock check --vendored` (step 3), before any other kit command.
   3. Plain `check`, `report` and, on pull requests, `scope --event "$GITHUB_EVENT_PATH"`, before any step that runs the
      repository's code (tests, a build, a generator, `npm run`): such a step could rewrite a page, the config or the
      kit in the working tree before the kit reads it, while the commit still says otherwise.
   4. The tests, with `--test-reporter=junit --test-reporter-destination=<file>`, and any other test runner whose tests a
      marker names, writing the same dialect to its own file outside the checkout (Markers, above).
   5. The clean-checkout proof, copied from the pilot's `ci.yml` (the Flows (G5) step): git without user or system
      config, `HEAD` still the checked-out commit, no change and no untracked file. The tests ran repository code;
      this proves they changed nothing `evidence` or `check --junit` reads.

      ```sh
      export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
      git_clean() { /usr/bin/git -c core.fsmonitor=false -c core.hooksPath=/dev/null "$@"; }
      test "$(git_clean rev-parse HEAD)" = "$GITHUB_SHA"
      git_clean diff --exit-code
      status="$(git_clean status --porcelain)"
      test -z "$status"
      ```

   6. After the proof, run `evidence` with all reports. With inventory claims that need evidence, run
      `check --junit` beside it. Give both commands the same reports using `--junit <node report>` and
      `--junit-python <python report>` for the runners in use.
7. **Keep the licence.** The copy keeps `LICENSE`.

## Consumer conditions

The S1 security review (`docs/security/docs-kit-review.md` in dashecorp/diagram-contracts) approved the kit with
these conditions for every repository that vendors it. The owner checks them in the vendoring pull request.

- **C1. Pin.** The copy is vendored at a diagram-contracts commit at or after the one that fixed the review's H1, M1,
  M2, M3 and M5. Its `docs-kit.lock` names that commit. The workflow pins the SHA-256 of the copy's `docs-kit.lock`,
  runs `sha256sum --check --strict docs-kit.sha256` inside the folder, then `lock check --vendored`, before any other
  kit command (Vendor it, step 3).
- **C2. Order.** Run `lock check`, then plain `check`, `report`, `scope --event "$GITHUB_EVENT_PATH"` before any step that runs
  repository code, then the tests with `--test-reporter=junit`, then the clean-checkout proof, then `evidence` with all reports.
  For inventory claims needing evidence, run `check --junit` beside `evidence`.
  `check --junit` runs after the clean-checkout proof, never between the tests and the proof (M5).
  Checkout with `fetch-depth: 0` and `persist-credentials: false`; job `permissions: contents: read`; no
  `env:` on the kit's steps; Node pinned to a patch release of 24 (Vendor it, step 6).
- **C3. The workflow.** `standard.workflow` names the workflow whose job is the branch's required check (set in
  the infrastructure repository through OpenTofu), and nothing else; the kit holds it to `.github/workflows/` but cannot read branch
  protection. A pull request that changes that workflow, `docs-kit.config.json`, the fields file, the guide runner
  file or the vendored folder is a draft until the owner's yes (CODEOWNERS). The inventory file and the rulings
  log are gated like the config (H1, M3).
- **C4. Pages.** `pages.include` covers every page the repository publishes or shows; `allowEmpty` is never set;
  `report` runs beside `check`.
- **C5. Tests.** The test glob includes the guide runner file and excludes the vendor folder. The guide runner file
  asserts `isGuideRunner(repo, import.meta.filename)`, as the file above does.
- **C6. The allowlisted script.** Each `standard.run` script is harmless under each argument set and directory it may
  run with, writes nothing into the checkout and reads no secret. Pin `args` (and `cwd` where it matters) on every entry;
  an entry left unpinned must be harmless under any arguments and any directory inside the repository, which the owner
  confirms in the vendoring pull request. Every `scope` log's "guide steps this pull request runs" line is read in
  review.
- **C7. `python3`.** Built in kit 0.1.1 as the design below. It is enabled only through
  `standard.interpreters.python3` (Config). The entry gives an absolute `path`, the `realPath` it must resolve to,
  the exact `version` and the `runRoots`. Every `python3` entry of `standard.run` pins `args` and `cwd`. The kit
  checks the real path, owner, write bits, location and version before every run, and it adds `-I -B`. The consumer's
  workflow still pins the interpreter once before its tests (design, item 6), with the same values as the entry. The
  same values appear in three places: the entry, the workflow pin, and this README's compatibility table for the
  kit's own tests. A change to any one is a gated edit (C3). A `generatedCommands` command is a run line under the
  same rules: its script and arguments are in `standard.run`, and it must be as harmless as C6 asks of any allowlisted
  script.
- **C8. Re-review** when the kit adds a program to the run allowlist, a server runner (slice 3e), a network call or an
  import outside its built-in allowlist, and before the kit's release, on the tree that is exported. Kit 0.1.1 part 1
  (markers on guides, Python test markers read as text, `nestedPages`, several argument sets per script) starts no new
  program. Part 2 adds `python3` to the run allowlist and runs commands for generated blocks, so kit 0.1.1 needs the
  re-review before any consumer re-pins to it. The list of what that review covers is in
  `docs/security/docs-kit-review-0.1.1-changes.md` in dashecorp/diagram-contracts. In short: the interpreter checks
  and the order they run in, the time between the check and the start, the cleaned environment, `-I -B`, the
  script's real path under a run root, the config rules for `interpreters`, `run` and `generatedCommands`, command
  blocks that run in the Tests step and never in `check`, `write` running commands, the `scope` lines, and the tests
  and their skips.
- **C9. Python test markers and the Python report** (added with kit 0.1.1 part 1; amended by the re-review of kit
  0.1.1, `docs/security/docs-kit-review-0.1.1.md` in dashecorp/diagram-contracts). A consumer that names Python tests
  sets `pythonTests` to the folders and file name patterns of its own tests and nothing wider. It runs those tests in
  its test step with a runner that writes the JUnit dialect of Markers (above) to a file outside the checkout. After
  the clean-checkout proof it passes that file to `evidence` with `--junit-python`, never `--junit`. Kit 0.1.1 meets
  the rest of this condition itself: `evidence` refuses a case on the wrong side (H1). A consumer on an older kit
  instead refuses, in the step that writes the Python report, any case that names a file not ending in `.py`.
- **C10. Evidence-writing code** (new with the re-review). `tools/python_junit.py`, `kit/test_*.py`, `kit/brain.py`
  and any script a run entry or command names are reviewed as code that can write the run's evidence. Every report
  lives in `$RUNNER_TEMP`, which the same user owns, so a daemon left behind by such code can rewrite either report.
  The owner either accepts that `evidence` is a tripwire against a hostile Python edit in this consumer, or runs the
  Python tests in a job of their own. The choice is recorded in the C7 pull request.
- **C11. POSIX only** (new). A consumer enables `standard.interpreters` only on a Linux runner (`ubuntu-24.04`),
  where the ownership and write-bit checks run.
- **C12. Re-pin** (new). The consumer re-pins to a kit commit at or after the one that lands H1's fix, or carries
  C9's guard until it does. Kit 0.1.1 lands that fix (`--junit-python`), so a consumer on it meets C12 by passing its
  Python report with `--junit-python`.
- **C13. Migration.** A pull request that migrates pages to v0.2 changes nothing those pages describe (M4), and
  its reviewer compares every page's checks before and after (M2).
- **C14. Kit fixes.** A consumer sets `standard.inventory` or `standard.rulings` only on a kit with the fixes of H1, M1, M3
  and M5. Version 0.2.0 without either setting still needs M2 and M4 fixed.

### A program other than `node`: the `python3` design (condition C7)

The review's recommendation (section 3), built in kit 0.1.1. A `PATH` lookup would make what runs depend on the runner
image and on earlier steps, which no reviewer reads from the repository. So the interpreter is an absolute path in the
config, checked by the kit. The entry lives in `standard.interpreters`, once, and is not repeated on each run entry:

```json
{ "interpreters": { "python3": { "path": "/usr/bin/python3", "realPath": "/usr/bin/python3.12", "version": "Python 3.12.3", "runRoots": ["kit"] } },
  "run": [{ "program": "python3", "script": "kit/brain.py", "args": ["check", "brain"], "cwd": "." }] }
```

1. `path` is absolute, and its real path (`realpathSync`; `/usr/bin/python3` is a link to `python3.12` on the
   runner) is exactly `realPath`, a regular file.
2. That real path is outside the repository's real path, outside `os.tmpdir()` and `RUNNER_TEMP`, and on POSIX owned
   by root with no group or world write bit: a file the job cannot have written.
3. The runner spawns the real path, never the name, with `-I -B` added by the kit, as it adds
   `--disallow-code-generation-from-strings` for `node`. A line may write `-I` and `-B` or omit them, and any other
   option before the script is refused. The script's real path must be the path the line names, under a run root.
4. The environment is `PATH`, plus `HOME` and `TMPDIR` set to a new empty folder. No `PYTHON*` variable passes.
5. The step's failure text and the `scope` log name the real path and the version.
6. The consumer's workflow pins the interpreter once, before the tests: `test "$(readlink -f /usr/bin/python3)" =
   /usr/bin/python3.12 && /usr/bin/python3 --version | grep -Fx 'Python 3.12.3'` (the values of `ubuntu-24.04`). The
   kit also checks the version itself before every run, against `version`.

The allowed programs are a table: `node` with `--disallow-code-generation-from-strings`, and `python3` with `-I -B`
only through its entry. Any other program is still refused, and so is `python3` without an entry. Until the
re-review of C8 approves kit 0.1.1, no consumer runs a Python script from a guide.

## Owner rulings log

Set `standard.rulings` to a repository-relative Markdown path, such as `docs/rulings.md`. After optional front
matter, write one Markdown heading, introductory prose and one table that ends the file. Start the header,
delimiter and every row with a pipe. Only blank lines may follow the table. Under `DOCS-fields`, `check`
refuses HTML comments or other raw HTML anywhere in the file, code fences, a second table, missing leading
pipes and any text after the table.

Use a positive, increasing ruling number, a calendar date, the speaker, their exact words in double quotes, and a
source message ID or link. Append a correction with a reference to the earlier ruling.

| Id | Date | Speaker | Words | Source |
| --- | --- | --- | --- | --- |
| R1 | 2026-12-01 | Owner | "Keep the review notes." | message-123 |
| R2 | 2026-12-02 | Owner | "Corrects R1: Keep the signed review notes." | message-129 |

An ADR or a proposal can cite both entries with `rulings: [R1, R2]`. Other v0.2 types cannot use this field.
With the log configured, `check` validates the table and the references under `DOCS-fields`.
On a pull request, the head must start with the entire
merge-base file, including its front matter, heading and introduction. Only line endings are normalized.
Append new rows at the end. Any edit to the existing log fails `DOCS-append-only`, even if the log moves.

## Moving pages to v0.2 (fix)

Run the preview from the repository root.

```sh
node --disallow-code-generation-from-strings tools/docs-kit/docs-kit.ts fix --to v0.2
```

The plan lists each covered v0.1 page and its proposed fields. Adding `--write` applies the mechanical changes.
Pages with external fields change in the configured fields JSON file. Markdown bodies and unrelated fields are preserved.

A decision becomes an ADR. Current decisions map to accepted, superseded decisions keep superseded status and their
successor, and draft decisions map to proposed. Historical decisions map to accepted with an archived lifecycle.
Other kinds keep their names as record types. Current pages become active, drafts stay draft, and superseded and
historical pages become archived.

Both modes list pages that need an author to identify a current contract's or decision's inventory claims, choose a
guide's tutorial or how-to form, or resolve an existing type field. Resolve each skipped page by hand and run
`docs-kit.ts check` on the result.

## Licence

MIT. See [LICENSE](LICENSE): copyright (c) 2026 Stig-Johnny Stoebakk, the copyright of dashecorp/diagram-contracts,
where the canonical copy lives. A vendored copy keeps that file with it.
