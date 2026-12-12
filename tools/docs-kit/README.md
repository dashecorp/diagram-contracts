# Docs kit

The Docs Standard as one folder of code: the checks that hold a repository's docs to the
[Docs Standard](https://www.dashecorp.com/rig/docs-standard.md) (v0.1.1, a pilot) in CI. A doc may say it is
`current` only when CI has a mechanism that keeps it true; the kit reads the docs, the workflow and the test reports
and fails a pull request whose docs claim more than CI holds.

- **Version:** 0.1.0. Every command prints it first; the lock records it.
- **Runtime:** Node 24 (tested on 24.22.3), which runs the `.ts` files by stripping their types. No package, no
  build step, no install: the kit imports only `node:` built-ins and its own files.
- **Canonical copy:** `tools/docs-kit/` in dashecorp/diagram-contracts, where every fix is made and `tsc --strict`
  runs on it. Other repositories vendor a copy at a pinned commit (below).

## Commands

Run every command from the repository root, where `docs-kit.config.json` lies:

```sh
node --disallow-code-generation-from-strings <kit>/docs-kit.ts <command>
```

| Command | What it does | Exit |
|---|---|---|
| `--version` | prints `docs-kit 0.1.0` | 0 |
| `lock check` | holds the kit folder to its manifest and lock (below); reads no config, loads no plugin | 1 on any problem |
| `lock print` | prints the lock the kit's files give now | 0 |
| `lock write` | writes the manifest and the lock again, in the canonical copy after a change; refused in a copy whose lock names a commit | 1 when refused |
| `check` | the Docs Standard rules on every page the config covers | 1 on any finding |
| `report` | the six always-on checks (front matter, links, decision records, generated blocks, review dates, diagrams), report-only | 1 only when a page set matches no page |
| `write` | the pages the plugin writes whole, then every stale generated block, written again | 1 when a block problem is left |
| `scope --event <file>` | on a pull request (the GitHub event file): each current doc whose `describes` paths it changes is changed too or re-confirmed by a body line `docs-confirmed: <doc>`; the decisions log only gains rows; the guide steps it adds are listed | 1 on any problem; 0 on a push |
| `evidence --junit <file>...` | every test a current decision names, every guide step, every `verified-by` marker and the plugin's proven tests passed in the node:test JUnit reports given | 1 on any problem or an empty report |

Each command prints `docs-kit 0.1.0 <command>` first and ends with a count line. Exit 2 is misuse: unknown
arguments, no config file, or a config or plugin the kit refuses (the message goes to stderr).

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
    "guideRunner": "tools/docs-guides.test.ts"
  }
}
```

- `pages`: the Markdown pages the checks read: `include` and `exclude` patterns, where `*` is any characters of one
  segment and `**` any number of folders. An empty set fails unless `"allowEmpty": true`.
- `plugin` (optional): the repository's plugin module (below).
- `standard`: needed by `check`, `scope`, `evidence` and `write`; a config that has it gives every key.
  - `fields`: a JSON file with the root pages' fields (`pages`) and the generators whose `--check` keeps a generated
    page current (`generators`).
  - `rootPages`: pages GitHub shows every visitor, whose fields live in `fields` instead of front matter.
  - `workflow`: the workflow whose live steps keep generated pages and `doc:ci` lines true. It counts only when it runs
    on every pull request: a `pull_request` trigger without `paths`, `paths-ignore`, `branches` or `branches-ignore`.
  - `pathRoots`, `testRoots`: the first folders a backticked path and a named test file may start with.
  - `run`: the run allowlist. A guide's `doc:run` line runs only `node <script>` (this Node, never a program found on
    `PATH`) for a script listed here exactly, a regular file and never a folder or a link. No other program is allowed
    in this version.
  - `guideRunner`: the test file that runs the guide steps (below); the evidence step looks for each step there.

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

## The guide runner

The guide steps run in the repository's own test step, never in the judging check. Put a file like this at the path
`standard.guideRunner` names, inside the test glob, and run the tests with node:test's JUnit reporter:

```ts
import path from 'node:path'
import test from 'node:test'

import { loadPlugin } from '../vendor/docs-kit/docs-kit.ts'
import { guideTest } from '../vendor/docs-kit/guides.ts'
import { guideSteps } from '../vendor/docs-kit/standard.ts'

