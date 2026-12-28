#!/usr/bin/env node
// Content gate for the brain site. Conditions 8 and 13 of the Quartz 5.1.0 security review, and
// the folder allowlist of its second use (a private site). It copies only the Markdown files that the site's
// folders.json allows into a fresh folder, and rewrites each one so Quartz sees nothing it could misuse:
//   - frontmatter is always regenerated: the opening line is exactly `---`, and the only keys are title and tags.
//     So there is no permalink, alias or other key, and no `---toml` or `---json` block reaches Quartz;
//   - every tag matches ^[a-z0-9-]+(/[a-z0-9-]+)*$, and no frontmatter string holds a `..` path segment or starts
//     with `/`;
//   - outside code, raw HTML is escaped, remote images become their alt text, and javascript:, vbscript: and data:
//     links become their text;
//   - each page but the home page starts with a link back to the home page and, when known, the date of its file's
//     last commit;
//   - a relative Markdown link must point at another page of the site, or the gate fails;
//   - the home page (index.md) is the allowlisted file the site names as `home` (a title map, say), or else a
//     generated list of every page by folder;
//   - each ```mermaid fence becomes <sha256>.mmd in the diagram folder, for the render job, and in the page a light
//     and a dark picture and a "Diagram source" block with the exact code (lib/diagrams.mjs, kit 1.4.0).
// It writes nothing outside the output and diagram folders, and checks its own output before it exits.
// Run: node kit/site/lib/content-gate.mjs <content root> <output folder, missing or empty> <site folder>
//        [--diagrams <folder, missing or empty>] [--revision <revision>] [--link]
//   <site folder> holds folders.json (the allowlist: files, folders) and site.json (title, home, homeLabel, sourceUrl).
//   --revision names the build's revision on each diagram; --link links each diagram's file at that revision.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, lstatSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname, relative, sep, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { extractDiagrams, putDiagrams, diagramProblems, typeOf, sourceLink, sourceOf, codeLines, REVISION_RE, DIAGRAM_DIR, SVG_NAME_RE, ORIGIN_PATH_RE } from './diagrams.mjs';

// The one CommonMark fence helper (kit 1.4.4). It lives in diagrams.mjs, which imports nothing of the gate's, so the
// SVG and output gates can use that file without loading this one.
export { fenceOpen, fenceCloses, codeLines } from './diagrams.mjs';

export const FRONTMATTER_KEYS = ['title', 'tags'];
export const TAG_RE = /^[a-z0-9-]+(\/[a-z0-9-]+)*$/;
const DOTDOT_RE = /(^|[\\/])\.\.([\\/]|$)/;

// An allowlist entry: a relative path of plain segments, never absolute, never with a ".." or "." segment or a
// backslash. Checked before anything is listed.
export function allowProblem(entry) {
  if (typeof entry !== 'string' || !entry) return 'is not a path';
  if (entry.startsWith('/') || /^[A-Za-z]:/.test(entry) || entry.includes('\\')) return 'is absolute or holds a backslash';
  if (entry.split('/').some((part) => part === '..' || part === '.' || part === '')) return 'holds a ".." or "." segment or an empty one';
  return null;
}

// The Markdown files the allowlist names, as repo-relative POSIX paths, sorted. A symbolic link is refused.
export function listAllowed(root, allow) {
  for (const key of ['files', 'folders']) {
    if (allow[key] !== undefined && !Array.isArray(allow[key])) throw new Error(`folders.json: ${key} is a list`);
    for (const entry of allow[key] ?? []) {
      const problem = allowProblem(entry);
      if (problem) throw new Error(`folders.json: ${JSON.stringify(entry)} ${problem}`);
    }
  }
  const out = [];
  const lst = (rel) => {
    const st = lstatSync(join(root, rel));
    if (st.isSymbolicLink()) throw new Error(`${rel} is a symbolic link; the site takes files only`);
    return st;
  };
  for (const f of allow.files ?? []) if (existsSync(join(root, f)) && lst(f).isFile()) out.push(f);
  const walk = (dir) => {
    for (const name of readdirSync(join(root, dir)).sort()) {
      if (name.startsWith('.')) continue;
      const rel = posix.join(dir, name);
      const st = lst(rel);
      if (st.isDirectory()) walk(rel);
      else if (st.isFile() && name.toLowerCase().endsWith('.md')) out.push(rel);
    }
  };
  for (const d of allow.folders ?? []) if (existsSync(join(root, d)) && lst(d).isDirectory()) walk(d);
  return [...new Set(out)].sort();
}

