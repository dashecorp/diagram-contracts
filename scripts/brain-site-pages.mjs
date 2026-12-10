#!/usr/bin/env node
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const REPO = 'https://github.com/dashecorp/diagram-contracts';
const ENGINEERING = 'https://brains.dashecorp.com/engineering/';
const NAV = [
  '[Diagrams as Contract on dashecorp.com](https://www.dashecorp.com/rig/diagrams-as-contract/)',
  `[GitHub repository](${REPO})`,
  `[Shared Engineering Brain](${ENGINEERING})`,
].join(' · ');
const COMMIT = /^[a-f0-9]{40}$/;
const PATH_ID = /^[a-z0-9_-]+(?:\/[a-z0-9_.-]+)*$/;
export const cell = (value) => value.replace(/\s+/g, ' ').replace(/[\\|]/g, '\\$&').trim();
const label = (value) => value.replace(/[\\[\]`*_~]/g, '\\$&');
const encodePath = (path) => path.split('/').map((part) =>
  encodeURIComponent(part).replace(/\(/g, '%28').replace(/\)/g, '%29')).join('/');
const relativeLink = (from, to) => encodePath(posix.relative(posix.dirname(from), to));

function readPage(root, file) {
  const path = join(root, file);
  if (!lstatSync(path).isFile()) throw new Error(`${file} must be a plain file`);
  return readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
}

function markdownFiles(root, folder) {
  const path = join(root, folder);
  if (!lstatSync(path).isDirectory()) throw new Error(`${folder} must be a plain directory`);
  return readdirSync(path, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((entry) => {
      const file = posix.join(folder, entry.name);
      if (entry.isDirectory()) return markdownFiles(root, file);
      if (!entry.isFile()) throw new Error(`${file} must be a plain file or directory`);
      return entry.name.endsWith('.md') ? [file] : [];
    });
}

function parseRecord(text) {
  const match = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(text);
  if (!match) throw new Error('missing record frontmatter');
  const [, yaml] = match;
  const fields = new Map();
  // Brain Standard records here use one field per line, with JSON strings and arrays.
  for (const line of yaml.split('\n')) {
    const field = /^([a-z_]+):\s*(.+)$/.exec(line);
    if (!field || fields.has(field[1])) throw new Error(`invalid or duplicate field: ${line}`);
    const [, key, value] = field;
    fields.set(key, /^[\["{]/.test(value) ? JSON.parse(value) : value.trim());
  }
  for (const key of ['id', 'type', 'title', 'summary', 'status', 'observed_on']) {
    if (typeof fields.get(key) !== 'string' || !fields.get(key)) throw new Error(`missing or invalid ${key}`);
  }
  return { data: Object.fromEntries(fields), yaml, body: text.slice(match[0].length).trim() };
}

function sharedEvidence(reference, references) {
  const [alias, id, extra] = reference.split(':');
  if (!Object.hasOwn(references, alias)) throw new Error(`undeclared shared reference alias: ${alias}`);
  const { repository, revision } = references[alias];
  if (repository !== 'https://github.com/dashecorp/shared-engineering-brain' || !COMMIT.test(revision)) {
    throw new Error(`invalid repository or revision for ${alias}`);
  }
  if (extra !== undefined || !id || !PATH_ID.test(id) || id.includes('..')) {
    throw new Error(`invalid shared record ID: ${reference}`);
  }
  const pinned = `${repository}/blob/${revision}/records/${id}.md`;
  return `[${id}](${ENGINEERING}records/${id}) · [Pinned file at \`${revision}\`](${pinned})`;
}

// Inline links and reference definitions in the brain's Markdown. Leave examples in code alone.
const destination = String.raw`<[^<>\n]*>|(?:\\[^\n]|[^()\s<>\\]|\([^()\s]*\))*`;
const inlineLink = String.raw`(?<start>!?\[(?:\\.|[^\[\]\\]|\[[^\[\]]*\])*\]\(\s*)(?<target>${destination})(?<end>(?:\s+(?:"[^"]*"|'[^']*'|\([^()]*\)))?\s*\))`;
const codeSpan = /(?<!`)(?<ticks>`+)(?!`)[\s\S]*?(?<!`)\k<ticks>(?!`)/.source;
const definition = String.raw`^(?<ref> {0,3}\[[^\]\n]+\]:[ \t]*\n?[ \t]*)(?<refTarget>${destination})(?=\s|$)`;
const autolink = /<(?<auto>[a-zA-Z][a-zA-Z0-9+.-]*:[^<>\s]+)>/.source;
const plainHttp = /(?<![\w./])(?<http>http:\/\/[^\s<>]+|www\.[a-zA-Z0-9][^\s<>]*)/.source;
const linkOrCode = new RegExp([codeSpan, definition, inlineLink, autolink, plainHttp].join('|'), 'gim');

function linkTarget(written, file, siteFiles, commit) {
  const target = written.replace(/^<(.*)>$/, '$1');
  if (/^https:\/\/[^/\s\\][^\s\\]*$/i.test(target) && URL.canParse(target)) {
    return target.replace(/\(/g, '%28').replace(/\)/g, '%29');
  }
  if (target.startsWith('#') || !target) return target;
  const [, path, suffix] = /^([^?#]*)(.*)$/.exec(target);
  const decoded = decodeURIComponent(path);
  if (/^(?:\s*[a-z][a-z0-9+.-]*:|\s*\/)/i.test(decoded) || /[\\\u0000-\u001f]/.test(decoded)) {
    throw new Error(`expected an HTTPS or relative link: ${target}`);
  }
  if (!decoded) return written;
  const to = posix.normalize(posix.join('brain', posix.dirname(file), decoded));
  if (to.startsWith('../') || to === '..') throw new Error(`link leaves the repository: ${target}`);
  if (to === 'brain' || to === 'brain/') return `${relativeLink(file, 'index.md')}${suffix}`;
  if (to.startsWith('brain/')) {
    const page = siteFiles.get(to.slice('brain/'.length));
    if (page) return `${relativeLink(file, page)}${suffix}`;
    if (to.endsWith('.md')) throw new Error(`link has no site page: ${target}`);
  }
  return `${REPO}/blob/${commit}/${encodePath(to)}${suffix}`;
}

function rewriteLinks(text, rewrite) {
  const prose = (part) => part.replace(linkOrCode, (match, ...args) => {
    const groups = args.at(-1);
    if (groups.ref) return groups.ref + rewrite(groups.refTarget);
    if (groups.start) return groups.start + rewrite(groups.target) + groups.end;
    if (groups.auto) return `[${label(groups.auto)}](${rewrite(groups.auto)})`;
    if (groups.http) throw new Error(`expected an absolute HTTPS link: ${groups.http}`);
    return match;
  });
  const result = [];
  let pending = [];
  let fence;
  for (const line of text.split('\n')) {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) {
        fence = undefined;
      }
      result.push(line);
    } else if (marker) {
      if (pending.length) result.push(prose(pending.join('\n')));
      pending = [];
      fence = marker[1];
      result.push(line);
    } else {
      pending.push(line);
    }
  }
  if (pending.length) result.push(prose(pending.join('\n')));
  return result.join('\n');
}

// Fences in a page: each fenced block's first and last line, and whether it is a mermaid diagram.
function fences(lines) {
  const blocks = [];
  let open;
  lines.forEach((line, index) => {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (open) {
      if (marker && marker[1][0] === open.fence[0] && marker[1].length >= open.fence.length && !marker[2].trim()) {
        blocks.push({ ...open, end: index });
        open = undefined;
      }
    } else if (marker) {
      open = { fence: marker[1], start: index, mermaid: /^\s*mermaid\s*$/.test(marker[2]) };
    }
  });
  if (open) throw new Error(`a fence opened on line ${open.start + 1} is not closed`);
  return blocks;
}

// The site kit's content gate refuses `click` lines in a diagram. GitHub needs them in brain/README.md (its links
// there), so the site drops them; the reader links under the diagram lead to the same places. With `source`, each
// mermaid fence gets the kit's diagram-source marker naming that file and the fence's line in it, so the page's
// caption and the drawn picture name the real source, not the generated page. Lines from..to of the text are kept.
function siteLines(lines, source, from = 0, to = lines.length) {
  const drop = new Set();
  const marks = new Map();
  for (const { start, end, mermaid } of fences(lines)) {
    if (!mermaid) continue;
    if (source) marks.set(start, `<!-- diagram-source: ${source}#L${start + 1} -->`);
    for (let index = start + 1; index < end; index++) if (/^\s*click\s/i.test(lines[index])) drop.add(index);
  }
  return lines.slice(from, to).flatMap((line, offset) => {
    const index = from + offset;
    if (drop.has(index)) return [];
    return marks.has(index) ? [marks.get(index), line] : [line];
  }).join('\n');
}

