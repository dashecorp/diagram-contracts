---
title: "Security review: the Docs Standard kit (tools/docs-kit 0.1.0) and its pilot plugin"
kind: working-paper
status: draft
owner: lead
date: 2026-12-12
purpose: "Milestone C step S1 (issue #304, an owner decision): the kit before any consumer vendors it"
---

# Security review: the Docs Standard kit (`tools/docs-kit` 0.1.0) and its pilot plugin

**Verdict: APPROVE (re-review, PR #305).** The conditions below were met in PR #305; the consumer conditions in section 5 remain. The kit's design holds: the guide runner starts this Node
only, with `PATH` as the whole environment, no shell, a bounded timeout, a 1 MiB output cap and a
process-group kill; the plugin is one file the config names, checked to be a regular file under
real folders; untrusted text is read with linear scanners; an exception anywhere exits 1 or 2; an
empty test report fails. Against the stated threat (a pull request that controls Markdown, config,
workflow YAML, fixtures and tests) the kit gives the author little beyond what the tests already
run. Where it falls short is the **integrity of the judgement**: five places let a bad doc pass as
current without touching a gated file, and the vendoring recipe does not bind the pin it describes.
One is high (H1: the config may point the workflow reader at a file GitHub never runs). The high
and the mediums land in the canonical copy before C5 (the standard's source repository vendors the kit); the
`python3` design in section 3 lands before C6. The lows may follow. The owner decides; this is a
recommendation.

Written 2026-12-12 by a reviewer that did not write the kit (Claude Fable 5.1, `claude-fable-5-1`,
chosen under the owner's plan as a model other than the author's). Repository read at `main` =
`5157fd2`, PR #303. Probes ran in Docker `node:24.22.3` (the Node CI pins) with no network, on a
read-only mount of the clone; the kit's own 36 tests pass there, `lock check` reports 0 problems
and the import guard is clean.

## 1. Scope and threat model

Reviewed: every file of `tools/docs-kit/` at `5157fd2` (22 shipped files, the tests, the README,
`docs-kit.lock`, `docs-kit.sha256`), `tools/verify/docs-kit-plugin.ts` with what it loads
(`docs-plugin.ts`, `diagrams.ts`, `docs-evidence.ts`, `repository-config.ts`, read for their
shape, not re-reviewed: they are the pilot's own gate code), `tools/verify/docs-guides.test.ts`,
`.github/workflows/ci.yml`, `docs-kit.config.json`, and section 4 of the plan.

The attacker writes a pull request: Markdown pages, `docs-kit.config.json`, the fields file,
workflow YAML, fixtures, test files, the plugin, the vendored copy itself. The attacker does not
control the runner image, the pinned Node, branch protection or the merge. Assets, in the order the
issue gives them:

1. **CI secrets.** There are none in these jobs: `ci.yml` sets `permissions: {}` at the top and
   `contents: read` per job, checks out with `persist-credentials: false`, and the kit's steps set
   no `env:` beyond `TMPDIR` on the Tests step. The guide runner passes `PATH` alone. Nothing to
   leak; the consumer conditions keep it that way.
2. **The required check's integrity:** a doc that claims `status: current` must not pass when CI
   does not hold it. This is where the findings are.
3. **The runner host:** no execution beyond what the pull request's own code already gets. The
   runner adds one capability: a pull request that changes **only Markdown** runs an allowlisted
   script with arguments of its choosing (M4). Everything else it runs, a test file could run.

Every finding is judged as "does the kit give more than the pull request already has", with the
weight on consumers whose required job runs a vendored copy. A pull request can edit any code CI
runs; what it cannot do without a visible, gated diff is edit the workflow (owner's yes in
diagram-contracts; CODEOWNERS and the owner's draft rule in the engineering brain's source repository). A finding that
lets a config or Markdown edit do what only a workflow edit should do is therefore rated above one
that needs a workflow edit.

## 2. Findings

Ranked critical, high, medium, low. None is critical. Line numbers are from `5157fd2`.

### High

**H1. `standard.workflow` may name any file, so a YAML file GitHub never runs stands for CI.**
`tools/docs-kit/config.ts:146-151`: the `file()` helper requires a relative path of plain segments
and skips the `entersNever` check for `workflow` so that `.github/workflows/ci.yml` passes; it
does not require the path to be *under* `.github/workflows/`. Scenario: a pull request sets
`"workflow": "docs/ci-mirror.yml"`, commits a copy of `ci.yml` there with a live step
`run: node tools/gen.ts --check` (or any `doc:ci` line it likes), and marks a generated reference
`current`. `check` reads the mirror, finds the step live and the `on:` block clean, and passes
(probe P2a: `DOCS: 0 violation(s) in 1 page(s)`). GitHub runs nothing under `docs/`. The real
workflow is gated by the owner; `docs-kit.config.json` is not, and a reviewer reading the config
diff sees a path, not a workflow. The same key makes every `doc:ci` line of every guide match the
mirror. **Fix:** `workflow` must match `^\.github/workflows/[A-Za-z0-9._-]+\.ya?ml$` and be a
regular file (reuse `entryKind`); `DEFAULT_STANDARD` already complies. Consumer condition C3 adds
what the kit cannot read: that this workflow's job is the branch's required check.

### Medium

**M1. The workflow reader counts as live steps that GitHub skips, prints or lets fail.**
`tools/docs-kit/ci-workflow.ts:18-20` (`inactive`), `:166-177` (`keysAt`), `:410-434` (guards).
Three forms GitHub honours are not read, and each is read as "live" rather than "not read" (probe
P4, all `live=true` with the command matched):

- a quoted key: `"if": ${{ false }}` or `"continue-on-error": true` on a step or job. `keysAt`'s
  pattern `^([A-Za-z_][A-Za-z0-9_-]*):` does not match a quoted key, so the key is dropped and the
  step stays live;
- `shell:` at step, job-`defaults` or workflow-`defaults` level. `shell: cat {0}`, `shell: true`,
  `shell: bash {0}` (no `-e`) or `shell: python` runs or prints the script without executing the
  command, or executes it without failing on error. The reader never looks at `shell:`;
- inside a `run: |` block, `set +e`, `exit 0`, `exec true`, `return`, `trap` or `eval` before the
  command: the command either never runs or cannot fail the step. `shellCommands` guards `&&`,
  `||`, `&` and compound commands only.

Each needs a workflow edit, which both consumers gate on the owner, so this is medium, not high.
But the reader's stated rule is "any other form ... is not read, so it counts as not running: the
reader fails closed" (`:76-78`), and here it fails open. **Fix:** (a) in `keysAt`, a meaningful line
at the key depth that is not a plain `key:` (a quoted key, a `? ` complex key, a flow mapping, an
alias) marks the step, or the job, as not live; (b) a step is live only when `shell:` is absent at
all three levels or is exactly `bash` (the two forms whose documented command line carries `-e`);
(c) in `shellCommands`, a simple command whose first word is `set`, `exit`, `exec`, `return`,
`trap`, `eval`, `source` or `.` marks every command after it in that step as guarded (and `set` with
an argument containing `+e` marks the whole step). Add one negative control per form to
`runner.test.ts`.

**M2. `check` exits 0 and prints nothing when the page set matches no page.**
`tools/docs-kit/standard.ts:1493` (`if (pages === 0) return { lines: [], exitCode: 0 }`), reached
from `tools/docs-kit/docs-kit.ts:170-173`. The `report` command fails such a set unless the config
says `"allowEmpty": true` (`docs-check.ts:164-169`); `check`, the judging command, does not. Probe
P2b: a config whose `include` matches nothing passes `check` with `{"lines":[],"exitCode":0}`
while `docs/ref.md` still claims `current`. A consumer that runs `check` without `report`, or whose
`include` is mistyped in the vendoring PR, judges nothing and passes. **Fix:** `docsReport` honours
`allowEmpty` exactly as `runDocsCheck` does, and always prints its count line (`DOCS: 0
violation(s) in 0 page(s)` is a line a reviewer can grep for, as `ci.yml` greps `LOCKFILE: 0
problem(s)`).

**M3. The vendoring recipe does not bind the pin: a copy with `commit: null` passes every check.**
`tools/docs-kit/README.md:152-172` (Verify against upstream) and `tools/docs-kit/lock.ts:44-46`
(`unlocked`), `:133`. The upstream lock has `commit: null`, so step 3's `grep '"sha256"' | cmp`
compares only the manifest hash. A copy that skips step 2 and keeps `commit: null` passes the
manifest `cmp`, the lock `cmp`, `sha256sum --check --strict` and `lock check` (probe P6, exit 0),
and because `*.test.ts` and `fixtures/` are unlocked (`unlocked()`), it can carry a planted
`vendor/docs-kit/planted.test.ts` that nothing hashes; once a consumer's test glob reaches the
vendor folder, that file runs in the Tests step. With `commit` set, `lock check` refuses the planted
file (P6, exit 1), so the whole guard is one grep away. The README's own CI recipe (`:169-172`)
pins only the manifest's hash, which shares the gap. Carried input C4 L4 ("lock check runs the code
it checks") is otherwise closed: the manifest covers `lock.ts` and `docs-kit.ts`, the workflow pins
the manifest, and `sha256sum --check --strict` runs before the kit does; an added file is caught by
`lock check` (P6: `extra.ts: not in docs-kit.sha256`), which by then is honest. **Fix:** (a) README
step 3 and the CI recipe compare the whole lock file against a hash the consumer records at
vendoring time (`echo "<sha256 of the copy's docs-kit.lock>  vendor/docs-kit/docs-kit.lock" |
sha256sum --check --strict`), which binds `source`, `commit` and `sha256` together, or at least
`grep -Fx '  "commit": "'"$COMMIT"'"' vendor/docs-kit/docs-kit.lock`; (b) `lock check` takes
`--vendored` (required in consumer workflows) and fails on `commit: null`; (c) README step 5 says
the consumer's test glob must not include the vendor folder, and step 6 that `lock check` runs
before `sha256sum` only when the manifest hash is pinned in the workflow.

**M4. The run allowlist pins the script, not its arguments or directory.**
`tools/docs-kit/standard.ts:795-807` (the `node` branch of `runPlan`) and `guides.ts:141`. A
Markdown-only pull request runs `node <allowlisted script>` with any arguments and from any
directory of the repository (probe P8a/P8c: `--write --force "a b" ../../etc/passwd` reach the
script's `argv` unchanged; `cwd` is the block's). This is the one capability the runner adds over
the test files, and it is the plan's design (it names `python3 -I kit/brain.py <args>`). The
`scope` step lists every added or changed run line, which is the mitigation. Still, in a consumer
the allowlisted script's own flags decide what a doc can do: `pipeline/brain-check.mjs` is named
because `publish.mjs` and `site-release.mjs` are not, and the kit cannot tell `--check` from
`--publish`. **Fix:** a `RunEntry` takes optional `args` (an exact list; a line with other
arguments is refused) and optional `cwd`; the two consumers pin them (`["check", "brain"]`;
`[]`). Until then, consumer condition C6: an allowlisted script is harmless under any arguments
and any `cwd` inside the repository, and writes nothing into the checkout.

**M5. The README's wiring step omits the two orderings the runner's safety rests on.**
`tools/docs-kit/README.md:178-181`, against `guides.ts:6-7` ("a step that writes into the checkout
is caught after the Tests step by the repository's proof that the checkout is unchanged") and
`ci.yml:206-247`. The pilot's order is `lock check` → `all.ts` (the judging `check`) → `scope` →
`report` → Tests → the clean-checkout proof (`git diff --exit-code`, empty `status`, `HEAD` is
`github.sha`) → `evidence`. The README says "then `check`, `report`, `scope` ..., the tests ..., and
after them `evidence`" and does not say why, nor that the proof is required. A consumer that runs
`check` after a step that executes pull-request code (tests, `npm run build`, a generator) lets a
guide step rewrite `docs/bad.md` to `status: draft` in the working tree before `check` reads it;
the committed page still says `current`. A consumer without the proof lets a guide step rewrite
the docs, the config or the vendored kit before `evidence` reads them. Also missing: `scope` needs
the merge base in the checkout (`fetch-depth: 0`, or it exits 1 on every pull request). **Fix:**
README step 6 names the order as a requirement: `lock check` (after the workflow's own
`sha256sum` pins) → `check`, `report`, `scope` before any step that runs repository code → the
tests with the JUnit reporter → the clean-checkout proof, copied from `ci.yml:229-239` → `evidence`;
`fetch-depth: 0` on the checkout; `contents: read`, `persist-credentials: false`, no `env:` on the
kit's steps. The kit itself could add a cheap guard: `evidence` refuses when `git status
--porcelain` (run as `scope.ts` runs git) prints anything.

### Low

**L1. The import guard is a syntax check with readable gaps (carried inputs C1 L2 and C4 L1).**
`tools/docs-kit/import-guard.ts:33` (`LOADERS`), `:185-201`, `:221`. Probe P5: `process['getBuiltinModule']`
and `process['getBuiltin' + 'Module']` produce no specifier (the loader check reads name tokens
only); `import vm from 'node:vm'` (`vm.runInThisContext` is not gated by
`--disallow-code-generation-from-strings`), `node:worker_threads` with `eval: true` and
`node:child_process` with `process.execPath -e` all pass as ordinary built-ins; the one allowed
`import(pluginUrl)` is matched by the variable's name, so any variable called `pluginUrl` in
`docs-kit.ts` may be imported once. C1 L2 (escapes in strings) is closed: `readString` drops the
backslash and keeps the next character, so `'./confi\x67.ts'` reads as `./confix67.ts`, which
"names no file in the kit", and a line continuation adds a newline; every mis-read fails closed.
The guard protects the canonical repository's review, not a consumer (tests are not shipped and
the lock pins the bytes), so this is low. **Fix:** replace the `node:module` denylist with an
allowlist (`node:fs`, `node:path`, `node:crypto`, `node:url`, `node:util`, `node:os`;
`node:child_process` only in `guides.ts` and `scope.ts`); treat a string token whose text is a
loader name as a loader; keep the rest.

**L2. The JUnit reader matches inside comments and CDATA, and merges quadratically.**
`tools/docs-kit/evidence.ts:39-57`. Probe P7: `<!-- <testcase name=... file=.../> -->` and a
CDATA body both yield a `passed` outcome for the forged key. node:test's junit reporter escapes
`<` in failure bodies (P7: the forged tag does not survive a thrown message), so a forged report
needs a test that writes the file, which is pull-request code; fail-closed otherwise (a numeric
reference out of range throws `RangeError`, exit 1). `outcomes.set(key, [...runs, outcome])`
copies the array per case: 200,000 cases under one name take 230 s (P9), so a test file with many
same-named tests can run the `evidence` step past the job timeout, failing its own pull request.
**Fix:** blank `<!-- ... -->` and `<![CDATA[ ... ]]>` before matching; `push` instead of spread.

**L3. The step budget is unbounded and the workflow reader is quadratic.**
`tools/docs-kit/guides.ts:157` (`timeout × commands + 30`), `standard.ts:1067-1072` (per-block
`timeout` ≤ 120, no cap on lines), `ci-workflow.ts:180-183` (`blockEnd` scans from the start per
block). Probe P8b: a 2,000-line `doc:run` block at `timeout=120` gets a 240,030 s test timeout (66
hours; the job's `timeout-minutes` ends it). P9: 20,000 steps of YAML take 8 s, 5,000 take 0.3 s.
Both only fail or slow the attacker's own pull request; the cost is CI minutes (plan section 8).
**Fix:** cap a block at, say, 20 commands and a guide at 10 minutes in total; `blockEnd` can take
the next-meaningful-line index from a precomputed array.

**L4. The library entry points fall back to the pilot's settings without a config (C4 L3).**
`tools/docs-kit/config.ts:206` returns `DEFAULT_STANDARD` on `ENOENT`; `standardSettingsOf` and
`loadPlugin` follow. The commands refuse (`repository()`, exit 2), so CI fails closed; but the
README's runner file calls `loadPlugin` and `guideSteps` directly, and probe P8d shows a repository
with no config defining a guide step under the pilot's allowlist
(`tools/verify/dotnet-build-files.ts`) and guide runner. A misplaced `repo` in a consumer's runner
file would run with the pilot's paths and the `evidence` step would then report every step missing,
so the effect is a confusing failure, not a pass. **Fix:** `kitConfig` throws without a config
unless the caller opts in (`kitConfig(repo, { pilotDefaults: true })`), used only by the pilot's
fixtures; or move `DEFAULT_STANDARD` into a real `docs-kit.config.json` in the fixtures and delete
it from the kit.

**L5. `scope` resolves `git` through `PATH` (the plan's C3 concern, outside the runner).**
`tools/docs-kit/scope.ts:210`, `:224`, `:236` spawn `'git'` with `PATH` from the environment
(`:218`). A Markdown-only pull request cannot change `PATH`; a workflow could, and the pilot's own
G5 step calls `/usr/bin/git` for that reason (`ci.yml:235`). **Fix:** the same rule as for
`python3` in section 3: an absolute program path, or a resolution whose real path is checked and
recorded.

**L6. Hard links (C4 L7): no change.** `lstat` cannot distinguish a hard link from the file; but
git stores no hard links, `actions/checkout` creates none, and a hard link cannot cross file systems
or reach outside the checkout's volume to anything the job does not already read. Local only.

**L7. Doc text reaches the log unescaped outside `scope`.** `docsReport` and guide failures print
code-span text and command output (`guides.ts:98-101`, `standard.ts:1494`) without `logSafe`; a
workflow command must start a line with `::`, and every kit line starts with `DOCS`, so no command
is injectable; a step's stdout excerpt in a thrown error goes through node:test's reporters, which
prefix it. Informational; `logSafe` on `excerpt()` would make it uniform.

**L8. Plugin patterns have no bounds (carried input C2 L4): accepted as plugin code.**
`standard.ts:88` spreads `plugin.checkerFiles` into the checker patterns and `:1357` runs
`extraTests.reference` on a marker's text. Both are regular expressions the repository's own plugin
supplies, applied to one `enforced_by` entry or one marker line at a time (bounded by a line's
length), so a pathological pattern can only slow the repository's own check, and a pattern that
matches everything only widens what `enforced_by` may name to a *file*, which `weakEnforcement`
already refuses for a current decision. `pluginProblem` does not check that they are `RegExp`s; a
wrong type throws, exit 1. **Fix (optional):** check the types in `pluginProblem`; a plugin stays
reviewed code (C3).

## 3. `python3 -I kit/brain.py`: how to enable a non-Node program (C6)

Today `RUN_PROGRAMS` is `['node']` (`config.ts:56`) and `runNode` spawns `process.execPath`
(`guides.ts:43`). The plan offers two designs. Probe P8e settles the first question: `spawn('python3')`
with a prepended `PATH` entry runs the shadow (`SHADOWED -I -c ...`), while `/usr/bin/python3 -I`
runs the real interpreter in isolated mode (`sys.flags.isolated == 1`, the script's directory not
on `sys.path`). **Recommendation: the absolute path, given in the config and checked by the kit.**
A `PATH` lookup makes what runs depend on the runner image and on earlier steps, which no reviewer
reads from the repository; an absolute path is one reviewable line in a CODEOWNERS-gated file.

The entry: `{ "program": "python3", "interpreter": "/usr/bin/python3", "script": "kit/brain.py",
"args": ["check", "brain"] }` (`args` per M4). The kit, in `runEntries` and again in `runPlan`:

1. `interpreter` is absolute (`path.isAbsolute`), `realpathSync` resolves it to a regular file
   (`/usr/bin/python3` is a symlink to `python3.12` on the runner; the real path is what is checked);
2. the real path is outside the repository's real path, outside `os.tmpdir()` and `RUNNER_TEMP`,
   and on POSIX `statSync(real).uid === 0` with no group or world write bit (a file the job cannot
   have written);
3. the runner spawns the real path, never the name, with the fixed first argument `-I` added by the
   kit exactly as it adds `--disallow-code-generation-from-strings` for `node` (`standard.ts:807`):
   a Markdown line may write `-I` or omit it, and any other option before the script is refused;
4. the environment stays `PATH` only (`-I` also ignores `PYTHON*` variables, belt and braces);
5. the step's failure text and the `scope` log line name the real path and `python3 --version`'s
   output, so the report shows what ran;
6. the consumer's workflow pins the interpreter once, before the tests: `test "$(readlink -f
   /usr/bin/python3)" = /usr/bin/python3.12 && /usr/bin/python3 --version | grep -Fx 'Python 3.12.3'`
   (values from `ubuntu-24.04`), so an image change fails loudly rather than silently running
   another interpreter.

`RUN_PROGRAMS` becomes a table `{ node: { flag: '--disallow-code-generation-from-strings' },
python3: { flag: '-I' } }`; a program outside it is still refused. No `PATH` lookup anywhere in
the kit after this (L5 brings `git` under the same rule).

## 4. Threat model per consumer

| | diagram-contracts (pilot, public) | the standard's source (private) | the engineering brain's source (private) |
|---|---|---|---|
| Who writes docs | the owner, agents, outside forks (no secrets) | the owner, the orchestrator | the owner, agents; Review-E and CODEOWNERS |
| Job's reach | `contents: read`, no secrets, `persist-credentials: false` (`ci.yml`) | to be written in C5: the same | to be written in C9: the same, Node 24.22.3 |
| Run allowlist | `node tools/verify/dotnet-build-files.ts` | `python3 -I kit/brain.py` only, after section 3 lands | `node pipeline/brain-check.mjs` only; `args: []` (M4) |
| Plugin | `tools/verify/docs-kit-plugin.ts`: loads the reviewed TypeScript compiler through the generators, as `all.ts` does (typescript-review 6.11-6.13); it is gate code and changes under that review | none expected; if one is added, it is reviewed as code | none expected; a plugin, if any, is under CODEOWNERS |
| What a Markdown-only PR can do | run the one script with any arguments (M4); make the Tests step long (L3) | run `brain.py` with any arguments until M4's `args` pin | run `brain-check.mjs` with any arguments until M4 |
| What a config edit can do | H1 (point `workflow` at a dead file), M2 (empty the page set), move `guideRunner`, exclude a page | the same; `docs-kit.config.json` must be in CODEOWNERS | the same; CODEOWNERS |
| What a workflow edit can do | M1 forms; gated by the owner's yes | M1; a workflow PR is a draft until the owner's yes | M1; the owner's draft rule, CODEOWNERS |
| Guard that must exist | present: order, clean-checkout proof before `evidence`, `fetch-depth: 0` | M5's order and proof; `lock check --vendored`; the lock hash pinned in `docs.yml` | the same, under `pipeline/vendor/docs-kit/`; the test glob excludes `pipeline/vendor/` |

## 5. Consumer conditions

Each holds for the standard's source repository (C5, C6) and the engineering brain's source repository (C9); the owner
checks them in the vendoring PR.

- **C1. Pin.** The copy is vendored at a diagram-contracts commit at or after the one that lands
  H1, M1, M2, M3 and M5. Its `docs-kit.lock` names that commit. The workflow pins the SHA-256 of
  the copy's `docs-kit.lock` (M3), runs `sha256sum --check --strict docs-kit.sha256` inside the
  folder, then `lock check --vendored`, before any other kit command.
- **C2. Order.** `lock check` → `check`, `report`, `scope --event "$GITHUB_EVENT_PATH"` before any
  step that runs repository code → the tests with `--test-reporter=junit` → the clean-checkout
  proof copied from `ci.yml:229-239` (git without user or system config, `HEAD` is the checked-out
  sha, `diff --exit-code`, empty `status --porcelain`) → `evidence --junit <file>` once per report.
  Checkout with `fetch-depth: 0` and `persist-credentials: false`; job `permissions: contents:
  read`; no `env:` on the kit's steps; Node pinned to a patch release of 24 (24.22.3 today).
- **C3. The workflow.** `standard.workflow` names the workflow whose job is the branch's required
  check (the infrastructure repository sets it through OpenTofu), and nothing else. The pull request that
  changes that workflow, `docs-kit.config.json`, the fields file, the guide runner file or the
  vendored folder is a draft until the owner's yes (CODEOWNERS in both repositories).
- **C4. Pages.** `pages.include` covers every page the repository publishes or shows (for
  the engineering brain's source repository, `public/**` with the fields in the config); `allowEmpty` is
  never set; `report` runs beside `check`.
- **C5. Tests.** The test glob includes the guide runner file and excludes the vendor folder. The
  guide runner file asserts `isGuideRunner(repo, import.meta.filename)` as the pilot's does
  (`docs-guides.test.ts:31-35`).
- **C6. The allowlisted script.** `kit/brain.py` and `pipeline/brain-check.mjs` are harmless under
  any arguments and any `cwd` inside the repository, write nothing into the checkout, and read no
  secret; until M4's `args` pin lands, the owner confirms this in the C6 and C9 PRs, and every
  `scope` log's "guide steps this pull request runs" heading is read in review.
- **C7. `python3`.** Enabled only through section 3: an absolute interpreter in the config, the
  kit's real-path checks, `-I` added by the kit, the version pinned by the workflow.
- **C8. Re-review** when the kit adds a program to `RUN_PROGRAMS`, a server runner (slice 3e), a
  network call, or an import outside the allowlist of L1; and before the kit's release (C12), on
  the tree that is exported.

## 6. Checked and found sound

- **The runner** (`guides.ts`): `spawn(process.execPath, args, { env: { PATH }, shell: false,
  stdio: ['ignore', 'pipe', 'pipe'], detached })`; the plan is made again at run time from the
  config's allowlist, so the judging check and the runner agree; `--disallow-code-generation-from-strings`
  is always added and no option before the script is accepted; the script is a regular file reached
  through real folders (`entryInside`), never under `node_modules`, `.git` or `.github`, and
  `posix.join(cwd, script)` must normalize to the allowlisted path, so a `cwd` through a link or `..`
  is refused; the output cap kills at 1 MiB on both streams together; `timeout` is 1-120 s; the
  abort signal and the timer kill the process group (`hardening.test.ts:132-160` proves the
  grandchild dies); `npm run` expands only to such a line, refuses `pre`/`post` hooks and `npm test`.
  Probe P8c: the child sees `argv` as written, `env` `["PATH"]`, `execArgv` the flag.
- **Config** (`config.ts`): duplicate JSON keys refused (`parseJson`), unknown keys refused, every
  path a list of plain segments (no `.`, `..`, trailing dot, backslash), `NEVER_ENTERED` compared
  case-insensitively, `run` scripts and the plugin checked with `lstat` for links and folders, `version`
  must be 1, an unknown program refused with a message that names S1.
- **Plugin loading** (`docs-kit.ts:55-68`): one `import()` of a `file:` URL built from the checked
  path; `docsPlugin` must be a function; the returned shape is checked; hooks are the repository's
  code by design. `lock` and `--version` never load it. A hook that throws or returns a wrong type
  crashes the command (exit 1), never passes.
- **Fail-closed paths:** the `main` catch exits 2 for a refused config or plugin and 1 for any other
  error; a missing or unreadable JUnit file throws; an empty report fails; a test reported twice
  counts as passed only when every run passed; a missing workflow gives no live step; a missing
  fields file gives no generator and fails every root page; `triggerGap` refuses what it does not
  read; a git failure in `scope` throws rather than reading as "no file"; `fileAt` distinguishes a
  missing path (`ls-tree` empty) from a broken repository; the git index reader falls back to the
  directory listing, which is a superset of roots (more findings, not fewer).
- **Parsers:** `scanMarkdown`, `maskCodeSpans`, `frontMatter`, `entries`, `codeSpans`,
  `linkOnly`, `onlyComments`, `delimiterRow`, `contentOf`, `withoutComment` and the JUnit tag
  pattern are linear or set-based (P9: 1 MB of backticks 2 ms, 1 MB of comment openers 3 ms, 100k
  nested quote fences 201 ms, 2 MB of half-open tags 9 ms). The PR body is matched line by line
  against one anchored pattern and never used as a path. Commit ids are 40 hex digits before any
  git call; git runs with `GIT_CONFIG_NOSYSTEM`, `GIT_CONFIG_GLOBAL=/dev/null`, `core.hooksPath=/dev/null`,
  `core.fsmonitor=false`, `-z`, `--no-ext-diff`, `--no-textconv`.
- **Lock** (`lock.ts`): manifest form, order, duplicates, missing and extra files, links, version,
  manifest hash; `lock write` refused once `commit` is set; `lock check` loads no config and no plugin.
- **The pilot plugin** (`docs-kit-plugin.ts`): 17 lines composing the pilot's reviewed gate code;
  it adds nothing the kit runs beyond what `all.ts` already runs.
- **`ci.yml`:** `permissions: {}`, `contents: read`, `persist-credentials: false`, no secret, the
  kit's steps carry no `env:`, `lock check` before every docs command, `evidence` after the
  clean-checkout proof, Node 24.22.3, `--disallow-code-generation-from-strings` on every `node`.

## 7. Probes

All in Docker `node:24.22.3` (Debian, Python 3.11.2 for P8e/f), `--network none`, the clone at
`5157fd2` mounted read-only at `/repo`, probe files mounted at `/probes`, scratch under `/tmp`.
Probe sources are kept with this review's working files (`s1-probes/`), not in the repository.

| # | What ran | Result |
|---|---|---|
| P1 | `node --disallow-code-generation-from-strings --test` on the kit's six test files, from the repository root | 36 pass, 0 fail; `lock check`: 0 problem(s) for 22 file(s) |
| P2a | `docs-kit.config.json` with `"workflow": "docs/not-a-workflow.yml"`, a current generated reference whose `--check` is a live step of that file | `kitConfig` accepts it; `check` → `DOCS: 0 violation(s) in 1 page(s)`, exit 0 (**H1**) |
| P2b | the same page, `include: ["nothing/**/*.md"]` | `check` → `{"lines":[],"exitCode":0}` (**M2**) |
| P4 | nine workflows through `workflowSteps`/`liveRunSteps`/`liveCiCommands`: quoted `"if"` and `"continue-on-error"` (step and job), `shell: cat {0}`, `defaults.run.shell: true`, `set +e`, `exit 0`, `exec true`, and a plain `if:` control | every form but the control reads `live=true` with the command matched (**M1**); the control reads `live=false` |
| P5 | `importSpecifiers` on eight snippets | `process['getBuiltinModule']` and the computed form: no specifier; `node:vm`, `node:worker_threads`, `node:child_process`: plain built-ins; `'./confi\x67.ts'` → `./confix67.ts` (fails closed); a renamed `pluginUrl` matches the exception (**L1**) |
| P6 | a copy built from the manifest, `commit: null`, plus `planted.test.ts`; README step 3's commands; then `commit` set; then `extra.ts` | all step-3 checks ok and `lock check` exit 0 with the planted test (**M3**); with `commit` set: `planted.test.ts: not shipped`, exit 1; `extra.ts`: `sha256sum` ok, `lock check` `not in docs-kit.sha256`, exit 1 |
| P7 | `junitOutcomes` on a tag inside `<!-- -->`, inside CDATA of a failure, and `&#99999999;`; node:test's reporter on a test that throws the tag | comment and CDATA both yield `passed` for the forged key (**L2**); the numeric reference throws `RangeError`; node:test escapes the body (the tag does not survive) |
| P8a-c | a `doc:run` line with `--write --force "a b" ../../etc/passwd`; a 2,000-line block at `timeout=120`; the step run | plan passes the arguments through; test timeout 240,030 s (**L3**); the child saw `argv` as written, `env` `["PATH"]`, `execArgv` `["--disallow-code-generation-from-strings"]`, `cwd` the repository (**M4**) |
| P8d | `kitConfig`, `loadPlugin`, `guideSteps` on a repository with docs and no config | `source=default`, the pilot's allowlist and guide runner, 1 step found (**L4**) |
| P8e-f | `spawn('python3', ['-I', ...])` with a shadow directory prepended to `PATH`; `/usr/bin/python3 -I` | `SHADOWED -I -c ...`; `real 1 False` (section 3) |
| P9 | timings: workflow reader 5k and 20k steps; JUnit 200k same-named cases and 2 MB half-open tags; 1 MB backticks; 100k nested fences; 1 MB comment openers | 309 ms, 8,060 ms; **230,177 ms**, 9 ms; 2 ms; 201 ms; 3 ms (**L2**, **L3**) |

Negative controls worth adding to the kit's tests when the fixes land: P2a (a `workflow` outside
`.github/workflows/` is refused), P2b (`check` fails an empty set), one per P4 form, P6 (`lock
check --vendored` fails `commit: null`), P7 (a tag in a comment is not an outcome).

## 8. Residual risk

- The kit judges the working tree, not the commit. C2's order is what keeps the two the same; a
  consumer that breaks the order is not caught by the kit (M5 proposes a cheap `git status` guard
  in `evidence`).
- The kit cannot read branch protection: whether `standard.workflow`'s job is the required check is
  C3's, and the owner's, to hold.
- A plugin is code; the kit checks its shape, not its honesty. Both consumers are expected to run
  without one; if one appears, it is reviewed as gate code.
- A pull request that controls test files can always report any test as passed. `evidence` adds
  that the named tests ran in this run under the configured runner file, nothing more.
- The import guard and the lock protect the canonical copy's review and the copy's bytes; neither
  is a runtime boundary. `--disallow-code-generation-from-strings` is the only runtime flag, and it
  does not gate `node:vm`.

## 9. Could not verify

- GitHub's exact command lines for `shell:` forms and for the default shell come from the Actions
  documentation ("Jobs > Setting default values" and "Workflow syntax > `jobs.<job_id>.steps[*].shell`"),
  not from a run; the reader's fail-open on them is shown by the kit's output alone (P4).
- `kit/brain.py`'s argument surface (C6): the standard's source repository was not read for this review, as the
  task names only diagram-contracts.
- The two consumer workflows (`docs.yml`, `brain-check`) do not exist yet; the table in section 4
  states what they must hold, not what they do.
- Behaviour on Windows runners was not probed (the pilot and both consumers run `ubuntu-24.04`;
  the runner's process-group kill is POSIX-only by design).

## Sources

- **This repository at `5157fd2`:** `tools/docs-kit/*` (every `.ts`, `README.md`, `LICENSE`,
  `docs-kit.lock`, `docs-kit.sha256`), `tools/verify/docs-kit-plugin.ts`,
  `tools/verify/docs-guides.test.ts`, `.github/workflows/ci.yml`, `docs-kit.config.json`,
  `docs/security/ws-override-review.md` and `typescript-review-addendum-v6.md` (format).
- **The plan:** the owner's milestone C plan (not public), sections 4, 9, 10, 11 and the owner's
  decisions on it (2026-12-12); the published standard is https://www.dashecorp.com/rig/docs-standard/.
- **Issue #304** (the carried inputs C1 L2, C2 L4, C3, C4 L1, L3, L4, L7).
- **Node 24.22.3:** the Docker image `node:24.22.3`; the documented scope of
  `--disallow-code-generation-from-strings` (`eval` and `Function`), node:test's junit reporter
  observed in P7.
- **Python 3.11.2** in the same image for `-I` (`sys.flags.isolated`, `sys.path[0]`).

**Re-review, 2026-12-13 (PR #305, head `a9b200e`).** The fixes for H1, M1–M5, L1–L3 and L8 were read in diff and re-probed in Docker `node:24.22.3` with the S1 probes and one new probe; the 45 kit tests pass, including nine regression tests built from the probes that fail on `5157fd2`. H1, M1(a), M1(b), M2, M3, M4 and L2, L3, L8 are complete; M5 and the consumer conditions C1–C8 are in the kit README, with the `python3` design recorded as C7 and not built. One remainder of M1(c): the `exit` refinement is sound, but `exit 0` as an `if`/`while` condition, a program word that is an expansion (`$CMD 0`), and `alias`, `hash -p` or a `PATH=` assignment that rebinds the `node` word are still read as live; each needs an owner-gated workflow edit, so it is medium and is due before C6. A second remainder, the runner-variable exception counting an expansion it could not name and accepting `..`, was fixed in the same PR and holds against the p11 cases. Verdict: APPROVE.

Remainders fixed in 3a29bf37020b27b46ce18b7cd32b8183dadf2c73 (M1(c)) and bd2f814d4a7314d3bc0150c14634aa8c3e8ab8b6 (the runner-variable exception).
