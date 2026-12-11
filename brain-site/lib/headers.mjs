#!/usr/bin/env node
// The site's _headers file: the response headers Cloudflare Pages sends for every path. The second
// use's two headers, and what the page policy cannot carry in its <meta>:
//   - Referrer-Policy: no-referrer and X-Robots-Tag: noindex, nofollow (the review's second use; the <meta> tags that
//     csp.mjs adds say the same in each page);
//   - Content-Security-Policy: frame-ancestors 'none', which a <meta> policy cannot set (browsers ignore
//     frame-ancestors there), and X-Frame-Options: DENY for browsers that predate it. Sent as a second policy, it
//     only adds this one directive: every other directive stays in each page's own <meta> policy, with its hashes;
//   - X-Content-Type-Options: nosniff;
//   - for the build-time diagrams in /static/diagrams/*, one complete policy that makes an SVG opened on its own
//     inert: no script, nothing loaded but data: images and fonts, inline styles only, no framing. Kit 1.4.4 first
//     detaches the policy of the /* rule ("! Content-Security-Policy"; Pages applies rules in file order, so the
//     detach comes after /*). Before, Pages joined the two policies with a comma, and the live header lost
//     "default-src 'none'" (seb-source#197): the router in front of Pages re-asserts frame-ancestors, and the comma
//     put default-src in the same ";" segment as frame-ancestors. Now each directive stands alone between
//     semicolons. lib/live-headers.mjs checks the live header after a deploy. In an <img> an SVG runs no script anyway.
// The output gate checks that _headers is exactly this text.
// Run: node kit/site/lib/headers.mjs <built site folder>
import { existsSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// The one policy a diagram file gets, whole: what lib/live-headers.mjs expects to read back from the live site.
export const DIAGRAM_POLICY = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; frame-ancestors 'none'";

export const HEADERS = [
  '/*',
  '  Referrer-Policy: no-referrer',
  '  X-Robots-Tag: noindex, nofollow',
  "  Content-Security-Policy: frame-ancestors 'none'",
  '  X-Frame-Options: DENY',
  '  X-Content-Type-Options: nosniff',
  '',
  '/static/diagrams/*',
  '  ! Content-Security-Policy',
  `  Content-Security-Policy: ${DIAGRAM_POLICY}`,
  '',
].join('\n');

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2];
  if (!dir) { console.error('Usage: node kit/site/lib/headers.mjs <built site folder>'); process.exit(2); }
  const file = join(dir, '_headers');
  if (existsSync(file)) { console.error('headers: the site already has a _headers file; only this script writes it'); process.exit(1); }
  writeFileSync(file, HEADERS);
  console.log(`headers: wrote ${file}`);
}