export const README_SOURCE = 'brain/README.md';
export const withoutClicks = (text, source = null) => siteLines(text.split('\n'), source);

// The evidence diagram's section of brain/README.md for the home page: from the heading above its one diagram
// through the paragraph of reader links under it. Generated from the README, so the two cannot drift.
export function evidenceSection(readme) {
  const lines = readme.split('\n');
  const diagrams = fences(lines).filter(({ mermaid }) => mermaid);
  if (diagrams.length !== 1) throw new Error(`brain/README.md: expected one evidence diagram, found ${diagrams.length}`);
  const [{ start, end }] = diagrams;
  const heading = lines.slice(0, start).findLastIndex((line) => /^## /.test(line));
  if (heading < 0) throw new Error('brain/README.md: the evidence diagram has no heading above it');
  let last = end + 1;
  while (last < lines.length && !lines[last].trim()) last++;
  if (last >= lines.length) throw new Error('brain/README.md: no reader links under the evidence diagram');
  while (last + 1 < lines.length && lines[last + 1].trim()) last++;
  return siteLines(lines, README_SOURCE, heading, last + 1);
}

function recordPage(record, filesById, references, targetFor) {
  const { file, data, body, yaml } = record;
  const idLink = (id) => {
    const target = filesById.get(id);
    if (!target) throw new Error(`unknown local record ID: ${id}`);
    return `[${label(id)}](${relativeLink(file, target)})`;
  };
  const rewrite = (target) => targetFor(target, file);
  const sources = (data.sources ?? []).map(({ path, read_on }) => {
    const source = rewrite(path);
    if (!posix.normalize(posix.join(posix.dirname(file), source)).startsWith('sources/')) {
      throw new Error(`source has no site page: ${path}`);
    }
    return `[${label(posix.basename(path, '.md'))}](${source})${read_on ? ` (read ${read_on})` : ''}`;
  });
  const rows = [
    ['Status', data.status],
    ['Observed', data.observed_on],
    ['Successor', data.successor ? idLink(data.successor) : '—'],
    ['Sources', sources.join(', ') || '—'],
    ['Links', (data.links ?? []).map(idLink).join(', ') || '—'],
    ['Unknowns', (data.unknowns ?? []).join(' · ') || '—'],
  ];
  if (data.shared_reference !== undefined) rows.push(['Shared evidence', sharedEvidence(data.shared_reference, references)]);
  let fence = '~~~~';
  while (yaml.includes(fence)) fence += '~';
  return [
    `# ${data.title}`, '', data.summary, '', '| Field | Value |', '|---|---|',
    ...rows.map(([key, value]) => `| ${key} | ${cell(value)} |`), '',
    rewriteLinks(body, rewrite), '', '## Raw record (YAML)', '', `${fence}yaml`, yaml, fence,
  ].join('\n');
}

function homePage(records, commit, evidence) {
  const lines = [
    '# Diagram Contracts Brain', '',
    'This project brain records the decisions and findings behind Diagram Contracts, the Node and C# library implementations that share one set of architecture contracts.', '',
    'For people, follow Shared evidence from a project record to the corresponding Engineering Brain page or open the pinned file beside it.', '',
    `For AI agents, \`<alias>:<id>\` resolves to \`records/<id>.md\` in the repository and revision that [references.json](${REPO}/blob/${commit}/brain/references.json) names for the alias.`, '',
    evidence, '',
    `The diagram is drawn from [\`brain/README.md\`](${REPO}/blob/${commit}/brain/README.md) at this commit, without its \`click\` lines; the links above it lead to the same places.`, '',
  ];
  for (const type of [...new Set(records.map(({ data }) => data.type))].sort()) {
    lines.push(`## ${type}`, '');
    for (const { data, file } of records.filter((record) => record.data.type === type)) {
      lines.push(`- [${label(data.title)}](${relativeLink('MAP.md', file)}) — ${data.status}`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

export function writePages(root, out, commit) {
  if (!COMMIT.test(commit)) throw new Error('--commit must be a full lowercase Git commit SHA');
  if (existsSync(out) && (!lstatSync(out).isDirectory() || readdirSync(out).length)) {
    throw new Error(`${out} must be a new or empty directory`);
  }
  const brain = join(root, 'brain');
  if (!lstatSync(brain).isDirectory()) throw new Error('brain must be a plain directory');
  const recordFiles = markdownFiles(brain, 'records');
  const sourceFiles = markdownFiles(brain, 'sources');
  const siteFiles = new Map([['README.md', 'README.md'], ['MAP.md', 'index.md'],
    ...[...recordFiles, ...sourceFiles].map((file) => [file, file])]);
  const targetFor = (target, file) => linkTarget(target, file, siteFiles, commit);
  const readAndRewrite = (file) => rewriteLinks(readPage(brain, file), (target) => targetFor(target, file));
  const references = JSON.parse(readPage(brain, 'references.json'));
  const records = recordFiles.map((file) => ({ file, ...parseRecord(readPage(brain, file)) }));
  const filesById = new Map(records.map(({ data, file }) => [data.id, file]));
  if (filesById.size !== records.length) throw new Error('duplicate record ID');
  const readme = readPage(brain, 'README.md');
  const rewriteRoot = (text) => rewriteLinks(text, (target) => targetFor(target, 'README.md'));
  const pages = new Map([
    ['MAP.md', homePage(records, commit, rewriteRoot(evidenceSection(readme)))],
    ['README.md', rewriteRoot(withoutClicks(readme, README_SOURCE))],
  ]);
  for (const file of sourceFiles) pages.set(file, readAndRewrite(file));
  for (const record of records) {
    try {
      pages.set(record.file, recordPage(record, filesById, references, targetFor));
    } catch (error) {
      throw new Error(`${record.file}: ${error.message}`, { cause: error });
    }
  }
  for (const [file, content] of pages) {
    const path = join(out, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, `${NAV}\n\n${content.trimEnd()}\n`);
  }
  return [...pages.keys()];
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { values } = parseArgs({
      options: { out: { type: 'string' }, root: { type: 'string' }, commit: { type: 'string' } },
    });
    if (!values.out) throw new Error('usage: node scripts/brain-site-pages.mjs --out <folder> --commit <sha> [--root <repository>]');
    const root = resolve(values.root ?? join(dirname(fileURLToPath(import.meta.url)), '..'));
    const pages = writePages(root, resolve(values.out), values.commit);
    console.log(`brain-site-pages: ${pages.length} pages written to ${values.out}`);
  } catch (error) {
    console.error(`brain-site-pages: ${error.message}`);
    process.exitCode = 1;
  }
}
