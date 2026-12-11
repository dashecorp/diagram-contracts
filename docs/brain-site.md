# Diagram Contracts Brain site

The site shows project decisions and findings alongside their sources. Each Shared evidence row links to the corresponding Engineering Brain page and the file at the revision pinned in the project brain. [Browse the site](https://brains.dashecorp.com/diagram-contracts/)

## Build and preview

The `site` workflow checks that the shared references resolve at the pinned revision. Whether the pin matches the Engineering Brain's latest release is checked weekly by the `Brain release` workflow, not on each run. [The shared brain pin](verification/README.md#the-shared-brain-pin) It then generates Markdown from `brain/`. Links to local record and source pages stay on the site. Links to files elsewhere in the repository point to the commit that CI built. [Page step](../scripts/brain-site-pages.mjs)

The workflow checks the byte-exact kit against its manifest in every job. The gather job tests the staged kit and runs the content gate, which turns each Mermaid diagram into a source file for the render job. The render job (kit 1.4.0 and later) draws each diagram as SVG, light and dark, with no permissions, no checkout and no secrets: the kit's pinned renderer is installed from its lockfile with install scripts off and runs as `nobody` with no network. The build job checks every SVG with the kit's SVG gate before it builds with the kit's pinned Quartz. It runs the config gate, builds offline, and checks the output after adding the page policy and response headers. A pull request produces a downloadable `site` artifact for preview. [Workflow](../.github/workflows/site.yml)

The home page shows the SQLite evidence diagram from [`brain/README.md`](../brain/README.md), drawn as a picture with its Mermaid source under it. The page step copies the diagram from the README, without its `click` lines (the kit refuses them; GitHub uses them), and keeps the reader links under it, so the README stays the only source. A `diagram-source` marker before the fence makes the caption and the drawn picture name `brain/README.md` and the diagram's line there (`site.json` lists that file in `diagramSources`, kit 1.4.1). The kit's README lists the renderer's pinned packages and the gates' rules. [Kit README](../brain-site/README.md#diagrams)

## Contracts section

The architecture contracts stay in [`docs/architecture/`](architecture/README.md); they are not brain records. The page step builds a separate Contracts section from them at each build (`--contracts`): an index page, one page for each flowchart contract (modules, layers, events, data) and one for each flow. The home page links to it once; the brain map and the record lists leave it out, and its pages carry their own tag (`contracts`, from the folder). `folders.json` takes in the `contracts` folder, and `site.json` lists `docs/architecture/` in `diagramSources`, so each diagram's caption names its file and line there at the build commit.

Each page shows the diagram as the kit draws it (light and dark SVG, then its exact Mermaid source) and trust facts that the page step generates, never prose written by hand:

| Fact | Where it comes from |
|---|---|
| Gates | A fixed map: G1 modules, G2 layers, G3 events, G4 data, DOTNET for the C# app; G5 and PARITY for flows; G6 clones and G8 standards, which name no contract but show in the index's Gates table, and in its flowchart summary when they count any violation (as do DOTNET and PARITY), so the summary never says "no violations" while the report has some. Each links to its checker file at the build commit, and the build fails if a checker file is missing |
| Status | Flowchart contracts: "Enforced", with the contract's gate count from the verify report, or "failing" if it is not zero. A DOTNET violation fails a contract only when its message names one of the contract's diagrams (`… edge not in <diagram>` or `table not in <diagram>`); the C# app's total stays at gate level, in the index's Gates table, and each page says how many C# violations name none of its diagrams |
| Design vs code | The `design vs code: <diagram> N/M edges built` lines of `npm run verify`, run on the same commit by the site workflow's `contracts-verify` job (the reviewed TypeScript install, as in `ci.yml`), handed to gather as an artifact. A diagram the verifier does not count (Node data, layers) says "not reported" |
| Ports checked | Flowchart contracts only: Node and C# when the report has the C# result |
| Configuration (flows) | The `pilot:` flag in the flow's front matter (`pilot: yes`: G5 fails a `ci` run on a missing or different log; `pilot: no`: G5 does not fail a run because of the flow) and the Node and C# flow test files, named by the diagram's `%% test:` marker, that exist at the commit. The marker must be the file's name, as the verifier requires. These are configuration, not results: the site run does not run G5, which compares each app's recorded log after the app tests in the `ci` workflow. A flow page says "G5 result: Not run in this site workflow" |
| CI run | The URL of the site run that built the page, with the gates its report counts; it must be a run of `dashecorp/diagram-contracts` (and `--repository`, default `$GITHUB_REPOSITORY`, must name that repository) |
| Cited by | Brain records whose body, or a source file they cite, links to the contract's file |

The step reads the verify report strictly and refuses to write the section unless it holds:

- one `contracts: N parsed` line first, with N above zero and equal to the contract diagrams the step finds in `docs/architecture/`;
- one Node summary with all six repository gates (`G1 … G4 …; G6 …; G8 …`); any line that starts with a gate name and a colon must be exactly that summary or the C# one;
- at most one C# summary (`DOTNET: …; PARITY: …`), required when any C# row is present, with exactly one `PARITY skipped N Node tests with computed names` line (informational, not counted);
- per gate as many violation lines as its count: `<gate> <file>:<line>: <message>` for G1-G4, G6, G8 and DOTNET (the file name may hold spaces; any other line that starts with a gate name and a space, such as `G5 …`, is refused); for PARITY, every other `PARITY ` line is one discrepancy record;
- exactly one edge row for each diagram and port the verifier reports (Node: modules, lending-components, events; C#: those and data), none for any other;
- rows that agree: both ports give a shared diagram the same number of designed edges, and each "N not designed" edge is a gate violation (Node: G1 for modules and lending-components, G3 for events must count at least N; C#: exactly N DOTNET lines name the diagram). Fewer edges built than designed is not a violation, because the gates allow a designed edge the code does not have yet.

A duplicate, conflicting, contradictory, malformed or missing row refuses the report.

The contract count and the pages come from one list of mermaid blocks per file, read with one CommonMark fence grammar (up to three spaces in, ``` or ~~~ of three or more, closed by the same character at least as long). A diagram the site shows as a contract is therefore always counted; one in a fence the verifier does not read (it takes only an unindented "```mermaid") makes the counts differ, and the report is refused.

Each contract file must hold exactly its expected contract diagrams (the `%% contract:` marker on a diagram's second line, as the verifier reads it), drawn or not: modules and lending-components in `modules.md`, one each in the other three, one `flow` per flow file. A missing, repeated, misplaced or extra marker fails the build. A diagram without a marker is drawn as an illustration that no gate checks. Two flow files with the same name in different folders fail the build. The H1 follows the same link policy as the rest of the page. A diagram above the H1 fails the build, because the page starts at the H1 and would not show it.

A contract diagram with a Mermaid interaction statement fails the build; the step does not strip it. The step recognises the command syntax at the start of a statement (a line, or after `;`): `click <node> …` and the actor menus `link`, `links`, `properties` and `details` `<actor>: …`; a message such as `Details->>Book: Get title` is not one, and neither is text in a quoted label. The word `click` is also refused anywhere outside a `%%` comment. The brain README keeps its standalone `click` lines for GitHub, so the home page drops those (with or without a terminating `;`) as before, but any other interaction statement left in its diagram fails the build. A diagram the kit would still refuse (another type, say) is not drawn; a fixed line links to it on GitHub, without any of the diagram's text. A backtick fence whose info string holds a backtick fails the build anywhere in the generated pages: CommonMark reads it as prose, the kit's content gate (1.4.3) as a fence. The kit itself is unchanged. The render job writes its diagram count, time and SVG count to the run summary.

## Deploy

A push to `main` deploys the checked artifact to Cloudflare Pages project `diagram-contracts-brain` using the pinned Wrangler CLI. The deploy step uses the `cloudflare` environment, and the public router serves the site under `/diagram-contracts/`. [Public site](https://brains.dashecorp.com/diagram-contracts/)
