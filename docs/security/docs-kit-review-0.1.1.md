---
title: "Security re-review: the Docs Standard kit 0.1.1 (python3 through an interpreter entry, command-generated blocks, part 1 markers)"
kind: working-paper
status: draft
owner: lead
date: 2026-12-13
purpose: "Consumer condition C8 (issue #315, umbrella #311): the independent re-review of kit 0.1.1 before any consumer allows Python"
---

# Security re-review: the Docs Standard kit 0.1.1

**Verdict: APPROVE WITH CONDITIONS.** The `python3` design of the S1 review's section 3 is built as written, and
every deviation the builder names holds up: one interpreter entry, `-I -B` added by the kit, the version checked by
the kit as well as by the workflow, `HOME` and `TMPDIR` set to a fresh empty folder, run roots. Nothing a pull
request writes can point the interpreter elsewhere, drop or add a flag, reach a script outside a run root or through a
link, or run from another directory (probes A and B, 80 cases, every one refused or harmless). `check` plans a
command block and never runs it; the Tests step runs it; a failing, stale, refused or timed-out block fails the run
and `evidence` requires every block passed (probe E). Part 1's `nestedPages`, repeated-args rule and Python test
markers refuse every malformed input tried (probe G). The pilot's `check` and `report` are unchanged apart from the
version line and one added page (this change's own docs), and the whole `ci.yml` check job passes at the head.

The one high finding is not in the interpreter but in what the consumer now feeds `evidence`: a report written by
the repository's own Python runner may vouch for **any** test, Node tests included, so a pull request that edits a
Python test file (ungated in the consumer, where `kit/` is the product) makes a `current` reference pass on a Node
test the workflow never ran, and which fails when it is run (probe F, end to end on the consumer's own `docs.yml`
steps). That is the gap between "a test the docs name passed in this run" and what the kit can show today. The fix in
the kit is small; until it lands the consumer needs a guard and a review rule, below. The lows cost only the author's
own pull request. The owner decides; this is a recommendation.

Written 2026-12-13 by a reviewer that did not write the kit (Claude Fable 5.1, `claude-fable-5-1`, a model other
than the author's, as C8 asks). Read: dashecorp/diagram-contracts#316, head `ad74ea0371a29065d31599a56a126ed6c2b8aa5e`
(issue #315, umbrella #311), with part 1 (#313, merged at `256331f`) in scope; and the consumer
dashecorp/brain-standard-source at `main` = `1985d1d` (its `docs.yml`, `docs-kit.config.json`, `tools/python_junit.py`,
`tools/docs-guides.test.ts`, `kit/brain.py`'s surface). Probes ran in Docker with `--network none`: `node:24.22.3` for
the kit's tests and the `ci.yml` check job, and an `ubuntu:24.04` image with apt's `python3` (3.12.3,
`/usr/bin/python3` → `/usr/bin/python3.12`, root, `0755`) plus the same Node binary, as uid 1000, for every real run.

## 1. Scope and threat model

Reviewed in diff and by reading: `tools/docs-kit/config.ts`, `guides.ts`, `standard.ts` (`runPlan`, `pythonPlan`,
`commandBlockSteps`, `checkDocsStandard`, `readReferenceWith`), `generated-blocks.ts`, `python-tests.ts`,
`evidence.ts`, `scope.ts` (`programsReport`), `docs-kit.ts` (`write`), `interpreter.test.ts`, the README, the three
decisions D78 to D80 and `docs-kit-review-0.1.1-changes.md`.

The attacker writes a pull request to the consumer: Markdown, `docs-kit.config.json`, Python (`kit/*.py`,
`tools/python_junit.py`) and, with a visible gated diff, the workflow. The consumer's job carries no secret
(`permissions: contents: read`, `persist-credentials: false`, no `env:`). Assets, as in S1: the required check's
integrity (a doc says `current` only when CI holds it), then the runner host (no execution beyond what the pull
request's own code already gets). In this consumer the Python step (`python_junit.py --start kit`) already runs every
`kit/test_*.py` the pull request writes, and `kit/brain.py` is repository code by design, so **a `python3` run line
adds no execution the Tests step does not already give**: the question for the interpreter entry is only whether a
Markdown or config edit can make it run something else, and it cannot. The findings are therefore about judgement.

One fact the design should be read with: on GitHub-hosted runners the job's user has passwordless `sudo`. The
root-ownership and write-bit checks defeat an unprivileged or accidental substitution of the interpreter (a copy in
`$RUNNER_TEMP`, the hosted tool cache, a `PATH` entry), not a test file that chooses to escalate. That is the
test-file capability S1 already accepts; it is stated here so nobody reads "owned by root" as a boundary against
repository code.

## 2. Findings

### High

**H1. A JUnit report from one runner vouches for another runner's tests, so an ungated Python test can mark a Node
test passed that never ran.** `tools/docs-kit/evidence.ts:38-68` (`junitOutcomes`: the key is `file > title` from
the case's own `file` attribute, whatever report it came from), `:93-103` (`mergedOutcomes` unions the reports),
`tools/docs-kit/docs-kit.ts:195` (`--junit` repeated, every file equal). Part 1 made the second report an official
input (README "Markers", condition C9) and the consumer wires it: `docs.yml` runs `/usr/bin/python3 -I -B
tools/python_junit.py --start kit --out $RUNNER_TEMP/python-tests.junit.xml`, then the guide runner, then
`evidence --junit <python> --junit <node>`. `python_junit.py` and every `kit/test_*.py` are pull-request code;
`unittest` discovery imports each one. The Node side is tight (the only Node test file is the CODEOWNERS-gated guide
runner), so before part 1 the consumer's `evidence` read a report only gated code wrote.

Reproduction (probe F, the consumer's `docs.yml` steps run in order on `1985d1d`): add `tools/never_run.test.ts`
whose one test throws; add `docs/claims.md`, a `current` reference with one prose block ending in
`<!-- verified-by: tools/never_run.test.ts > the kit refuses every path outside the repository -->`; add
`kit/test_zz_forge.py` with one passing test and an `atexit` handler that appends
`<testcase name="the kit refuses every path outside the repository" classname="X" file="tools/never_run.test.ts"/>`
to the file named by `--out` (it runs after `main()` has written the report). Then: pins and `lock check
--vendored` ok; `check`: `DOCS: 0 violation(s) in 3 page(s)` (the marker names a defined test); Python tests: 60
cases, 0 failed; guide steps: 1 pass; clean-checkout proof: clean (the report is outside the checkout); the "Node
report holds the guide runner" grep: ok; **`evidence`: `0 problem(s) ... 1 verified-by marker(s) in 62 reported test
case(s)`, exit 0.** The same pull request without `kit/test_zz_forge.py`: `evidence` exit 1, "a verified-by marker
names a test this run's report does not hold". The kit's own unit form (probe E): a report of 25 forged cases, alone,
passes 24 guide steps and a marker with exit 0.

Why high: it makes a `current` claim pass on a test that fails, with no gated file touched, and the pull request's
reviewer sees a real-looking test file and a green required check. It is above S1's residual "a pull request that
controls test files can report any test as passed" because here the Node tests *are* gated and the kit itself opened
the second door. **Fix (kit):** bind a report to the tests it may vouch for. `evidence --junit <file>` stays the
node:test report and counts only cases whose `file` is not a `.py` file; a new `--junit-python <file>` (name as the
owner likes) counts only cases whose `file` ends in `.py` and carry a `classname`; a case on the wrong side is logged
and dropped, never merged. `README` "Markers" and C9 say so. Add the regression from probe E (a forged node key in a
Python report does not count). **Consumer, until then (and as a rule after):** after the Python step, refuse a report
that names any non-`.py` file (`! grep -F 'file="' "$RUNNER_TEMP/python-tests.junit.xml" | grep -vF '.py"'`), and
treat `tools/python_junit.py`, `kit/test_*.py` and `kit/brain.py` as evidence-writing code in review. What the kit
cannot close: a Python test or `kit/brain.py` that leaves a daemon behind (probe D shows one survives the step) can
rewrite *either* report after its writer exits, because every report lives in `$RUNNER_TEMP`, which the same user
owns. That is S1's residual, now with a concrete path in this consumer; section 7 says what it means for the owner.

### Low

**L1. Command blocks sit outside the page budget and run the same command once per block.**
`tools/docs-kit/standard.ts:1200-1211` (`commandBlockSteps`: one step per block, `timeout` the entry's, no budget),
`:1149` (the `doc:run` budget counts only `doc:run` blocks), `guides.ts:301` (each step's test timeout is its own
`timeout + 30`), `guides.ts:190-215` (`runCommand` spawns `--version` and the command again for every block). A
Markdown-only pull request may put 20 blocks of a 120 s command on each of many pages: 40 min per page, pages
unbounded (probe E: 21 blocks on one page are refused, 20 run, all 21 titles become steps). `write` runs each command
once; the runner does not. Only CI minutes and the author's own job (`timeout-minutes: 5` in the consumer). **Fix:**
count `timeout × blocks` of command blocks into `MAX_PAGE_SECONDS`; cache one output per command name per runner
process (as `write` does) and run `interpreterCheck` once per process.

**L2. A grandchild that keeps stdout open holds the step past its timeout.** `tools/docs-kit/guides.ts:65-72`
(`kill` signals the group) and `:102` (the promise resolves on `close`, which waits for the stdio pipes). Probe D:
`subprocess.Popen(['sleep', '8'], start_new_session=True)` then exit; the step reports "did not finish within 2 s"
after **8.0 s**, when the sleep released the pipe; in the same group it took 2.0 s. node:test's own timeout
(`timeout + 30`) then fails the test, but the pipe keeps the promise and the step open for as long as the orphan
lives, up to the job's `timeout-minutes`. Needs script code, so it costs the author's own run. **Fix:** in `kill()`,
also `child.stdout.destroy()` and `child.stderr.destroy()`, or resolve on `exit` when `close` has not followed
within a short grace.

**L3. The cleaned environment is hygiene, not a boundary; the README should say so.** `guides.ts:222-224`
(`interpreterEnvironment`), README "Config", `interpreters`: "nothing else of the test's environment passes". True of
the child's own environment (probe C: `['HOME', 'LC_CTYPE', 'PATH', 'TMPDIR']`; `LC_CTYPE` is Python's own C-locale
coercion, not passed; `NODE_V8_COVERAGE` is added by Node when the parent collects coverage, as the builder found, and
Python ignores it). But a child of the same user reads the parent's exec-time environment from
`/proc/<ppid>/environ`: probe C showed `RUNNER_TEMP`, `GITHUB_WORKSPACE` and a planted `SECRET_X` there while the
child's `os.environ` had none of them. Nothing in these jobs is secret (C2), so this is wording. **Fix:** say the
variables are withheld so Python's behaviour cannot be steered (`PYTHON*`, user site, startup file), and that secrecy
rests on the job carrying none.

**L4. On Windows the ownership and write-bit checks are skipped.** `guides.ts:274-277`: the `uid === 0` and
`0o022` checks run only off `win32`. Both consumers run `ubuntu-24.04`, and `python3` is a POSIX design. **Fix:**
refuse an interpreter entry on Windows outright (`problem: 'the interpreter checks run on POSIX only'`) rather than
run with two checks missing; and condition C10 below.

**L5. Two spellings of the allowlisted script are accepted.** `standard.ts:870-899` (`pythonPlan` normalizes
`posix.join(cwd, script)` before the allowlist lookup). Probe A: `python3 ./kit/brain.py fields` and
`python3 kit//brain.py fields` plan and run; the script check (`interpreterScriptProblem`, `guides.ts:243-255`) then
resolves both to the one allowlisted file, so nothing else runs. `scope` prints the line as written. Informational.
**Fix (optional):** require the written script to be the allowlisted spelling, so every log line reads as the config.

## 3. Section 3 as built, item by item

1. **Absolute path, real path a regular file.** `interpreterCheck` (`guides.ts:262-289`): `path.isAbsolute`,
   `realpathSync`, `real === realPath` exactly, `statSync(real).isFile()`. Probe B: `realPath` set to the link itself
   is refused ("resolves to /usr/bin/python3.12, not to /usr/bin/python3"); a symlink chain in `/tmp` or inside the
   repository that ends at the real file is accepted, which is right: what runs is `realPath`, and a repointed link
   fails the equality. Config (`config.ts:229-263`): relative, `..`, `//`, trailing `/`, a version with a newline or a
   suffix, an empty or `.`/`.github`/`node_modules` run root, an unknown key, a missing key, a duplicate key: all
   refused.
2. **Outside the repository, `os.tmpdir()` and `RUNNER_TEMP`; root, no `022` bit.** Probe B as uid 1000: a copy
   under `/tmp` ("lies inside /tmp, which the job can write"), inside the repository (the same), and in `/home/ubuntu`
   ("owned by user 1000, not by root"): refused. The checks run **before** the interpreter is started for `--version`,
   so an untrusted binary is never executed to be judged. A test file that sets `RUNNER_TEMP=/usr` refuses the real
   interpreter: it can only fail its own run.
3. **`-I -B` first, nothing else before the script.** `pythonPlan`: each flag at most once, then the script; `runCommand`
   (`guides.ts:199-201`) refuses a plan whose first arguments are not `-I -B`. Probe A: `-c`, `-m`, `-X`, `-W`, `--`,
   `-`, `-IB`, `-Ikit/brain.py`, a second `-I`: refused. After the script, Python passes every word to the script, and
   the words must equal the pinned `args` (`"" `, an extra word, a missing word: refused). `PYTHONPATH=x python3 ...`:
   refused as an assignment. `python`, `Python3`: not programs. Quotes, tabs and a no-break space split as expected.
4. **The environment.** Probe C under Python 3.12.3 with `PYTHONPATH`, `PYTHONSTARTUP`, `PYTHONSAFEPATH=0`,
   `PYTHONINSPECT` set in the parent and `sitecustomize.py`, `usercustomize.py` and `planted.py` in the cwd, in `kit/`
   and on the planted path: `sys.flags` isolated 1, ignore_environment 1, no_user_site 1, safe_path True,
   dont_write_bytecode 1; `sys.path` the five system folders only (`/usr/lib/python3.12`, `lib-dynload`,
   `/usr/local/lib/python3.12/dist-packages`, `/usr/lib/python3/dist-packages`, all root `0755`); `import planted`
   fails; the planted `sitecustomize` never printed (the `sitecustomize` module that is loaded is Debian's own, under
   `/usr/lib/python3.12`); `usercustomize` absent; no `__pycache__` under `kit/`. `site.ENABLE_USER_SITE` is False and
   `USER_SITE` points into the fresh `HOME`, which is empty and removed after the run. `.pth` files are read from the
   system site only, root-owned. L3 covers what the environment is not.
5. **Failure text and `scope`.** Every refusal and failure names the real path and version (probe D:
   `(python3: /usr/bin/python3.12, Python 3.12.3)`); `programsReport` (`scope.ts:165-176`) prints the entry and each
   command on every pull request, through `logSafe`.
6. **The workflow pin.** The consumer's `docs.yml` has it before the tests, with the values of this entry; probe F
   ran it (`pinned`).

**Time of check to time of use.** The interpreter is checked, then started by `realPath`; the script is checked by
real path, then started by its relative path from `cwd`. Between the two, only a process of the same user that is
already running (a daemon from an earlier test or step; probe D proves one survives) could swap the script, and it
could as well have edited `kit/brain.py` outright or planted its payload in the committed file. The interpreter sits
in a root-owned folder: swapping it needs `sudo`, the test-file capability of section 1. Neither is wider than what
the Tests step already runs. The clean-checkout proof catches a script left changed; a daemon that restores it is,
again, repository code acting as repository code.

**Run roots.** A run root that is a symlink is accepted by the config's segment check but refused at every later
point: `entryKind` refuses the script through it ("not a regular file ... or a link"), `interpreterScriptProblem`
refuses the real path ("a link on its way is not followed"), `runPlan` refuses the line (probe B). A script equal to
the root or a folder under it: "not a regular file".

## 4. Command-generated blocks

- `check` plans and never runs (probe E: the command's side-effect marker is absent after `checkDocsStandard`, present
  after the Tests step). A block naming a command the allowlist refuses: `DOCS-blocks ... which the runner refuses`.
  An unknown name: `unknown generator`. A name that is both a generator and a command: refused. 21 blocks on a page:
  refused at the 21st (L1 on what 20 cost). A block inside a fence is not a block.
- The Tests step: a stale block fails ("is stale: its command printed ..."), a refused line fails, exit 3 / timeout /
  overflow fail (the kit's own test and probe D). Titles are `<page> generated block <n> (<name>)`, derived in the
  runner and in `evidence` from the same functions on the same tree, which the clean-checkout proof keeps equal.
- `evidence` without the Tests step: every step "not run by tools/guides.test.ts", exit 1; an empty report, exit 1
  (probe E). A consumer cannot skip the Tests step and pass.
- M5's order holds: no command runs before `check` reads the tree (D79 as claimed).
- `write` runs the commands locally (`docs-kit.ts:55-76`): a developer who runs `write` on a checked-out hostile
  branch runs that branch's `kit/brain.py`, as `npm test` would. Acceptable for a local command; the README says it.
- A Markdown-only pull request may add a block naming an existing command anywhere in the page set: it runs the
  pinned line from the root, which C6/C7 require to be harmless; `scope` prints the commands.

## 5. Part 1

- **Python test markers.** `pythonTarget` (probe G): `fixtures/`, `..`, `//`, a root not configured, `KIT/`,
  `.git`, a pattern mismatch, `setUp`, a bare method: refused; `.PY` and a trailing dot are not Python targets and
  fall to the general form, which refuses them. `pythonTestProblem`: a class in a docstring or comment, under `if`,
  twice, with a split header, an inherited or assigned method, `@unittest.skip` (one line, multi-line, on the class):
  refused; tabs, CRLF, a BOM, escaped quotes and f-strings read correctly. Documented gaps (`@S` through a name,
  `del test_x` after the `def`) pass `check` and fail at `evidence` (skipped or absent): fail-closed. A forged report
  is H1.
- **`nestedPages`** (probe G): `docs/../x.md`, a root page, a case-insensitive duplicate, `.github/`, `.markdown`,
  a trailing dot, a symlink: refused.
- **Repeated args**: a second entry without `args`, the same args with no or one `cwd`: refused; two `cwd`s or two
  arg sets: accepted, and `runPlan` picks the entry that matches the line exactly.

## 6. Checked and found sound

- The kit's 71 tests pass in both images (70 pass, 1 skipped: the "not owned by root" test, because the Node binary
  in both containers is root-owned; probe B covered that refusal directly). `lock check`: 0 problems for 23 files;
  only `guides.ts` and `scope.ts` import `node:child_process`; no new import outside the allowlist.
- `npm run <name>` expands to a `python3` line only if that line is itself allowlisted (probe A: `npm run evil`
  refused), so an edit to `package.json` adds nothing.
- The process-group kill works for same-group children and a 50-way fork (probe D, 2.0 s and 5.0 s); a `setsid`
  grandchild survives, as the code says and as any test could arrange.
- Config: `__proto__` as a command name is refused by the name pattern; a duplicate `interpreters` key is refused by
  `parseJson`; a `python3` run entry without `args`, without `cwd`, outside a run root, not `.py`, or without the
  interpreter entry: refused; `program: "python"`: refused.
- `commandBlockSteps` reads `standardPages`, so blocks on root and nested pages excluded from `pages` are steps too.

## 7. Threat model for the consumer, and residual risk

`kit/brain.py`, `tools/python_junit.py` and `kit/test_*.py` are the product and run in the job before `evidence`.
Whatever they do, they do as the job's user, who owns `$RUNNER_TEMP` and both reports. So in this consumer,
`evidence` proves that the *reviewed* code's tests ran and passed; against an author who writes hostile Python it is a
tripwire (H1's fix and guard stop the simple forms), not a wall. The owner should accept this knowingly or move the
Python runner to a job of its own and let the kit bind that job's report to `.py` keys only; the daemon form then
touches only the Python side, where a forged pass equals a trivial passing test, S1's accepted residual.

Unchanged from S1: the kit judges the working tree (C2's order), cannot read branch protection (C3), and a plugin is
code. New: on hosted runners `sudo` is a test-file capability, so the ownership checks are against mistakes and
unprivileged substitution.

## 8. Probes

Sources kept with this review's working files (`dc-316-sec/probes/`), not in the repository. All with
`--network none`; the clone mounted read-only.

| # | What ran | Result |
|---|---|---|
| T | the kit's six test files (`node:24.22.3`; `ubuntu:24.04` + Python 3.12.3 as uid 1000) | 71 tests, 70 pass, 1 skipped (root-owned Node) in both; `lock check` 0 problems / 23 files |
| A | 36 `runPlan` lines: flags, `--`, `-`, `./`, `//`, case, trailing dot, backslash, quotes, args, links, `..`, cwd, assignments, shell characters, `npm run` | every smuggling form refused; `./kit/brain.py` and `kit//brain.py` plan to the same file (**L5**) |
| B | `interpreterCheck` on 11 entries (copies in `/tmp`, `/home/ubuntu`, the repo; link chains; `/bin/echo`; `RUNNER_TEMP=/usr`) and 25 config forms | all refused but the genuine file through any link; `echo` prints `-I -B --version`; config refuses every malformed form |
| C | `kit/envprobe.py` with planted `PYTHON*`, `sitecustomize`, `usercustomize`, `planted.py`; `/proc/<ppid>/environ`; `NODE_V8_COVERAGE` | env `HOME, LC_CTYPE, PATH, TMPDIR`; isolated flags all set; nothing planted loads; parent environ readable (**L3**); `NODE_V8_COVERAGE` added by Node |
| D | `sleep 8` grandchild in the group, `setsid`, a DEVNULL daemon, 50 forks; timeouts 2 s and 5 s | 2.0 s; **8.0 s** (**L2**); daemon alive after a passed step; forks killed at 5.0 s |
| E | `checkDocsStandard`, `guideSteps`, `runGuideStep`, `evidenceReport` on six pages (current, stale, unknown, refused, 21 blocks, fenced) | `check` never runs the command; refusals and cap reported; 24 steps, stale and refused fail; empty report exit 1; forged report alone exit 0 (**H1**) |
| F | the consumer's `docs.yml` steps on `1985d1d`, then with the attack pull request, then without the forging test | honest: pass; attack: `check` 0 violations, `evidence` **0 problems, exit 0**; without the forge: `evidence` exit 1 (**H1**) |
| G | `kitConfig` on 9 `nestedPages` and 8 `run` forms; `pythonTarget` on 14 targets; `pythonTestProblem` on 18 sources | every malformed form refused; documented gaps behave as documented |
| R | the `ci.yml` check job at `ad74ea0` with the pinned TypeScript: lockfile, hashes, `lock check`, `all.ts`, dotnet build files, repo map, starter docs, `scope`, `report`, `tsc --strict`, G7, Tests with coverage and JUnit, flows, `evidence`; `check`/`report` at `ad74ea0`, `256331f`, `881ed6e` | every step exit 0; 889 tests, 888 pass, 1 skipped; `evidence` 0 problems for 19 named tests, 8 steps, 346 markers, 40 scenarios; `check`/`report` differ from `main` and 0.1.0 only by one page (`docs/security/docs-kit-review-0.1.1-changes.md`), 0 violations throughout |

Regression tests worth adding to the kit: probe E's forged report (H1), probe D's held pipe (L2), a 20-block page's
budget (L1), a Windows refusal (L4).

## 9. Consumer conditions

C1 to C8 of the S1 review stand. Changed or added:

- **C7. `python3`.** Holds as built. The consumer's C7 pull request adds a read-only `fields` command to `kit/brain.py`
  and pins it in `standard.run` (`args: ["fields"]`, `cwd: "."`) and in `generatedCommands`; the entry, the workflow
  pin and the README's compatibility table carry the same values; a change to any is a gated edit (C3).
- **C9. The Python report (amended).** Until the kit binds reports (H1 fix), the consumer's workflow refuses a Python
  report that names any test file not ending in `.py`, in the step that writes it; after the fix, it passes the report
  through the Python-only option. The report is written outside the checkout and read after the clean-checkout proof.
- **C10. Evidence-writing code (new).** `tools/python_junit.py`, `kit/test_*.py`, `kit/brain.py` and any script a run
  entry or command names are reviewed as code that can write the run's evidence (section 7); the owner either accepts
  that `evidence` is a tripwire against a hostile Python edit in this consumer, or runs the Python tests in a job of
  their own. Recorded in the C7 pull request.
- **C11. POSIX only (new).** A consumer enables `standard.interpreters` only on a Linux runner (`ubuntu-24.04`), where
  the ownership and write-bit checks run (L4).
- **C12. Re-pin.** The consumer re-pins to a kit commit at or after the one that lands H1's fix, or carries C9's guard
  until it does. L1, L2, L3, L5 may follow.

## 10. Could not verify

- The ownership of `/opt/hostedtoolcache/Python/*` and of `/usr/local/lib/python3.12/dist-packages` on a live
  `ubuntu-24.04` hosted runner (the first is documented as the runner user's and would be refused by the uid check;
  the second is root `0755` in the image probed here). The pin step (section 3, item 6) would catch an image change
  of the interpreter, not of its site folders.
- Whether a GitHub-hosted runner reaps background processes between steps (the probes show a daemon outliving its
  step inside one process tree; the runner is documented not to kill it until the job ends).
- Behaviour on Windows beyond reading the code (L4).

## Sources

- dashecorp/diagram-contracts at `ad74ea0` (PR #316): `tools/docs-kit/*`, `docs/security/docs-kit-review.md`,
  `docs/security/docs-kit-review-0.1.1-changes.md`, `docs/decisions-log.md` D78 to D80, `.github/workflows/ci.yml`,
  `docs-kit.config.json`; `256331f` (part 1, PR #313) and `881ed6e` (0.1.0 as reviewed) for the comparisons.
- dashecorp/brain-standard-source at `1985d1d`: `.github/workflows/docs.yml`, `docs-kit.config.json`,
  `tools/python_junit.py`, `tools/docs-guides.test.ts`, `tools/docs-fields.json`, `kit/brain.py` (its argument surface).
- Docker `node:24.22.3`; `ubuntu:24.04` with apt `python3` 3.12.3 and `git`; Python's documented `-I` semantics
  observed through `sys.flags` and `sys.path`; Node's `child_process` `close` semantics observed in probe D.

## Fixes verified

**Re-review of the fixes, 2026-12-13 (PR #318, tree `9043800`, read at `25cd67f`; issue #317).** #316 had merged at
`ad74ea0` (main `f606912`) before these fixes, so 0.1.1 with H1 is on `main`; no consumer has re-pinned and the pilot
has no interpreter entry. The fixes were read in diff and re-probed in the same two images with the same probes and
new ones; the kit's 77 tests pass in both (76 pass, 1 skipped as before), `lock check` 0 problems for 23 files.

- **H1, fixed** (`evidence.ts` `boundOutcomes`, `reportOptions`; `docs-kit.ts`). The forge of probe F, re-run end to
  end on the consumer's steps with this kit, `pythonTests` in its config and `--junit-python` for the Python report:
  `evidence` exit 1, "--junit-python report 1: a Python report vouches only for Python tests, not
  tools/never_run.test.ts > ..." and the marker "not run". The honest run passes (60 cases). The old wiring (both
  reports as `--junit`) fails closed: every Python case refused. Bypasses tried, none counted for a key a doc can name:
  a `.py` file outside `pythonTests.roots` or not matching `files`, no `classname`, `.PY`, `>` inside `classname` or
  `file`, `../`, `./`, a trailing space, a Python key in a Node report, a Node key in a Python report, the same report
  under both flags (refused on the wrong side, so exit 1). `kit/test_x.test.ts.py` under a root counts as a Python key,
  which only a Python marker on that very file can name, and `check` requires the file to define the test. `&#46;py`
  and an absolute path inside the repository decode to the honest key, as the marker is read. A consumer whose config
  lacks `pythonTests` has every Python case refused: the re-pin must add `pythonTests` and switch `docs.yml` to
  `--junit-python`, both gated edits, or `evidence` fails closed.
- **L1, fixed** (`standard.ts` budget, `guides.ts` `blockCommand`, `MAX_COMMAND_RUNS`): six 120 s blocks on a page
  report "may take at most 600 s together ... take 720 s"; 27 blocks over three pages ran the command once per distinct
  plan (twice: two timeouts), every block passed.
- **L2, fixed** (`guides.ts` `KILL_GRACE_MS`, `exit` recorded, streams destroyed): the `setsid` grandchild holding
  stdout settles the step at 2.5 s for a 2 s timeout (8.0 s before).
- **L5, fixed** (`standard.ts` `oneSpelling`): `./kit/brain.py`, `kit//brain.py`, `kit/./brain.py` and
  `node ./tools/x.mjs` are refused with the one-spelling message.
- **L3, L4:** README wording as recommended; C9 to C12 and decision D81 as this review asked.

**0.1.0 and `main` before #316.** Kit 0.1.0 (`881ed6e`) already accepted several `--junit` reports and let any of
them vouch for any key: on its `evidence`, one honest report fails a marker whose test never ran (exit 1) and a second
report naming that test passes it (exit 0). The pilot's `ci.yml` passed one report, written by node:test's reporter
from every repository test file, so `main` was exposed only through S1's accepted residual (repository test code that
rewrites that report), never through a second writer. The consumer's `docs.yml` at `1985d1d` is the first workflow
with two writers, and it still runs kit 0.1.0; it is safe until it re-pins, and must re-pin to a kit at or after
`9043800` with C9's wiring.

No new finding. **Verdict: APPROVE** (the conditions of section 9 stand for the consumer's re-pin).
