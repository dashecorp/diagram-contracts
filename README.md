# Library: a modular monolith in Node and C#

What happens when two patrons try to hold the same book? This project implements that scenario in Node/TypeScript and C#/.NET 10. Both apps keep their [data](docs/architecture/data.md) in SQLite and follow the same sequence diagram. CI checks the messages they send, and the tests check who ends up holding the book. [See the duplicate-hold flow](docs/architecture/flows/duplicate-hold.md)

**Try it.** [Download the duplicate-hold replay](demo/duplicate-hold.html?raw=true) and open the HTML file in a browser. Choose Node or C# and follow a recorded run through the same diagram. The page works offline.

**Try the lending desk.** Follow the [demo guide](docs/architecture/demo.md#run-the-demo) to run it against Node or C#, place a hold and follow its messages.

Both apps port the MIT-licensed Java library example by Jakub Pilimon and Bartłomiej Słota. Each [flow contract](docs/architecture/flows) says in its front matter whether the pilot covers it (`pilot: yes`). [Original Java project](https://github.com/ddd-by-examples/library)

**Why does the C# library pin two SQLite packages?** Follow the [project brain’s evidence diagram](brain/README.md) from the dependency declaration to the dated shared review.

Browse project decisions, findings, and their shared evidence on the [Diagram Contracts Brain site](https://brains.dashecorp.com/diagram-contracts/). See how it is built in [Brain site](docs/brain-site.md).

**A ten-minute tour**

1. See how the catalogue and lending modules fit together in the [architecture overview](docs/architecture/README.md).
2. Follow a real error from a failed check to the rule it broke in the [verification guide](docs/verification/README.md#reading-a-failure).
3. Read [finding F2 in the Java comparison](docs/java-reference/findings.md). In the original, canceling the second hold made the book available even though the first patron still held it.

**Use this in another project.** Read the [principles](PRINCIPLES.md), copy the [starter](starter/README.md), and choose one interaction from the [contract guide](docs/contract-format.md).

## Where the code is

Find a file or scenario test in the [generated repository map](docs/repo-map.md).

Bring work to `main` through a reviewed pull request; keep no other branch long-lived.

| Part | Where | Entry point |
|---|---|---|
| Node/TypeScript app | [`apps/node/src`](apps/node/src) (modules `catalogue`, `lending`; `commons`) | [`main.ts`](apps/node/src/main.ts): `createLibrary(...)` returns the app (`catalogue`, `lending`, `http`, `listen`, `drain`, `close`) |
| Node tests | [`apps/node/test`](apps/node/test) | [`test/flows/`](apps/node/test/flows); G5 compares the messages they record with each pilot flow ([flow recordings](docs/verification/flow-recordings.md)) |
| C#/.NET app | [`apps/dotnet/src`](apps/dotnet/src): projects `Library.Commons`, `Library.Catalogue`, `Library.Lending`, `Library` | [`Library/Main.cs`](apps/dotnet/src/Library/Main.cs): `LibraryMain.CreateLibrary(LibraryDependencies)` returns a `LibraryApp` (`Catalogue`, `Lending`, `Drain`, `Dispose`) |
| C# tests | [`apps/dotnet/tests/Library.Tests`](apps/dotnet/tests/Library.Tests) | [`Flows/`](apps/dotnet/tests/Library.Tests/Flows) and [`Scenarios/`](apps/dotnet/tests/Library.Tests/Scenarios); the parity check in `all.ts` (`PARITY-missing`) fails a Node test title with no C# test of that display name, apart from reviewed exceptions |
| Java app (an experiment, [its result](docs/experiments/worker-records.md#the-java-experiments-result)) | [`apps/java/src/main`](apps/java/src/main): modules `library.commons`, `library.catalogue`, `library.lending`, `library.main` | [`LibraryMain.java`](apps/java/src/main/library.main/library/main/LibraryMain.java): `LibraryMain.create(LibraryDependencies)` returns a `LibraryApp` (`catalogue`, `lending`, `http`, `drain`, `recordFlow`, `close`) |
| Java tests | [`apps/java/src/test`](apps/java/src/test) | Written first from the docs; the `jdk` job runs them and compares the recorded pilot flows with the diagrams ([ADR 0009](docs/adr/0009-java-gates.md)) |
| Contracts (diagrams) | [`docs/architecture`](docs/architecture) | [`modules.md`](docs/architecture/modules.md), `layers.md`, `events.md`, `data.md`, [`flows/`](docs/architecture/flows) |
| Gates | [`tools/verify`](tools/verify) | [`all.ts`](tools/verify/all.ts) runs the source checks. The [verification guide](docs/verification/README.md#gates) also lists the separate checks |

## Why this exists

When code gets cheap to write, verification becomes the bottleneck. This project is a small,
complete example of a **paved road** for a modular monolith: bounded contexts found by Event
Storming, contracts kept as diagrams, gates that hold the code to them, and shared event plumbing
a product team reuses instead of writing ([runtime](docs/runtime.md)).

## Evidence so far

Whether rules and tests-first make a low-cost model (DeepSeek) write code we keep (D19):

<!-- generated:worker-evidence -->
Across the J07 jobs so far, 552 worker lines had no finding above P3 at their first review, for USD 1.18 of model requests; across the C# port (P9), 20 findings above P3 in 5,367 lines (0.37 per 100); across the Java app (P10), which the worker built from the docs, the lead's tests and the lead's briefs without seeing another app's code, 14 in 7,307 lines (0.19 per 100), for USD 5.70.
<!-- /generated:worker-evidence -->

The per-phase summary, its baseline and every job are in [the worker page](docs/experiments/worker.md#summary-per-phase).
What the Java app showed, with its limits, is in [the Java experiment's result](docs/experiments/worker-records.md#the-java-experiments-result), and the rules it taught for briefing the worker are in [Briefing the worker](docs/experiments/worker-briefs.md).
The numbers above are generated from the [job records](docs/experiments/worker-records.md#summary-per-phase): jobs,
requests, cost, first-pass lines and the rate per 100 lines are summed from the job ledger and the first-pass table,
and the gates (`tools/verify/all.ts`) fail when the paragraph or the phase summary disagrees with them. Only the count of findings
above P3 is a reviewer's count, typed in the summary.

## All documents

| Document | Answers |
|---|---|
| [AGENTS.md](AGENTS.md) | For an AI agent: the layout, the rules, the commands, where to look first |
| [Plan](docs/00-plan.md) | Phases, the pilot slice and how it is measured |
| [Engineering approach](docs/engineering-approach.md) | Each principle, and the gate or review that holds the code to it |
| [Event Storming](docs/domain/event-storming.md) | What happens in a library; where the boundary is |
| [Architecture](docs/architecture/README.md) | C4 views and the architecture contracts |
| [Verification](docs/verification/README.md) | Gates, how a failure reads, what CI runs and the Docs Standard |
| [Code standards](docs/code-standards.md) | Every rule the gates fail on, generated from the rule register |
| [Review checklist](docs/review-checklist.md) | What every review checks beyond the gates |
| [Java reference](docs/java-reference/README.md) | Scenarios to reproduce and the tests that cover them; the [findings in the original](docs/java-reference/findings.md) |
| [Experiments](docs/experiments/README.md) | Worker VM, model costs and verifier budget |
| [Decisions](docs/adr/) and [log](docs/decisions-log.md) | Architecture decisions and who made them |

Each document's front matter gives its kind and status (for this page and the principles, in
`tools/verify/config/docs-standard.json`). A document says `current` only when CI keeps it from drifting; the others
are drafts or dated records ([Docs Standard](docs/verification/README.md#docs-standard)).

## Commands

```sh doc:ci subset
npm ci --ignore-scripts            # the one dev dependency, typescript 6.0.3
npm test                           # Node tests (node --test)
npm run verify                     # gates G1-G4, G6 and G8, and the C# extractor and test-name parity
npm run typecheck                  # tsc --strict
```

Build the C# app with the .NET SDK that `apps/dotnet/global.json` pins and the package feed its `NuGet.Config` names;
CI's `dotnet` job (`.github/workflows/ci.yml`) is the reference command line. Gate the build files first, from the
repository root:

```sh doc:run
node tools/verify/dotnet-build-files.ts
```

Then, in short, from `apps/dotnet`:

```sh doc:ci subset cwd=apps/dotnet
dotnet build tests/Library.Tests/Library.Tests.csproj -c Release --configfile NuGet.Config -p:RestoreLockedMode=true
dotnet exec <artifacts>/bin/Library.Tests/release/Library.Tests.dll   # the exact count is in tools/verify/expected-tests.json
```

To run the local lending desk, follow the [demo guide](docs/architecture/demo.md). For the public deployment, see the [demo plan](docs/00-plan.md#the-demo-on-cloudflare-d41-d48).

## Credits

Domain model, rules, Event Storming material and test scenarios come from the original authors
(MIT, see `LICENSE-original`). The port, the gates and these docs are new work, also under MIT
(`LICENSE`).
