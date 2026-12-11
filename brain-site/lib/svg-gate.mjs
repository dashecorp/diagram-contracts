#!/usr/bin/env node
// The SVG gate for the brain site's build-time diagrams (kit 1.4.0, option B of the Mermaid security review):
//   - the gate (build job and output gate): an allowlist of SVG elements, no script, foreignObject, image, links or
//     animation, no event attribute, no reference that is not a #fragment, no @import, no url() other than url(#id),
//     no DOCTYPE, entity, CDATA or processing instruction, balanced markup, one root, a size limit;
//   - install (build job): checks the render job's SVGs against the content gate's list, stamps each with its source
//     and revision, and copies them to quartz/static/diagrams/ with a manifest of their SHA-256 for the output gate;
//   - widths (build job, kit 1.4.1): each page's picture links get a #w<width> fragment, the drawn width rounded up
//     to 50 px, so the stylesheet can let a picture shrink to fit its card down to 60 percent of that width and no
//     further;
//   - check-lock (render job): the render lockfile against pins.json.
// Run: node kit/site/lib/svg-gate.mjs install <rendered folder> <diagram folder> <quartz folder> <manifest out> [<content>]
//      node kit/site/lib/svg-gate.mjs check-lock <kit folder>
import { readFileSync, writeFileSync, mkdirSync, readdirSync, lstatSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DIAGRAM_DIR } from './diagrams.mjs';

const sha256 = (data) => createHash('sha256').update(data).digest('hex');
export const MAX_SVG = 1000000;

// Every element Mermaid's flowchart and sequence diagrams draw with htmlLabels off, and nothing that loads, links,
// runs or animates.
export const SVG_ELEMENTS = new Set(['svg', 'g', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon',
  'text', 'tspan', 'title', 'desc', 'defs', 'marker', 'style', 'clippath', 'lineargradient', 'radialgradient', 'stop',
  'symbol', 'use', 'filter', 'fegaussianblur', 'feoffset', 'feblend', 'feflood', 'fecomposite', 'femerge',
  'femergenode', 'fedropshadow', 'fecolormatrix', 'femorphology', 'pattern', 'mask', 'metadata']);
const NAMED = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' };
const decodeXml = (s) => s.replace(/&(?:#[xX]([0-9a-fA-F]+)|#([0-9]+)|([a-zA-Z]+));/g, (m, hex, dec, name) => {
  if (hex || dec) { const n = hex ? parseInt(hex, 16) : parseInt(dec, 10); return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '�'; }
  return NAMED[name] ?? m;
});

