# Brain site kit

The brain site kit turns a brain's Markdown into a static site with search, backlinks, tags, and a link graph. It uses pinned Quartz 5.1.0 in CI. Each site repository (called a wall below) copies the kit and records its version and tree hash in a lock file so CI can check the copy before building.

The site is a read-only view generated from the brain's files. The brain's files remain the source of truth and the lookup source for agents.

Kit 1.3.1 improves graph link contrast in light and dark mode. The sidebar graph uses the panel color and the expanded graph uses the page color. Both get higher-contrast links from the root theme, while page components keep their quieter panel fills and borders. Labels appear on hover or fade in with zoom, and unrelated links dim during hover.

1.3.2: documentation made public-safe. Two gate fixes found by CodeQL: the output gate now decodes decimal, hex and named character references once, as a browser does, so an entity-encoded cross-origin URL such as `&#x2F;&#x2F;host` is refused; and the CSP step hashes inline scripts whose end tag carries whitespace or other text.

## What is in it

| Part | What it does |
|---|---|
| `kit.json` | The kit's name and version |
| `pins.json` | The Quartz commit and tree hash, the three core edits, the graph files' hash and URLs, and the vendored d3 and pixi.js tarballs with their hashes |
| `quartz.config.yaml` | The reviewed configuration (JSON, which is valid YAML). A site sets only its title and base URL, from its `site.json` |
| `assets/custom.scss` | Dashecorp's CSS for the brain sites, installed at Quartz's supported custom style hook |
| `assets/fonts/` | The Dashecorp website's Inter and JetBrains Mono Latin WOFF2 fonts with their SIL Open Font License 1.1 texts (`Inter-OFL.txt` and `JetBrainsMono-OFL.txt`) |
| `lib/prepare-quartz.mjs` | Checks the Quartz tree against the pins, makes the three core edits, stages local fonts and writes the config with the site's title and base URL |
| `lib/config-gate.mjs` | Refuses a build whose config, plugins, tree or environment is not the reviewed one |
| `lib/content-gate.mjs` | Copies only allowlisted Markdown, rewrites it so Quartz sees nothing it could misuse, makes the home page, checks the links |
| `lib/vendor.mjs` | Fetches d3 7.9.0 and pixi.js 8.22.0 from their pinned npm tarballs into `quartz/static/vendor/` |
| `lib/patch-graph.mjs` | Points the graph plugin at the vendored files instead of jsDelivr |
| `lib/offline.sh` | Runs the build with no network |
| `lib/csp.mjs` | Puts the page policy, no-referrer and noindex first in every page's `<head>` |
| `lib/headers.mjs` | Writes `_headers`, the response headers Cloudflare Pages sends for every path |
| `lib/output-gate.mjs` | Refuses a site that loads anything from outside its own origin, or whose `_headers` is not the kit's, or that holds another file Pages reads as configuration or code |
| `lib/kit-lock.mjs` | Prints the kit's lock (version and the SHA-256 of its tree) and checks a copy against it |
| `audit/audit-npm-tree.py` | The static audit of Quartz's lockfile (condition 1) |
| `test/gates.test.mjs` | The gates' tests: `node --test "kit/site/test/*.test.mjs"`. No Quartz, no install, no network |

## What a wall keeps next to its copy

A wall copies this folder to `brain-site/` and adds files of its own, which are not part of the kit's hash. The kit itself never holds a `folders.json`, `site.json` or `kit.lock` (`kit-lock.mjs print` and `manifest` refuse one).

| File | Holds |
|---|---|
| `folders.json` | The folder allowlist: `{ "files": [...], "folders": [...] }`, paths relative to the folder the gate reads. Nothing else goes in |
| `site.json` | `{ "title", "baseUrl", "home" }` supplies the site title, its host with an optional path, and the allowlisted file to use as the home page. Omit `home` to generate a list of all pages. Public shared brains are served at `brains.dashecorp.com/<brain>`. Company brains use the same path structure on a separate host behind access control. The router fetches the Cloudflare Pages project as its origin. Links use the router URL. Use that URL's host and path as `baseUrl`. The build sets `BASE_PATH` from the path and patches the graph to load its dependencies from `<base path>/static/vendor/` |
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
   - It runs `lib/content-gate.mjs`. Only allowlisted Markdown, rewritten, leaves this job, with the kit and the wall's three files.
