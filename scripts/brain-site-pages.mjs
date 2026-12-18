#!/usr/bin/env node
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, posix, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { diagramProblems } from '../brain-site/lib/diagrams.mjs';
// The verifier's own contract reader: plain TypeScript with no dependencies (node:fs, node:path, checked.ts), which
// Node 24 runs directly, as the site workflow runs tools/verify/all.ts.
import { loadContracts } from '../tools/verify/contracts.ts';
// The Docs Standard's own reader (issue #292): the pages it covers and each page's front matter as all.ts reads it, and
// what CI's Tests step holds each page to. Plain TypeScript that loads no package, like contracts.ts.
import { DOCS_CONFIG, decisionTests, guideSteps, referenceTests, standardPages } from '../tools/verify/docs-standard.ts';
import { DOC_KINDS, DOC_STATUSES, docsInventory } from '../tools/docs-kit/standard.ts';

const REPO_SLUG = 'dashecorp/diagram-contracts';
const REPO = `https://github.com/${REPO_SLUG}`;
const ENGINEERING = 'https://brains.dashecorp.com/engineering/';
const NAV = [
  '[Diagrams as Contract on dashecorp.com](https://www.dashecorp.com/rig/diagrams-as-contract/)',
  `[GitHub repository](${REPO})`,
  `[Shared Engineering Brain](${ENGINEERING})`,
].join(' · ');
const COMMIT = /^[a-f0-9]{40}$/;
const PATH_ID = /^[a-z0-9_-]+(?:\/[a-z0-9_.-]+)*$/;
export const cell = (value) => value.replace(/\s+/g, ' ').replace(/[\\|]/g, '\\$&').trim();
// A link label: Markdown's marks and `|` (labels also go into table cells) are escaped.
const label = (value) => value.replace(/[\\[\]`*_~|]/g, '\\$&');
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

// A fence line: its marker and the rest of the line, or null. CommonMark does not open a backtick fence whose info
// string holds a backtick (the line is prose), but the site kit's content gate (kit 1.4.3) would treat it as a fence
// and leave the HTML after it unescaped. Outside a fence such a line is ambiguous, so the build refuses it (`opening`).
function fenceMarker(line, opening) {
  const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
  if (marker && opening && marker[1][0] === '`' && marker[2].includes('`')) {
    throw new Error(`a backtick fence with a backtick in its info string, which CommonMark reads as prose and the site kit as a fence: ${JSON.stringify(line.slice(0, 60))}`);
  }
  return marker;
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
    const marker = fenceMarker(line, !fence);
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
    const marker = fenceMarker(line, !open);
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

// Mermaid interaction statements, by their command syntax at the start of a statement (a line, or after `;`): a
// flowchart `click <node> …`, and a sequence diagram's actor menus `link`, `links`, `properties` and `details`
// `<actor>: …`. A message such as `Details->>Book: Get title` or `Details ->> Book: …` is not one. The word `click`
// is also refused anywhere outside a `%%` comment line. The site does not try to strip these from a contract diagram;
// it refuses the diagram, so the build fails.
const INTERACTION = /^(?:click\s+[^\s\-=.<>]|(?:links?|properties|details)\s+[^\s\-=.<>:][^:]*:)/i;
export function interactionLines(lines) {
  return lines.flatMap((line, index) => {
    if (/^\s*%%/.test(line)) return [];
    // A quoted label is text, not a statement: `a["Receipt; details follow: paid"]` holds no command.
    const statements = line.replace(/"[^"]*"/g, '""').split(';').map((s) => s.trim());
    return /\bclick\b/i.test(line) || statements.some((s) => INTERACTION.test(s)) ? [index] : [];
  });
}

// The site kit's content gate refuses `click` lines in a diagram. GitHub needs them in brain/README.md (its links
// there), so the site drops those standalone lines; the reader links under the diagram lead to the same places. Any
// other interaction statement left in the diagram fails the build. With `source`, each mermaid fence gets the kit's
// diagram-source marker naming that file and the fence's line in it, so the page's caption and the drawn picture name
// the real source, not the generated page. Lines from..to of the text are kept.
function siteLines(lines, source, from = 0, to = lines.length) {
  const drop = new Set();
  const marks = new Map();
  for (const { start, end, mermaid } of fences(lines)) {
    if (!mermaid) continue;
    if (source) marks.set(start, `<!-- diagram-source: ${source}#L${start + 1} -->`);
    // A standalone click line, with or without a terminating `;`; a `;` with another statement after it is not dropped.
    for (let index = start + 1; index < end; index++) if (/^\s*click\s[^;]*;?\s*$/i.test(lines[index])) drop.add(index);
    const kept = [];
    for (let index = start + 1; index < end; index++) if (!drop.has(index)) kept.push(index);
    const left = interactionLines(kept.map((index) => lines[index]));
    if (left.length) {
      throw new Error(`${source ?? 'a diagram'}: line ${kept[left[0]] + 1}: an interaction statement (click, link, callback or href) the site cannot drop`);
    }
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
    ...(contracts ? [CONTRACTS_HOME_LINE, '', DOCS_HOME_LINE, ''] : []),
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
  'G1-container': { name: 'G1 container check', checker: 'tools/verify/engine/containers.ts', port: 'Node and C#' },
  G2: { name: 'G2 layers', checker: 'tools/verify/g2-layers.ts', port: 'Node' },
  G3: { name: 'G3 events', checker: 'tools/verify/g3-events.ts', port: 'Node' },
  G4: { name: 'G4 data', checker: 'tools/verify/g4-data.ts', port: 'Node' },
  G6: { name: 'G6 clones', checker: 'tools/verify/g6-clones.ts', port: 'Node' },
  G8: { name: 'G8 standards', checker: 'tools/verify/g8-standards.ts', port: 'Node' },
  G5: { name: 'G5 flows', checker: 'tools/verify/flows.ts', port: 'Node and C#' },
  DOTNET: { name: 'DOTNET', checker: 'tools/verify/dotnet-extract.ts', port: 'C#' },
  PARITY: { name: 'PARITY', checker: 'tools/verify/test-parity.ts', port: 'Node and C#' },
  JAVA: { name: 'JAVA', checker: 'tools/verify/engine/java-build.ts', port: 'Java' },
};

// The four flowchart contracts, in reading order, and the gate each `%% contract: <name>` diagram belongs to.
const FLOWCHARTS = [
  { file: `${ARCHITECTURE}/modules.md`, page: `${CONTRACTS_DIR}/modules.md`, gate: 'G1', names: ['modules', 'lending-components'] },
  { file: `${ARCHITECTURE}/layers.md`, page: `${CONTRACTS_DIR}/layers.md`, gate: 'G2', names: ['layers'] },
  { file: `${ARCHITECTURE}/events.md`, page: `${CONTRACTS_DIR}/events.md`, gate: 'G3', names: ['events'] },
  { file: `${ARCHITECTURE}/data.md`, page: `${CONTRACTS_DIR}/data.md`, gate: 'G4', names: ['data'] },
];

// The diagrams each port of the verifier reports edges for (tools/verify/engine/node-model.ts: the module chart, each
// component chart, the event chart; engine/dotnet-extraction.ts: the same and the data chart). Other combinations,
// such as Node data or either port's layers, are left out on purpose and show "not reported".
export const REPORTED_EDGES = { Node: ['modules', 'lending-components', 'events'], 'C#': ['modules', 'lending-components', 'events', 'data'] };
// The Node gate whose count must include an edge the code has and the diagram does not ("N not designed": the
// verifier's own rendering says "the gates fail on these", tools/verify/engine/model-format.ts).
const NODE_EDGE_GATE = { modules: 'G1', 'lending-components': 'G1', events: 'G3' };
// The summaries of the repository run (`npm run verify`: the Node gates with G6 and G8, then the C# app).
const NODE_SUMMARY = /^G1: ([0-9]+) violation\(s\); G2: ([0-9]+) violation\(s\); G3: ([0-9]+) violation\(s\); G4: ([0-9]+) violation\(s\); G6: ([0-9]+) violation\(s\); G8: ([0-9]+) violation\(s\)$/;
const DOTNET_SUMMARY = /^DOTNET: ([0-9]+) violation\(s\); PARITY: ([0-9]+) violation\(s\)$/;
// The Java gates that run before any JDK command (tools/verify/engine/java-build.ts, ADR 0009): at most one count, with
// as many `JAVA <file>:<line>: <message>` lines.
const JAVA_SUMMARY = /^JAVA: ([0-9]+) violation\(s\)$/;
// A line that starts with a gate's name and a colon is a summary line and must have the exact form above.
const SUMMARY_PREFIX = /^(?:G[0-9]+|DOTNET|PARITY|JAVA)\s*:/;
const EDGE_ROW = /^design vs code: (?:(dotnet) )?([a-z0-9-]+) ([0-9]+)\/([0-9]+) edges built(?: \(([1-9][0-9]*) not designed\))?$/;
// tools/verify/not-built.ts, appended to the report by the site workflow: one line per designed edge the code does not
// have yet, named as the diagram writes it, then one count. Each edge row's designed minus built must equal the edges
// named for it, and the count the lines, so a report without this part, or with part of it, is refused.
const NOT_BUILT = /^design vs code: (?:(dotnet) )?([a-z0-9-]+) not built: ([A-Za-z0-9_.-]+ --> [A-Za-z0-9_.-]+)$/;
const NOT_BUILT_COUNT = /^design vs code: ([0-9]+) designed edge\(s\) not built$/;
// A violation line of a gate: `<gate> <file>:<line>: <message>` (tools/verify/engine/report.ts).
// A file name may hold spaces. Any line that starts with a gate name and a space is a violation line and must have
// this form, so a line of another gate (G5, G7) or of another shape is refused rather than ignored.
const DETAIL = /^(G1|G2|G3|G4|G6|G8|DOTNET|JAVA) (.+?):([0-9]+): (.*)$/;
const DETAIL_PREFIX = /^(?:G[0-9]+|DOTNET|JAVA) /;
// PARITY's one informational line; every other `PARITY ` line is one discrepancy record (engine/report.ts).
const PARITY_SKIPPED = /^PARITY skipped [0-9]+ Node tests with computed names$/;
// A C# violation that names its diagram (engine/dotnet-extraction.ts `judge`): "<kind> edge not in <diagram>: <edge>"
// or "table not in <diagram>: <edge>", one for each edge the code has and the diagram does not. Any other C#
// violation names no contract.
const DOTNET_EDGE = /^(?:(?:module|component|event) edge|table) not in ([a-z0-9-]+): /;
// Other C# violations that name a diagram, and so count against its contract, but are not an edge row's
// "not designed" edge: a layer reference (engine/dotnet-extraction.ts, CS-layer-edge) and a table list entry
// (CS-table-list).
const DOTNET_NAMED = [DOTNET_EDGE, /^layer reference not in ([a-z0-9-]+): /, / lists a table not in ([a-z0-9-]+): /];
// G1's container check (tools/verify/engine/containers.ts, printed by tools/verify/configured-verification.ts after
// the Node and C# lines): one `G1-container <file>:<line>: <message>` line per finding, always in the README that
// holds the containers diagram. It prints no summary and no count, and nothing when it finds nothing. Any line that
// starts like a rule ID (`G1-…`) must be one such finding, so a finding is counted against the containers contract,
// never ignored, and a line of another shape or another file refuses the report.
const CONTAINERS_FILE = `${ARCHITECTURE}/README.md`;
const CONTAINER_FINDING = /^G1-container (.+?):([1-9][0-9]*): (\S.*)$/;
const RULE_PREFIX = /^G[0-9]+-/;
// The Docs Standard's lines (tools/verify/docs-standard.ts, issue #239), printed after the container findings: one
// `DOCS <file>:<line>: <message>` line per finding and one count, `DOCS: N violation(s) in P page(s)`. A run without
// the count did not check the docs, so the report is refused; the count must match the lines.
const DOCS_SUMMARY = /^DOCS: ([0-9]+) violation\(s\) in ([1-9][0-9]*) page\(s\)$/;
const DOCS_DETAIL = /^DOCS (.+?):([1-9][0-9]*): (\S.*)$/;

// The verifier's report (`npm run verify`, tools/verify/all.ts), read strictly. It must have: one inventory line first
// (with `contracts`, the number of contract diagrams in docs/architecture/); one Node summary with G1-G4, G6 and G8;
// at most one C# summary (DOTNET and PARITY), with exactly one PARITY "skipped" line; at most one JAVA count; as many violation lines per gate
// as its count (PARITY: discrepancy records); any number of well-formed G1-container findings in
// docs/architecture/README.md, each counted against the containers contract; one Docs Standard count with as many
// DOCS lines; exactly one edge row for each diagram and port in REPORTED_EDGES (C#
// only with the C# summary). The rows must agree with each other and with the counts: both ports give a shared
// diagram the same number of designed edges, and every "not designed" edge is a violation of the diagram's gate (Node:
// at least that many in G1 or G3; C#: exactly that many DOTNET lines naming the diagram). Fewer edges built than
// designed is not a violation: the gates allow a designed edge the code does not have yet, and tools/verify/not-built.ts
// (appended by the site workflow) must name each such edge, with its count. Anything else refuses the whole report, so a
// truncated, mixed or contradictory report cannot look clean.
export function parseVerify(text, { contracts } = {}) {
  const fail = (why) => { throw new Error(`the verify result is not a complete run: ${why}`); };
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const inventory = lines.filter((line) => line.startsWith('contracts:'));
  if (!inventory.length) fail('no "contracts: N parsed" line');
  if (inventory.length > 1) fail(`${inventory.length} "contracts:" lines`);
  const parsed = /^contracts: ([1-9][0-9]*) parsed$/.exec(inventory[0]);
  if (!parsed) fail('the "contracts:" line does not say "contracts: N parsed" with N above zero');
  if (lines.find((line) => line.trim()) !== inventory[0]) fail('the "contracts: N parsed" line is not first');
  const count = Number(parsed[1]);
  if (contracts !== undefined && count !== contracts) fail(`it parsed ${count} contracts; docs/architecture/ has ${contracts}`);

  const violations = new Map();
  const set = (gate, n) => {
    if (violations.has(gate)) fail(`two ${gate} counts`);
    violations.set(gate, Number(n));
  };
  const details = new Map();
  const add = (gate) => details.set(gate, (details.get(gate) ?? 0) + 1);
  const dotnetNamed = new Map();
  const dotnetEdges = new Map();
  const bump = (map, key) => map.set(key, (map.get(key) ?? 0) + 1);
  const edges = new Map();
  let skippedLines = 0;
  const containers = [];
  let docs;
  let docsLines = 0;
  const notBuilt = new Map();
  let notBuiltCount;
  // Every line must be one of the report's forms: blank, the inventory, a summary, a violation line, a container
  // finding, a PARITY line, a DOCS line or an edge row. Anything else (a `--without …` note, an error) refuses the report.
  for (const line of lines) {
    if (line === '' || line === inventory[0]) continue;
    if (/^G1, G2, G3, G4:/.test(line)) fail('the Node gates did not run (no source)');
    if (RULE_PREFIX.test(line)) {
      const finding = CONTAINER_FINDING.exec(line);
      if (!finding) fail(`a malformed container finding: ${JSON.stringify(line.slice(0, 80))}`);
      if (finding[1] !== CONTAINERS_FILE) fail(`a container finding in ${finding[1]}, not ${CONTAINERS_FILE}: ${JSON.stringify(line.slice(0, 80))}`);
      containers.push({ line: Number(finding[2]), message: finding[3] });
      continue;
    }
    if (SUMMARY_PREFIX.test(line)) {
      const node = NODE_SUMMARY.exec(line);
      const dotnet = DOTNET_SUMMARY.exec(line);
      const java = JAVA_SUMMARY.exec(line);
      if (node) {
        ['G1', 'G2', 'G3', 'G4', 'G6', 'G8'].forEach((gate, i) => set(gate, node[i + 1]));
      } else if (dotnet) {
        set('DOTNET', dotnet[1]);
        set('PARITY', dotnet[2]);
      } else if (java) {
        set('JAVA', java[1]);
      } else {
        fail(`a malformed summary line: ${JSON.stringify(line.slice(0, 80))}`);
      }
      continue;
    }
    const detail = DETAIL.exec(line);
    if (!detail && DETAIL_PREFIX.test(line)) fail(`a malformed violation line: ${JSON.stringify(line.slice(0, 80))}`);
    if (detail) {
      add(detail[1]);
      if (detail[1] === 'DOTNET') {
        const named = DOTNET_NAMED.map((re) => re.exec(detail[4])?.[1]).find(Boolean);
        if (named) bump(dotnetNamed, named);
        const edge = DOTNET_EDGE.exec(detail[4])?.[1];
        if (edge) bump(dotnetEdges, edge);
      }
      continue;
    }
    if (line.startsWith('DOCS:')) {
      const summary = DOCS_SUMMARY.exec(line);
      if (!summary) fail(`a malformed summary line: ${JSON.stringify(line.slice(0, 80))}`);
      if (docs) fail('two DOCS counts');
      docs = { violations: Number(summary[1]), pages: Number(summary[2]) };
      continue;
    }
    if (line.startsWith('DOCS ')) {
      if (!DOCS_DETAIL.test(line)) fail(`a malformed violation line: ${JSON.stringify(line.slice(0, 80))}`);
      docsLines++;
      continue;
    }
    if (line.startsWith('PARITY ')) {
      if (PARITY_SKIPPED.test(line)) skippedLines++;
      else add('PARITY');
      continue;
    }
    if (!line.startsWith('design vs code:')) fail(`a line the report does not have: ${JSON.stringify(line.slice(0, 80))}`);
    const unbuilt = NOT_BUILT.exec(line);
    if (unbuilt) {
      const key = `${unbuilt[1] ? 'C#' : 'Node'}:${unbuilt[2]}`;
      const names = notBuilt.get(key) ?? [];
      if (names.includes(unbuilt[3])) fail(`${key}: the edge ${unbuilt[3]} is named twice as not built`);
      notBuilt.set(key, [...names, unbuilt[3]]);
      continue;
    }
    const unbuiltCount = NOT_BUILT_COUNT.exec(line);
    if (unbuiltCount) {
      if (notBuiltCount !== undefined) fail('two counts of designed edges not built');
      notBuiltCount = Number(unbuiltCount[1]);
      continue;
    }
    const m = EDGE_ROW.exec(line);
    if (!m) fail(`a malformed edge row: ${JSON.stringify(line.slice(0, 80))}`);
    const port = m[1] ? 'C#' : 'Node';
    const key = `${port}:${m[2]}`;
    const [built, designed] = [Number(m[3]), Number(m[4])];
    if (!REPORTED_EDGES[port].includes(m[2])) fail(`an edge row for ${key}, which the verifier does not report`);
    if (edges.has(key)) fail(`two edge rows for ${key}`);
    if (built > designed) fail(`${key}: ${built} built of ${designed} designed`);
    edges.set(key, { built, designed, notDesigned: Number(m[5] ?? 0), notBuilt: [] });
  }
  if (!violations.has('G1')) fail('no G1 count (no Node summary with G1-G4, G6 and G8)');
  const csharp = violations.has('DOTNET');
  const csharpRows = skippedLines > 0 || details.has('DOTNET') || details.has('PARITY') || [...edges.keys(), ...notBuilt.keys()].some((k) => k.startsWith('C#:'));
  if (!csharp && csharpRows) fail('C# rows without the C# summary');
  if (csharp && skippedLines !== 1) fail(`${skippedLines} PARITY "skipped" lines`);
  for (const [gate, n] of details) {
    if (violations.get(gate) !== n) fail(`${n} ${gate} violation line(s), but the summary counts ${violations.get(gate) ?? 'none'}`);
  }
  for (const [gate, n] of violations) {
    if (n !== (details.get(gate) ?? 0)) fail(`the summary counts ${n} ${gate} violation(s), but the report lists ${details.get(gate) ?? 0}`);
  }
  for (const port of csharp ? ['Node', 'C#'] : ['Node']) {
    for (const name of REPORTED_EDGES[port]) if (!edges.has(`${port}:${name}`)) fail(`no edge row for ${port}:${name}`);
  }
  for (const name of REPORTED_EDGES.Node) {
    const [node, cs] = [edges.get(`Node:${name}`), edges.get(`C#:${name}`)];
    if (cs && node.designed !== cs.designed) fail(`${name}: Node counts ${node.designed} designed edges, C# ${cs.designed}`);
    const gate = NODE_EDGE_GATE[name];
    if (node.notDesigned > violations.get(gate)) fail(`Node:${name}: ${node.notDesigned} not designed, but ${gate} counts ${violations.get(gate)} violation(s)`);
  }
  for (const name of csharp ? REPORTED_EDGES['C#'] : []) {
    const { notDesigned } = edges.get(`C#:${name}`);
    const named = dotnetEdges.get(name) ?? 0;
    if (notDesigned !== named) fail(`C#:${name}: ${notDesigned} not designed, but ${named} DOTNET edge violation(s) name it`);
  }
  if (notBuiltCount === undefined) fail('no count of designed edges not built (tools/verify/not-built.ts did not run)');
  const named = [...notBuilt.values()].reduce((n, names) => n + names.length, 0);
  if (named !== notBuiltCount) fail(`the not-built count is ${notBuiltCount}, but the report names ${named} edge(s)`);
  for (const key of notBuilt.keys()) if (!edges.has(key)) fail(`edges named as not built for ${key}, which has no edge row`);
  for (const [key, e] of edges) {
    const names = notBuilt.get(key) ?? [];
    if (names.length !== e.designed - e.built) fail(`${key}: ${e.built} of ${e.designed} edges built, but the report names ${names.length} designed edge(s) not built`);
    e.notBuilt = names;
  }
  if (!docs) fail('no DOCS count (the Docs Standard did not run)');
  if (docs.violations !== docsLines) fail(`the DOCS count is ${docs.violations}, but the report lists ${docsLines} DOCS line(s)`);
  return { contracts: count, violations, edges, dotnetNamed, containers, docs };
}

// The G5 output of this run (tools/verify/flows.ts --report): for each app, its usual lines (any `FLOWS <app> …`
// finding, whose text never reaches a page, then `design vs tests: <app> flows N/M`), and after them one
// `G5 <app> <flow>: <outcome>` line per designed flow and one `G5 <app> (full): passed|failed` verdict. The verdict must
// name the mode `full` (the whole flow from the HTTP request on, as ci.yml compares both apps). Read strictly against
// the flow files: every app with a verdict has exactly one line for each flow and none for any other, and one count
// line whose M is the number of flows and N the flows with a log; a verdict of passed needs no finding, every pilot
// flow to match and no flow to differ, and a verdict of failed needs a finding. Blank lines aside, any other line
// refuses the report.
const G5_APPS = { node: 'Node', dotnet: 'C#' };
const G5_RESULT = /^G5 (node|dotnet) ([a-z][a-z0-9-]*): (matches the diagram|does not match the diagram|no log)$/;
// Any mode, or none, is matched here, so a verdict in another mode is refused by name rather than as an unknown line.
const G5_VERDICT = /^G5 (node|dotnet)(?: \(([^()]*)\))?: (passed|failed)$/;
const G5_TESTED = /^design vs tests: (node|dotnet) flows ([0-9]+)\/([0-9]+)$/;
const G5_FINDING = /^FLOWS (node|dotnet)[ :]/;
export function parseFlows(text, flows) {
  const fail = (why) => { throw new Error(`the G5 report is not a complete run: ${why}`); };
  const results = new Map();
  const verdicts = new Map();
  const tested = new Map();
  const findings = new Map();
  for (const line of text.replace(/\r\n/g, '\n').split('\n')) {
    if (line === '') continue;
    const result = G5_RESULT.exec(line);
    const verdict = G5_VERDICT.exec(line);
    const count = G5_TESTED.exec(line);
    const finding = G5_FINDING.exec(line);
    if (count) {
      if (tested.has(count[1])) fail(`two ${count[1]} "design vs tests" lines`);
      tested.set(count[1], { tested: Number(count[2]), designed: Number(count[3]) });
    } else if (finding) {
      findings.set(finding[1], (findings.get(finding[1]) ?? 0) + 1);
    } else if (result) {
      const [, app, flow, outcome] = result;
      if (!flows.some(({ name }) => name === flow)) fail(`a result for ${flow}, which no flow file names`);
      const own = results.get(app) ?? new Map();
      if (own.has(flow)) fail(`two ${app} results for ${flow}`);
      results.set(app, own.set(flow, outcome));
    } else if (verdict) {
      if (verdicts.has(verdict[1])) fail(`two ${verdict[1]} verdicts`);
      if (verdict[2] !== 'full') fail(`the ${verdict[1]} verdict ${verdict[2] === undefined ? 'names no comparison mode' : `is in mode ${verdict[2]}`}, not full`);
      verdicts.set(verdict[1], verdict[3] === 'passed');
    } else {
      fail(`a line the report does not have: ${JSON.stringify(line.slice(0, 80))}`);
    }
  }
  if (!verdicts.has('node')) fail('no node verdict (the Node flow tests and G5 did not run)');
  for (const app of new Set([...results.keys(), ...tested.keys(), ...findings.keys()])) {
    if (!verdicts.has(app)) fail(`${app} results without a ${app} verdict`);
  }
  for (const [app, passed] of verdicts) {
    const own = results.get(app) ?? new Map();
    const missing = flows.filter(({ name }) => !own.has(name));
    if (missing.length) fail(`no ${app} result for ${missing.map(({ name }) => name).join(', ')}`);
    const wrong = flows.filter(({ name, pilot }) => own.get(name) === 'does not match the diagram' || (pilot && own.get(name) === 'no log'));
    if (passed && wrong.length) fail(`${app} passed, but ${wrong.map(({ name }) => name).join(', ')} failed`);
    const count = tested.get(app);
    if (!count) fail(`no "design vs tests: ${app} flows" line`);
    const logged = flows.filter(({ name }) => own.get(name) !== 'no log').length;
    if (count.designed !== flows.length || count.tested !== logged) {
      fail(`"design vs tests: ${app} flows ${count.tested}/${count.designed}", but ${logged} of ${flows.length} flows have a log`);
    }
    const found = findings.get(app) ?? 0;
    if (passed && found) fail(`${app} passed, but the report has ${found} FLOWS finding(s)`);
    if (!passed && !found) fail(`${app} failed, but the report has no FLOWS finding`);
  }
  return { results, verdicts };
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const edgeNames = (names) => names.map((name) => `\`${name}\``).join(', ');
const edgeText = (e) => `${e.built} of ${e.designed} edges built${e.notBuilt.length ? ` (not built yet: ${edgeNames(e.notBuilt)})` : ''}${e.notDesigned ? ` (${e.notDesigned} not designed)` : ''}`;
function edgeLine(verify, name) {
  const parts = ['Node', 'C#'].map((port) => {
    const e = verify.edges.get(`${port}:${name}`);
    return `${port} ${e ? edgeText(e) : 'not reported'}`;
  });
  return `${name}: ${parts.join(', ')}`;
}
// What "N of M edges built" means, under every edge count.
const EDGES_NOTE = 'Edges built counts the designed edges the code already has: the gates allow a designed edge before its code exists, but fail on a built edge that the diagram does not have.';
// The designed edges this run's report names as not built, diagram by diagram, with the ports that lack each.
function notBuiltSummary(verify, names) {
  const parts = names.flatMap((name) => {
    const byEdge = new Map();
    for (const port of ['Node', 'C#']) {
      for (const edge of verify.edges.get(`${port}:${name}`)?.notBuilt ?? []) byEdge.set(edge, [...(byEdge.get(edge) ?? []), port]);
    }
    return [...byEdge].map(([edge, ports]) => `${name} \`${edge}\` (${ports.join(' and ')})`);
  });
  return parts.length ? `Designed edges not built yet in this run: ${parts.join('; ')}.` : 'Every designed edge the report counts is built in this run.';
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

// A mermaid block's contract name, as the verifier reads it (tools/verify/contracts.ts): the block's second line is
// `%% contract: <name>`. No marker (or `%% example`) makes the block an illustration. A marker anywhere else in the
// block, or a malformed one, is refused, so a page cannot attribute checks to the wrong diagram.
function contractName(inner, file, at) {
  const second = inner[1]?.trim() ?? '';
  const marker = /^%% contract: ([a-z0-9-]+)$/.exec(second);
  if (!marker && second.startsWith('%%') && /contract/i.test(second)) throw new Error(`${file}:${at + 2}: a malformed contract marker`);
  if (inner.some((line, i) => i !== 1 && /%%.*contract:/i.test(line))) throw new Error(`${file}: the diagram at line ${at} has a contract marker that is not its second line`);
  return marker?.[1] ?? null;
}

// Every mermaid block of a contract file with its contract name and its `%% test:` name (third line, flows), read
// with the one fence grammar the pages use (CommonMark: up to three spaces in, ``` or ~~~ of three or more, closed by
// the same character at least as long). The inventory count and the pages both come from this list, so a diagram the
// site shows as a contract is always one the generator counted; a fence the verifier does not read (it takes only an
// unindented "```mermaid") then makes the count differ from the verifier's, and the report is refused.
function contractBlocks(lines, file) {
  return fences(lines).filter(({ mermaid }) => mermaid).map((block) => {
    const inner = lines.slice(block.start + 1, block.end);
    // The verifier closes a fence on any line that is a fence marker after trimming, at any indent; CommonMark only
    // at up to three spaces. Such a line inside a block would let the page show lines the verifier never read.
    const inside = inner.findIndex((line) => /^\s*(`{3,}|~{3,})\s*$/.test(line));
    if (inside >= 0) throw new Error(`${file}:${block.start + 2 + inside}: a fence marker inside the diagram that opens at line ${block.start + 1}; the verifier and the site would end the diagram at different lines`);
    const test = /^%% test: ([a-z][a-z0-9-]*)$/.exec(inner[2]?.trim() ?? '')?.[1] ?? null;
    return { ...block, inner, name: contractName(inner, file, block.start + 1), test };
  });
}

// A contract file as a site page body: its own H1 first (under the same link policy as the rest), then the given
// facts, then the rest of the file. Each mermaid fence gets a diagram-source marker with its line in the file. A
// diagram with an interaction statement fails the build; a diagram the site kit would still refuse (another type, say)
// is not drawn, and a fixed line links to it on GitHub instead. `after(name)` gives the line to put under a drawn
// diagram whose contract name is `name`; an illustration gets a line that no gate checks it. `marked` lists every
// contract diagram, drawn or not, for the caller to compare with the expected ones.
// The lines a contract page shows: a whole contract file from its H1 (no diagram may be above it), or, with `section`,
// only the section of the file that holds the contract diagram of that name: from the `## ` heading above it (which
// becomes the page's H1) to the next `# ` or `## ` heading outside a fence. No other contract diagram may be in that
// section, so the page's facts cannot be read as covering a diagram they do not describe.
function pageRange(file, lines, fmEnd, all, section) {
  const fenced = new Set(fences(lines).flatMap(({ start, end }) => Array.from({ length: end - start + 1 }, (_, i) => start + i)));
  const heading = (pattern) => (line, index) => index > fmEnd && !fenced.has(index) && pattern.test(line);
  if (!section) {
    const h1 = lines.findIndex(heading(/^# /));
    if (h1 < 0) throw new Error(`${file}: no "# " heading`);
    // The page starts at the H1, so a diagram above it would be counted but not shown.
    const above = all.find(({ start }) => start < h1);
    if (above) throw new Error(`${file}: the diagram at line ${above.start + 1} is above the page heading, so the page would not show it`);
    return { head: lines[h1], from: h1 + 1, to: lines.length };
  }
  const own = all.filter(({ name }) => name === section);
  if (own.length !== 1) throw new Error(`${file}: expected one ${section} contract diagram, found ${own.length}`);
  const [block] = own;
  const start = lines.slice(0, block.start).findLastIndex(heading(/^## /));
  if (start < 0) throw new Error(`${file}: the ${section} diagram at line ${block.start + 1} has no "## " heading above it`);
  const next = lines.findIndex((line, index) => index > block.end && heading(/^##? /)(line, index));
  const to = next < 0 ? lines.length : next;
  const other = all.find((b) => b !== block && b.start > start && b.start < to);
  if (other) throw new Error(`${file}: the ${section} section also holds the diagram at line ${other.start + 1}`);
  return { head: `# ${lines[start].slice(3)}`, from: start + 1, to };
}

function contractBody(file, text, page, facts, { commit, pageOf, after, section }) {
  const lines = text.split('\n');
  const { end: fmEnd } = frontmatterOf(text, file);
  const all = contractBlocks(lines, file);
  const { head, from, to } = pageRange(file, lines, fmEnd, all, section);
  const blocks = new Map(all.map((block) => [block.start, block]));
  const out = [''];
  const marked = all.flatMap(({ name }) => (name ? [name] : []));
  const skipped = [];
  for (let index = from; index < to; index++) {
    const block = blocks.get(index);
    if (!block) { out.push(lines[index]); continue; }
    const { inner, name } = block;
    const clicks = interactionLines(inner);
    if (clicks.length) {
      throw new Error(`${file}:${block.start + 2 + clicks[0]}: an interaction statement (click, link, callback or href) in a diagram; the site refuses the diagram`);
    }
    const atGitHub = `${REPO}/blob/${commit}/${encodePath(file)}#L${block.start + 1}`;
    if (diagramProblems(inner.join('\n')).length) {
      skipped.push(block.start + 1);
      out.push(`*This diagram is not drawn on this site, because the site kit refuses it. [Shown on GitHub](${atGitHub}).*`);
    } else {
      out.push(`<!-- diagram-source: ${file}#L${block.start + 1} -->`, ...lines.slice(block.start, block.end + 1));
      const line = name ? after(name) : '*An illustration, not a contract: no gate checks this diagram.*';
      if (line) out.push('', line);
    }
    index = block.end;
  }
  const rewrite = (target) => repositoryTarget(target, file, page, pageOf, commit);
  const rest = rewriteLinks(out.join('\n'), rewrite);
  const heading = rewriteLinks(head, rewrite);
  const body = [heading, '', ...facts, rest].join('\n');
  return { body, marked, skipped, title: heading.slice(2).replace(/!?\[((?:\\.|[^\]\\])*)\]\([^)]*\)/g, '$1').trim() };
}

// The contract diagrams of a file must be exactly the expected ones: each once, none missing, none extra.
function expectMarked(file, marked, expected) {
  const found = [...marked].sort();
  const want = [...expected].sort();
  if (found.join(',') !== want.join(',')) {
    throw new Error(`${file}: expected the contract diagrams ${want.join(', ') || 'none'}, found ${found.join(', ') || 'none'}`);
  }
}

// The contract diagrams of docs/architecture/, checked by identity: the blocks the pages show as contracts
// (contractBlocks, the CommonMark fence grammar) must be exactly the ones the verifier's own reader
// (tools/verify/contracts.ts loadContracts) parses, as (file, fence line, name). A fence one grammar sees and the
// other does not cannot then put a diagram the gates never read on a page as enforced, even if the counts match.
// Returns their number, which the verify report's "contracts: N parsed" must equal.
function countContracts(root) {
  const key = (file, line, name) => `${file}#L${line} ${name}`;
  const shown = markdownFiles(root, ARCHITECTURE).flatMap((file) => contractBlocks(readPage(root, file).split('\n'), file)
    .filter(({ name }) => name).map(({ start, name }) => key(file, start + 1, name)));
  let parsed;
  try {
    parsed = loadContracts(join(root, ARCHITECTURE));
  } catch (error) {
    throw new Error(`the verifier's contract reader refuses docs/architecture/: ${error.message}`, { cause: error });
  }
  const read = parsed.map(({ file, line, name }) => key(relative(root, file).split(sep).join('/'), line, name));
  const missing = read.filter((k) => !shown.includes(k));
  const extra = shown.filter((k) => !read.includes(k));
  if (missing.length || extra.length || shown.length !== read.length) {
    throw new Error(`the site's contract diagrams differ from the verifier's: ${[...extra.map((k) => `only the site: ${k}`), ...missing.map((k) => `only the verifier: ${k}`)].join('; ') || 'a repeated diagram'}`);
  }
  return shown.length;
}

// The records that cite a contract, as links, or null when none does (the page then has no Cited by row).
function citedBy(contractFile, citations, pageFile) {
  const records = citations.get(contractFile) ?? [];
  if (!records.length) return null;
  return records.map(({ title, file }) => `[${label(title)}](${relativeLink(pageFile, file)})`).join(' · ');
}
const citedRow = (cited) => (cited ? [`| Cited by | ${cited} |`] : []);
// Every contract page has the same fact rows; a row that does not apply says why in one phrase.
const NOT_A_FLOW = 'None: not a flow contract, so no test recording is compared with it';

const gateLink = (gate, commit) => `[${GATES[gate].name}](${REPO}/blob/${commit}/${GATES[gate].checker})`;
// The container contract: the C4 level 2 diagram in docs/architecture/README.md (`%% contract: containers`), checked
// by G1's container check against the apps committed under apps/ and their configured entry files.
const CONTAINERS = { file: CONTAINERS_FILE, page: `${CONTRACTS_DIR}/containers.md`, name: 'containers', gate: 'G1-container' };
const CONFIG = 'tools/verify/config/library.json';
const findingsText = (findings) => `${plural(findings.length, 'G1-container finding')} (${CONTAINERS_FILE} line${findings.length === 1 ? '' : 's'} ${findings.map(({ line }) => line).join(', ')})`;
// The check prints findings only (no count, no line when it passes), so a run without findings shows only their
// absence; the status says that, not "Enforced". In CI any finding makes the verifier exit 1, and the site
// workflow's verify step then fails before any page is written.
function containerStatus(findings) {
  return findings.length
    ? `Failing in this run: ${findingsText(findings)}`
    : 'Checked by G1 (container check); this run\'s report has no G1-container line. The check prints findings only, with no count and no line when it passes, so this is the absence of findings, not a recorded pass. In CI a finding fails the verify step and stops this build';
}
const pascal = (name) => name.split('-').map((part) => part[0].toUpperCase() + part.slice(1)).join('');

// `summary` (optional) receives, per contract file, its page and its Status row, for the Docs section's pages.
export function contractPages(root, commit, { verify, flows: flowReport, runUrl, repository = REPO_SLUG }, records, summary = new Map()) {
  if (typeof verify !== 'string') throw new Error('the Contracts section needs the verify result of this run (--verify)');
  if (typeof flowReport !== 'string') throw new Error('the Contracts section needs the G5 report of this run (--flows)');
  if (!RUN_URL.test(runUrl ?? '')) throw new Error('the Contracts section needs this run\'s URL (--run-url https://github.com/<owner>/<repo>/actions/runs/<id>)');
  // The pages link this repository's files and commit, so the run must be this repository's too.
  if (repository !== REPO_SLUG) throw new Error(`the Contracts section is built for ${REPO_SLUG}, not ${repository}`);
  if (!runUrl.startsWith(`https://github.com/${REPO_SLUG}/actions/runs/`)) throw new Error(`the run URL is not a run of ${REPO_SLUG}: ${runUrl}`);
  // The report is read first; its inventory is checked against the contract diagrams after the pages are built (in
  // memory: nothing is written before this function returns), so the page checks give their own, plainer errors.
  const result = parseVerify(verify);
  const read = (file) => readPage(root, file);
  for (const gate of Object.values(GATES)) {
    if (!existsSync(join(root, gate.checker))) throw new Error(`the checker ${gate.checker} is missing`);
  }
  const flowFiles = markdownFiles(root, FLOWS);
  const flowNames = new Map();
  const flows = flowFiles.map((file) => {
    const name = posix.basename(file, '.md');
    if (flowNames.has(name.toLowerCase())) throw new Error(`two flows share the page name ${name}: ${flowNames.get(name.toLowerCase())} and ${file}`);
    flowNames.set(name.toLowerCase(), file);
    const text = read(file);
    const pilot = frontmatterOf(text, file).fields.get('pilot');
    if (pilot !== 'yes' && pilot !== 'no') throw new Error(`${file}: the front matter must say "pilot: yes" or "pilot: no"`);
    // The flow test files come from the diagram's `%% test:` marker, which names the recorded test; the verifier
    // requires it to be the file's name, and so does the site.
    const marked = contractBlocks(text.split('\n'), file).filter(({ name: n }) => n);
    expectMarked(file, marked.map(({ name: n }) => n), ['flow']);
    const { test } = marked[0];
    if (test !== name) throw new Error(`${file}: the flow diagram's third line says "%% test: ${test ?? ''}", not "%% test: ${name}" (the file's name)`);
    return { file, name, test, page: `${CONTRACTS_DIR}/flows/${name}.md`, pilot: pilot === 'yes' };
  });
  const g5 = parseFlows(flowReport, flows);
  const pages = new Map([[ARCHITECTURE, CONTRACTS_INDEX], [FLOWS, CONTRACTS_INDEX],
    ...FLOWCHARTS.map(({ file, page }) => [file, page]), ...flows.map(({ file, page }) => [file, page])]);
  const pageOf = (path) => pages.get(path.replace(/\/$/, ''));

  // Backlinks: a record cites a contract when its body, or a source file it lists, links to the contract's file. The
  // containers contract's file is docs/architecture/README.md, which has no page of its own (the containers page shows
  // one section of it), so links to it stay links to the file and still count as citations of the container contract.
  const citable = new Set([...pages.keys(), CONTAINERS.file]);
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
      if (!citable.has(p)) continue;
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
    const own = result.violations.get(contract.gate);
    const csharp = result.violations.has('DOTNET');
    const dotnetAll = result.violations.get('DOTNET') ?? 0;
    // A C# violation counts against this contract only when its message names one of this contract's diagrams; the
    // C# app's total is shown at gate level (the index's Gates table).
    const dotnetHere = contract.names.reduce((n, name) => n + (result.dotnetNamed.get(name) ?? 0), 0);
    const failing = [...(own > 0 ? [`${contract.gate} ${plural(own, 'violation')}`] : []),
      ...(dotnetHere > 0 ? [`DOTNET ${plural(dotnetHere, 'violation')} naming this contract's diagrams`] : [])];
    const clean = [`${contract.gate} 0 violations`, ...(csharp && !dotnetAll ? ['DOTNET 0 violations'] : [])];
    const others = dotnetAll - dotnetHere;
    const elsewhere = csharp && others > 0
      ? `; the C# app has ${plural(others, 'other DOTNET violation')}, which name${others === 1 ? 's' : ''} no diagram of this contract (see the Gates table on the Contracts index)`
      : '';
    const status = failing.length
      ? `Enforced, failing in this run: ${failing.join(', ')}${elsewhere}`
      : `Enforced: ${clean.join(', ')} in this run${elsewhere}${csharp ? '' : '; no C# result in this run'}`;
    const ports = csharp ? 'Node and C#' : 'Node only (no C# result in this run)';
    const after = (name) => (contract.names.includes(name) ? `Design vs code in this run: ${edgeLine(result, name).replace(/^[^:]+: /, '')}.` : null);
    const facts = [
      '| Fact | Value |', '|---|---|',
      sourceRow(contract.file),
      `| Gates | ${gates.map((g) => gateLink(g, commit)).join(' · ')} |`,
      `| Checks | ${GATES[contract.gate].name} reads the Node source and DOTNET the C# source; each fails on a connection the code has and this diagram does not |`,
      `| Ports checked | ${ports} |`,
      `| Status | ${cell(status)} |`,
      `| Design vs code | ${cell(contract.names.map((n) => edgeLine(result, n)).join(' · '))} |`,
      `| Flow test files | ${NOT_A_FLOW} |`,
      `| CI run | ${run} |`,
      ...citedRow(citedBy(contract.file, citations, contract.page)),
      '', EDGES_NOTE,
    ];
    const { body, marked, skipped, title } = contractBody(contract.file, read(contract.file), contract.page, facts, { commit, pageOf, after });
    expectMarked(contract.file, marked, contract.names);
    out.set(contract.page, body);
    summary.set(contract.file, { page: contract.page, status });
    const short = (name, port) => {
      const e = result.edges.get(`${port}:${name}`);
      return e ? `${e.built}/${e.designed}` : '—';
    };
    const edges = contract.names.map((n) => `${n} ${short(n, 'Node')} · ${short(n, 'C#')}`).join('; ');
    rows.push(`| [${label(title)}](${relativeLink(CONTRACTS_INDEX, contract.page)})${failing.length ? ' (failing)' : ''} | ${gates.join(', ')} | ${cell(edges)}${skipped.length ? ` (lines ${skipped.join(', ')} not drawn)` : ''} |`);
    portsChecked.add(ports);
  }

  // The container contract: only the section of docs/architecture/README.md that holds its diagram. Its status comes
  // from the report's G1-container lines; the check prints no count, so no finding is shown as such, never "Enforced".
  const findings = result.containers;
  const readmeLink = `[\`${CONTAINERS.file}\`](${REPO}/blob/${commit}/${encodePath(CONTAINERS.file)})`;
  const containerFacts = [
    '| Fact | Value |', '|---|---|',
    sourceRow(CONTAINERS.file),
    `| Gates | ${gateLink(CONTAINERS.gate, commit)} |`,
    `| Checks | ${cell(`The diagram's app boxes against the apps committed under \`apps/\` at this commit, each box's entry file against the entry configured in [\`${CONFIG}\`](${REPO}/blob/${commit}/${CONFIG}), and each connection, which must go from a declared app to a database`)} |`,
    '| Ports checked | Both apps at once: the check reads the repository (`apps/` and the configuration), not one app\'s source |',
    `| Status | ${cell(containerStatus(findings))} |`,
    '| Design vs code | Not an edge count: the check compares the app boxes, entry files and connections (see Checks) |',
    `| Flow test files | ${NOT_A_FLOW} |`,
    `| CI run | ${run} |`,
    ...citedRow(citedBy(CONTAINERS.file, citations, CONTAINERS.page)),
    '',
    `This page shows only the section of ${readmeLink} that holds the containers diagram; the rest of that file is on GitHub at this commit.`,
  ];
  const containerPage = contractBody(CONTAINERS.file, read(CONTAINERS.file), CONTAINERS.page, containerFacts,
    { commit, pageOf, after: () => null, section: CONTAINERS.name });
  expectMarked(CONTAINERS.file, containerPage.marked, [CONTAINERS.name]);
  out.set(CONTAINERS.page, containerPage.body);
  summary.set(CONTAINERS.file, { page: CONTAINERS.page, status: containerStatus(findings) });
  const containerRow = `| [${label(containerPage.title)}](${relativeLink(CONTRACTS_INDEX, CONTAINERS.page)})${findings.length ? ' (failing)' : ''} | ${CONTAINERS.gate} | ${findings.length ? findingsText(findings) : 'No G1-container line in the report (the check prints findings only, no count)'}${containerPage.skipped.length ? ` (line ${containerPage.skipped.join(', ')} not drawn)` : ''} |`;

  // Flows: G5 for the apps whose flow tests the site workflow ran on this commit (the reports of tools/verify/flows.ts
  // --report: Node in contracts-verify, C# in contracts-dotnet), per flow and per app, each result linking this run. An
  // app with no verdict in the reports says so and shows no result, never a pass.
  const pilots = flows.filter(({ pilot }) => pilot).length;
  const flowRows = [];
  // The gates this run's report counts, in report order.
  const reported = [...result.violations.keys()];
  const runGates = reported.length > 1 ? `${reported.slice(0, -1).join(', ')} and ${reported.at(-1)}` : reported.join('');
  const ranApps = Object.keys(G5_APPS).filter((app) => g5.verdicts.has(app));
  const notRun = Object.keys(G5_APPS).filter((app) => !g5.verdicts.has(app));
  const g5Ports = ranApps.map((app) => G5_APPS[app]).join(' and ');
  const notRunText = (app) => `${G5_APPS[app]}: no result in this run's G5 reports, so none is shown`;
  const thisRunLink = `[this run](${runUrl})`;
  const outcomeText = (app, outcome, pilot) => {
    const port = G5_APPS[app];
    if (outcome === 'matches the diagram') return `${port}: G5 passed in ${thisRunLink} (the recorded log matches the diagram)`;
    if (outcome === 'does not match the diagram') return `${port}: G5 failed in ${thisRunLink} (the recorded log does not match the diagram)`;
    return pilot
      ? `${port}: G5 failed in ${thisRunLink} (a pilot flow with no log)`
      : `${port}: not recorded yet (this run's ${port} flow tests wrote no log for it; G5 requires one only for a pilot flow)`;
  };
  const outcomeShort = (outcome, pilot) => (outcome === 'matches the diagram' ? 'passed'
    : outcome === 'does not match the diagram' ? 'failed' : pilot ? 'failed (no log)' : 'not recorded yet');
  for (const flow of flows) {
    const node = `apps/node/test/flows/${flow.test}.test.ts`;
    const csharp = `apps/dotnet/tests/Library.Tests/Flows/${pascal(flow.test)}Tests.cs`;
    const tests = [['Node', node], ['C#', csharp]].filter(([, path]) => existsSync(join(root, path)));
    const checks = flow.pilot
      ? 'A pilot flow (`pilot: yes` in its front matter): G5 fails when an app\'s flow test writes no log for it or a log that differs from the diagram'
      : 'Not a pilot (`pilot: no` in its front matter): G5 fails on a recorded log that differs from the diagram, but not on a missing log';
    const status = [...ranApps.map((app) => outcomeText(app, g5.results.get(app).get(flow.name), flow.pilot)), ...notRun.map(notRunText)];
    const ports = [`${g5Ports} (its flow tests and G5 ran in this site workflow)`,
      ...notRun.map((app) => `${G5_APPS[app]}: no result in this run's G5 reports`)];
    const facts = [
      '| Fact | Value |', '|---|---|',
      sourceRow(flow.file),
      `| Gates | ${gateLink('G5', commit)}${flow.pilot ? ` · ${gateLink('PARITY', commit)}` : ''} |`,
      `| Checks | ${cell(checks)} |`,
      `| Ports checked | ${cell(ports.join('; '))} |`,
      `| Status | ${cell(status.join('; '))} |`,
      '| Design vs code | Not an edge count: G5 compares the recorded calls and event deliveries with the diagram, message by message (see Status) |',
      `| Flow test files | ${tests.length ? `${tests.map(([port, path]) => `[${port} test file](${REPO}/blob/${commit}/${encodePath(path)})`).join(' · ')} (at this commit)` : 'None at this commit'} |`,
      `| CI run | ${run} (${runGates}; G5 for ${g5Ports}) |`,
      ...citedRow(citedBy(flow.file, citations, flow.page)),
    ];
    const { body, marked, title } = contractBody(flow.file, read(flow.file), flow.page, facts, { commit, pageOf, after: () => null });
    expectMarked(flow.file, marked, ['flow']);
    out.set(flow.page, body);
    summary.set(flow.file, { page: flow.page, status: status.join('; ') });
    const results = ranApps.map((app) => outcomeShort(g5.results.get(app).get(flow.name), flow.pilot));
    flowRows.push(`| [${label(title)}](${relativeLink(CONTRACTS_INDEX, flow.page)})${results.some((r) => r.startsWith('failed')) ? ' (failing)' : ''} | ${flow.pilot ? 'Pilot (`pilot: yes`)' : 'Not a pilot (`pilot: no`)'} | ${tests.map(([port]) => port).join(', ') || '—'} | ${results.join(' | ')} |`);
  }
  const recorded = (app) => flows.filter(({ name }) => g5.results.get(app).get(name) !== 'no log').length;
  const verdictText = (app) => `${G5_APPS[app]} G5 ${g5.verdicts.get(app) ? 'passed' : 'failed'}, ${recorded(app)} of ${flows.length} flows recorded`;

  const thisRun = (gate) => {
    if (gate === CONTAINERS.gate) return findings.length ? plural(findings.length, 'finding') : 'no finding line (it prints findings only, no count)';
    if (result.violations.has(gate)) return plural(result.violations.get(gate), 'violation');
    if (gate === 'G5') return [...ranApps.map(verdictText), ...notRun.map((app) => `${G5_APPS[app]}: no result in this run's G5 reports`)].join('; ');
    return 'not in this run';
  };
  const gateRows = Object.entries(GATES).map(([gate, { checker, port }]) => `| ${gate} (${port}) | [\`${checker}\`](${REPO}/blob/${commit}/${checker}) | ${thisRun(gate)} |`);
  // Gates that fail no flowchart contract by themselves (G6, G8, PARITY, DOTNET as a whole, JAVA, and the container check)
  // still show here when they count any violation, so the summary never says "no violations" while the report has some.
  const others = [...['G6', 'G8', 'DOTNET', 'PARITY', 'JAVA'].filter((g) => result.violations.get(g) > 0)
    .map((g) => `${g} ${plural(result.violations.get(g), 'violation')}`),
  ...(findings.length ? [`${CONTAINERS.gate} ${plural(findings.length, 'finding')}`] : [])].join(', ');
  const elsewhere = others ? `; other gates with violations in this run: ${others} (see Gates)` : '';
  const flowchartStatus = rows.some((r) => r.includes('(failing)'))
    ? `enforced; a contract marked failing has violations naming it in this run${elsewhere}`
    : others
      ? `all four enforced, none with a violation naming it in this run${elsewhere}`
      : 'all four enforced, with no violations in this run';
  out.set(CONTRACTS_INDEX, [
    '# Contracts', '',
    `The architecture contracts of Diagram Contracts are Mermaid diagrams in [\`${ARCHITECTURE}/\`](${REPO}/blob/${commit}/${ARCHITECTURE}/README.md). CI gates hold the Node and C# apps to them. They are repository files, not brain records: this section is generated from them at commit \`${commit}\`, and the brain map does not list it.`, '',
    `Every fact below is generated. The gates link to their checker at this commit; the gate counts and edge counts come from \`npm run verify\` and the G5 results from the ${g5Ports} flow tests, both in CI run ${run}.`, '',
    '## Flowchart contracts', '',
    `Status: ${flowchartStatus}. Ports checked: ${[...portsChecked].join('; ')}. Edges built of those designed, Node · C#, from the verify report (— where it gives no count).`, '',
    '| Contract | Gates | Edges built |', '|---|---|---|',
    ...rows, '',
    `${EDGES_NOTE} ${notBuiltSummary(result, FLOWCHARTS.flatMap(({ names }) => names))}`, '',
    '## Container contract', '',
    `G1's container check compares the C4 level 2 diagram in ${readmeLink} with the apps committed under \`apps/\` and their configured entry files. It prints one \`G1-container\` line per finding and no count, so this run's report shows findings or their absence, not a recorded pass.`, '',
    '| Contract | Check | This run |', '|---|---|---|',
    containerRow, '',
    '## Flows', '',
    `${pilots} of ${flows.length} flows are pilots (\`pilot: yes\` in their front matter). This site run ran the ${g5Ports} flow tests and G5 on this commit: ${ranApps.map(verdictText).join('; ')}.${notRun.map((app) => ` This run's G5 reports have no ${G5_APPS[app]} result, so no page shows a ${G5_APPS[app]} G5 result.`).join('')}`, '',
    `| Flow | Configuration | Flow test files | ${ranApps.map((app) => `${G5_APPS[app]} G5 in this run`).join(' | ')} |`, `|---|---|---|${ranApps.map(() => '---|').join('')}`,
    ...flowRows, '',
    '## Gates', '',
    '| Gate | Checker | This run |', '|---|---|---|',
    ...gateRows,
    ...(citedBy(ARCHITECTURE, citations, CONTRACTS_INDEX) ? ['', '## Cited by', '', citedBy(ARCHITECTURE, citations, CONTRACTS_INDEX)] : []),
  ].join('\n'));
  const inventory = countContracts(root);
  if (result.contracts !== inventory) {
    throw new Error(`the verify result is not a complete run: it parsed ${result.contracts} contracts; docs/architecture/ has ${inventory}`);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// The Docs section (issue #292; built with the Contracts section, from the same verify report and run). One page per
// page the Docs Standard covers (tools/verify/docs-standard.ts: everything under docs/, the root README and
// PRINCIPLES), with its status badge, its front matter facts and its text, plus an index grouped by kind and status.
// Each page's kind and status come from docsInventory, the same reader all.ts's Docs Standard check uses, at the build
// commit; the verify report of this run must have checked exactly those pages. A current page's Evidence row names only
// what passed in this site run, and says "not recorded in this run" for what only ci.yml runs.

export const DOCS_DIR = 'docs';
export const DOCS_INDEX = `${DOCS_DIR}/index.md`;
const DOCS_HOME_LINE = `The repository's docs, each with its status under the Docs Standard, are in the [Docs](${DOCS_INDEX}) section, generated from \`docs/\`, \`README.md\` and \`PRINCIPLES.md\` at this commit. They are repository files, not brain records, so the lists below leave them out too.`;
// The site workflow step whose report holds this run's Docs Standard count (scripts/brain-site-pages.test.mjs checks
// that site.yml has it, running tools/verify/all.ts into the verify report).
export const VERIFY_JOB = 'contracts-verify';
export const VERIFY_STEP = 'Gates G1-G4, G6, G8, DOTNET and PARITY, with the design vs code counts and the edges not built';
const KIND_HEADINGS = { contract: 'Contracts', reference: 'References', guide: 'Guides', decision: 'Decisions', illustration: 'Illustrations', 'working-paper': 'Working papers',
  adr: 'ADRs', architecture: 'Architecture', proposal: 'Proposals', runbook: 'Runbooks', 'use-case': 'Use cases', research: 'Research',
  security: 'Security', register: 'Registers', postmortem: 'Postmortems' };
// The order of the index's status groups: what holds now first, then the records.
const STATUS_ORDER = ['current', 'draft', 'superseded', 'historical'];
const STATUS_MARKS = { current: '●', draft: '○', superseded: '→', historical: '◇' };

// A doc's page in the section: docs/<path> keeps its path; a root page (README.md, PRINCIPLES.md) sits in docs/.
const docSitePage = (file) => (file.startsWith(`${DOCS_DIR}/`) ? file : `${DOCS_DIR}/${file}`);

// The status badge at the top of each page and in the index: the status word as the Docs Standard reads it.
export function statusBadge(status) {
  return `**\`${STATUS_MARKS[status]}\u00a0${status}\`**`;
}

// What a page that is not current says under its badge. Superseded and historical pages are records.
function statusNotice(status, successors) {
  if (status === 'draft') return 'A draft: no CI mechanism holds this page to the code yet, so it may lag behind it.';
  if (status === 'superseded') {
    return `Superseded: kept as a record; it no longer describes the repository.${successors.length ? ` Its successor: ${successors.join(', ')}.` : ''}`;
  }
  if (status === 'historical') return 'Historical: kept as a record of its time and not kept up to date; it may not describe the repository today.';
  return null;
}

// HTML comments in prose (generated-block and verified-by markers) and empty anchors (`<a name="x"></a>`) do not show
// on GitHub, and the site kit would print them as text. Each is dropped with its line breaks kept, so every line keeps
// its number; code spans and fenced blocks stay as written. A code span is read within its line here, so a stray
// backtick in a table row cannot pair with one rows below and hide the comments between them.
const proseComment = new RegExp(`(?<!\`)(\`+)(?!\`)[^\\n]*?(?<!\`)\\1(?!\`)|<!--[\\s\\S]*?-->|<a (?:name|id)="[^"<>]*"></a>|<br ?/?>`, 'gi');
// Two more HTML forms GitHub renders and the kit would print as text become Markdown with the same content: a `<br>`
// (in a table cell, say) becomes " · ", and a `<details>` block's own lines are dropped, its `<summary>` line kept as a
// bold line, so its body shows in full.
const proseHtml = (text) => text.replace(proseComment, (match) => (/^<br/i.test(match) ? ' · ' : match.startsWith('<') ? match.replace(/[^\n]/g, '') : match))
  .split('\n').map((line) => (/^ {0,3}<\/?details>\s*$/i.test(line) ? ''
    : line.replace(/^ {0,3}<summary>(.*)<\/summary>\s*$/i, (_, summary) => `**${summary.trim()}**`))).join('\n');
export function withoutComments(text) {
  const lines = text.split('\n');
  const fenced = new Set(fences(lines).flatMap(({ start, end }) => Array.from({ length: end - start + 1 }, (_, i) => start + i)));
  const out = [];
  let prose = [];
  const flush = () => {
    if (prose.length) out.push(proseHtml(prose.join('\n')));
    prose = [];
  };
  lines.forEach((line, index) => {
    if (fenced.has(index)) {
      flush();
      out.push(line);
    } else {
      prose.push(line);
    }
  });
  flush();
  return out.join('\n');
}

// A doc's first H1 outside fences and front matter, without its `# `, or undefined.
function docHeading(text) {
  const lines = withoutComments(text).split('\n');
  const from = lines[0] === '---' ? lines.indexOf('---', 1) + 1 : 0;
  const fenced = new Set(fences(lines).flatMap(({ start, end }) => Array.from({ length: end - start + 1 }, (_, i) => start + i)));
  const h1 = lines.findIndex((line, index) => index >= from && !fenced.has(index) && /^# /.test(line));
  return h1 < 0 ? undefined : lines[h1].slice(2).replace(/\s+#+\s*$/, '').trim();
}

// A doc's text for its page: no front matter and no first H1 (the page writes its own), HTML comments dropped, and
// each mermaid diagram either drawn with a diagram-source marker naming its line in the file, or, when the site kit
// refuses it or it holds an interaction statement, replaced by a fixed line that links it on GitHub. Docs are not
// contracts, so such a diagram is left undrawn rather than failing the build.

function docBody(file, text, commit) {
  const lines = withoutComments(text).split('\n');
  let from = 0;
  if (lines[0] === '---') {
    const close = lines.indexOf('---', 1);
    if (close < 0) throw new Error(`${file}: front matter is not closed`);
    from = close + 1;
  }
  const blocks = fences(lines);
  const fenced = new Set(blocks.flatMap(({ start, end }) => Array.from({ length: end - start + 1 }, (_, i) => start + i)));
  const h1 = lines.findIndex((line, index) => index >= from && !fenced.has(index) && /^# /.test(line));
  const starts = new Map(blocks.filter(({ mermaid }) => mermaid).map((block) => [block.start, block]));
  const out = [];
  for (let index = from; index < lines.length; index++) {
    if (index === h1) continue;
    const block = starts.get(index);
    if (!block) { out.push(lines[index]); continue; }
    const inner = lines.slice(block.start + 1, block.end);
    if (diagramProblems(inner.join('\n')).length || interactionLines(inner).length) {
      out.push(`*This diagram is not drawn on this site, because the site kit refuses it. [Shown on GitHub](${REPO}/blob/${commit}/${encodePath(file)}#L${block.start + 1}).*`);
    } else {
      out.push(`<!-- diagram-source: ${file}#L${block.start + 1} -->`, ...lines.slice(block.start, block.end + 1));
    }
    index = block.end;
  }
  return out.join('\n').trim();
}

export function docsPages(root, commit, { verify, runUrl }, contractSummary, brainPages) {
  const result = parseVerify(verify);
  const covered = standardPages(root);
  const inventory = docsInventory(root);
  const listed = new Set(inventory.map(({ file }) => file));
  const missing = covered.filter((file) => !listed.has(file));
  if (missing.length) throw new Error(`the Docs Standard reads no front matter for ${missing.join(', ')}`);
  if (result.docs.pages !== covered.length) {
    throw new Error(`the verify result is not a complete run: its Docs Standard check covered ${result.docs.pages} pages; the Docs Standard covers ${covered.length} at this commit`);
  }
  for (const { file, kind, status, type } of inventory) {
    if (!type && !DOC_KINDS.includes(kind)) throw new Error(`${file}: the Docs Standard reads the kind ${JSON.stringify(kind)}, not one of ${DOC_KINDS.join(', ')}`);
    if (!DOC_STATUSES.includes(status)) throw new Error(`${file}: the Docs Standard reads the status ${JSON.stringify(status)}, not one of ${DOC_STATUSES.join(', ')}`);
  }
  const pages = new Map(inventory.map(({ file }) => [file, docSitePage(file)]));
  const taken = new Map();
  for (const [file, page] of pages) {
    if (page === DOCS_INDEX || taken.has(page.toLowerCase())) throw new Error(`${file}: its Docs page ${page} is already taken`);
    taken.set(page.toLowerCase(), file);
  }
  const pageOf = (to) => {
    const path = to.replace(/\/$/, '');
    if (pages.has(path)) return pages.get(path);
    if (path === DOCS_DIR) return DOCS_INDEX;
    if (path === 'brain') return 'index.md';
    if (path.startsWith('brain/')) return brainPages.get(path.slice('brain/'.length));
    return undefined;
  };
  const fileLink = (file) => `[\`${file}\`](${REPO}/blob/${commit}/${encodePath(file)})`;
  // A page's title is the doc's own first H1 when it has one (GitHub's title, which may say more than the front
  // matter's `title`, such as runtime.md's "(Node)"), else the front matter's title. Links in it are kept on the page
  // and reduced to their text in the index and in links to the page.
  const headings = new Map(inventory.map((doc) => [doc.file, docHeading(readPage(root, doc.file)) ?? doc.title]));
  const plainTitle = (file) => (headings.get(file) ?? file).replace(/!?\[((?:\\.|[^\]\\])*)\]\([^)]*\)/g, '$1').trim();
  const docLink = (from, file) => `[${label(plainTitle(file))}](${relativeLink(from, pages.get(file))})`;
  // A successor in `superseded_by`: a covered doc (its page), a decision ID (D54: the decisions log; 0007: that ADR) or
  // any other path (the file at the build commit).
  const successor = (from, target) => {
    if (pages.has(target)) return docLink(from, target);
    if (/^D[0-9]+$/.test(target) && pages.has('docs/decisions-log.md')) return `${target} in the [decisions log](${relativeLink(from, pages.get('docs/decisions-log.md'))})`;
    const adr = /^[0-9]{4}$/.test(target) ? [...pages.keys()].find((file) => file.startsWith(`docs/adr/${target}-`)) : undefined;
    if (adr) return `ADR ${target}, ${docLink(from, adr)}`;
    return /^D[0-9]+$|^[0-9]{4}$/.test(target) ? target : fileLink(target);
  };
  const docsConfig = JSON.parse(readPage(root, DOCS_CONFIG));
  const by = (list) => list.reduce((map, { doc }) => map.set(doc, (map.get(doc) ?? 0) + 1), new Map());
  const namedTests = by(decisionTests(root));
  const steps = by(guideSteps(root));
  const markers = by(referenceTests(root));
  const run = `[${runUrl.split('/').at(-1)}](${runUrl})`;
  const docsPassed = result.docs.violations === 0;

  // A current page's Evidence: this site run's results only. The Docs Standard count comes from the verify report;
  // a contract's gate status from the Contracts section of the same run. The tests and guide steps that CI's Tests
  // step and the docs kit's evidence step hold the page to do not run here, so they are named as not recorded.
  const evidence = (doc, page) => {
    const status = docsPassed
      ? `the Docs Standard check passed on all ${result.docs.pages} pages, this page's \`${doc.type ? 'lifecycle: active' : 'status: current'}\` included (\`tools/verify/all.ts\` in job \`${VERIFY_JOB}\`, step "${VERIFY_STEP}")`
      : `the Docs Standard check reported ${plural(result.docs.violations, 'violation')} in this run, so this run does not hold this page's status`;
    const parts = [doc.kind === 'record' ? 'no check holds this page' : status];
    const contract = contractSummary.get(doc.file);
    if (contract) parts.push(`its contract: ${contract.status} ([Contracts page](${relativeLink(page, contract.page)}))`);
    const pending = [
      ...(namedTests.get(doc.file) ? [plural(namedTests.get(doc.file), 'test') + ' named in `enforced_by`'] : []),
      ...(steps.get(doc.file) ? [plural(steps.get(doc.file), 'guide step')] : []),
      ...(markers.get(doc.file) ? [plural(markers.get(doc.file), 'verified-by marker')] : []),
    ];
    if (pending.length) {
      parts.push(`its ${pending.join(', ')}: not recorded in this run (ci.yml's Tests step runs these and \`tools/docs-kit/docs-kit.ts evidence\` checks that they passed; this site run does neither)`);
    }
    // The rule ids `enforced_by` names (anything but a `<file> > <title>` test): the gates check them in CI, and this
    // row does not tell which of them this site run's verify report covers, so none is claimed.
    const rules = doc.enforcedBy.filter((entry) => !/^\S+ > \S/.test(entry));
    if (rules.length) {
      parts.push(`its ${plural(rules.length, 'rule id')} named in \`enforced_by\`: checked by the gates in CI, not recorded in this run`);
    }
    const generator = doc.generatedBy ? docsConfig.generators?.[doc.generatedBy] : undefined;
    if (generator && doc.generatedBy !== 'tools/verify/docs-standard.ts') {
      parts.push(`its generator's check (\`${generator.check}\`): not recorded in this run (ci.yml runs it)`);
    }
    return `${run}: ${parts.join('; ')}`;
  };

  const out = new Map();
  for (const doc of inventory) {
    const page = pages.get(doc.file);
    const successors = doc.supersededBy.map((target) => successor(page, target));
    const notice = statusNotice(doc.status, successors);
    const contract = contractSummary.get(doc.file);
    const facts = [
      '| Fact | Value |', '|---|---|',
      ...(doc.status === 'current' ? [`| Evidence | ${cell(evidence(doc, page))} |`] : []),
      `| Source | ${fileLink(doc.file)} at \`${commit}\` |`,
      ...(doc.type ? [`| Type | ${doc.type} |`, `| Lifecycle | ${doc.lifecycle} |`,
        ...(doc.decisionStatus ? [`| Status | ${doc.decisionStatus} |`] : [])]
        : [`| Kind | ${doc.kind} |`, `| Status | ${doc.status} |`]),
      `| Owner | ${cell(doc.owner || '—')} |`,
      ...(doc.describes.length ? [`| Describes | ${doc.describes.map(fileLink).join(', ')} |`] : []),
      ...(doc.enforcedBy.length ? [`| Enforced by | ${cell(doc.enforcedBy.map((e) => `\`${e}\``).join(', '))} |`] : []),
      ...(doc.generatedBy ? [`| Generated by | ${fileLink(doc.generatedBy)} |`] : []),
      ...(successors.length ? [`| Successor | ${cell(successors.join(', '))} |`] : []),
      ...(contract ? [`| Contracts page | [${label(posix.basename(contract.page, '.md'))}](${relativeLink(page, contract.page)}), with its gate results in this run |`] : []),
      `| CI run | ${run} |`,
    ];
    const rewrite = (target) => repositoryTarget(target, doc.file, page, pageOf, commit);
    let body;
    try {
      body = rewriteLinks(docBody(doc.file, readPage(root, doc.file), commit), rewrite);
    } catch (error) {
      throw new Error(`${doc.file}: ${error.message}`, { cause: error });
    }
    out.set(page, [rewriteLinks(`# ${headings.get(doc.file)}`, rewrite), '', statusBadge(doc.status), '', ...(notice ? [`> ${notice}`, ''] : []), ...facts, '', body].join('\n'));
  }

  const counts = (list) => STATUS_ORDER.map((status) => `${list.filter((d) => d.status === status).length}\u00a0${status}`).join(' · ');
  const group = (doc) => doc.type ?? doc.kind;
  const headingFor = (kind) => Object.hasOwn(KIND_HEADINGS, kind) ? KIND_HEADINGS[kind] : `Record type ${kind}`;
  const groups = new Set(inventory.map(group));
  const kinds = [...DOC_KINDS.filter((kind) => groups.has(kind)), ...[...groups].filter((kind) => !DOC_KINDS.includes(kind)).sort()];
  const index = [
    '# Docs', '',
    '| Kind (pages) | By status |', '|---|---|',
    ...kinds.map((kind) => {
      const own = inventory.filter((d) => group(d) === kind);
      const heading = headingFor(kind);
      return `| [${heading}](#${heading.toLowerCase().replaceAll(' ', '-')}) (${own.length}) | ${counts(own)} |`;
    }),
    `| **All (${inventory.length})** | ${counts(inventory)} |`, '',
    '[About this index](#about-this-index)', '',
  ];
  for (const kind of kinds) {
    index.push(`## ${headingFor(kind)}`, '');
    for (const status of STATUS_ORDER) {
      const own = inventory.filter((d) => group(d) === kind && d.status === status);
      if (!own.length) continue;
      index.push(`### ${headingFor(kind)}, ${status}`, '', '| Status | Document |', '|---|---|');
      for (const doc of own) index.push(`| ${statusBadge(doc.status)} | ${docLink(DOCS_INDEX, doc.file)} |`);
      index.push('');
    }
  }
  index.push(
    '## About this index', '',
    `The repository's docs: everything under [\`docs/\`](${REPO}/tree/${commit}/docs), the root \`README.md\` and \`PRINCIPLES.md\`, generated at commit \`${commit}\`. They are repository files, not brain records: the brain map does not list them.`, '',
    `Each page's kind and status are what the Docs Standard ([\`tools/verify/docs-standard.ts\`](${REPO}/blob/${commit}/tools/verify/docs-standard.ts)) reads from its front matter, or from [\`${DOCS_CONFIG}\`](${REPO}/blob/${commit}/${DOCS_CONFIG}) for a root page. A current page is one CI holds to the code; a draft is not held yet; superseded and historical pages are records. In CI run ${run} the Docs Standard check ${docsPassed ? `passed on all ${result.docs.pages} pages` : `reported ${plural(result.docs.violations, 'violation')}`}.`, '',
  );
  out.set(DOCS_INDEX, index.join('\n'));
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
  const contractSummary = new Map();
  const contracts = options.contracts ? contractPages(root, commit, options.contracts, records, contractSummary) : null;
  const docs = options.contracts ? docsPages(root, commit, options.contracts, contractSummary, siteFiles) : null;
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
  for (const [file, content] of docs ?? []) pages.set(file, content);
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
        contracts: { type: 'boolean' }, verify: { type: 'string' }, flows: { type: 'string', multiple: true }, 'run-url': { type: 'string' },
        repository: { type: 'string' },
      },
    });
    if (!values.out) throw new Error('usage: node scripts/brain-site-pages.mjs --out <folder> --commit <sha> [--root <repository>] [--contracts --verify <verify output> --flows <G5 report> [--flows <G5 report of another app>] --run-url <CI run URL> [--repository <owner/repo>, default $GITHUB_REPOSITORY]]');
    if (!values.contracts && (values.verify || values.flows || values['run-url'] || values.repository)) throw new Error('--verify, --flows, --run-url and --repository go with --contracts');
    const root = resolve(values.root ?? join(dirname(fileURLToPath(import.meta.url)), '..'));
    const repository = values.repository ?? process.env.GITHUB_REPOSITORY;
    const contracts = values.contracts
      ? { verify: values.verify ? readFileSync(values.verify, 'utf8') : undefined, flows: values.flows ? values.flows.map((file) => readFileSync(file, 'utf8')).join('\n') : undefined, runUrl: values['run-url'], ...(repository ? { repository } : {}) }
      : undefined;
    const pages = writePages(root, resolve(values.out), values.commit, { contracts });
    console.log(`brain-site-pages: ${pages.length} pages written to ${values.out}`);
  } catch (error) {
    console.error(`brain-site-pages: ${error.message}`);
    process.exitCode = 1;
  }
}
