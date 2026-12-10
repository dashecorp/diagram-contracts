#!/usr/bin/env node
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { diagramProblems } from '../brain-site/lib/diagrams.mjs';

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

// A relative link in a repository file, written from page `pageFile`: to a file that has a site page
// (`pageOf(path, target)`), a relative link to that page; to any other file, the file at the build commit. Only HTTPS
// and relative links inside the repository are allowed.
function repositoryTarget(written, fromFile, pageFile, pageOf, commit) {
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
  const to = posix.normalize(posix.join(posix.dirname(fromFile), decoded));
  if (to.startsWith('../') || to === '..') throw new Error(`link leaves the repository: ${target}`);
  const page = pageOf(to, target);
  if (page) return `${relativeLink(pageFile, page)}${suffix}`;
  return `${REPO}/blob/${commit}/${encodePath(to)}${suffix}`;
}

// A brain page's link: to another site page stays relative; to a file elsewhere in the repository, the file at the
// build commit. A Markdown file under brain/ with no site page fails.
function linkTarget(written, file, siteFiles, commit) {
  return repositoryTarget(written, posix.join('brain', file), file, (to, target) => {
    if (to === 'brain' || to === 'brain/') return 'index.md';
    if (!to.startsWith('brain/')) return undefined;
    const page = siteFiles.get(to.slice('brain/'.length));
    if (!page && to.endsWith('.md')) throw new Error(`link has no site page: ${target}`);
    return page;
  }, commit);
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

function homePage(records, commit, evidence, contracts = false) {
  const lines = [
    '# Diagram Contracts Brain', '',
    'This project brain records the decisions and findings behind Diagram Contracts, the Node and C# library implementations that share one set of architecture contracts.', '',
    'For people, follow Shared evidence from a project record to the corresponding Engineering Brain page or open the pinned file beside it.', '',
    `For AI agents, \`<alias>:<id>\` resolves to \`records/<id>.md\` in the repository and revision that [references.json](${REPO}/blob/${commit}/brain/references.json) names for the alias.`, '',
    ...(contracts ? [CONTRACTS_HOME_LINE, ''] : []),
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

// ---------------------------------------------------------------------------------------------------------------
// The Contracts section (optional; `--contracts`). The architecture contracts stay in docs/architecture/, not in the
// brain: this section is generated from them at each build, with its own index page and folder (so its own tag),
// one link from the home page, and nothing in the brain map or the record lists. Every trust fact on a page comes
// from the repository at the build commit or from the verifier's output in the same CI run, never from prose.

export const CONTRACTS_DIR = 'contracts';
export const CONTRACTS_INDEX = `${CONTRACTS_DIR}/index.md`;
const ARCHITECTURE = 'docs/architecture';
const FLOWS = `${ARCHITECTURE}/flows`;
const CONTRACTS_HOME_LINE = `The architecture contracts the gates hold both apps to are in the [Contracts](${CONTRACTS_INDEX}) section, generated from \`${ARCHITECTURE}/\` at this commit. They are repository files, not brain records, so the lists below leave them out.`;
const RUN_URL = /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/actions\/runs\/[0-9]+$/;

// Each gate, the file that does its check, and what it compares.
export const GATES = {
  G1: { name: 'G1 modules', checker: 'tools/verify/g1-modules.ts', port: 'Node' },
  G2: { name: 'G2 layers', checker: 'tools/verify/g2-layers.ts', port: 'Node' },
  G3: { name: 'G3 events', checker: 'tools/verify/g3-events.ts', port: 'Node' },
  G4: { name: 'G4 data', checker: 'tools/verify/g4-data.ts', port: 'Node' },
  G5: { name: 'G5 flows', checker: 'tools/verify/flows.ts', port: 'Node and C#' },
  DOTNET: { name: 'DOTNET', checker: 'tools/verify/dotnet-extract.ts', port: 'C#' },
  PARITY: { name: 'PARITY', checker: 'tools/verify/test-parity.ts', port: 'Node and C#' },
};

// The four flowchart contracts, in reading order, and the gate each `%% contract: <name>` diagram belongs to.
const FLOWCHARTS = [
  { file: `${ARCHITECTURE}/modules.md`, page: `${CONTRACTS_DIR}/modules.md`, gate: 'G1', names: ['modules', 'lending-components'] },
  { file: `${ARCHITECTURE}/layers.md`, page: `${CONTRACTS_DIR}/layers.md`, gate: 'G2', names: ['layers'] },
  { file: `${ARCHITECTURE}/events.md`, page: `${CONTRACTS_DIR}/events.md`, gate: 'G3', names: ['events'] },
  { file: `${ARCHITECTURE}/data.md`, page: `${CONTRACTS_DIR}/data.md`, gate: 'G4', names: ['data'] },
];

// The verifier's report (`npm run verify`, tools/verify/all.ts): the gate counts and, per diagram and port, the
// edges built of those designed. A report without its first line or the G1-G4 summary is not a complete run.
export function parseVerify(text) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  if (!lines.some((line) => /^contracts: [0-9]+ parsed$/.test(line))) {
    throw new Error('the verify result is not a complete run: no "contracts: N parsed" line');
  }
  const violations = new Map();
  for (const line of lines) {
    if (!/^[A-Z][A-Z0-9]*: [0-9]+ violation\(s\)(?:; [A-Z][A-Z0-9]*: [0-9]+ violation\(s\))*$/.test(line)) continue;
    for (const [, gate, count] of line.matchAll(/([A-Z][A-Z0-9]*): ([0-9]+) violation\(s\)/g)) violations.set(gate, Number(count));
  }
  for (const gate of ['G1', 'G2', 'G3', 'G4']) {
    if (!violations.has(gate)) throw new Error(`the verify result is not a complete run: no ${gate} count`);
  }
  const edges = new Map();
  for (const line of lines) {
    const m = /^design vs code: (?:(dotnet) )?([a-z0-9-]+) ([0-9]+)\/([0-9]+) edges built(?: \(([0-9]+) not designed\))?$/.exec(line);
    if (m) edges.set(`${m[1] ? 'C#' : 'Node'}:${m[2]}`, { built: Number(m[3]), designed: Number(m[4]), notDesigned: Number(m[5] ?? 0) });
  }
  return { violations, edges };
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const edgeText = (e) => `${e.built} of ${e.designed} edges built${e.notDesigned ? ` (${e.notDesigned} not designed)` : ''}`;
function edgeLine(verify, name) {
  const parts = ['Node', 'C#'].map((port) => {
    const e = verify.edges.get(`${port}:${name}`);
    return `${port} ${e ? edgeText(e) : 'not reported'}`;
  });
  return `${name}: ${parts.join(', ')}`;
}


// The repository paths a Markdown text links to (relative links only), for backlinks.
function linkedPaths(text, fromFile) {
  const found = new Set();
  rewriteLinks(text, (written) => {
    const target = written.replace(/^<(.*)>$/, '$1');
    const [, path] = /^([^?#]*)/.exec(target);
    if (!path || /^[a-z][a-z0-9+.-]*:|^\//i.test(path)) return written;
    let decoded;
    try { decoded = decodeURIComponent(path); } catch { return written; }
    found.add(posix.normalize(posix.join(posix.dirname(fromFile), decoded)).replace(/\/$/, ''));
    return written;
  });
  return found;
}

function frontmatterOf(text, file) {
  const lines = text.split('\n');
  if (lines[0] !== '---') throw new Error(`${file}: expected front matter`);
  const end = lines.indexOf('---', 1);
  if (end < 0) throw new Error(`${file}: front matter is not closed`);
  const fields = new Map();
  for (const line of lines.slice(1, end)) {
    const m = /^([a-z_]+):\s*(.*)$/.exec(line);
    if (m) fields.set(m[1], m[2].trim());
  }
  return { fields, end };
}

// A contract file as a site page body: its own H1 first, then the given facts, then the rest of the file. Each
// mermaid fence gets a diagram-source marker with its line in the file; `click` lines are dropped with a note; a
// diagram the site kit would still refuse is not drawn and links to the file on GitHub instead. `after(name)` gives
// the line to put under a drawn diagram whose `%% contract:` name is `name`.
function contractBody(file, text, page, facts, { commit, pageOf, after }) {
  const lines = text.split('\n');
  const { end: fmEnd } = frontmatterOf(text, file);
  const h1 = lines.findIndex((line, index) => index > fmEnd && /^# /.test(line));
  if (h1 < 0) throw new Error(`${file}: no "# " heading`);
  const blocks = new Map(fences(lines).filter(({ mermaid }) => mermaid).map((block) => [block.start, block]));
  const out = [''];
  const names = [];
  const skipped = [];
  for (let index = h1 + 1; index < lines.length; index++) {
    const block = blocks.get(index);
    if (!block) { out.push(lines[index]); continue; }
    const inner = lines.slice(block.start + 1, block.end);
    const kept = inner.filter((line) => !/^\s*click\s/i.test(line));
    const name = /^\s*%%\s*contract:\s*([a-z0-9-]+)\s*$/m.exec(inner.join('\n'))?.[1] ?? null;
    const atGitHub = `${REPO}/blob/${commit}/${encodePath(file)}#L${block.start + 1}`;
    const problems = diagramProblems(kept.join('\n'));
    if (problems.length) {
      skipped.push(block.start + 1);
      out.push(`*This diagram is not drawn on this site: the site kit refuses ${problems.join('; ')}. [Shown on GitHub](${atGitHub}).*`);
    } else {
      out.push(`<!-- diagram-source: ${file}#L${block.start + 1} -->`, lines[block.start], ...kept, lines[block.end]);
      if (kept.length !== inner.length) {
        out.push('', `*Drawn without its \`click\` lines, which the site kit refuses; [the file on GitHub](${atGitHub}) keeps them.*`);
      }
      if (name) names.push(name);
      const line = name ? after(name) : null;
      if (line) out.push('', line);
    }
    index = block.end;
  }
  const rest = rewriteLinks(out.join('\n'), (target) => repositoryTarget(target, file, page, pageOf, commit));
  const body = [lines[h1], '', ...facts, rest].join('\n');
  return { body, names, skipped };
}

function citedBy(contractFile, citations, pageFile) {
  const records = citations.get(contractFile) ?? [];
  if (!records.length) return 'No brain record links to this contract yet';
  return records.map(({ title, file }) => `[${label(title)}](${relativeLink(pageFile, file)})`).join(' · ');
}

const gateLink = (gate, commit) => `[${GATES[gate].name}](${REPO}/blob/${commit}/${GATES[gate].checker})`;
const pascal = (name) => name.split('-').map((part) => part[0].toUpperCase() + part.slice(1)).join('');

export function contractPages(root, commit, { verify, runUrl }, records) {
  if (typeof verify !== 'string') throw new Error('the Contracts section needs the verify result of this run (--verify)');
  if (!RUN_URL.test(runUrl ?? '')) throw new Error('the Contracts section needs this run\'s URL (--run-url https://github.com/<owner>/<repo>/actions/runs/<id>)');
  const result = parseVerify(verify);
  const read = (file) => readPage(root, file);
  for (const gate of Object.values(GATES)) {
    if (!existsSync(join(root, gate.checker))) throw new Error(`the checker ${gate.checker} is missing`);
  }
  const flowFiles = markdownFiles(root, FLOWS);
  const flows = flowFiles.map((file) => {
    const name = posix.basename(file, '.md');
    const pilot = frontmatterOf(read(file), file).fields.get('pilot');
    if (pilot !== 'yes' && pilot !== 'no') throw new Error(`${file}: the front matter must say "pilot: yes" or "pilot: no"`);
    return { file, name, page: `${CONTRACTS_DIR}/flows/${name}.md`, pilot: pilot === 'yes' };
  });
  const pages = new Map([[ARCHITECTURE, CONTRACTS_INDEX], [FLOWS, CONTRACTS_INDEX],
    ...FLOWCHARTS.map(({ file, page }) => [file, page]), ...flows.map(({ file, page }) => [file, page])]);
  const pageOf = (path) => pages.get(path.replace(/\/$/, ''));

  // Backlinks: a record cites a contract when its body, or a source file it lists, links to the contract's file.
  const citations = new Map();
  for (const { file, data, body } of records) {
    const paths = linkedPaths(body, `brain/${file}`);
    for (const { path } of data.sources ?? []) {
      const source = posix.normalize(posix.join('brain', posix.dirname(file), path));
      if (source.startsWith('brain/sources/') && existsSync(join(root, source))) {
        for (const p of linkedPaths(read(source), source)) paths.add(p);
      }
    }
    for (const p of paths) {
      if (!pages.has(p)) continue;
      const list = citations.get(p) ?? [];
      if (!list.some((r) => r.file === file)) list.push({ title: data.title, file });
      citations.set(p, list);
    }
  }

  const run = `[${runUrl.split('/').at(-1)}](${runUrl})`;
  const sourceRow = (file) => `| Source | [\`${file}\`](${REPO}/blob/${commit}/${encodePath(file)}) at \`${commit}\` |`;
  const out = new Map();
  const rows = [];
  const portsChecked = new Set();

  for (const contract of FLOWCHARTS) {
    const gates = [contract.gate, 'DOTNET'];
    const counts = gates.map((gate) => [gate, result.violations.get(gate)]);
    const failing = counts.filter(([, n]) => n > 0);
    const csharp = result.violations.has('DOTNET');
    const status = failing.length
      ? `Enforced, failing in this run: ${failing.map(([g, n]) => `${g} ${plural(n, 'violation')}`).join(', ')}`
      : `Enforced: ${counts.filter(([, n]) => n !== undefined).map(([g]) => `${g} 0 violations`).join(', ')} in this run${csharp ? '' : '; no C# result in this run'}`;
    const ports = csharp ? 'Node and C#' : 'Node only (no C# result in this run)';
    const after = (name) => (contract.names.includes(name) ? `Design vs code in this run: ${edgeLine(result, name).replace(/^[^:]+: /, '')}.` : null);
    const facts = [
      '| Fact | Value |', '|---|---|',
      sourceRow(contract.file),
      `| Gates | ${gates.map((g) => gateLink(g, commit)).join(' · ')} |`,
      `| Ports checked | ${ports} |`,
      `| Status | ${cell(status)} |`,
      `| Design vs code | ${cell(contract.names.map((n) => edgeLine(result, n)).join(' · '))} |`,
      `| CI run | ${run} |`,
      `| Cited by | ${citedBy(contract.file, citations, contract.page)} |`,
    ];
    const { body, names, skipped } = contractBody(contract.file, read(contract.file), contract.page, facts, { commit, pageOf, after });
    for (const name of names) {
      if (!contract.names.includes(name)) throw new Error(`${contract.file}: a diagram names contract "${name}", which ${contract.gate} does not check`);
    }
    out.set(contract.page, body);
    const title = /^# (.+)$/m.exec(body)[1];
    const short = (name, port) => {
      const e = result.edges.get(`${port}:${name}`);
      return e ? `${e.built}/${e.designed}` : '—';
    };
    const edges = contract.names.map((n) => `${n} ${short(n, 'Node')} · ${short(n, 'C#')}`).join('; ');
    rows.push(`| [${label(title)}](${relativeLink(CONTRACTS_INDEX, contract.page)})${failing.length ? " (failing)" : ""} | ${gates.join(', ')} | ${cell(edges)}${skipped.length ? ` (lines ${skipped.join(', ')} not drawn)` : ''} |`);
    portsChecked.add(ports);
  }

  const recorded = flows.filter(({ pilot }) => pilot).length;
  const flowRows = [];
  for (const flow of flows) {
    const node = `apps/node/test/flows/${flow.name}.test.ts`;
    const csharp = `apps/dotnet/tests/Library.Tests/Flows/${pascal(flow.name)}Tests.cs`;
    const tests = [['Node', node], ['C#', csharp]].filter(([, path]) => existsSync(join(root, path)));
    const status = flow.pilot
      ? 'Enforced: a pilot flow (`pilot: yes`), so G5 fails a run where an app\'s flow test writes no log for it or a log that differs from the diagram'
      : 'Not yet recorded: `pilot: no`, so G5 counts this flow but no app test records it yet, and nothing fails if the code differs';
    const ports = flow.pilot ? 'Node and C# (G5 compares each app\'s log)' : 'None yet';
    const facts = [
      '| Fact | Value |', '|---|---|',
      sourceRow(flow.file),
      `| Gates | ${gateLink('G5', commit)}${flow.pilot ? ` · ${gateLink('PARITY', commit)}` : ''} |`,
      `| Ports checked | ${ports} |`,
      `| Status | ${cell(status)} |`,
      `| Recorded by | ${tests.map(([port, path]) => `[${port} test](${REPO}/blob/${commit}/${encodePath(path)})`).join(' · ') || 'No flow test yet'} |`,
      `| Design vs code | G5 compares the recorded calls and event deliveries after the app tests in the \`ci\` workflow; ${recorded} of ${flows.length} flows are recorded. This run reports no edge count for sequence diagrams |`,
      `| CI run | ${run} |`,
      `| Cited by | ${citedBy(flow.file, citations, flow.page)} |`,
    ];
    const { body, names } = contractBody(flow.file, read(flow.file), flow.page, facts, { commit, pageOf, after: () => null });
    for (const name of names) if (name !== 'flow') throw new Error(`${flow.file}: a flow diagram must say "%% contract: flow"`);
    out.set(flow.page, body);
    const title = /^# (.+)$/m.exec(body)[1];
    flowRows.push(`| [${label(title)}](${relativeLink(CONTRACTS_INDEX, flow.page)}) | ${flow.pilot ? 'Enforced' : 'Not yet recorded'} | ${tests.map(([port]) => port).join(', ') || '—'} |`);
  }

  const gateRows = Object.entries(GATES).map(([gate, { checker, port }]) => `| ${gate} (${port}) | [\`${checker}\`](${REPO}/blob/${commit}/${checker}) | ${result.violations.has(gate) ? plural(result.violations.get(gate), 'violation') : (gate === 'G5' ? 'runs in the `ci` workflow after the app tests' : 'not in this run')} |`);
  out.set(CONTRACTS_INDEX, [
    '# Contracts', '',
    `The architecture contracts of Diagram Contracts are Mermaid diagrams in [\`${ARCHITECTURE}/\`](${REPO}/blob/${commit}/${ARCHITECTURE}/README.md). CI gates hold the Node and C# apps to them. They are repository files, not brain records: this section is generated from them at commit \`${commit}\`, and the brain map does not list it.`, '',
    `Every fact below is generated. The gates link to their checker at this commit; the edge counts come from \`npm run verify\` in CI run ${run}.`, '',
    '## Flowchart contracts', '',
    `Status: ${rows.some((r) => r.includes('(failing)')) ? 'enforced; a contract marked failing has violations in this run' : 'all four enforced, with no violations in this run'}. Ports checked: ${[...portsChecked].join('; ')}. Edges built of those designed, Node · C#, from the verify report (— where it gives no count).`, '',
    '| Contract | Gates | Edges built |', '|---|---|---|',
    ...rows, '',
    '## Flows', '',
    `G5 records ${recorded} of ${flows.length} flows. A pilot flow is enforced in both apps; the others are drawn and counted, not yet recorded.`, '',
    '| Flow | Status | Flow tests |', '|---|---|---|',
    ...flowRows, '',
    '## Gates', '',
    '| Gate | Checker | This run |', '|---|---|---|',
    ...gateRows, '',
    `## Cited by`, '',
    citedBy(ARCHITECTURE, citations, CONTRACTS_INDEX) === 'No brain record links to this contract yet'
      ? `No brain record links to \`${ARCHITECTURE}/\` as a whole; each contract page lists the records that link to it.`
      : citedBy(ARCHITECTURE, citations, CONTRACTS_INDEX),
  ].join('\n'));
  return out;
}

export function writePages(root, out, commit, options = {}) {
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
  const contracts = options.contracts ? contractPages(root, commit, options.contracts, records) : null;
  const pages = new Map([
    ['MAP.md', homePage(records, commit, rewriteRoot(evidenceSection(readme)), contracts !== null)],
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
  for (const [file, content] of contracts ?? []) pages.set(file, content);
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
      options: {
        out: { type: 'string' }, root: { type: 'string' }, commit: { type: 'string' },
        contracts: { type: 'boolean' }, verify: { type: 'string' }, 'run-url': { type: 'string' },
      },
    });
    if (!values.out) throw new Error('usage: node scripts/brain-site-pages.mjs --out <folder> --commit <sha> [--root <repository>] [--contracts --verify <verify output> --run-url <CI run URL>]');
    if (!values.contracts && (values.verify || values['run-url'])) throw new Error('--verify and --run-url go with --contracts');
    const root = resolve(values.root ?? join(dirname(fileURLToPath(import.meta.url)), '..'));
    const contracts = values.contracts
      ? { verify: values.verify ? readFileSync(values.verify, 'utf8') : undefined, runUrl: values['run-url'] }
      : undefined;
    const pages = writePages(root, resolve(values.out), values.commit, { contracts });
    console.log(`brain-site-pages: ${pages.length} pages written to ${values.out}`);
  } catch (error) {
    console.error(`brain-site-pages: ${error.message}`);
    process.exitCode = 1;
  }
}
