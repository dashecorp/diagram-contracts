---
title: Notes for AI agents
kind: guide
status: draft
owner: lead
describes: [apps, docs/architecture, tools/verify, brain/references.json]
updated: by hand 2026-12-20 by Claude (the Java test runs under Commands, the test tree under Layout, #379); before that 2026-12-20 by Claude (the Java layer allow-lists under Commands, #375); before that 2026-12-19 by Claude (the Java class check under Commands, #373); before that 2026-12-19 by Claude (the Java fact reader under Commands, #371); before that 2026-12-18 by Claude (the apps/java rows under Layout, #369); before that 2026-12-15 by Claude (the Linux note under Commands, #342); before that 2026-12-02 by the lead (Claude) at the handover to Codex (A-1, D51, D54)
checked_on: 2026-12-02
review_by: 2027-01-01
---

# Notes for AI agents

This repository is two ports of [`ddd-by-examples/library`](https://github.com/ddd-by-examples/library),
Node/TypeScript and C#/.NET 10, held to **one set of diagrams** by gates that fail the build when the
code drifts from them. If you review or change the code, read this page first. Every link here works
from a raw GitHub URL, so you need no clone, terminal or API to follow it.

Use the [project brain map](brain/MAP.md) to find dated project decisions and findings with their supporting sources.
Readers can browse these records on the [Diagram Contracts Brain site](https://brains.dashecorp.com/diagram-contracts/).

A record's `shared_reference` of the form `<alias>:<id>` resolves to `records/<id>.md` in the repository and at the
revision that [brain/references.json](brain/references.json) names for the alias. Read the shared record at that
revision, not at the latest commit. To read everything locally, clone both repositories once:

```sh
git clone https://github.com/dashecorp/diagram-contracts.git
git clone https://github.com/dashecorp/shared-engineering-brain.git
git -C shared-engineering-brain checkout <revision from brain/references.json>
```

Then match the shared record's frontmatter `id` to the reference before citing it. A shared record carries its own
`observed_on` (when its claim was checked) apart from its review and provenance dates. If the clone or the revision is
not available, report that gap instead of answering from another revision.

## Where the work stands

The review dates in this page's front matter cover this section.

Updated by hand 2026-12-02 by the lead (Claude), at the handover to Codex (D55).

- Both apps run the pilot slice. The [verification guide](docs/verification/README.md) lists the implemented gates and the G7 domain policy checks.
- The [plan](docs/00-plan.md#lighter-reusable-verification-d52) tracks the remaining work. V-11 checks the container diagram against both apps.
- **Open:** issues #19, #27, #45, #99, and the low-severity findings in
  [review follow-ups](docs/reviews/follow-ups.md).

## Read in this order

1. [README](README.md): what it is, where each app lives, its entry points.
2. [Architecture](docs/architecture/README.md) and its five contracts: [modules](docs/architecture/modules.md)
   (which module and component may use which), [layers](docs/architecture/layers.md),
   [events](docs/architecture/events.md) (who publishes and who handles each event),
   [data](docs/architecture/data.md) (who owns which table) and [flows](docs/architecture/flows/)
   (sequence diagrams of the use cases).
3. [Code standards](docs/code-standards.md) (every rule the gates fail on, generated) and the
   [review checklist](docs/review-checklist.md) (what every review checks): what every change is held to.
4. [Verification](docs/verification/README.md): the gates, how a failure reads, what CI runs and the Docs Standard;
   the C# rules are in its section "The C# app".
5. [Java reference](docs/java-reference/README.md): the business rules as scenarios (S1–S26), pinned in
   `tools/verify/config/scenario-table.json`, and the tests whose titles cite each one. The defects found in the
   original (F1–F14) are a dated record in [findings](docs/java-reference/findings.md).
6. [Decisions log](docs/decisions-log.md): every design decision, who made it, the owner's words.

## Layout

Use the [generated repository map](docs/repo-map.md) to find a public symbol, diagram or scenario test. Regenerate it with `node tools/verify/repo-map.ts > docs/repo-map.md` in the verification environment.

| Path | What |
|---|---|
| `apps/node/src/{catalogue,lending,commons}` | Node modules. `catalogue` and `lending` are the bounded contexts; `lending` has the components `patron`, `book`, `dailysheet` and `patronprofile`; `commons` is the shared kernel (bus, outbox, dispatcher, SQL capability, ids). Each component's `index.ts` is its face: other code imports only that. |
| `apps/node/src/main.ts` | The composition root: `createLibrary` |
| `apps/node/test` | Node tests: `flows/` (end to end, one per flow diagram), `lending/`, `catalogue/`, `commons/` |
| `apps/dotnet/src/Library.{Commons,Catalogue,Lending}` | The C# modules, one project each; folders `Domain`, `Application`, `Infrastructure`, `Web` are the layers. `CatalogueModule.cs` and `LendingModule.cs` wire each module; `*Database.cs` is each module's only database factory. |
| `apps/dotnet/src/Library/Main.cs` | The C# composition root: `LibraryMain.CreateLibrary` |
| `apps/dotnet/tests/Library.Tests` | C# tests; every Node test has a C# test with the same name (test-name parity) |
| `apps/java/src/main/library.{commons,catalogue,lending,main}` | The Java modules, one JPMS module each ([ADR 0009](docs/adr/0009-java-gates.md)); `module-info.java` `requires` exactly the modules diagram's edges. A skeleton: no classes yet, and it does not run |
| `apps/java/javac-sources.txt`, `apps/java/src/test` | The javac file list (every `.java` file under each module root, sorted; `node tools/verify/java-build-files.ts --files` prints it) and the test tree, which holds exactly the pinned tests (the lead's smoke test so far; `node tools/verify/java-build-files.ts --tests` lists them). The pins are in `tools/verify/config/java-build.json` |
| `tools/verify` | The gates, their tests and their deliberately broken fixtures |
| `tools/docs-kit` | The Docs Standard kit, version 0.1.0: one command (`docs-kit.ts`), the docs checks and the Docs Standard's rules other repositories can vendor (its README), with a config file, one plugin module for what a repository owns, and a lock and manifest; it imports nothing outside its folder but that plugin (D68) |
| `docs/` | Contracts, decisions, reviews, security reviews of every third-party tool |

## Rules the gates enforce

- **G1 modules, G2 layers, G3 events, G4 data:** the code's imports, events and SQL must match the
  diagrams. An edge in the code that the diagram does not have fails, with its file and line.
- **G5 flows:** each flow test records what the app did (calls and event deliveries) and the log must
  match the flow's sequence diagram.
- **G6:** 60 or more repeated tokens fail (one home for each piece of logic).
- **G7:** `tsc --strict`, and the C# build with warnings as errors.
- **G8:** a cast needs a one-line reason; no unused export; no assertion inside an `if` in a test; a
  test reaches no file writer (only the app's composition root writes the flow log).
- **C#:** the same contracts through `tools/verify/dotnet-extract.ts`, plus: no `async`, reflection,
  `global using` or extension members; SQL only through the module's capability; no file access but the
  flow-log writer in `Library/Main.cs` (D50), and a C# test only reads files. The full list is in
  Verification, "The C# app".
- **Built-ins:** each layer may use only the built-ins `layers.md` allows (for example `node:http` only
  in a `web` layer; `node:fs` only in `main.ts`, D46).

## Conventions

- Names come from the domain and the diagrams; comments say why and cite the scenario or finding
  (`S18`, `F2`) or the decision (`D45`) a rule comes from.
- A validated value has its own type (`BookId`, `PatronId`); rejections are values, not exceptions.
- Every test names the rule it pins and would fail without it; a fix comes with a negative control.
- A change to a box or an arrow starts with the diagram, in the same pull request.
- `tools/`, the build files under `apps/dotnet` and `apps/java`, the Java test tree and the contracts are
  owned by the lead; a worker changes `apps/*/src` (in Java, `apps/java/src/main`) and is given its tests
  ([ADR 0009](docs/adr/0009-java-gates.md)).

## Commands

```sh
npm ci --ignore-scripts      # typescript 6.0.3, the one dev dependency
npm run verify               # gates G1-G4, G6, G8, the C# extractor and test-name parity
npm run typecheck            # tsc --strict
npm test                     # Node tests
```

The C# build and test commands are CI's `dotnet` job in `.github/workflows/ci.yml` (the reviewed SDK
10.0.404, a locked restore from a local feed of exactly the pinned packages, then `dotnet exec` of the
test assembly with the exact count from `tools/verify/expected-tests.json`).

The gates run on Linux, as in CI. They open each configuration directory beneath a held descriptor through
`/proc/self/fd`, which macOS does not have, so on a Mac `npm run verify` and `tools/verify/repo-map.ts` stop with
`ENOENT` on `/dev/fd/<n>/tools` (`tools/verify/engine/config-snapshot.ts`). On a Mac, rely on CI.

`npm run verify` prints one `design vs code: <diagram> N/M edges built` line per diagram for each app;
an edge that is designed but not built yet is counted, not failed.

The Java fact reader (`tools/verify/java/FactReader.java`) and its adapter (`tools/verify/java-extract.ts`) need the
JDK, so they run only in CI's `jdk` job (ADR 0009, D24), never on a Mac and not in `npm run verify`. There a designed
Java module edge that is not built fails. The same job compiles `apps/java` and runs the class check
(`tools/verify/java-classes.ts`, `javap` on every class: no exit, getenv, reflection, threads and the rest of ADR 0009's list;
with `--test-classes`, each layer's JDK allow-list from `tools/verify/config/java-layers.json` and the main and test names).
It then compiles the pinned tests, runs them with the JUnit console as `nobody` with no network, and
`tools/verify/java-tests.ts` requires the exact Java count from `tools/verify/expected-tests.json`, with nothing
failed, aborted or skipped (ADR 0009, "Test runs").

## How a change lands

- A pull request touching `brain-site/`, `deploy/`, or `.github/workflows/` stays a draft until the owner says yes in chat.
- One issue, one branch (`feature/`, `fix/`, `docs/`, ...), one pull request with `Closes #N` and a
  `## Work record` section: who wrote it, which models (with ids), which reviews and their verdicts,
  what ran. Never push to `main`; never force-push (merge `main` in instead).
- Scan the branch with gitleaks (8.30.1, as CI) before its first push.
- CI's required `check` and `dotnet` jobs must both pass on the exact head; a run with no checks is
  not green.
- A gate or rule change shows it can fail: a broken fixture, and a negative control (break the code,
  see the gate fail, restore). Security-relevant code gets a fresh, independent review until it
  approves; low-severity findings go to [review follow-ups](docs/reviews/follow-ups.md).
- Review-E reviews every pull request (label `needs-review`); the merge gate merges when Review-E
  approved the exact head and every required check passed (D85). A draft from the first rule above
  still waits for the owner's yes. Each decision goes into the
  [decisions log](docs/decisions-log.md) with the owner's words; docs change in the same pull
  request or in the batch that closes the plan step.
- Third-party code (a package, an action, a tool) is reviewed in [`docs/security`](docs/security)
  and approved by the owner before it is used.

## Where things are reviewed

Each merged change has its review report and findings in [`docs/reviews`](docs/reviews) or in its pull
request body ("Work record"). Third-party code is reviewed before use: [`docs/security`](docs/security).
