# Brain site kit

The brain site kit turns a brain's Markdown into a static site with search, backlinks, tags, and a link graph. It uses pinned Quartz 5.1.0 in CI. Each site repository (called a wall below) copies the kit and records its version and tree hash in a lock file so CI can check the copy before building.

The site is a read-only view generated from the brain's files. The brain's files remain the source of truth and the lookup source for agents.

Kit 1.3.1 improves graph link contrast in light and dark mode. The sidebar graph uses the panel color and the expanded graph uses the page color. Both get higher-contrast links from the root theme, while page components keep their quieter panel fills and borders. Labels appear on hover or fade in with zoom, and unrelated links dim during hover.

1.3.2: documentation made public-safe. Two gate fixes found by CodeQL: the output gate now decodes decimal, hex and named character references once, as a browser does, so an entity-encoded cross-origin URL such as `&#x2F;&#x2F;host` is refused; and the CSP step hashes inline scripts whose end tag carries whitespace or other text.

1.4.0: Mermaid diagrams, drawn as SVG at build time under the Mermaid security review (option B). The Mermaid code in the brain's Markdown stays the only source. A page shows each diagram as a light and a dark picture, the one for the reader's colour scheme, with a "Diagram source" block holding the exact code, its file and its revision. No Mermaid code runs in a reader's browser, and the page policy is unchanged. See "Diagrams" below.

1.4.1: a diagram fits its card, scaled down to no less than 60 percent of its drawn size (the build adds the drawn width to each picture link as `#w<width>`); a wider one keeps that size and its card scrolls sideways, with an edge shade on the side that has more to see (background gradients only, none on a card that fits). Flowchart labels wrap only past 480 px, so dotted names such as `Microsoft.Data.Sqlite` stay whole. A page generated from another file can name a diagram's real source with a `<!-- diagram-source: <path>[#L<line>] -->` line right before the fence (see "Diagrams").