const repo = path.resolve(import.meta.dirname, '..')
const plugin = await loadPlugin(repo)
for (const step of guideSteps(repo, plugin)) test(...guideTest(repo, plugin, step))
```

Each step runs with `PATH` as its only environment variable, no shell, a timeout and a 1 MiB output cap; a timeout
kills its whole process group.

## Lock and manifest

The kit folder holds two files of its own:

- `docs-kit.sha256`, the manifest: one line `<SHA-256>  <path>` per file of the kit, sorted by path, the form
  `sha256sum --check` reads.
- `docs-kit.lock`: the kit's name and version, the SHA-256 of the manifest's bytes, the repository the copy came from
  (`source`) and the commit it was copied at (`commit`; `null` in the canonical copy).

```json
{
  "kit": "docs-kit",
  "version": "0.1.0",
  "sha256": "<SHA-256 of docs-kit.sha256>",
  "source": "dashecorp/diagram-contracts",
  "commit": null
}
```

The files of the kit are every file of its folder except these two, its own tests (`*.test.ts`) and their
`fixtures/` folder, which stay in the canonical copy. `lock check` fails on a file that is changed, added or missing,
a symbolic link, a manifest out of order, a lock whose `sha256` is not the manifest's, or a version that is not the
code's; in a copy whose lock names a commit, also on any test or fixture file, which a vendored copy does not ship.
`lock write` runs only where `commit` is `null`: a vendored copy that changed can rewrite its own manifest only by
pretending to be the canonical copy, which the upstream comparison below catches.

A copy cannot vouch for itself: anyone who can edit its files can edit its manifest and lock to match. What holds a
vendored copy is its manifest compared with the canonical one at the pinned commit (Vendor it, step 3).

## Vendor it into another project

1. **Pin.** Pick a commit of dashecorp/diagram-contracts (later a release tag of dashecorp/brain-standard, with its
   commit). Copy the kit's files at that commit, as listed in `docs-kit.sha256`, plus `docs-kit.sha256` and
   `docs-kit.lock`, into one folder, for example `vendor/docs-kit/`. Leave out the tests and `fixtures/`.
2. **Record the pin.** In the copy's `docs-kit.lock`, set `source` to the repository and `commit` to the full commit
   id. The lock is not part of the manifest, so this changes no hash.
3. **Verify against upstream.** The copy's manifest must be the canonical manifest at the pinned commit, byte for
   byte, and every file must match it. With `COMMIT` the pinned commit and a clone of the canonical repository at
   `$UPSTREAM`:

   ```sh
   git -C "$UPSTREAM" cat-file -e "$COMMIT^{commit}"
   git -C "$UPSTREAM" show "$COMMIT:tools/docs-kit/docs-kit.sha256" | cmp - vendor/docs-kit/docs-kit.sha256
   git -C "$UPSTREAM" show "$COMMIT:tools/docs-kit/docs-kit.lock" | grep '"sha256"' > /tmp/upstream-sha256
   grep '"sha256"' vendor/docs-kit/docs-kit.lock | cmp - /tmp/upstream-sha256
   (cd vendor/docs-kit && sha256sum --check --strict docs-kit.sha256)
   node --disallow-code-generation-from-strings vendor/docs-kit/docs-kit.ts lock check
   ```

   Do this when vendoring and in review of every pull request that touches the folder. In CI, without fetching
   upstream, pin the manifest's SHA-256 (the upstream lock's `sha256` at `COMMIT`) in the workflow itself and check it
   before `lock check`, so a pull request that edits the copy must also edit the workflow:

   ```sh
   echo "<upstream lock sha256>  vendor/docs-kit/docs-kit.sha256" | sha256sum --check --strict
   (cd vendor/docs-kit && sha256sum --check --strict docs-kit.sha256)
   ```

   Never edit the copy and never run `lock write` in it (it is refused once `commit` is set): a fix goes to the
   canonical copy and comes back as a new pin.
4. **Configure.** Add `docs-kit.config.json` and, if the repository has code for the kit, the plugin module.
5. **Run the guide steps.** Add the guide runner file (above) to the test glob.
6. **Wire CI.** Pin Node to a patch release of 24. Before any other kit command, run `lock check`; then `check`,
   `report`, `scope --event "$GITHUB_EVENT_PATH"` on pull requests, the tests with
   `--test-reporter=junit --test-reporter-destination=<file>`, and after them `evidence --junit <file>` (once per
   report). Give the job `contents: read` and check out with `persist-credentials: false`.
7. **Keep the licence.** The copy keeps `LICENSE`.

## Licence

MIT. See [LICENSE](LICENSE): copyright (c) 2026 Stig-Johnny Stoebakk, the copyright of dashecorp/diagram-contracts,
where the canonical copy lives. A vendored copy keeps that file with it.