2. **build** has `permissions: {}`, no secrets and no environment.
   - It checks the copy against the manifest again, with `sha256sum`, before any of the copy's code runs.
   - It writes the site's base URL to the job's environment only after it matches the kit's pattern (no newline, no `=`).
   - It fetches Quartz at the pinned commit, checks the commit, tree hash and pinned files, then makes the three core edits, stages the fonts and writes the config (`prepare-quartz.mjs`). The root stylesheet resolves its font paths under the site's base path. Quartz copies the fonts and license texts into the published static assets.
   - The config gate runs (`config-gate.mjs`).
   - It runs `npm ci --ignore-scripts --no-audit --no-fund`.
   - It vendors d3 and pixi.js (`vendor.mjs`) and patches the graph (`patch-graph.mjs`).
   - The config gate runs again.
   - It builds with no network (`offline.sh`) and checks that nothing else in the Quartz tree changed.
   - It adds the page policy (`csp.mjs`) and `_headers` (`headers.mjs`), and runs the output gate (`output-gate.mjs`).
3. **deploy** runs in a separate job after the Pages origin is behind Cloudflare Access and its route is configured on the appropriate brains host. Use the site repository's deployment rule and run it only after the output gate passes. A site that publishes releases only must also have a successful publish run on the main branch and a built site that passes its leak gate. The deploy job alone receives the site's Cloudflare token, in an environment restricted to the main branch. Install the pinned Wrangler CLI from a full lockfile with `npm ci --ignore-scripts` in a step without the token. Check the downloaded site against the digest from the build job, then run `wrangler pages deploy` from a fresh empty folder with the token scoped to that step. Keep the CLI pin under `deploy/` and the job in `.github/workflows/site.yml`. The site carries its own `_headers` for every path.
   - `Referrer-Policy: no-referrer` and `X-Robots-Tag: noindex, nofollow`, as the second use requires;
   - `Content-Security-Policy: frame-ancestors 'none'` and `X-Frame-Options: DENY`: a page's `<meta>` policy cannot forbid framing, so this second policy adds that one directive, and every other directive stays in the page's own policy with its hashes;
   - `X-Content-Type-Options: nosniff`.

   The output gate checks that `_headers` is exactly the kit's, and that the site holds no `_redirects`, `_routes.json`, `_worker.js` or `functions/`, which Pages would read as configuration or run as code.

## The review's conditions, and where each is enforced

The kit follows the Quartz 5.1.0 security review, whose conditions this README lists. The review takes precedence if a condition differs.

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
| 10 | No Mermaid: obsidian-flavored-markdown stays off | `config-gate.mjs` (not one of the allowed plugins) |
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

## What the content gate adds

- **A link home and a date.** Every page but the home page starts with "← Brain home" and, when the gate knows it, the date of its file's last commit (from `git log` in the gather job).
- **A link check.** A relative Markdown link must point at another page of the site. A link to a missing file, a file the allowlist leaves out, or a non-Markdown path fails the build. Use backticks for those instead.
- **The home page.** The file `site.json` names as `home` becomes `index.md`: its links are rebased to the top, and it carries no link home. Without one, the gate writes a list of every page by folder.

## Changing the kit

- **A pin, the lockfile, a plugin, Mermaid, or a new source in the page policy:** a new review first (the review's "Re-review if" list). Never update a hash to make a build pass. A version change in this one kit is a new review for every site at once.
- **Any other change.** Raise the version in `kit.json` in the kit source and update the source repository's `site/kit.lock` if it builds a site of its own. Then update the copy, the lock, and the manifest together in each site repository.
- **Re-pins:** wait 14 days after a release unless it fixes an advisory. Diff the lockfile, query OSV, and re-review the packages that changed and load at build time.
