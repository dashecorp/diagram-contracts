#!/usr/bin/env node
// The post-deploy check of the live headers (kit 1.4.4, seb-source#197). The output gate checks the _headers file the
// build writes; only the live site shows what readers get after Cloudflare Pages has applied it and the router in front
// of Pages has passed it on. This reads, from the live site:
//   - the home page: a Content-Security-Policy with frame-ancestors 'none', and X-Content-Type-Options: nosniff;
//   - one diagram file (the first static/diagrams/*.svg the home page names, or the one given): served as
//     image/svg+xml with nosniff and exactly one policy, which holds every directive of DIAGRAM_POLICY with its value
//     (default-src 'none' first of all) and no other.
// Run: node kit/site/lib/live-headers.mjs <site URL, such as https://brains.dashecorp.com/engineering/> [--svg <path>]
// Exit 0 when both pass, 1 when a check fails, 3 when the site names no diagram and none is given (nothing to check),
// 2 on bad arguments. It sends GET requests only, with no credentials.
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { DIAGRAM_POLICY } from './headers.mjs';

// A policy as a map of directive name to its value. A comma means a second policy (CSP 3, section 2.2).
export function directives(policy) {
  const map = new Map();
  for (const part of policy.split(';')) {
    const [name, ...rest] = part.trim().split(/\s+/);
    if (name) map.set(name.toLowerCase(), rest.join(' '));
  }
  return map;
}

// The problems with a diagram file's response headers (a Headers object, or a plain object of lowercase names).
export function diagramHeaderProblems(headers) {
  const get = (n) => (typeof headers.get === 'function' ? headers.get(n) : headers[n]) ?? null;
  const problems = [];
  const type = get('content-type');
  if (!type || !/^image\/svg\+xml(\s*;|$)/i.test(type)) problems.push(`content-type is ${JSON.stringify(type)}, not image/svg+xml`);
  if ((get('x-content-type-options') ?? '').toLowerCase() !== 'nosniff') problems.push('no X-Content-Type-Options: nosniff');
  const csp = get('content-security-policy');
  if (!csp) return [...problems, 'no Content-Security-Policy'];
  if (csp.includes(',')) problems.push(`more than one policy: ${JSON.stringify(csp)}`);
  const want = directives(DIAGRAM_POLICY), got = directives(csp);
  for (const [name, value] of want) if (got.get(name) !== value) problems.push(`${name} is ${JSON.stringify(got.get(name) ?? null)}, not ${JSON.stringify(value)}`);
  for (const name of got.keys()) if (!want.has(name)) problems.push(`an extra directive ${name}`);
  return problems;
}

export function pageHeaderProblems(headers) {
  const get = (n) => (typeof headers.get === 'function' ? headers.get(n) : headers[n]) ?? null;
  const problems = [];
  const csp = get('content-security-policy') ?? '';
  if (!csp.split(',').some((p) => directives(p).get('frame-ancestors') === "'none'")) problems.push(`no frame-ancestors 'none' in ${JSON.stringify(csp)}`);
  if ((get('x-content-type-options') ?? '').toLowerCase() !== 'nosniff') problems.push('no X-Content-Type-Options: nosniff');
  return problems;
}

export async function checkLive(site, svg = null, fetchImpl = fetch) {
  const base = new URL(site.endsWith('/') ? site : `${site}/`);
  if (base.protocol !== 'https:' && base.hostname !== '127.0.0.1') throw new Error('the site URL is https');
  const home = await fetchImpl(base, { redirect: 'manual' });
  if (home.status !== 200) return { problems: [`${base.href}: status ${home.status}`] };
  const problems = pageHeaderProblems(home.headers).map((p) => `${base.href}: ${p}`);
  const path = svg ?? /static\/diagrams\/[0-9a-f]{64}-(?:light|dark)\.svg/.exec(await home.text())?.[0];
  if (!path) return { problems, nothing: true };
  const url = new URL(path.replace(/^\/+/, ''), base);
  if (url.origin !== base.origin || !url.pathname.startsWith(`${base.pathname}static/diagrams/`)) throw new Error(`${path} is not a diagram of this site`);
  const res = await fetchImpl(url, { redirect: 'manual' });
  if (res.status !== 200) problems.push(`${url.href}: status ${res.status}`);
  else problems.push(...diagramHeaderProblems(res.headers).map((p) => `${url.href}: ${p}`));
  return { problems, checked: url.href };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let args;
  try { args = parseArgs({ allowPositionals: true, options: { svg: { type: 'string' } } }); } catch (e) { console.error(`live headers: ${e.message}`); process.exit(2); }
  if (args.positionals.length !== 1) { console.error('Usage: node kit/site/lib/live-headers.mjs <site URL> [--svg <path>]'); process.exit(2); }
  try {
    const { problems, nothing, checked } = await checkLive(args.positionals[0], args.values.svg ?? null);
    for (const p of problems) console.error(`live headers: ${p}`);
    if (problems.length) process.exit(1);
    if (nothing) { console.log('live headers: the home page passes; it names no diagram, so no diagram file was checked'); process.exit(3); }
    console.log(`live headers: the home page and ${checked} pass`);
  } catch (e) { console.error(`live headers: ${e.message}`); process.exit(1); }
}