1.4.2: gate messages quote an attribute value with `JSON.stringify` instead of putting it between plain quotes (CodeQL `js/incomplete-html-attribute-sanitization`, raised on a wall's copy). Only the message text changes; what the gates accept and refuse is the same.

1.4.3: table layout for every table. Every column keeps a minimum width (7 rem, less on a phone), and words, inline code and links break only between words, so a first column holding several code spans no longer squeezes the other columns to one character. The first column wraps between words and code spans; a two-column fact table keeps its plain labels on one line, and its value column still wraps a long hash or path anywhere. A table wider than its card scrolls inside its card; the page never scrolls sideways.

1.4.4: the "Blueprint" diagram style (owner's choice, 2026-12-11). Diagrams draw on pale blue paper (blue-black in dark mode) with 18 px Arial labels, straight connectors, slate-blue boxes, teal database cylinders, violet event hexagons and notes, opaque edge-label backings and bold participant headers; every text pair is at least 8.8:1. The card uses the same paper and a fine blue rule, and each SVG carries its theme's paper as its own background, so a diagram opened on its own reads as it does in its card; in the card the picture is blended (`darken` on light paper, `lighten` on dark) so the card's scroll shades still show over it. A diagram shrinks to fit its card down to 80 percent of its drawn width (was 60) and then scrolls; it never grows past its drawn width, and a diagram has its full height before the reader scrolls to it (`content-visibility: visible`). Each caption ends with an "Open full size" link: a plain link to the picture for the reader's colour scheme (the same CSS picks it), which opens the SVG on its own for the browser's zoom. No script is added and the page policy is unchanged. Opened on its own, the SVG is meant to get one whole policy from `_headers` (`default-src 'none'`, inline styles only, `frame-ancestors 'none'`) and `nosniff`: the `/static/diagrams/*` rule now detaches the policy for every path first, because Pages joined the two and the live header lost `default-src 'none'` (seb-source#197). `lib/live-headers.mjs` checks the live header after a deploy; until it passes there, only the `_headers` file is verified. The SVG gate refuses anything that could run in the file either way. The Mermaid security settings are unchanged; the style is a fixed `themeCSS` string that the SVG gate checks like any other style. Two gate fixes from a review: one CommonMark fence helper (`fenceOpen`, `fenceCloses`, `codeLines` in `lib/diagrams.mjs`) now decides what is code for the diagram step, the HTML escaping, the title and the link check, and a line that starts with backticks and holds another backtick after them is refused, since CommonMark does not read it as a fence; and the diagram check reads each `;`-separated statement, so `a --> b; click a "…"` is refused like a `click` line. From the security review of that change: a code fence inside a list item or a block quote, or an indented fence line, fails the build (the kit reads fences at the top level only and does not guess where a fence in a container ends); and a backslash is refused in a diagram's `style`, `classDef` and `linkStyle` statements and in any CSS the SVG gate reads, since a CSS escape such as `\75rl(` would hide `url(` from both gates.

1.4.5: documentation only; no code changes, and what the gates accept and refuse is the same. The live diagram policy is now verified: `lib/live-headers.mjs` failed on `brains.dashecorp.com/diagram-contracts/` under kit 1.4.3 (no `default-src 'none'`, seb-source#197) and passed after that site's deploy of kit 1.4.4 on 2026-12-11 (about 10:00Z). The site workflow's deploy job runs it right after the Pages deploy, with a bounded retry, so the live header is checked on every deploy (seb-source#202; see "After a deploy").

1.4.6: diagram presentation by Codex. The page gets no script, and the page policy, headers, renderer settings and diagram sources keep their bytes. A new build step, `lib/diagram-views.mjs`, runs on the built HTML after Quartz and before `csp.mjs`. It wraps each light and dark picture pair in a static card. The card has a scroll hint above any drawing wider than the readable column. A wide map gets a bounded scroll window, and the Events map starts on its right edge, where its events are. An "Open full size" button opens a native HTML `popover` that shows the same SVG at its natural size, with "Back to page" and Escape returning to the opener. The caption no longer carries the 1.4.4 "Open full size" links to the bare SVG files. In `assets/custom.scss`, a drawing fits down to 68 percent of its width bucket (was 80) and then scrolls. On a phone, the card uses 10 px of each page gutter. The edge gradients and the `mix-blend-mode` rules of 1.4.4 are removed. On a desktop (1200 px and wider), the page uses the window's width up to 110 rem, search moves above the page instead of filling a column of its own, and text keeps its 40 rem measure, centred in the column, while diagram cards, tables and code blocks may use the whole column (about 1,030 px at 1366 px), centred on the same axis, so a drawing up to that width shows at its natural size; a card is as wide as its drawing's width bucket. Phones and tablets are unchanged. An adopting site adds the `diagram-views.mjs` step to its build job right before `csp.mjs` (seb-source#204).

1.4.7: wide tables on phones, by Codex. A table wider than its column showed no sign that it scrolls, so its last columns looked cut off on a phone. The existing `lib/diagram-views.mjs` step now also turns each Quartz table wrapper into a keyboard-focusable, labelled region with a "Scroll sideways" hint, in the 1.4.6 diagram hint's wording and colours, and links the new stylesheet `assets/table-hints.css`, which the same step copies to the site root. The hint shows only while the table is wider than its space; a table that fits reserves no room for it. The stylesheet also sets the root to `width: auto`, so the page fits the window's usable width when the system reserves a scrollbar gutter. No script, no new build step, and `assets/custom.scss` and its pin are unchanged. An adopting site needs no workflow change (seb-source#208).

1.4.8: desktop alignment and table tab stops, by Codex. From 1200 px up, every top-level block of a page keeps the centred 40 rem text measure, and three kinds of block break out to one shared width and left edge, the whole main column centred on the text: a table with a third cell in any row, a diagram card and a code block. A two-column table such as Fact/Value stays in the text column. A diagram card no longer takes its drawing's width bucket; the drawing keeps its own size and scrolling inside the card. Below 1200 px nothing changes. A table no longer becomes a tab stop by itself: its region gets `tabindex="-1"` and the "Scroll sideways" hint carries `tabindex="0"`, so only a table that overflows, where the hint shows, is reached with Tab; a hidden hint is skipped. Focus on the hint draws an outline inside the table. No script and no new build step; `pins.json` carries the new `custom.scss` hash. An adopting site needs no workflow change (seb-source#210).

1.4.9: documentation only; no code changes, and what the gates accept and refuse is the same. The README links the stripped public copies of the Quartz 5.1.0 and Mermaid 12.3.0 security reviews that the Shared Engineering Brain keeps in `reviews/`, where it names those reviews.

1.4.10: the search finds a word inside a piece of text, and a site can name its link home. The search plugin splits text only at spaces and matches from the start of each piece, so `*.pages.dev` was not found by "pages.dev", nor `docs/ci.yml` by "ci.yml". `lib/patch-search.mjs` gives the index each piece again from the start of every word in it, cut at 32 characters, and the words under a result are chosen around the match. Marks before a word are ignored: ".github" finds what "github" finds; and marks alone ("--") find only a piece that is nothing but marks. "#word" is still a search for a tag. The two dist files are pinned by hash. `lib/patch-graph.mjs` runs it, so an adopting site needs no workflow change. `site.json` may name the link home with `homeLabel` (1 to 40 letters, digits and spaces); without it the link still reads "Brain home". The page policy and the gates' rules are unchanged (seb-source#232).

1.4.11: the look of the What's new page and of the block on the front page, by Codex. CSS only, in `assets/custom.scss`, and scoped to those two places by `body[data-slug="whats-new"] .center article` and `body[data-slug="index"] .center article` (a preview of another page, which Quartz copies outside `.center`, is not styled), and to a list whose entries hold emphasis (`ul:has(> li > em)`), so a site's own plain "What's new" list keeps its look; a test refuses a selector of the block that is not so scoped. No script is added. The page policy and the gates' rules are unchanged; `pins.json` carries the new `custom.scss` hash. The day becomes a timeline, the title stands out, and what happened (Added, Updated, Replaced) is in its own column. The Markdown that `pipeline/lib/site-pages.mjs` writes for the page and the block puts emphasis round the day and the word, and round a bracket at the end of the title; no word or link changes (seb-source#189).

1.4.12: `ws` 8.23.4 in the render lockfile, was 8.23.0, and nothing else. It fixes four denial-of-service advisories, all high (GHSA-rx28-c24h-x234, GHSA-w7p6-25gg-jppr, GHSA-25qv-j4h4-x525, GHSA-8862-65x6-997w, published 2026-12-30 and 2026-12-31), which made `npm audit --audit-level=high` fail every render job. puppeteer-core asks for `^8.23.0`. The release is younger than 14 days, which the re-pin rule allows for a fix of an advisory; its whole diff was read (#245).

## What is in it

| Part | What it does |
|---|---|
| `kit.json` | The kit's name and version |
| `pins.json` | The Quartz commit and tree hash, the three core edits, the graph files' hash and URLs, the search files' hash, and the vendored d3 and pixi.js tarballs with their hashes |
| `quartz.config.yaml` | The reviewed configuration (JSON, which is valid YAML). A site sets only its title and base URL, from its `site.json` |
| `assets/custom.scss` | Dashecorp's CSS for the brain sites, installed at Quartz's supported custom style hook |
| `assets/table-hints.css` | The scroll hint for wide tables (kit 1.4.7), copied to the site root and linked by `lib/diagram-views.mjs` on pages with a table |
| `assets/fonts/` | The Dashecorp website's Inter and JetBrains Mono Latin WOFF2 fonts with their SIL Open Font License 1.1 texts (`Inter-OFL.txt` and `JetBrainsMono-OFL.txt`) |
| `lib/prepare-quartz.mjs` | Checks the Quartz tree against the pins, makes the three core edits, stages local fonts and writes the config with the site's title and base URL |
| `lib/config-gate.mjs` | Refuses a build whose config, plugins, tree or environment is not the reviewed one |
| `lib/content-gate.mjs` | Copies only allowlisted Markdown, rewrites it so Quartz sees nothing it could misuse, makes the home page, checks the links |
| `lib/vendor.mjs` | Fetches d3 7.9.0 and pixi.js 8.22.0 from their pinned npm tarballs into `quartz/static/vendor/` |
| `lib/patch-graph.mjs` | Points the graph plugin at the vendored files instead of jsDelivr, then patches the search |
| `lib/patch-search.mjs` | The search's word splitter (kit 1.4.10), used by `patch-graph.mjs` |
| `lib/offline.sh` | Runs the build with no network |
| `lib/csp.mjs` | Puts the page policy, no-referrer and noindex first in every page's `<head>` |
| `lib/headers.mjs` | Writes `_headers`, the response headers Cloudflare Pages sends for every path |
| `lib/live-headers.mjs` | The post-deploy check of the live headers of the home page and one diagram file (kit 1.4.4) |
| `lib/output-gate.mjs` | Refuses a site that loads anything from outside its own origin, or whose `_headers` is not the kit's, or that holds another file Pages reads as configuration or code |
| `lib/kit-lock.mjs` | Prints the kit's lock (version and the SHA-256 of its tree) and checks a copy against it |
| `lib/diagrams.mjs` | Diagrams: the extraction and checks the content gate uses, and the page markup |
| `lib/svg-gate.mjs` | The SVG gate, the install step that stamps each SVG and copies it to `quartz/static/diagrams/`, and the check of the render lockfile against `pins.json` |
| `render/` | The render kit: `package.json` and `package-lock.json` (the three reviewed pins), `render.mjs` (draws each `.mmd`, light and dark), `config.mjs` (the kit's fixed Mermaid configuration: strict, plain SVG labels, a flowchart wrapping width of 480 px so dotted names stay whole, the Blueprint light and dark palette and its fixed `themeCSS`) and `contain.sh` (runs it as `nobody`, with no-new-privs and no network) |
| `audit/audit-npm-tree.py` | The static audit of Quartz's lockfile (condition 1) |
| `test/gates.test.mjs`, `test/diagrams.test.mjs` | The gates' tests: `node --test "kit/site/test/*.test.mjs"`. No Quartz, no install, no network |
| `test/fixtures/` | `diagrams-preview.md`, a page with a flowchart and a sequence diagram that a preview build adds, and `broken.mmd`, the render job's negative control |

## What a wall keeps next to its copy

A wall copies this folder to `brain-site/` and adds files of its own, which are not part of the kit's hash. The kit itself never holds a `folders.json`, `site.json` or `kit.lock` (`kit-lock.mjs print` and `manifest` refuse one).

| File | Holds |
|---|---|
| `folders.json` | The folder allowlist: `{ "files": [...], "folders": [...] }`, paths relative to the folder the gate reads. Nothing else goes in |
| `site.json` | `{ "title", "baseUrl", "home", "homeLabel", "sourceUrl" }` supplies the site title, its host with an optional path, and the allowlisted file to use as the home page. Omit `home` to generate a list of all pages. `homeLabel` (optional, 1 to 40 letters, digits and spaces) names the link home, which else reads "Brain home". `sourceUrl` (optional, `https://github.com/<owner>/<repo>/blob`) is where a release build links each diagram's file at its revision; leave it out for a repository that readers cannot open. `diagramSources` (optional) lists files, or folders ending in `/`, that a diagram-source marker may name although they are not in the gathered tree. Public shared brains are served at `brains.dashecorp.com/<brain>`. Company brains use the same path structure on a separate host behind access control. The router fetches the Cloudflare Pages project as its origin. Links use the router URL. Use that URL's host and path as `baseUrl`. The build sets `BASE_PATH` from the path and patches the graph to load its dependencies from `<base path>/static/vendor/` |
| `kit.lock` | The kit's name, version and tree hash, as `node kit/site/lib/kit-lock.mjs print kit/site` prints them in the kit's own repository |
| `kit.sha256`, kept outside `brain-site/` (for example `.github/brain-site.sha256`) | The kit's files and their SHA-256, as `node kit/site/lib/kit-lock.mjs manifest kit/site` prints them: one `<SHA-256>  <path>` line per file |

**How a wall checks its copy.** Never with the copy's own code: a changed copy could change its checker too. Before every build, and again in the build job on what it was handed, the wall's CI runs coreutils on the manifest it keeps outside the copy:

```sh
cd brain-site && test -z "$(find . ! -type f ! -type d)" \
  && sha256sum -c --strict --quiet ../.github/brain-site.sha256 \
  && find . -type f ! -name folders.json ! -name site.json ! -name kit.lock ! -name kit.sha256 | sed 's|^\./||' | LC_ALL=C sort \
     | diff - <(cut -c67- ../.github/brain-site.sha256 | LC_ALL=C sort)
```

The check requires regular files and directories, matching SHA-256 digests, and an exact match between the manifest and the kit file list. The manifest hashes the original bytes, so converting LF to CRLF with `core.autocrlf` causes a mismatch. Preserve LF in the copy and the manifest through `.gitattributes`, for example with `brain-site/** -text` and `.github/brain-site.sha256 -text` or `text eol=lf`. The lock treats CRLF as LF and hashes one line per kit file, sorted by path, in the form `<path> <SHA-256 of its bytes>`. Generate the lock and manifest from the kit source. In each site repository, update the copy, the lock, and the manifest together in a reviewed pull request. CI checks the copy with a checker kept outside it.

## How a site is built

Run gather and build in separate CI jobs. See the site workflow at `.github/workflows/site.yml` in the site repository.

1. **gather** can read the repository (`contents: read`).
   - It runs the site repository's layout check to refuse symbolic links and special files.
   - It runs the kit's tests and checks the copy against its lock and manifest, with code outside the copy.
   - It runs `lib/content-gate.mjs` with `--diagrams` and `--revision` (and `--link` for a release). Only allowlisted Markdown, rewritten, leaves this job, with the kit, the wall's three files and the diagrams' `.mmd` files and list.
   - It uploads a second artifact for the render job: only the kit, its manifest and the `.mmd` files.
2. **render** has `permissions: {}`, no checkout, no secrets and no environment (the Mermaid review's conditions).
   - It checks the kit copy against the manifest with `sha256sum`, and the render lockfile against `pins.json` (`svg-gate.mjs check-lock`).
   - It prints the version of the runner image's Chrome, and fails if there is none. Chrome is never downloaded.
   - It runs `npm ci --ignore-scripts --no-audit --no-fund` from `render/package-lock.json`, so npm checks every tarball against its sha512 integrity and puppeteer's install script never runs. Then `npm audit signatures`, and `npm audit --audit-level=high`: any high or critical advisory fails the job.
   - It renders through `render/contain.sh`: as `nobody`, with no-new-privs, in a network namespace with no network, from a folder it cannot write. The script proves each of these first. Each diagram has a 30-second limit and the job a 10-minute one.
   - A negative control: `test/fixtures/broken.mmd` must fail the render.
   - Only regular `.svg` files and a count leave it, as an artifact.
3. **build** has `permissions: {}`, no secrets and no environment.
   - It checks the copy against the manifest again, with `sha256sum`, before any of the copy's code runs.
   - It writes the site's base URL to the job's environment only after it matches the kit's pattern (no newline, no `=`).
   - It fetches Quartz at the pinned commit, checks the commit, tree hash and pinned files, then makes the three core edits, stages the fonts and writes the config (`prepare-quartz.mjs`). The root stylesheet resolves its font paths under the site's base path. Quartz copies the fonts and license texts into the published static assets.
   - The config gate runs (`config-gate.mjs`).
   - It runs `npm ci --ignore-scripts --no-audit --no-fund`.
   - It vendors d3 and pixi.js (`vendor.mjs`) and patches the graph and the search (`patch-graph.mjs`).
   - It runs the SVG gate on the render job's files and installs them (`svg-gate.mjs install`): exactly the diagrams the content gate listed, light and dark, each stamped with a comment naming its source file, line and revision, into `quartz/static/diagrams/`, with a manifest of their SHA-256.
   - The config gate runs again.
   - It builds with no network (`offline.sh`) and checks that nothing else in the Quartz tree changed.
   - It runs `node kit/site/lib/diagram-views.mjs <built site folder>` to add the diagram controls and the table scroll regions to the rendered HTML. Run this step in each adopting site's build after Quartz and before the existing page policy, headers and output gate steps.
   - It adds the page policy (`csp.mjs`) and `_headers` (`headers.mjs`), and runs the output gate (`output-gate.mjs`) with the vendor and diagram manifests.
4. **deploy** runs in a separate job after the Pages origin is behind Cloudflare Access and its route is configured on the appropriate brains host. Use the site repository's deployment rule and run it only after the output gate passes. A site that publishes releases only must also have a successful publish run on the main branch and a built site that passes its leak gate. The deploy job alone receives the site's Cloudflare token, in an environment restricted to the main branch. Install the pinned Wrangler CLI from a full lockfile with `npm ci --ignore-scripts` in a step without the token. Check the downloaded site against the digest from the build job, then run `wrangler pages deploy` from a fresh empty folder with the token scoped to that step. Keep the CLI pin under `deploy/` and the job in `.github/workflows/site.yml`. The site carries its own `_headers` for every path.
   - `Referrer-Policy: no-referrer` and `X-Robots-Tag: noindex, nofollow`, as the second use requires;
   - `Content-Security-Policy: frame-ancestors 'none'` and `X-Frame-Options: DENY`: a page's `<meta>` policy cannot forbid framing, so this second policy adds that one directive, and every other directive stays in the page's own policy with its hashes;
   - `X-Content-Type-Options: nosniff`;
   - for `/static/diagrams/*` only (kit 1.4.4), one whole policy in place of the one for every path: `! Content-Security-Policy` removes that one, then `default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; frame-ancestors 'none'`, so an SVG opened on its own is inert. Pages applies rules in file order and joins a header set by two matching rules with a comma; before 1.4.4 the live header of a diagram file lost `default-src 'none'` that way (seb-source#197, see "After a deploy").

   **After a deploy**, check what readers get: `node kit/site/lib/live-headers.mjs <site URL>` reads the home page's headers and those of the first diagram file it names (or `--svg <path>`), and fails unless the diagram file has `image/svg+xml`, `nosniff` and exactly the policy above. It exits 3 when the site names no diagram. The live policy is verified: on 2026-12-11 the live header of `brains.dashecorp.com/diagram-contracts/` under kit 1.4.3 lacked `default-src 'none'` and the check failed on it; after that site's deploy of kit 1.4.4 (about 10:00Z the same day) it passed. It stays verified because the site workflow's deploy job runs the check right after every Pages deploy (kit 1.4.5): GET requests only, with no secret, up to 5 tries 20 seconds apart while the new deploy reaches the edge. Any exit other than 0 fails the job, except 3 on a site whose pages hold no diagram yet; a site that has diagrams treats 3 as a failure too.

   The output gate checks that `_headers` is exactly the kit's, and that the site holds no `_redirects`, `_routes.json`, `_worker.js` or `functions/`, which Pages would read as configuration or run as code.

## The review's conditions, and where each is enforced

The kit follows the Quartz 5.1.0 security review, whose conditions this README lists. The review takes precedence if a condition differs. The full review is private; its stripped public copy is [reviews/quartz-5-1-0.md](https://github.com/dashecorp/shared-engineering-brain/blob/main/reviews/quartz-5-1-0.md) in the Shared Engineering Brain (`public/reviews/` of its source repository), with the verdict, the 14 conditions and the findings behind them. The address answers once the brain's public mirror is public.

| # | Condition | Where |
|---|---|---|
| 1 | Pin: commit and tree hash; `npm ci --ignore-scripts --no-audit --no-fund` from the tag's lockfile; `audit-npm-tree.py` once | `pins.json`, `prepare-quartz.mjs` (a pin that is not recorded stops the build), the install step. `audit/` runs on request (`workflow_dispatch` with `audit`); it ran once on this lockfile before the first install (499 of 499 tarballs matched) |
| 2 | Exactly the reviewed plugins, npm sources only; stock `quartz.ts`; no `quartz.lock.json` or `.quartz/` | `config-gate.mjs`, before and after the install. The seven, plus `description` 1.0.2 (below) |
| 3 | `analytics: null`, local fonts, no CDN caching, the site's own base URL, no layout groups | `quartz.config.yaml`, the base URL from `site.json` (`prepare-quartz.mjs`), and the exact theme, all checked by `config-gate.mjs` |
| 4 | The graph patched to load the vendored d3 7.9.0 and pixi.js 8.22.0 (with its unsafe-eval package) | `vendor.mjs`, `patch-graph.mjs` |
| 5 | Remove the cdnjs preconnect line from `Head.tsx` and delete `quartz/static/giscus/`. Kit 1.3.0 adds a third core edit at the supported `quartz/styles/custom.scss` hook. | `prepare-quartz.mjs` checks the `Head.tsx` hash and line text, and checks both the stock and replacement stylesheet SHA-256 pins before writing. The replacement is CSS with same-origin font URLs. |
| 6 | `CI=true node quartz/bootstrap-cli.mjs build -d … -o <fresh>`; never `npx`, `npm run`, `--serve` or `quartz plugin` | The build step; `config-gate.mjs` refuses if `CI` is not `true`, an override variable (`QUARTZ_ALLOW_BROKEN_PLUGINS`, `QUARTZ_ALLOW_INCOMPATIBLE_PLUGINS`, `ESBUILD_BINARY_PATH`) is set, or a variable that loads other code into Node, the dynamic loader or a shell, or configures npm (`NODE_OPTIONS`, `NODE_PATH`, `LD_PRELOAD`, `LD_LIBRARY_PATH`, `BASH_ENV`, `ENV`, any `npm_config_*` and the like) |
| 7 | No permissions, no secrets, no environment, no network during the build; it sees only allowlisted content and the kit | The build job; `offline.sh` (a DNS lookup must fail first); the gather job hands over only the gate's output, the kit and the wall's three files |
| 8 | Content gate: frontmatter key allowlist, no `permalink` or aliases, tag pattern, no `..` and no leading `/`, raw HTML escaped, remote images dropped | `content-gate.mjs`. It regenerates every frontmatter, so only `title` and `tags` exist, then checks its own output. It also refuses an allowlist entry that is absolute or climbs, and a symbolic link, and turns links and reference definitions to `javascript:`, `vbscript:` and `data:` into plain text |
| 9 | Output gate, and the page policy first in `<head>` with each page's script hashes | `csp.mjs`, `output-gate.mjs` |
| 10 | No Mermaid in the page; diagrams only as build-time SVG under the Mermaid review (below). obsidian-flavored-markdown stays off | `config-gate.mjs` (not one of the allowed plugins); `content-gate.mjs` and `diagrams.mjs`; the render job; `svg-gate.mjs`; `output-gate.mjs`; `headers.mjs` |
| 11 | Patch both graph dist files, and check both hashes | `patch-graph.mjs`. The files must be identical and match `pins.json` |
| 12 | pixi.js transcoder URLs: exempt only inside the vendored file identified by its hash; `worker-src 'none'` | `output-gate.mjs` (the exemption is keyed on the hash the vendor step recorded); `csp.mjs` |
| 13 | Frontmatter opening line exactly `---`; tags in `tag` and `tags`; a non-string source is refused | `content-gate.mjs` (every frontmatter kind is replaced); `config-gate.mjs` |
| 14 | `externalLinkIcon: false` | `quartz.config.yaml`, checked by `config-gate.mjs` |

The second use, a private site, added three conditions, which the kit applies to every site:

| Added | Where |
|---|---|
| No referrer: `Referrer-Policy: no-referrer` on every page | `csp.mjs` adds the `<meta>`; `_headers` (`headers.mjs`, checked by `output-gate.mjs`) sends the header |
| No indexing: `noindex, nofollow` on every page | `csp.mjs` adds the `<meta>`; `_headers` sends `X-Robots-Tag`; no `sitemap.xml` and no RSS feed (`quartz.config.yaml`, checked by `config-gate.mjs`) |
| A folder allowlist | The wall's `folders.json`, enforced by `content-gate.mjs` |

**The eighth plugin, `@quartz-community/description` 1.0.2,** was reviewed for the second use on November 19, 2026, and is required for every site. Quartz's search reads each page's text from `file.data.text`, which this plugin sets. Without it, the content index is empty and search matches titles only. The plugin is in Quartz's audited lockfile.

Search and the graph put the full text of every page into `static/contentIndex.json`. A private site serves it behind the same Access policy as the pages.

## Diagrams

The Mermaid security review chose option B: Mermaid runs only in CI, in a contained job, and readers get static SVG files in `<img>` elements. Its stripped public copy is [reviews/mermaid-12-3-0.md](https://github.com/dashecorp/shared-engineering-brain/blob/main/reviews/mermaid-12-3-0.md) in the Shared Engineering Brain (the full review is private, and the address answers once the mirror is public). Its ten conditions, and where each is enforced:

| # | Condition | Where |
|---|---|---|
| 1 | Pins: `mermaid` 12.3.0 (also an override), `@mermaid-js/mermaid-cli` 12.2.0, `puppeteer` 25.19.0, in a committed lockfile resolved with `--before` at least 14 days back; install only with `npm ci --ignore-scripts` | `render/package.json`, `render/package-lock.json`, `pins.json` `render`, `svg-gate.mjs check-lock`, the render job |
| 2 | `npm audit signatures` passes; any critical advisory, and any high one, fails the run | The render job |
| 3 | No browser download: the runner image's Chrome, its version printed, the job failing without it | The render job (`PUPPETEER_EXECUTABLE_PATH`); `--ignore-scripts` |
| 4 | Containment: `permissions: {}`, no checkout, secrets or environment; only the `.mmd` files and the render kit in, only SVG out; `nobody`, no-new-privs, no network, read-only files, proven first; `--no-sandbox` only inside that | The render job; `render/contain.sh` |
| 5 | Fixed configuration: `securityLevel: "strict"`, `htmlLabels: false`, `deterministicIds: true`, the default `maxTextSize` and `maxEdges`, no icon packs. The content gate refuses `%%{` directives, front matter, image shapes and types off the allowlist | `render/render.mjs`; `diagrams.mjs` (`diagramProblems`) |
| 6 | A per-diagram (30 seconds) and a per-job (10 minutes) timeout | `render/render.mjs`; the render step's `timeout 600` and the job's `timeout-minutes` |
| 7 | The SVG gate and the output gate; SVG only through `<img>`, never inlined | `svg-gate.mjs` (`checkSvg`, `installDiagrams`); `output-gate.mjs` |
| 8 | `_headers` for `/static/diagrams/*` | `headers.mjs`, checked exactly by `output-gate.mjs`; the live header by `live-headers.mjs` after a deploy (kit 1.4.4) |
| 9 | Fixtures that must fail: a broken diagram, and hostile ones refused or clean | `test/diagrams.test.mjs`; the render job's negative control |
| 10 | The page policy does not change | `csp.mjs`; a test that it is byte-identical to kit 1.3.2's |

**What the content gate refuses in a diagram.** A type other than `flowchart`, `graph` or `sequenceDiagram` (a new type is a new decision); any `%%{` (init and config directives); front matter; a `click`, `link`, `links`, `callback`, `properties`, `details` or `href` statement, at the start of a line or after a `;` (in a flowchart, quoted labels are blanked first); `href`; a `call` callback; shape data `@{ … }` (image and icon shapes); `url(`; `javascript:`; an HTML tag other than `<br>`; a source over 50,000 characters; an unclosed fence. A refused diagram fails the build with its file and line. Anywhere in a page, outside a code block, these fail the build too: a line that starts with backticks and holds another backtick after them (CommonMark reads it as a paragraph, not a fence); a fence in a list item or a block quote; and a fence line with any indentation. The kit reads fences at the top level only. Only a fence whose info string is exactly `mermaid`, at the start of a line and outside another fence, is a diagram; one inside another code block stays code. A backslash in a `style`, `classDef` or `linkStyle` statement is refused (a CSS escape).

**A diagram's source when the page is generated.** A page written by a generator from another file (a home page built from a README, say) puts `<!-- diagram-source: brain/README.md#L14 -->` on the line right before the fence. The path is repository-relative, of plain segments (no `..`, `.`, leading `/` or backslash), and must be a file the folder allowlist takes into the site (checked against the gathered list, never the disk, so a file outside the allowlist is never named) or listed in `site.json` `diagramSources` (plain relative files, or folders ending in `/`); `#L<line>` is optional. The caption, the link (with its line anchor) and the SVG stamp then name that file; the marker leaves the page. A malformed marker, a path not allowed, or a marker not directly before a mermaid fence fails the build. Without a marker the page's own file is named.

**What a page shows.** The diagram card uses the reader's colour scheme and the SVG's original alt text. A scroll hint appears above a drawing that exceeds the card's readable width. Large maps have a bounded scroll area. “Open full size” displays the same SVG at its natural dimensions in a native HTML popover. “Back to page” and Escape return to the opener. The caption gives the source file, line and revision, with a link to the file for a release with `sourceUrl`. The exact code follows.

**What the SVG gate refuses.** Any element off its allowlist (the shapes, text, markers, gradients, filters and styles Mermaid draws), so `<script>`, `<foreignObject>`, `<image>`, `<a>`, `<iframe>` and animation elements among them; an `on…` attribute; an `href`, `xlink:href` or `src` that is not a `#fragment` (after decoding character references); `@import`, a `url()` other than `url(#id)`, a backslash (a CSS escape, kit 1.4.4), and CSS that runs code, in a `<style>` element or a style attribute; a `javascript:` or `data:` URL in an attribute; a DOCTYPE, entity, CDATA section or processing instruction; malformed or unbalanced markup; more than one root; a file over 1,000,000 bytes. The install step also refuses a missing or extra file. The output gate runs the SVG gate on every `.svg` in the site, refuses a file in `static/diagrams/` that is not in the install manifest with its SHA-256, and an `<img>` that points into `static/diagrams/` at any other file.

**The third-party pins** (from the Mermaid security review; a change to any of them is a new review):

| Package | Version | npm integrity |
|---|---|---|
| `mermaid` | 12.3.0 | `sha512-4113TdXeLAsMruJ79OpFL5O8+LTFXhQqZ260rF3tgUmiNAtRm4Uume04I+65PRN6yZ69J4f8rVYWW8zRk65UYw==` |
| `@mermaid-js/mermaid-cli` | 12.2.0 | `sha512-oPfUxf4ly4MEf2wIgJh7DvtCz5mQFn9KFqCOZv5k2Vo7AtCAXO3NULy3W3UpNHDrP05Lbld7Gn6XeUgUWVpA2g==` |
| `puppeteer` | 25.19.0 | `sha512-38yJg6bAi6TOfQr/UTKllIVfm5zMWxBzURETCF3mzSylKQr9yUMyLz7YMl2yJCgfkJfhRl+j0qeKtm++X4J68w==` |

`render/package-lock.json` (SHA-256 `d7b43aa0e1b38683e84869721be5c097a096fb74365a6063d4381a3468265c61`, pinned in `pins.json`) was resolved from registry metadata with `npm install --package-lock-only --ignore-scripts --before=2026-11-26T00:00:00Z`, which installs nothing. Kit 1.4.12 then moved one entry by hand, `ws` to 8.23.4. It holds 202 packages, each from `registry.npmjs.org` with a sha512 integrity that `npm ci` checks against every tarball it installs. Only `puppeteer` has an install script (it downloads a browser), and `--ignore-scripts` keeps it from running. The packages run only in the render job, never in a reader's browser, and no Mermaid code is published.

## What the content gate adds

- **A link home and a date.** Every page but the home page starts with "← Brain home" (or the site's own `homeLabel`) and, when the gate knows it, the date of its file's last commit (from `git log` in the gather job).
- **A link check.** A relative Markdown link must point at another page of the site. A link to a missing file, a file the allowlist leaves out, or a non-Markdown path fails the build. Use backticks for those instead.
- **The home page.** The file `site.json` names as `home` becomes `index.md`: its links are rebased to the top, and it carries no link home. Without one, the gate writes a list of every page by folder.

## Changing the kit

- **A pin, the lockfile, a plugin, the render pins or lockfile, a diagram type, the Mermaid configuration, the render job's containment, or a new source in the page policy or `_headers`:** a new review first (the reviews' "Re-review if" lists). Never update a hash to make a build pass. A version change in this one kit is a new review for every site at once.
- **Any other change.** Raise the version in `kit.json` in the kit source and update the source repository's `site/kit.lock` if it builds a site of its own. Then update the copy, the lock, and the manifest together in each site repository.
- **Re-pins:** wait 14 days after a release unless it fixes an advisory. Diff the lockfile, query OSV, and re-review the packages that changed and load at build time.
