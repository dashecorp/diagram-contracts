#!/usr/bin/env node
// Output gate for the brain site: conditions 9 and 12 of the Quartz 5.1.0 security review. After the build and
// the page policy, it refuses the site when anything would load from outside the site's own origin:
//   - HTML: every attribute that loads something (script, link, img and srcset, iframe, embed, object, media, form
//     action, base, SVG use, meta refresh) must be relative or on the site's host. Links (<a href>) may point
//     anywhere except javascript:, vbscript: and data:. No inline event handlers, no <style> elements, no <base>.
//     Every page starts its <head> with the policy, referrer and robots metas (csp.mjs).
//   - CSS: url() and @import must be relative, on the site's host, or data:.
//   - JavaScript: an absolute URL is allowed only on the site's host or www.w3.org (XML namespaces). The vendored
//     files, identified by the SHA-256 the vendor step recorded, may also hold the exact URLs listed in VENDOR_EXEMPT:
//     pixi.js's transcoder URLs, which the graph never reaches and the page policy blocks anyway (condition 12), and
//     the home page and licence URLs in each library's banner comment.
//   - Everywhere in HTML attributes, CSS and JavaScript: none of the hosts the review names (jsDelivr, cdnjs, Google
//     Fonts, Plausible, unpkg, giscus), outside that one exemption.
//   - SVG (kit 1.4.0): every .svg passes the SVG gate (lib/svg-gate.mjs). Every file in static/diagrams/ is in the
//     diagram manifest that the install step wrote, with its SHA-256, and an <img> that points into static/diagrams/
//     names one of them.
// Prose is not checked: a page may mention a host in its text.
// Run: node kit/site/lib/output-gate.mjs <built site folder> <site host> <vendor manifest> [<diagram manifest>]
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HEADERS } from './headers.mjs';
import { DIAGRAM_DIR } from './diagrams.mjs';
import { checkSvg } from './svg-gate.mjs';

export const BANNED = ['cdn.jsdelivr.net', 'cdnjs.cloudflare.com', 'fonts.googleapis.com', 'fonts.gstatic.com', 'googleapis.com', 'gstatic.com', 'plausible.io', 'unpkg.com', 'giscus'];
export const JS_HOSTS_OK = ['www.w3.org'];
export const VENDOR_EXEMPT = {
  'static/vendor/pixi-8.22.0-csp.min.js': [
    /^https:\/\/cdn\.jsdelivr\.net\/npm\/pixi\.js\/transcoders\//,
    /^http:\/\/www\.pixijs\.com\/$/, // banner comment
    /^http:\/\/www\.opensource\.org\/licenses\/mit-license$/, // banner comment
  ],
  'static/vendor/d3-7.9.0.min.js': [/^https:\/\/d3js\.org$/], // banner comment
};

const LOADERS = {
  script: ['src'], link: ['href'], img: ['src', 'srcset'], iframe: ['src'], frame: ['src'], embed: ['src'],
  object: ['data'], source: ['src', 'srcset'], video: ['src', 'poster'], audio: ['src'], track: ['src'],
  form: ['action'], use: ['href', 'xlink:href'], image: ['href', 'xlink:href'], input: ['src'],
};
const attrsOf = (s) => Object.fromEntries([...s.matchAll(/([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))/g)]
  .map((m) => [m[1].toLowerCase(), m[3] ?? m[4] ?? m[5] ?? '']));
// One pass, as a browser decodes an attribute value: named, decimal and hex character references, each decoded once.
// A two-step replace would decode `&amp;lt;` twice, and decoding only named references would let `&#x2F;&#x2F;host`
// look relative here while the browser loads it from another origin.
const NAMED = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', colon: ':', sol: '/', bsol: '\\', tab: '\t', newline: '\n' };
export const decode = (s) => s.replace(/&(?:#[xX]([0-9a-fA-F]+)|#([0-9]+)|([a-zA-Z]+));?/g, (m, hex, dec, name) => {
  if (hex || dec) {
    const n = hex ? parseInt(hex, 16) : parseInt(dec, 10);
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '\ufffd';
  }
  return NAMED[name.toLowerCase()] ?? m;
});

