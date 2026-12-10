# Diagram Contracts Brain site

The site shows project decisions and findings alongside their sources. Each Shared evidence row links to the corresponding Engineering Brain page and the file at the revision pinned in the project brain. [Browse the site](https://brains.dashecorp.com/diagram-contracts/)

## Build and preview

The `site` workflow checks that the shared references resolve at the pinned revision and that the pin matches the Engineering Brain's current release. It then generates Markdown from `brain/`. Links to local record and source pages stay on the site. Links to files elsewhere in the repository point to the commit that CI built. [Page step](../scripts/brain-site-pages.mjs)

The workflow checks the byte-exact kit against its manifest in both jobs. The gather job tests the staged kit and runs the content gate. The build job uses the kit's pinned Quartz, runs the config gate, builds offline, and checks the output after adding the page policy and response headers. A pull request produces a downloadable `site` artifact for preview. [Workflow](../.github/workflows/site.yml)

## Deploy

A push to `main` deploys the checked artifact to Cloudflare Pages project `diagram-contracts-brain` using the pinned Wrangler CLI. The deploy step uses the `cloudflare` environment, and the public router serves the site under `/diagram-contracts/`. [Public site](https://brains.dashecorp.com/diagram-contracts/)
