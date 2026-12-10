# Diagram Contracts Brain site

The site shows project decisions and findings alongside their sources. Each Shared evidence row links to the corresponding Engineering Brain page and the file at the revision pinned in the project brain. [Browse the site](https://brains.dashecorp.com/diagram-contracts/)

## Build and preview

The `site` workflow checks that the shared references resolve at the pinned revision. Whether the pin matches the Engineering Brain's latest release is checked weekly by the `Brain release` workflow, not on each run. [The shared brain pin](verification/README.md#the-shared-brain-pin) It then generates Markdown from `brain/`. Links to local record and source pages stay on the site. Links to files elsewhere in the repository point to the commit that CI built. [Page step](../scripts/brain-site-pages.mjs)

The workflow checks the byte-exact kit against its manifest in every job. The gather job tests the staged kit and runs the content gate, which turns each Mermaid diagram into a source file for the render job. The render job (kit 1.4.0 and later) draws each diagram as SVG, light and dark, with no permissions, no checkout and no secrets: the kit's pinned renderer is installed from its lockfile with install scripts off and runs as `nobody` with no network. The build job checks every SVG with the kit's SVG gate before it builds with the kit's pinned Quartz. It runs the config gate, builds offline, and checks the output after adding the page policy and response headers. A pull request produces a downloadable `site` artifact for preview. [Workflow](../.github/workflows/site.yml)

The home page shows the SQLite evidence diagram from [`brain/README.md`](../brain/README.md), drawn as a picture with its Mermaid source under it. The page step copies the diagram from the README, without its `click` lines (the kit refuses them; GitHub uses them), and keeps the reader links under it, so the README stays the only source. A `diagram-source` marker before the fence makes the caption and the drawn picture name `brain/README.md` and the diagram's line there (`site.json` lists that file in `diagramSources`, kit 1.4.1). The kit's README lists the renderer's pinned packages and the gates' rules. [Kit README](../brain-site/README.md#diagrams)

## Deploy

A push to `main` deploys the checked artifact to Cloudflare Pages project `diagram-contracts-brain` using the pinned Wrangler CLI. The deploy step uses the `cloudflare` environment, and the public router serves the site under `/diagram-contracts/`. [Public site](https://brains.dashecorp.com/diagram-contracts/)