// Is this URL outside the site? Relative, fragment and site-host URLs are inside.
export function external(url, host) {
  const u = decode(url).trim();
  if (!u || u.startsWith('#')) return false;
  if (/^\/\//.test(u)) return !u.startsWith(`//${host}/`) && u !== `//${host}`;
  const m = /^([a-z][a-z0-9+.-]*):/i.exec(u);
  if (!m) return false;
  if (/^https?$/i.test(m[1])) { try { return new URL(u).host !== host; } catch { return true; } }
  return true;
}
const scheme = (url) => /^\s*([a-z][a-z0-9+.-]*):/i.exec(decode(url))?.[1]?.toLowerCase() ?? null;
const banned = (s) => BANNED.find((b) => s.toLowerCase().includes(b)) ?? null;

export function checkHtml(html, host, diagrams = {}) {
  const problems = [];
  const head = /<head(\s[^>]*)?>\s*<meta http-equiv="Content-Security-Policy"[^>]*data-persist="true"><meta name="referrer" content="no-referrer"[^>]*><meta name="robots" content="noindex, nofollow"[^>]*>/i;
  if (!head.test(html)) problems.push('the <head> does not start with the policy, referrer and robots metas');
  if (/<style\b/i.test(html)) problems.push('a <style> element (the page policy blocks inline styles)');
  if (/<base\b/i.test(html)) problems.push('a <base> element');
  for (const m of html.matchAll(/<([a-zA-Z][a-zA-Z0-9:-]*)\b([^>]*)>/g)) {
    const tag = m[1].toLowerCase(), attrs = attrsOf(m[2]);
    for (const name of Object.keys(attrs)) if (/^on[a-z]+$/.test(name)) problems.push(`<${tag} ${name}=…> (inline event handler)`);
    for (const a of LOADERS[tag] ?? []) {
      if (attrs[a] === undefined) continue;
      const urls = a === 'srcset' ? attrs[a].split(',').map((x) => x.trim().split(/\s+/)[0]) : [attrs[a]];
      for (const url of urls) {
        if (tag === 'img' && scheme(url) === 'data') continue;
        const at = decode(url).indexOf(`${DIAGRAM_DIR}/`);
        if (at !== -1 && !(tag === 'img' && a === 'src' && Object.hasOwn(diagrams, decode(url).slice(at).split(/[?#]/)[0]))) problems.push(`<${tag} ${a}=${JSON.stringify(url.slice(0, 120))}> is not a diagram of the manifest`);
        if (external(url, host)) problems.push(`<${tag} ${a}=${JSON.stringify(url.slice(0, 120))}> loads from outside the site`);
      }
    }
    if (tag === 'meta' && /refresh/i.test(attrs['http-equiv'] ?? '')) {
      const url = /url\s*=\s*(.+)$/i.exec(attrs.content ?? '')?.[1] ?? '';
      if (external(url, host)) problems.push(`meta refresh to ${url.slice(0, 120)}`);
    }
    if ((tag === 'a' || tag === 'area') && attrs.href !== undefined && ['javascript', 'vbscript', 'data'].includes(scheme(attrs.href))) problems.push(`<${tag} href=${JSON.stringify(attrs.href.slice(0, 60))}>`);
    for (const [name, value] of Object.entries(attrs)) {
      if (name === 'style') problems.push(...checkCss(decode(value), host).map((p) => `style attribute: ${p}`));
      const b = name !== 'href' || tag !== 'a' ? banned(value) : null;
      if (b && name !== 'content') problems.push(`<${tag} ${name}=…> names ${b}`);
    }
  }
  return problems;
}

export function checkCss(css, host) {
  const problems = [];
  for (const m of css.matchAll(/url\(\s*(['"]?)([^'")]*)\1\s*\)/gi)) {
    if (scheme(m[2]) === 'data') continue;
    if (external(m[2], host)) problems.push(`url(${m[2].slice(0, 120)}) loads from outside the site`);
  }
  for (const m of css.matchAll(/@import\b\s*(?:url\(\s*)?(['"]?)([^'");\s]+)\1/gi)) if (external(m[2], host)) problems.push(`@import ${m[2].slice(0, 120)}`);
  const b = banned(css);
  if (b) problems.push(`names ${b}`);
  return problems;
}

export function checkJs(js, host, exempt = []) {
  const problems = [];
  for (const m of js.matchAll(/https?:\/\/[a-z0-9.-]+(?::\d+)?[^\s"'`)\\]*/gi)) {
    const url = m[0];
    let h;
    try { h = new URL(url).host; } catch { problems.push(`unparsable URL ${url.slice(0, 120)}`); continue; }
    if (h === host || JS_HOSTS_OK.includes(h)) continue;
    if (exempt.some((re) => re.test(url))) continue;
    problems.push(`URL ${url.slice(0, 120)}`);
  }
  return [...new Set(problems)];
}

// Files Cloudflare Pages reads as configuration or runs as code, at the site's top: none may be in the output but
// _headers, which must be exactly the kit's (headers.mjs).
export const PAGES_SPECIAL = ['_redirects', '_routes.json', '_worker.js', 'functions'];

export function gate(dir, host, manifest, diagrams = {}) {
  const problems = [];
  for (const name of PAGES_SPECIAL) if (readdirSync(dir).includes(name)) problems.push(`${name}: Cloudflare Pages reads it as configuration or code; the site holds none`);
  if (!readdirSync(dir).includes('_headers')) problems.push('_headers is missing: node kit/site/lib/headers.mjs writes it');
  else if (readFileSync(join(dir, '_headers'), 'utf8') !== HEADERS) problems.push('_headers is not the kit\'s (kit/site/lib/headers.mjs)');
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) { walk(p); continue; }
      const rel = relative(dir, p).split(sep).join('/');
      const buf = readFileSync(p);
      const text = buf.toString('utf8');
      let found = [];
      if (rel.startsWith(`${DIAGRAM_DIR}/`) && diagrams[rel] !== createHash('sha256').update(buf).digest('hex')) found.push('not in the diagram manifest with this SHA-256');
      if (name.endsWith('.html')) found = [...found, ...checkHtml(text, host, diagrams)];
      else if (name.toLowerCase().endsWith('.svg')) found.push(...checkSvg(text));
      else if (name.endsWith('.css')) found = checkCss(text, host);
      else if (/\.(m?js)$/.test(name)) {
        const isVendor = manifest[rel] && createHash('sha256').update(buf).digest('hex') === manifest[rel];
        if (manifest[rel] && !isVendor) found.push('vendored file changed after the vendor step');
        found.push(...checkJs(text, host, isVendor ? VENDOR_EXEMPT[rel] ?? [] : []));
      }
      for (const f of found) problems.push(`${rel}: ${f}`);
    }
  };
  walk(dir);
  for (const rel of Object.keys(diagrams)) {
    try { statSync(join(dir, ...rel.split('/'))); } catch { problems.push(`${rel}: in the diagram manifest but not in the site`); }
  }
  return problems;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [dir, host, manifestPath, diagramPath] = process.argv.slice(2);
  if (!dir || !host || !manifestPath) { console.error('Usage: node kit/site/lib/output-gate.mjs <built site folder> <site host> <vendor manifest> [<diagram manifest>]'); process.exit(2); }
  const problems = gate(resolve(dir), host, JSON.parse(readFileSync(manifestPath, 'utf8')), diagramPath ? JSON.parse(readFileSync(diagramPath, 'utf8')) : {});
  if (problems.length) {
    console.error(`output gate refused the site (${problems.length} finding(s)):\n${problems.slice(0, 200).map((p) => `- ${p}`).join('\n')}`);
    process.exit(1);
  }
  console.log('output gate: nothing loads from outside the site, every page carries the policy');
}
