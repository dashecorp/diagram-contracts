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
| Gates | A fixed map: G1 modules, G2 layers, G3 events, G4 data, DOTNET for the C# app; G5 and PARITY for flows. Each links to its checker file at the build commit, and the build fails if a checker file is missing |
| Status | Flowchart contracts: "Enforced", with each gate's violation count from the verify report, or "failing" if a count is not zero. Flows: "Enforced" for `pilot: yes` (G5 fails a missing or different log), "Not yet recorded" for `pilot: no` |
| Design vs code | The `design vs code: <diagram> N/M edges built` lines of `npm run verify`, run on the same commit by the site workflow's `contracts-verify` job (the reviewed TypeScript install, as in `ci.yml`), handed to gather as an artifact. A diagram the report does not count says "not reported". G5 runs after the app tests in `ci.yml`, so a flow page shows no edge count |
| Ports checked | Node and C# when the report has the C# result; flows name the Node and C# flow tests that exist at the commit |
| CI run | The URL of the site run that built the page |
| Cited by | Brain records whose body, or a source file they cite, links to the contract's file |

The step refuses to write the section without a complete verify report or a GitHub Actions run URL. A `click` line is dropped with a note, as on the home page; a diagram the kit would still refuse (another type, say) is not drawn and links to its line on GitHub instead. The kit itself is unchanged. The render job writes its diagram count, time and SVG count to the run summary.

## Deploy

A push to `main` deploys the checked artifact to Cloudflare Pages project `diagram-contracts-brain` using the pinned Wrangler CLI. The deploy step uses the `cloudflare` environment, and the public router serves the site under `/diagram-contracts/`. [Public site](https://brains.dashecorp.com/diagram-contracts/)
