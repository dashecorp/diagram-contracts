---
title: "Security review: npm ws 8.21.0 to 8.23.2 as an override in deploy/"
kind: working-paper
status: draft
owner: lead
date: 2026-12-11
purpose: "Dependabot alert #1 (GHSA-37g9-w4hg-h9qr), issue #254"
---

# Security review: `ws` 8.21.0 to 8.23.2 as an override in `deploy/`

**Verdict: APPROVE, owner decides.** The change swaps one transitive package of the pinned
Wrangler CLI for its patched release. Nothing runs at install, the tarball matches its registry
integrity and the upstream tag, and the code changes between the two versions are bug and security
fixes with no new dependency, network endpoint or process call.

## The alert

Dependabot alert #1, high: GHSA-37g9-w4hg-h9qr (CVE-2026-140009), `ws` >=8.0.0 <8.23.0, "Memory
exhaustion DoS via unbounded automatic pong responses". A peer floods Ping frames while it stops
reading, and the other side buffers the automatic Pong replies until it runs out of memory. Fixed in
8.23.0 (upstream commit `ace7248`, new option `maxPendingAutoPongs`).

## Where `ws` comes from

`wrangler` 4.166.0 depends on `miniflare` 5.20261119.0-beta, which pins `"ws": "8.21.0"` exactly.
A lockfile-only update cannot move an exact pin, so `deploy/package.json` gets
`"overrides": { "ws": "8.23.2" }` and the lockfile is regenerated with npm 11.19.1 on Node 24.22.2
(`npm install --package-lock-only --ignore-scripts`). The lockfile diff is the `node_modules/ws`
entry only: version, `resolved` and `integrity`. `npm ls ws` shows `ws@8.23.2 overridden` under
`miniflare`; Wrangler itself was not upgraded.

8.23.2 rather than 8.23.0: 8.23.2 (2026-12-09) also fixes two later remote DoS advisories in `ws`
(GHSA-rx28-c24h-x234, memory exhaustion; GHSA-w7p6-25gg-jppr, uncaught exception). Pinning 8.23.0
would close the alert and leave those open. Both are published on the `websockets/ws` repository
(2026-12-09) and named in the 8.23.2 release notes, but are not yet in GitHub's global advisory
database (the API returns 404 for both on 2026-12-11), so Dependabot does not show them.

## Checks

- Integrity: the lockfile's `sha512-k8Zc7Hsq...Q9V7g==` equals the registry's `dist.integrity` for
  8.23.2 and the hash of the tarball fetched with `npm pack`. `npm audit signatures` after
  `npm ci --ignore-scripts` verifies every registry signature and attestation in the tree.
- Provenance: the tarball's `lib/`, `index.js`, `wrapper.mjs` and `package.json` are byte-identical
  to tag `8.23.2` (commit `b83b6fd`) of `websockets/ws`; published by the maintainer `lpinca`.
- Install scripts: none (`scripts` holds only `test`, `integration`, `lint`). No `dependencies`, no
  `gypfile`. The new `allowScripts` field lists the optional peers `bufferutil` and
  `utf-8-validate`, which this tree does not install; `npm ci --ignore-scripts` runs nothing anyway.
- Code diff 8.21.0 to 8.23.2 (`lib/`, 8 files, +284/-88): limits on fragments and pending pongs,
  stricter parsing of `Sec-WebSocket-Version` and permessage-deflate window bits, percent-decoding
  of URL userinfo, no in-place masking of foreign-realm buffers, redirect errors emitted instead of
  thrown, chunks discarded after an error, and the use of Node's built-in `http.websocketMask()` and
  `http.websocketUnmask()` when present. The only new `require` calls are Node built-ins (`http`,
  `util`, `querystring`). No new network endpoint, `child_process`, file system, `eval` or
  environment read beyond the existing `WS_NO_BUFFER_UTIL` and `WS_NO_UTF_8_VALIDATE`.

## Reachability, and what the override does not reach

The deploy job runs `wrangler pages deploy` once, from an empty folder, on a static site with no
`functions/` folder. That command talks to the Cloudflare API over HTTPS and opens no WebSocket (inferred from the code,
not traced at run time). `miniflare` is loaded when the CLI starts (inferred from the code, not
traced at run time), so the patched `ws` is loaded, but no WebSocket server or client from it is
created for this command. The advisory needs a hostile WebSocket peer, so the risk
to the deploy job was low before the fix as well.

Wrangler's own `wrangler-dist/cli.js` bundles a separate copy of `ws` 8.21.0 (used by `wrangler dev`,
`wrangler tail` and the startup profiler), and its bundled `containers-shared` code carries another
copy without the fix. An override cannot change bundled code, and Dependabot does not see it. Those
copies are not used by `pages deploy`. Wrangler 4.173.1 (2026-12-10) bundles `ws` 8.23.1, which fixes
this alert but not the two 8.23.2 advisories, so even that upgrade leaves the bundled copy short of
8.23.2. A later Wrangler bump, with its own review, would be needed to cover them.