// Drops a leading frontmatter block of any kind (---, ---yaml, ---toml, ---json). The gate writes its own.
export function stripFrontmatter(text) {
  const m = /^---[a-z]*\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/.exec(text);
  return m ? text.slice(m[0].length) : text;
}

// Escapes `<` that could open HTML, outside inline code spans. Code spans are kept byte for byte.
export function escapeInline(line) {
  let out = '', i = 0;
  while (i < line.length) {
    if (line[i] === '`') {
      let n = 0;
      while (line[i + n] === '`') n++;
      const fence = '`'.repeat(n);
      let j = i + n, close = -1;
      while ((j = line.indexOf(fence, j)) !== -1) {
        if (line[j + n] !== '`' && line[j - 1] !== '`') { close = j; break; }
        j += n;
      }
      if (close === -1) { out += fence; i += n; continue; }
      out += line.slice(i, close + n);
      i = close + n;
      continue;
    }
    if (line[i] === '<' && /[A-Za-z/!?]/.test(line[i + 1] ?? '')) { out += '&lt;'; i++; continue; }
    out += line[i++];
  }
  return out;
}

// A link target in parentheses, with one level of nested parentheses ("alert(1)"), so nothing of it is left behind.
const TARGET = String.raw`(?:[^()]|\([^()]*\))*`;
const SCRIPTED = String.raw`(?:javascript|vbscript|data):`;

// Remote or scripted images and links, outside code: an image becomes its alt text, a link becomes its text, and a
// reference definition that points at a script or data URL is dropped, so a reference to it stays plain text.
export function neutraliseLine(line) {
  if (new RegExp(`^ {0,3}\\[[^\\]]+\\]:\\s*<?\\s*${SCRIPTED}`, 'i').test(line)) return '';
  return line
    .replace(new RegExp(`!\\[([^\\]]*)\\]\\(\\s*<?(?:[a-z][a-z0-9+.-]*:|//)${TARGET}\\)`, 'gi'), (_, alt) => alt)
    .replace(/!\[([^\]]*)\]\[[^\]]*\]/g, (_, alt) => alt)
    .replace(new RegExp(`\\[([^\\]]*)\\]\\(\\s*<?\\s*${SCRIPTED}${TARGET}\\)`, 'gi'), (_, t) => t);
}

// The body with HTML escaped and remote images and scripted links dropped, outside fenced code blocks.
export function cleanBody(body) {
  const code = codeLines(body);
  return body.split('\n').map((line, i) => (code[i] ? line : escapeInline(neutraliseLine(line)))).join('\n');
}