// CSS in a <style> element or a style attribute: no @import, no url() but url(#id), nothing that runs.
export function cssProblems(css) {
  const problems = [];
  // A CSS escape (\75rl( for url(, @\69mport) would hide a word from every check below (kit 1.4.4).
  if (css.includes('\\')) problems.push('a backslash (CSS escapes are refused)');
  if (/@import/i.test(css)) problems.push('@import');
  for (const m of css.matchAll(/url\s*\(\s*(['"]?)([^'")]*)\1\s*\)/gi)) if (!/^#[A-Za-z0-9_-]+$/.test(m[2].trim())) problems.push(`url(${m[2].slice(0, 80)})`);
  if (/url\s*\(/i.test(css.replace(/url\s*\(\s*(['"]?)#[A-Za-z0-9_-]+\1\s*\)/gi, ''))) problems.push('a url() that is not url(#id)');
  if (/expression\s*\(|-moz-binding|behavior\s*:|javascript\s*:/i.test(css)) problems.push('CSS that runs code');
  return [...new Set(problems)];
}

export function checkSvg(text) {
  const problems = [];
  if (Buffer.byteLength(text) > MAX_SVG) return [`larger than ${MAX_SVG} bytes`];
  if (!/^\s*(<\?xml [^?]*\?>\s*)?<svg[\s>]/.test(text)) problems.push('does not start with <svg');
  if (/<!DOCTYPE|<!ENTITY|<!\[CDATA\[/i.test(text)) problems.push('a DOCTYPE, entity or CDATA section');
  if (/<\?(?!xml )/.test(text.replace(/^\s*<\?xml [^?]*\?>/, ''))) problems.push('a processing instruction');
  let rest = text.replace(/^\s*<\?xml [^?]*\?>/, '');
  let depth = 0, roots = 0, inStyle = false, styleText = '';
  const TOKEN = /<!--[\s\S]*?-->|<\/([A-Za-z][\w:.-]*)\s*>|<([A-Za-z][\w:.-]*)((?:\s+[A-Za-z_:][\w:.-]*\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>|</g;
  let last = 0;
  for (const m of rest.matchAll(TOKEN)) {
    const between = rest.slice(last, m.index);
    if (inStyle) styleText += between;
    last = m.index + m[0].length;
    if (m[0] === '<') { problems.push(`a "<" that opens no well-formed tag at offset ${m.index}`); continue; }
    if (m[0].startsWith('<!--')) continue;
    if (m[1]) {
      const name = m[1].toLowerCase();
      if (name === 'style') { problems.push(...cssProblems(decodeXml(styleText)).map((p) => `<style>: ${p}`)); inStyle = false; styleText = ''; }
      depth--;
      continue;
    }
    const name = m[2].toLowerCase();
    if (depth === 0) { roots++; if (name !== 'svg') problems.push(`the root is <${name}>`); }
    if (!SVG_ELEMENTS.has(name)) problems.push(`<${m[2]}> is not an allowed SVG element`);
    for (const a of m[3].matchAll(/([A-Za-z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
      const attr = a[1].toLowerCase(), value = decodeXml(a[2] ?? a[3] ?? '');
      if (/^on/.test(attr)) problems.push(`<${m[2]} ${a[1]}> (an event attribute)`);
      if (attr === 'href' || attr.endsWith(':href') || attr === 'src') {
        if (!/^#[A-Za-z0-9_-]+$/.test(value.trim())) problems.push(`<${m[2]} ${a[1]}=${JSON.stringify(value.slice(0, 80))}> is not a #fragment`);
      }
      if (attr === 'style') problems.push(...cssProblems(value).map((p) => `<${m[2]} style>: ${p}`));
      else if (/url\s*\(/i.test(value) && cssProblems(value).length) problems.push(`<${m[2]} ${a[1]}>: ${cssProblems(value).join(', ')}`);
      if (/(^|[^a-z])(javascript|vbscript|data)\s*:/i.test(value) && attr !== 'style') problems.push(`<${m[2]} ${a[1]}> holds a javascript: or data: URL`);
    }
    if (m[4] !== '/') { depth++; if (name === 'style') { inStyle = true; styleText = ''; } }
  }
  if (inStyle || depth !== 0) problems.push('the elements are not balanced');
  if (roots !== 1) problems.push(`${roots} root elements`);
  if (rest.slice(last).trim()) problems.push('text after the root element');
  return [...new Set(problems)];
}

// The comment each SVG carries after its <svg …> tag: its source file, line and revision. A comment holds no "--".
export function stampSvg(svg, { file, line, revision, hash, kit }) {
  const clean = (s) => String(s).replace(/-{2,}/g, '-').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
  const note = `<!-- Brain site diagram. Source: ${clean(file)}${line ? `, line ${clean(line)}` : ''}, revision ${clean(revision || 'unknown')}. Drawn at build time by brain site kit ${clean(kit)} from ${hash}.mmd. -->`;
  const open = /<svg\b[^>]*>/.exec(svg);
  if (!open) throw new Error('no <svg> tag');
  return svg.slice(0, open.index) + sizeSvgTag(open[0]) + note + svg.slice(open.index + open[0].length);
}

// Mermaid writes width="100%" on the root, which gives an <img> no natural size (browsers then draw it 300 px wide).
// The root gets the viewBox's width and height instead, so the picture shows at its drawn size and CSS can scale it
// down. A root without a numeric viewBox is left as it is.
export function sizeSvgTag(tag) {
  const vb = /\sviewBox="\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)\s*"/.exec(tag);
  if (!vb) return tag;
  const [w, h] = [vb[1], vb[2]].map((n) => String(Math.ceil(Number(n))));
  return tag.replace(/\s(width|height)="[^"]*"/g, '').replace(/^<svg\b/, `<svg width="${w}" height="${h}"`);
}

// Checks the render job's output against the content gate's list, then writes each SVG, stamped, to
// <quartz>/quartz/static/diagrams/. Returns the manifest: published path to SHA-256.
export function installDiagrams(renderedDir, diagramDir, quartzDir, kitVersion) {
  const list = JSON.parse(readFileSync(join(diagramDir, 'diagrams.json'), 'utf8'));
  const want = new Map();
  for (const [hash, d] of Object.entries(list.diagrams ?? {})) {
    if (!/^[0-9a-f]{64}$/.test(hash)) throw new Error(`diagrams.json names ${hash}`);
    for (const theme of ['light', 'dark']) want.set(`${hash}-${theme}.svg`, { hash, ...d });
  }
  const problems = [];
  const names = existsSync(renderedDir) ? readdirSync(renderedDir) : [];
  for (const name of names) {
    const st = lstatSync(join(renderedDir, name));
    if (!st.isFile()) problems.push(`${name} is not a file`);
    else if (!want.has(name) && name !== 'rendered.txt') problems.push(`${name} is not a diagram the content gate wrote`);
  }
  for (const name of want.keys()) if (!names.includes(name)) problems.push(`${name} was not rendered`);
  const out = {};
  const files = [];
  for (const [name, d] of want) {
    if (!names.includes(name)) continue;
    const svg = readFileSync(join(renderedDir, name), 'utf8');
    const found = checkSvg(svg);
    if (found.length) { problems.push(...found.map((p) => `${name}: ${p}`)); continue; }
    const stamped = stampSvg(svg, { file: d.file, line: d.line, revision: list.revision, hash: d.hash, kit: kitVersion });
    files.push([name, stamped]);
    out[`${DIAGRAM_DIR}/${name}`] = sha256(stamped);
  }
  if (problems.length) throw new Error(`the SVG gate refused the diagrams:\n${problems.map((p) => `- ${p}`).join('\n')}`);
  const dest = join(quartzDir, 'quartz', ...DIAGRAM_DIR.split('/'));
  if (files.length) mkdirSync(dest, { recursive: true });
  for (const [name, text] of files) writeFileSync(join(dest, name), text);
  return out;
}

// The width bucket of a stamped SVG: its width attribute rounded up to 50 px, within 50 and 3000; null without one.
export const WIDTH_STEP = 50;
export const WIDTH_MAX = 3000;
export function widthBucket(svg) {
  const w = Number(/^\s*<svg\b[^>]*?\swidth="(\d+)"/.exec(svg)?.[1]);
  if (!Number.isFinite(w) || w <= 0) return null;
  return Math.min(WIDTH_MAX, Math.max(WIDTH_STEP, Math.ceil(w / WIDTH_STEP) * WIDTH_STEP));
}

// Adds #w<bucket> to every picture link of a known diagram in the gated pages (Markdown), and to nothing else. The
// widths come from the installed SVGs ({ hash: bucket }). Returns the number of links changed.
export function tagWidths(text, widths) {
  return text.replace(/(static\/diagrams\/([0-9a-f]{64})-(?:light|dark)\.svg)\)/g, (m, path, hash) => (widths[hash] ? `${path}#w${widths[hash]})` : m));
}

export function tagContent(contentDir, quartzDir) {
  const widths = {};
  const dest = join(quartzDir, 'quartz', ...DIAGRAM_DIR.split('/'));
  for (const name of existsSync(dest) ? readdirSync(dest) : []) {
    const m = /^([0-9a-f]{64})-light\.svg$/.exec(name);
    const w = m ? widthBucket(readFileSync(join(dest, name), 'utf8')) : null;
    if (w) widths[m[1]] = w;
  }
  let changed = 0;
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      const st = lstatSync(p);
      if (st.isDirectory()) walk(p);
      else if (st.isFile() && name.endsWith('.md')) {
        const before = readFileSync(p, 'utf8');
        const after = tagWidths(before, widths);
        if (after !== before) { writeFileSync(p, after); changed++; }
      }
    }
  };
  walk(contentDir);
  return changed;
}

// ---- The render kit's lockfile ----

// The render lockfile matches the kit's pins: its SHA-256, the three reviewed packages at their versions and
// integrity, every package from registry.npmjs.org with a sha512 integrity, and no install script but puppeteer's,
// which npm ci --ignore-scripts never runs.
export function lockProblems(lockText, pin) {
  const problems = [];
  if (sha256(lockText) !== pin.lockfileSha256) problems.push(`render/package-lock.json has SHA-256 ${sha256(lockText)}, pinned ${pin.lockfileSha256}`);
  let lock;
  try { lock = JSON.parse(lockText); } catch { return [...problems, 'render/package-lock.json is not JSON']; }
  if (lock.lockfileVersion !== 3) problems.push('lockfileVersion is not 3');
  const pkgs = lock.packages ?? {};
  for (const [name, p] of Object.entries(pin.packages)) {
    const got = pkgs[`node_modules/${name}`];
    if (got?.version !== p.version || got?.integrity !== p.integrity) problems.push(`${name} is not ${p.version} with its pinned integrity`);
  }
  for (const [path, p] of Object.entries(pkgs)) {
    if (!path) continue;
    if (p.link) { problems.push(`${path} is a link`); continue; }
    if (!String(p.resolved).startsWith('https://registry.npmjs.org/')) problems.push(`${path} does not come from registry.npmjs.org`);
    if (!/^sha512-[A-Za-z0-9+/]+=*$/.test(p.integrity ?? '')) problems.push(`${path} has no sha512 integrity`);
    if (p.hasInstallScript && !pin.installScriptsIgnored.includes(path)) problems.push(`${path} has an install script`);
  }
  return problems;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, ...args] = process.argv.slice(2);
  const kit = join(dirname(fileURLToPath(import.meta.url)), '..');
  try {
    if (command === 'install' && (args.length === 4 || args.length === 5)) {
      const version = JSON.parse(readFileSync(join(kit, 'kit.json'), 'utf8')).version;
      const manifest = installDiagrams(resolve(args[0]), resolve(args[1]), resolve(args[2]), version);
      mkdirSync(dirname(resolve(args[3])), { recursive: true });
      writeFileSync(args[3], `${JSON.stringify(manifest, null, 2)}\n`);
      console.log(`svg gate: ${Object.keys(manifest).length} SVG file(s) passed the SVG gate and were installed`);
      if (args[4]) console.log(`svg gate: picture widths added to ${tagContent(resolve(args[4]), resolve(args[2]))} page(s)`);
    } else if (command === 'check-lock' && args.length === 1) {
      const pins = JSON.parse(readFileSync(join(args[0], 'pins.json'), 'utf8'));
      const problems = lockProblems(readFileSync(join(args[0], 'render', 'package-lock.json'), 'utf8'), pins.render);
      if (problems.length) throw new Error(`the render lockfile does not match the pins:\n${problems.map((p) => `- ${p}`).join('\n')}`);
      console.log(`svg gate: the render lockfile matches its pin (${Object.entries(pins.render.packages).map(([n, p]) => `${n} ${p.version}`).join(', ')})`);
    } else {
      console.error('Usage: node kit/site/lib/svg-gate.mjs install <rendered> <diagrams> <quartz> <manifest> | check-lock <kit>');
      process.exit(2);
    }
  } catch (e) { console.error(`svg gate: ${e.message}`); process.exit(1); }
}
