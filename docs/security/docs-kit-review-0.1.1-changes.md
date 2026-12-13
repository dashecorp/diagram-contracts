---
title: "Docs kit 0.1.1: changes since the S1 review, for the re-review"
kind: working-paper
status: draft
owner: lead
date: 2026-12-13
purpose: "Consumer condition C8 (issue #315, umbrella #311): what the re-review of kit 0.1.1 must cover"
---

# Docs kit 0.1.1: changes since the S1 review, for the re-review

The S1 review ([docs-kit-review.md](docs-kit-review.md)) approved kit 0.1.0. Kit 0.1.1 starts a second program,
`python3`, and runs commands for generated blocks. Under consumer condition C8 it needs an independent re-review, by a
model other than the author's, before any consumer vendors or re-pins it. This page lists what changed and what that
review must cover. It is not the review.

Part 1 (PR #313) started no new program. It added markers on guides, Python test markers read as text,
`nestedPages`, and several argument sets per script. Part 2 (issue #315) is the subject here, together with part 1 on
the tree that is exported.

## What changed

- **`standard.interpreters.python3`** (`config.ts`): `path`, `realPath`, `version` and `runRoots`. All four keys are
  required. The paths are absolute, in normal form, with no `.` or `..`. The version reads `Python X.Y.Z`. The run
  roots are relative folders outside `node_modules`, `.git` and `.github`. A `python3` entry of `standard.run` is
  refused without this entry. It must pin `args` and `cwd` and name a `.py` script under a run root. `RUN_PROGRAMS` is
  now `node, python3`. Any other program is still refused.
- **`runPlan`** (`standard.ts`, `pythonPlan`): `python3 [-I] [-B] <script> [args]`. Each flag is allowed at most once,
  and any other option before the script is refused. The script and its directory follow the `node` path rules. The
  line must match an entry exactly in script, args and cwd. The plan is `{ program: 'python3', args: ['-I', '-B',
  script, ...args] }`. Node plans are unchanged.
- **The runner** (`guides.ts`). `runNode` became `runProcess(file, cwd, args, env, ...)`, with the same timeout,
  process-group kill and 1 MiB cap. The new `runCommand` reads the config again and refuses a plan whose arguments do
  not start with `-I -B`. It then calls `interpreterScriptProblem`: the script's real path must be the path the plan
  names from the repository's real path, a regular file under a run root. Next comes `interpreterCheck`: the path
  resolves to exactly `realPath`, a regular file outside the real paths of the repository, `os.tmpdir()` and
  `RUNNER_TEMP`. On POSIX it is uid 0 with no `022` bit. `realPath -I -B --version` must print `version`, within 10 s.
  Last, the runner spawns `realPath` with the plan's arguments in `interpreterEnvironment(home)`: `PATH` plus `HOME` and
  `TMPDIR` set to a new `mkdtemp` folder, removed afterwards. Failure text names the real path and version.
- **Command-generated blocks.** `standard.generatedCommands` maps a name to `{ command, timeout }` (`config.ts`).
  `scanGeneratedBlocks` lists a block whose name is a command (`generated-blocks.ts`). `checkDocsStandard` plans each
  such block's command and reports one the runner would refuse (`DOCS-blocks`). It also caps such blocks at 20 a page
  and refuses a name that is also a plugin generator. It never runs the command. `commandBlockSteps` makes each such
  block a guide-runner step of role `generated`. `runGuideStep` runs that step's command and compares its stdout with
  the block, line endings and trailing newlines aside. `evidence` counts these steps with the guide steps.
  `write` (`docs-kit.ts`) now runs each command through `runCommand` before it writes blocks. `report` treats the
  names as known.
- **`scope`** (`scope.ts`, `programsReport`) prints the interpreter entry and each command on every pull request when
  the config has them. A config without them prints exactly what it printed before.
- **Import guard and lock:** no new import outside the allowlist. `docs-kit.ts` now imports `guides.ts`; only
  `guides.ts` and `scope.ts` import `node:child_process`. Version 0.1.1, manifest, lock and the starter's copy written
  again.

## What the re-review must cover

1. **Section 3 as built.** Check items 1 to 6, and every deviation the pull request names: one interpreter entry
   instead of an `interpreter` key on each run entry, `-B` added beside `-I`, a version check by the kit as well as by
   the workflow, `HOME` and `TMPDIR` passed as a new empty folder where section 3 kept `PATH` alone, and run roots.
2. **Time of check to time of use.** The interpreter and the script are checked, then started by path: the
   interpreter by `realPath`, the script by the relative path from `cwd`. Can anything the job controls swap either
   between check and start? A test file that runs earlier in the same Tests step could. Is that wider than what the
   test file can already do?
3. **The ownership and location rule** on the runners consumers use: `/usr/bin/python3.12` on ubuntu-24.04 (uid 0,
   `0755`), and what `RUNNER_TEMP`, `os.tmpdir()` and the repository resolve to there. Also check that a hosted
   tool-cache Python (owned by the runner user) is refused, as intended.
4. **Isolation.** Do `-I -B` and the cleaned environment hold for Python 3.12? Isolated mode, no user site, no
   `PYTHON*` variable, no `.pth` from the user site, `sys.path[0]` not the script's folder. Can `HOME` and `TMPDIR` in a
   fresh folder be abused? Is a `.pth` in the system site still read? It is root-owned, so out of the job's reach.
   One gap found while testing: when the test run collects coverage, as CI's Tests step does with
   `--experimental-test-coverage`, Node's `spawn` adds `NODE_V8_COVERAGE` (a folder path) to every child's environment,
   whatever `env` holds. This is true of the `node` runner since 0.1.0 as well. Python ignores the variable. Is
   "nothing else passes" still a fair claim?
5. **Command blocks.** Does running the commands only in the Tests step keep S1 M5's order (`check` before any
   repository code)? Is `write` running commands acceptable as a local command? Can a Markdown-only pull request do
   more than run an existing pinned command? (It can add a block that names one; `scope` prints the commands.) Is
   the per-page cap of 20 blocks enough for L3, given each block takes up to 120 s?
6. **Config rules.** Check `interpreters`, the `python3` entries of `run` and `generatedCommands` for refusals that
   fail open: duplicate keys, unknown keys, a run root that is a link, and a script outside a run root.
7. **The tests and their skips** (`tools/docs-kit/interpreter.test.ts`). Every refusal runs without Python. The
   interpreter checks use the system's root-owned `echo`, so they run on POSIX only. The positive runs need a
   root-owned `/usr/bin/python3` and skip with a reason elsewhere. The test of a non-root owner runs only where this
   Node is not owned by root (CI); in Docker it is skipped.
8. **The consumer's side** for step C7 of the plan. `kit/brain.py` in the standard's source repository has only
   `map` and `check` today, and `map` writes `MAP.md` into the checkout (C6). A command that prints the spec's field
   table must be added there, read-only, and pinned as a `standard.run` entry and a `generatedCommands` entry. The
   workflow pin of the interpreter and the entry must hold the same values.

## Verification of this change

The pull request for issue #315 records the local CI run (the `ci.yml` check job in Docker `node:24.22.3`, and the
kit's tests on an ubuntu:24.04 image with apt's `python3` 3.12.3), the pilot's `check` and `report` output compared
byte for byte with `main`, and the mutations run against the new code.
