#!/usr/bin/env node
// Page policy for the brain site (kit/site, B14, #84): section 6.3 and condition 9 of the Quartz 5.1.0 security review, plus the
// second use's no-referrer and no-indexing. As the first elements of every page's <head>, it inserts:
//   - a Content-Security-Policy <meta> with the SHA-256 of that page's inline scripts (they differ by page depth);
//   - <meta name="referrer" content="no-referrer"> and <meta name="robots" content="noindex, nofollow">.
// All three carry data-persist, so Quartz's SPA router keeps them when it swaps the head.
// Run: node kit/site/lib/csp.mjs <built site folder>
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const POLICY = [
  "default-src 'none'",
  "script-src 'self' %HASHES%",
  "style-src 'self'",
  "style-src-attr 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "object-src 'none'",
  "frame-src 'none'",
  "worker-src 'none'",
];

export const inlineScripts = (html) => [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\b[^>]*>/gi)]
  .filter((m) => !/\bsrc\s*=/i.test(m[1])).map((m) => m[2]);

export function policyFor(html) {
  const hashes = [...new Set(inlineScripts(html).map((s) => `'sha256-${createHash('sha256').update(s, 'utf8').digest('base64')}'`))];
  return POLICY.join('; ').replace('%HASHES%', hashes.join(' ')).replace("'self' ;", "'self';");
}

export function addPolicy(html) {
  const heads = [...html.matchAll(/<head(\s[^>]*)?>/gi)];
  if (heads.length !== 1) throw new Error(`expected one <head>, found ${heads.length}`);
  if (/http-equiv=["']?content-security-policy/i.test(html)) throw new Error('the page already has a CSP meta');
  const metas = `<meta http-equiv="Content-Security-Policy" content="${policyFor(html)}" data-persist="true">`
    + '<meta name="referrer" content="no-referrer" data-persist="true">'
    + '<meta name="robots" content="noindex, nofollow" data-persist="true">';
  const at = heads[0].index + heads[0][0].length;
  return html.slice(0, at) + metas + html.slice(at);
}

export function htmlFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...htmlFiles(p));
    else if (name.endsWith('.html')) out.push(p);
  }
  return out;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2];
  if (!dir) { console.error('Usage: node kit/site/lib/csp.mjs <built site folder>'); process.exit(2); }
  const files = htmlFiles(dir);
  const problems = [];
  let hashes = 0;
  for (const f of files) {
    try {
      const html = readFileSync(f, 'utf8');
      hashes += inlineScripts(html).length;
      writeFileSync(f, addPolicy(html));
    } catch (e) { problems.push(`${f}: ${e.message}`); }
  }
  if (problems.length) { console.error(`csp: ${problems.join('\n')}`); process.exit(1); }
  console.log(`csp: policy, no-referrer and noindex added to ${files.length} page(s), ${hashes} inline script(s) hashed`);
}