// The page title: the first `# ` heading outside code, without Markdown marks; else the file name.
export function titleOf(body, file) {
  const code = codeLines(body);
  for (const [i, line] of body.split('\n').entries()) {
    if (code[i]) continue;
    const h = /^#\s+(.+?)\s*#*\s*\r?$/.exec(line);
    if (h) return h[1].replace(/[`*_]/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').trim();
  }
  return posix.basename(file, '.md').replace(/[-_]+/g, ' ');
}

export const tagOf = (file) => (file.includes('/') ? file.split('/')[0].toLowerCase().replace(/[^a-z0-9-]+/g, '-') : 'core');

// A safe frontmatter string: one line, no `..` segment, no leading `/`.
export function safeString(s) {
  let t = String(s).replace(/[\r\n]+/g, ' ').trim();
  if (DOTDOT_RE.test(t)) t = t.replace(/\.\.(?=[\\/]|$)/g, '‥');
  if (t.startsWith('/')) t = t.replace(/^\/+/, '');
  return t;
}

export function frontmatter({ title, tags }) {
  return ['---', `title: ${JSON.stringify(safeString(title))}`, `tags: [${tags.map((t) => JSON.stringify(t)).join(', ')}]`, '---', ''].join('\n');
}

// The name of the link home: site.json "homeLabel", else "Brain home". Plain words only: it stands in a Markdown link.
export const HOME_LABEL = 'Brain home';
export function homeLabelOf(site) {
  const label = site?.homeLabel === undefined ? HOME_LABEL : site.homeLabel;
  if (typeof label !== 'string' || !/^[\p{L}\p{N}](?:[\p{L}\p{N} ]{0,38}[\p{L}\p{N}])?$/u.test(label)) throw new Error('site.json: homeLabel is 1 to 40 letters, digits and spaces');
  return label;
}

// The first line of every page but the home page: a link home, and when the file last changed.
export function navLine(file, date, label = HOME_LABEL) {
  const home = posix.relative(posix.dirname(file), 'index.md') || 'index.md';
  return `[← ${label}](${home})${date ? ` · Last changed ${date}` : ''}\n\n`;
}

// The body of a page with its mermaid fences taken out (placeholders), each checked and recorded in `diagrams` (a
// Map of hash to { file, line, type, source }), which is null when the build collects no diagrams.
// A diagram-source marker may name a file the folder allowlist takes into the site (the gathered list, never the
// disk: a file outside the allowlist must not be named in the output), or one the site allows in site.json
// "diagramSources" (plain relative files, or folders ending in "/"), for pages generated from files outside it.
const plainSource = (s) => typeof s === 'string' && ORIGIN_PATH_RE.test(s.replace(/\/$/, '')) && !s.replace(/\/$/, '').split('/').some((x) => x === '..' || x === '.');
export function originProblem(origin, { allowed = new Set(), diagramSources = [] } = {}) {
  if (!Array.isArray(diagramSources) || !diagramSources.every(plainSource)) return 'site.json: diagramSources is a list of plain relative paths (folders end in /)';
  if (diagramSources.some((s) => s === origin.path || (s.endsWith('/') && origin.path.startsWith(s)))) return null;
  if (allowed.has(origin.path)) return null;
  return `${origin.path} is neither a file the folder allowlist takes in nor in site.json diagramSources`;
}

function bodyWithDiagrams(file, text, diagrams, info = null) {
  const norm = text.replace(/\r\n/g, '\n');
  const stripped = stripFrontmatter(norm);
  const offset = (norm.slice(0, norm.length - stripped.length).match(/\n/g) ?? []).length;
  const { body, diagrams: found } = extractDiagrams(stripped, offset);
  if (found.length && !diagrams) throw new Error(`${file}: a mermaid diagram needs the diagram folder (--diagrams)`);
  for (const d of found) {
    const op = d.origin ? originProblem(d.origin, info ?? {}) : null;
    if (op) throw new Error(`${file}, line ${d.line}: the diagram-source marker is refused: ${op}`);
    const problems = diagramProblems(d.source);
    if (problems.length) throw new Error(`${file}, line ${d.line}: the mermaid diagram is refused: ${problems.join('; ')}`);
    const from = sourceOf(d, file);
    if (!diagrams.has(d.hash)) diagrams.set(d.hash, { file: from.path, line: from.line, type: typeOf(d.source), source: d.source });
  }
  return { body, found };
}

const placed = (body, found, file, outFile, info) => (found.length
  ? putDiagrams(body, found, outFile, { source: file, revision: info?.revision ?? null, linkFor: info?.link ? (from) => `${sourceLink(info.sourceUrl, info.revision, from.path)}${from.line && from.path !== file ? `#L${from.line}` : ''}` : null })
  : body);

export function gatePage(file, text, date = null, info = null) {
  const { body: raw, found } = bodyWithDiagrams(file, text, info?.diagrams ?? null, info);
  const body = placed(cleanBody(raw), found, file, file, info);
  const tags = [tagOf(file)].filter((t) => TAG_RE.test(t));
  return frontmatter({ title: titleOf(body, file), tags }) + navLine(file, date, info?.homeLabel) + body;
}

// Relative link targets outside code, as written (anchors and queries kept).
export function linkTargets(body) {
  const out = [];
  const code = codeLines(body);
  for (const [i, line] of body.split('\n').entries()) {
    if (code[i]) continue;
    for (const l of line.replace(/`[^`]*`/g, '').matchAll(/\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)) {
      const t = l[1];
      if (/^[a-z][a-z0-9+.-]*:/i.test(t) || t.startsWith('#') || t.startsWith('/')) continue;
      out.push(t);
    }
  }
  return out;
}

// Links that point at something that is not a page of the site: a missing file, a file the allowlist leaves out, or
// a path that is not Markdown.
// A diagram picture (static/diagrams/<sha256>-light.svg or -dark.svg) is not broken when the gate wrote its .mmd.
export function brokenLinks(pages, diagrams = new Map()) {
  const have = new Set(pages.map((p) => p.file));
  const broken = [];
  for (const p of pages) {
    for (const t of linkTargets(p.text)) {
      let path;
      try { path = decodeURIComponent(t.split('#')[0].split('?')[0]); } catch { broken.push(`${p.file} -> ${t}`); continue; }
      if (!path) continue;
      const target = posix.normalize(posix.join(posix.dirname(p.file), path));
      const svg = target.startsWith(`${DIAGRAM_DIR}/`) ? SVG_NAME_RE.exec(target.slice(DIAGRAM_DIR.length + 1)) : null;
      if (svg && diagrams.has(svg[1])) continue;
      if (!have.has(target)) broken.push(`${p.file} -> ${t}`);
    }
  }
  return broken;
}

// The generated home page, when the site names none: every page by its top folder (files at the top first), each
// list by title.
export function indexPage(pages, title) {
  const by = new Map();
  for (const p of pages) {
    const g = p.file.includes('/') ? p.file.split('/')[0] : '';
    if (!by.has(g)) by.set(g, []);
    by.get(g).push(p);
  }
  const link = (p) => `- [${p.title.replace(/[[\]]/g, '')}](${p.file})`;
  const lines = [`# ${title}`, '', 'Every page of this site, by folder. Search covers every page, and the graph links each page to the pages it links to.', ''];
  for (const g of [...by.keys()].sort()) {
    if (g) lines.push(`## ${g}`, '');
    lines.push(...by.get(g).sort((a, b) => a.title.localeCompare(b.title)).map(link), '');
  }
  return frontmatter({ title, tags: ['home'] }) + lines.join('\n');
}

// The home page from the file the site names: its body, gated, with no link home and the home tag.
export function homePage(file, text, title, info = null) {
  const { body: raw, found } = bodyWithDiagrams(file, text, info?.diagrams ?? null, info);
  const body = cleanBody(raw);
  // Links in the home file are written from its own folder; the home page is at the top, so they are rebased.
  // Diagrams are put in after that, written for index.md.
  const dir = posix.dirname(file);
  const rebased = dir === '.' ? body : body.replace(/\]\(\s*(?![a-z][a-z0-9+.-]*:|#|\/)([^)\s]+)/gi, (_, t) => `](${posix.join(dir, t)}`);
  return frontmatter({ title: titleOf(body, file) || title, tags: ['home'] }) + placed(rebased, found, file, 'index.md', info);
}

// The gate's own check of what it wrote: frontmatter shape, keys, tags and strings.
export function checkPage(text) {
  const problems = [];
  if (!text.startsWith('---\n')) problems.push('the first line is not exactly ---');
  const m = /^---\n([\s\S]*?)\n---\n/.exec(text);
  if (!m) return [...problems, 'no closed frontmatter'];
  for (const line of m[1].split('\n')) {
    const kv = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
    if (!kv) { problems.push(`frontmatter line not key: value: ${line}`); continue; }
    const [, key, value] = kv;
    if (!FRONTMATTER_KEYS.includes(key)) problems.push(`frontmatter key ${key} is not allowed`);
    if (key === 'tags') {
      let tags;
      try { tags = JSON.parse(value); } catch { problems.push('tags is not a list'); continue; }
      for (const t of tags) if (typeof t !== 'string' || !TAG_RE.test(t)) problems.push(`tag ${JSON.stringify(t)} does not match the pattern`);
    } else {
      let s;
      try { s = JSON.parse(value); } catch { problems.push(`${key} is not a quoted string`); continue; }
      if (DOTDOT_RE.test(s)) problems.push(`${key} holds a .. path segment`);
      if (s.startsWith('/')) problems.push(`${key} starts with /`);
    }
  }
  return problems;
}

// The date of each file's last commit, from git; empty when git or the history is not there.
export function lastChanged(root, files) {
  const out = {};
  for (const f of files) {
    try {
      const d = execFileSync('git', ['-C', root, 'log', '-1', '--format=%cs', '--', f], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(d)) out[f] = d;
    } catch { /* no git here: no dates */ }
  }
  return out;
}

export function runGate(root, outDir, allow, { dates = {}, site = {}, diagramsDir = null, revision = null, link = false } = {}) {
  if (existsSync(outDir) && readdirSync(outDir).length) throw new Error(`${outDir} is not empty`);
  if (diagramsDir && existsSync(diagramsDir) && readdirSync(diagramsDir).length) throw new Error(`${diagramsDir} is not empty`);
  if (revision !== null && !REVISION_RE.test(revision)) throw new Error('the revision is one word of letters, digits, ".", "_" and "-"');
  if (link && !revision) throw new Error('--link needs --revision');
  if (link && !sourceLink(site.sourceUrl, revision, 'x')) throw new Error('--link needs a sourceUrl in site.json');
  const title = typeof site.title === 'string' && site.title.trim() ? site.title.trim() : 'Brain';
  const files = listAllowed(root, allow);
  const info = { diagrams: diagramsDir ? new Map() : null, revision, sourceUrl: site.sourceUrl, link, allowed: new Set(files), diagramSources: site.diagramSources ?? [], homeLabel: homeLabelOf(site) };
  if (site.home !== undefined && !files.includes(site.home)) throw new Error(`the home page ${site.home} is not an allowlisted file`);
  const pages = [];
  for (const file of files) {
    if (DOTDOT_RE.test(file) || file.startsWith('/')) throw new Error(`refusing path ${file}`);
    if (file === 'index.md') throw new Error('index.md is the home page, made by the gate; the allowlist must not name one');
    const src = readFileSync(join(root, file), 'utf8');
    // The page first: its diagram step reads the fences with the file's own line numbers.
    try {
      const text = file === site.home ? homePage(file, src, title, info) : gatePage(file, src, dates[file] ?? null, info);
      const ptitle = titleOf(stripFrontmatter(src.replace(/\r\n/g, '\n')), file);
      pages.push(file === site.home ? { file: 'index.md', title: ptitle, text, from: file } : { file, title: ptitle, text });
    } catch (e) {
      throw e.message.startsWith(`${file}, `) || e.message.startsWith(`${file}: `) ? e : new Error(`${file}: ${e.message}`);
    }
  }
  if (site.home === undefined) pages.push({ file: 'index.md', title, text: indexPage(pages, title) });
  const problems = [];
  for (const p of pages) for (const q of checkPage(p.text)) problems.push(`${p.file}: ${q}`);
  for (const b of brokenLinks(pages, info.diagrams ?? new Map())) problems.push(`broken link ${b}`);
  if (problems.length) throw new Error(`the content gate found problems in its own output:\n${problems.join('\n')}`);
  for (const p of pages) {
    const dest = resolve(outDir, ...p.file.split('/'));
    if (relative(resolve(outDir), dest).startsWith('..')) throw new Error(`refusing to write outside ${outDir}: ${p.file}`);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, p.text);
  }
  if (diagramsDir) {
    mkdirSync(diagramsDir, { recursive: true });
    const list = { revision, diagrams: {} };
    for (const [hash, d] of info.diagrams) {
      writeFileSync(join(diagramsDir, `${hash}.mmd`), d.source);
      list.diagrams[hash] = { file: d.file, line: d.line, type: d.type };
    }
    writeFileSync(join(diagramsDir, 'diagrams.json'), `${JSON.stringify(list, null, 2)}\n`);
  }
  return pages.map((p) => p.file);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let args;
  try { args = parseArgs({ allowPositionals: true, options: { diagrams: { type: 'string' }, revision: { type: 'string' }, link: { type: 'boolean' } } }); } catch (e) { console.error(`content gate: ${e.message}`); process.exit(2); }
  const [root, outDir, siteDir] = args.positionals;
  if (args.positionals.length !== 3) { console.error('Usage: node kit/site/lib/content-gate.mjs <content root> <output folder> <site folder> [--diagrams <folder>] [--revision <revision>] [--link]'); process.exit(2); }
  try {
    const allow = JSON.parse(readFileSync(join(siteDir, 'folders.json'), 'utf8'));
    const site = JSON.parse(readFileSync(join(siteDir, 'site.json'), 'utf8'));
    const files = listAllowed(resolve(root), allow);
    const { diagrams, revision = null, link = false } = args.values;
    const written = runGate(resolve(root), resolve(outDir), allow, { dates: lastChanged(resolve(root), files), site, diagramsDir: diagrams ? resolve(diagrams) : null, revision, link });
    const count = diagrams ? Object.keys(JSON.parse(readFileSync(join(diagrams, 'diagrams.json'), 'utf8')).diagrams).length : 0;
    console.log(`content gate: ${written.length} page(s) written to ${outDir}${sep}${diagrams ? `; ${count} diagram(s) to ${diagrams}${sep}` : ''}`);
  } catch (e) { console.error(`content gate: ${e.message}`); process.exit(1); }
}
