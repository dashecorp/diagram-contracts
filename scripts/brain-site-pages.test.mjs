import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { runGate } from '../brain-site/lib/content-gate.mjs';
import { diagramProblems } from '../brain-site/lib/diagrams.mjs';
import { cell, evidenceSection, interactionLines, parseVerify, statusBadge, VERIFY_JOB, VERIFY_STEP, withoutClicks, writePages } from './brain-site-pages.mjs';
import { decisionTests, docsInventory, standardPages } from '../tools/verify/docs-standard.ts';

const relativePath = (from, to) => posix.relative(posix.dirname(from), to).split('/')
  .map((part) => encodeURIComponent(part).replace(/\(/g, '%28').replace(/\)/g, '%29')).join('/');

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const COMMIT = '0123456789abcdef0123456789abcdef01234567';
const BLOB = `https://github.com/dashecorp/diagram-contracts/blob/${COMMIT}`;
const NAV = [
  '[Diagrams as Contract on dashecorp.com](https://www.dashecorp.com/rig/diagrams-as-contract/)',
  '[GitHub repository](https://github.com/dashecorp/diagram-contracts)',
  '[Shared Engineering Brain](https://brains.dashecorp.com/engineering/)',
].join(' · ');

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'brain-site-pages-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  cpSync(join(ROOT, 'brain'), join(root, 'brain'), { recursive: true });
  const out = join(root, 'pages');
  return {
    root, out,
    generate: () => writePages(root, out, COMMIT),
    page: (file) => readFileSync(join(out, file), 'utf8'),
  };
}

test('a record shows its summary, fields, sources and original YAML', (t) => {
  const f = fixture(t);
  f.generate();
  const superseded = f.page('records/java-port-plan.md');
  assert.ok(superseded.includes([
    '# The November 28 plan called for a third port in Java',
    '',
    'D23 called for a Java port of the pilot slice under the same diagrams as Node and .NET.',
    '',
    '| Field | Value |',
    '|---|---|',
    '| Status | superseded |',
    '| Observed | 2026-12-09 |',
    '| Successor | [java-extractor-plan](java-extractor-plan.md) |',
    '| Sources | [decision-d23](../sources/decision-d23.md) (read 2026-12-09) |',
    '| Links | [shared-port-contracts](shared-port-contracts.md), [java-app-experiment](java-app-experiment.md) |',
    '| Unknowns | — |',
  ].join('\n')));
  const unknowns = f.page('records/j07-worker-results.md');
  assert.match(unknowns, /\| Unknowns \| What exact DeepSeek model ID .+same conditions\? \|/);
  assert.match(f.page('records/java-worker-results.md'), /\| Unknowns \| What did the lead's own work cost .+served the P10 jobs\? \|/);
  const [, yaml] = readFileSync(join(ROOT, 'brain/records/java-port-plan.md'), 'utf8')
    .replace(/\r\n/g, '\n').split('---\n');
  assert.ok(superseded.includes(`~~~~yaml\n${yaml}~~~~\n`));
});

test('shared evidence shows both the public page and the file at the declared revision', (t) => {
  const f = fixture(t);
  f.generate();
  const references = JSON.parse(readFileSync(join(f.root, 'brain/references.json'), 'utf8'));
  const { repository, revision } = references['shared-engineering-brain'];
  for (const [file, id] of [
    ['sqlite-pins', 'tool/nuget/microsoft.data.sqlite/10.0.15'],
    ['j07-worker-results', 'provider/deepseek'],
    ['java-worker-results', 'provider/deepseek'],
  ]) {
    assert.ok(f.page(`records/${file}.md`).includes(
      `| Shared evidence | [${id}](https://brains.dashecorp.com/engineering/records/${id}) · [Pinned file at \`${revision}\`](${repository}/blob/${revision}/records/${id}.md) |`,
    ));
  }
});

test('an undeclared shared reference alias fails before any pages are written', (t) => {
  const f = fixture(t);
  writeFileSync(join(f.root, 'brain/references.json'), '{}');
  assert.throws(f.generate, /undeclared shared reference alias: shared-engineering-brain/);
  assert.equal(existsSync(f.out), false);
});

test('links to site pages stay relative and repository file links use the build commit', (t) => {
  const f = fixture(t);
  const source = join(f.root, 'brain/sources/library-commons.md');
  writeFileSync(source, readFileSync(source, 'utf8') + [
    '',
    '[With `code`](<../../docs/example (1).md#heading> "Title")',
    '[Project record][related]',
    '[related]: ../records/sqlite-pins.md#raw-record-yaml',
    '[Home](../MAP.md)',
    '[Link across lines](\n../../README.md\n)',
    '<https://example.com/evidence>',
    '`[inline example](../../README.md)`',
    '~~~md',
    '[fenced example](../../README.md)',
    '~~~',
  ].join('\n'));
  f.generate();
  assert.match(f.page('records/sqlite-pins.md'), /\[project declaration\]\(\.\.\/sources\/library-commons\.md\)/);
  assert.match(f.page('records/java-port-plan.md'), /\[Successor decision\]\(java-extractor-plan\.md\)/);
  assert.ok(f.page('records/j07-worker-results.md').includes(`(${BLOB}/README.md#evidence-so-far)`));
  assert.ok(f.page('records/java-worker-results.md').includes(`(${BLOB}/README.md#evidence-so-far)`));
  assert.ok(f.page('sources/java-experiment-result.md').includes(`(${BLOB}/docs/experiments/worker-records.md#the-java-experiments-result)`));
  const page = f.page('sources/library-commons.md');
  assert.ok(page.includes(`[Library.Commons.csproj](${BLOB}/apps/dotnet/src/Library.Commons/Library.Commons.csproj)`));
  assert.ok(page.includes(`[With \`code\`](${BLOB}/docs/example%20%281%29.md#heading "Title")`));
  assert.ok(page.includes('[related]: ../records/sqlite-pins.md#raw-record-yaml'));
  assert.ok(page.includes('[Home](../index.md)'));
  assert.ok(page.includes(`[Link across lines](\n${BLOB}/README.md\n)`));
  assert.ok(page.includes('[https://example.com/evidence](https://example.com/evidence)'));
  assert.ok(page.includes('`[inline example](../../README.md)`'));
  assert.ok(page.includes('~~~md\n[fenced example](../../README.md)\n~~~'));
});

test('the home page explains both reference paths and lists every record by type with its status', (t) => {
  const f = fixture(t);
  const files = f.generate();
  const home = f.page('MAP.md');
  assert.match(home, /# Diagram Contracts Brain\n\nThis project brain records the decisions and findings/);
  assert.match(home, /For people, follow Shared evidence/);
  assert.match(home, /For AI agents, `<alias>:<id>` resolves to `records\/<id>\.md` in the repository and revision/);
  const [decisions, findings] = home.split('## project-finding');
  assert.match(decisions, /## project-decision/);
  assert.match(decisions, /\(records\/java-port-plan\.md\) — superseded/);
  assert.match(findings, /\(records\/j07-worker-results\.md\) — current/);
  assert.match(findings, /\(records\/java-worker-results\.md\) — current/);
  assert.match(decisions, /\(records\/java-app-experiment\.md\) — current/);
  assert.match(decisions, /\(records\/java-extractor-plan\.md\) — current/);
  const listed = [...home.matchAll(/\((records\/[^)]+)\) — (current|superseded)$/gm)];
  assert.equal(listed.length, 13);
  assert.deepEqual(listed.map((match) => match[1]).sort(), files.filter((p) => p.startsWith('records/')).sort());
});

test('every page has the public navigation and every generated link is local or absolute HTTPS', (t) => {
  const f = fixture(t);
  const files = f.generate();
  const published = new Set([...files.filter((file) => file !== 'MAP.md'), 'index.md']);
  for (const file of files) {
    const page = f.page(file);
    assert.ok(page.startsWith(`${NAV}\n\n`), file);
    const prose = page.replace(/^(?:```|~~~~)[^\n]*\n[\s\S]*?^(?:```|~~~~)$/gm, '');
    for (const [, target] of prose.matchAll(/\]\(\s*([^\s)]+)\)/g)) {
      if (target.startsWith('https://')) {
        assert.equal(new URL(target).protocol, 'https:');
      } else {
        assert.doesNotMatch(target, /^(?:\/|[a-z][a-z0-9+.-]*:)/i);
        const path = target.split(/[?#]/, 1)[0];
        if (path) assert.ok(published.has(posix.join(posix.dirname(file), path)), `${file} links to ${target}`);
      }
    }
  }
});

for (const target of ['http://example.com', '//example.com/out', '/engineering/', '../../../outside', './missing.md']) {
  test(`an unsafe or missing link is rejected (${target})`, (t) => {
    const f = fixture(t);
    writeFileSync(join(f.root, 'brain/sources/library-commons.md'), `# Source\n\n[Broken](${target})\n`);
    assert.throws(f.generate, /expected an HTTPS or relative link|leaves the repository|has no site page/);
    assert.equal(existsSync(f.out), false);
  });
}

test('bare HTTP links that Quartz would autolink are rejected', (t) => {
  const f = fixture(t);
  writeFileSync(join(f.root, 'brain/sources/library-commons.md'), '# Source\n\nSee http://example.com.\n');
  assert.throws(f.generate, /expected an absolute HTTPS link/);
});

const mermaidBlocks = (text) => [...text.matchAll(/^```mermaid\n([\s\S]*?)\n```$/gm)].map((match) => match[1]);
const clickLine = /^\s*click\s/i;

test('the home page diagram is the brain README diagram without its click lines', (t) => {
  const f = fixture(t);
  f.generate();
  const [readme] = mermaidBlocks(readFileSync(join(ROOT, 'brain/README.md'), 'utf8').replace(/\r\n/g, '\n'));
  assert.ok(readme.split('\n').some((line) => clickLine.test(line)), 'the README diagram keeps its click lines for GitHub');
  const expected = readme.split('\n').filter((line) => !clickLine.test(line)).join('\n');
  assert.deepEqual(mermaidBlocks(f.page('MAP.md')), [expected]);
  assert.deepEqual(mermaidBlocks(f.page('README.md')), [expected]);
  const home = f.page('MAP.md');
  assert.ok(home.includes(`\`\`\`\n\n[Read the project decision](records/sqlite-pins.md) · [See the package pins](${BLOB}/apps/dotnet/src/Library.Commons/Library.Commons.csproj) · [Open the shared review](https://github.com/dashecorp/shared-engineering-brain/blob/`));
  assert.ok(home.includes(`[\`brain/README.md\`](${BLOB}/brain/README.md)`));
});

test('every generated diagram passes the site kit diagram rules; the README diagram as written would not', (t) => {
  const f = fixture(t);
  const files = f.generate();
  const blocks = files.flatMap((file) => mermaidBlocks(f.page(file)));
  assert.equal(blocks.length, 2);
  for (const block of blocks) assert.deepEqual(diagramProblems(block), []);
  const [readme] = mermaidBlocks(readFileSync(join(ROOT, 'brain/README.md'), 'utf8').replace(/\r\n/g, '\n'));
  assert.match(diagramProblems(readme).join('\n'), /a click statement/);
});

test('a change to the README diagram reaches the home page', (t) => {
  const f = fixture(t);
  const readme = join(f.root, 'brain/README.md');
  writeFileSync(readme, readFileSync(readme, 'utf8').replace('flowchart TD', 'flowchart LR'));
  f.generate();
  assert.match(mermaidBlocks(f.page('MAP.md'))[0], /^flowchart LR\n/);
});

test('click lines are dropped only inside mermaid fences', () => {
  const text = ['## A', '', '```sh', 'click here', '```', '', '```mermaid', 'flowchart TD', '  click a href "x"', '  a --> b', '```', '', 'links'].join('\n');
  assert.equal(withoutClicks(text), text.replace('\n  click a href "x"', ''));
  assert.equal(evidenceSection(text), ['## A', '', '```sh', 'click here', '```', '', '<!-- diagram-source: brain/README.md#L7 -->', '```mermaid', 'flowchart TD', '  a --> b', '```', '', 'links'].join('\n'));
});

test('each generated diagram names its line in brain/README.md, directly before the fence', (t) => {
  const f = fixture(t);
  f.generate();
  const line = readFileSync(join(ROOT, 'brain/README.md'), 'utf8').replace(/\r\n/g, '\n').split('\n').indexOf('```mermaid') + 1;
  assert.ok(line > 0);
  for (const file of ['MAP.md', 'README.md']) {
    const markers = [...f.page(file).matchAll(/^<!-- diagram-source: (.*) -->\n```mermaid$/gm)].map((match) => match[1]);
    assert.deepEqual(markers, [`brain/README.md#L${line}`], file);
  }
});

test('through the site kit content gate, the caption and the diagram list name brain/README.md and its line', (t) => {
  const f = fixture(t);
  f.generate();
  const line = readFileSync(join(ROOT, 'brain/README.md'), 'utf8').replace(/\r\n/g, '\n').split('\n').indexOf('```mermaid') + 1;
  const site = JSON.parse(readFileSync(join(ROOT, 'brain-site/site.json'), 'utf8'));
  const allow = JSON.parse(readFileSync(join(ROOT, 'brain-site/folders.json'), 'utf8'));
  const out = join(f.root, 'content');
  const diagrams = join(f.root, 'diagrams');
  runGate(f.out, out, allow, { site, diagramsDir: diagrams, revision: COMMIT });
  for (const file of ['index.md', 'README.md']) {
    const page = readFileSync(join(out, file), 'utf8');
    assert.ok(page.includes(`Diagram source: \`brain/README.md\`, line ${line} at revision \`${COMMIT}\``), file);
    assert.doesNotMatch(page, /diagram-source/, file);
    // Kit 1.4.6: the caption no longer links the bare SVG files; diagram-views.mjs adds the full-size view.
    assert.doesNotMatch(page, /\[Open full size\]/, file);
  }
  const list = JSON.parse(readFileSync(join(diagrams, 'diagrams.json'), 'utf8'));
  assert.deepEqual(Object.values(list.diagrams).map(({ file, line: at }) => [file, at]), [['brain/README.md', line]]);
});

for (const [name, readme] of [
  ['no diagram', '# Brain\n\n## A\n\ntext\n'],
  ['two diagrams', '## A\n\n```mermaid\ngraph TD\n```\n\n```mermaid\ngraph TD\n```\n\nlinks\n'],
  ['no heading', '```mermaid\ngraph TD\n```\n\nlinks\n'],
  ['no reader links', '## A\n\n```mermaid\ngraph TD\n```\n'],
  ['an unclosed fence', '## A\n\n```mermaid\ngraph TD\n'],
]) {
  test(`a README with ${name} fails before any pages are written`, (t) => {
    const f = fixture(t);
    writeFileSync(join(f.root, 'brain/README.md'), readme);
    assert.throws(f.generate, /brain\/README\.md|not closed/);
    assert.equal(existsSync(f.out), false);
  });
}

test('table cells escape backslashes and pipes, so a value cannot break its row', () => {
  const bs = String.fromCharCode(92);
  assert.equal(cell('a|b'), `a${bs}|b`);
  assert.equal(cell(`ends with ${bs}`), `ends with ${bs}${bs}`);
  assert.equal(cell(`x${bs}|y`), `x${bs}${bs}${bs}|y`);
  assert.equal(cell('  two\n lines  '), 'two lines');
});

// The Contracts section: generated from docs/architecture/ with the verifier's report of the same CI run.
const RUN = 'https://github.com/dashecorp/diagram-contracts/actions/runs/123';
const VERIFY = [
  'contracts: 13 parsed',
  'G1: 0 violation(s); G2: 0 violation(s); G3: 0 violation(s); G4: 0 violation(s); G6: 0 violation(s); G8: 0 violation(s)',
  'design vs code: modules 6/6 edges built',
  'design vs code: lending-components 15/16 edges built',
  'design vs code: events 26/26 edges built',
  'PARITY skipped 0 Node tests with computed names',
  'design vs code: dotnet modules 6/6 edges built',
  'design vs code: dotnet lending-components 15/16 edges built',
  'design vs code: dotnet events 26/26 edges built',
  'design vs code: dotnet data 12/12 edges built',
  'DOTNET: 0 violation(s); PARITY: 0 violation(s)',
  `DOCS: 0 violation(s) in ${standardPages(ROOT).length} page(s)`,
  // tools/verify/not-built.ts, appended by the site workflow.
  'design vs code: lending-components not built: patron --> dailysheet',
  'design vs code: dotnet lending-components not built: patron --> dailysheet',
  'design vs code: 2 designed edge(s) not built',
].join('\n');
// tools/verify/flows.ts --report for the Node app: the three pilots recorded and matching.
const NODE_FLOWS = [
  'design vs tests: node flows 3/7',
  'G5 node add-book-instance: matches the diagram',
  'G5 node cancel-hold: no log',
  'G5 node checkout-and-return: no log',
  'G5 node duplicate-hold: matches the diagram',
  'G5 node expire-holds: no log',
  'G5 node place-on-hold: matches the diagram',
  'G5 node register-overdue: no log',
  'G5 node (full): passed',
  '',
].join('\n');
// The site workflow passes both apps' reports (contracts-verify's and contracts-dotnet's); the C# one has the same shape.
const FLOWS = `${NODE_FLOWS}${NODE_FLOWS.replaceAll('G5 node', 'G5 dotnet').replace('node flows', 'dotnet flows')}`;
const CONTRACT_FILES = ['modules', 'layers', 'events', 'data'];
const FLOW_NAMES = ['add-book-instance', 'cancel-hold', 'checkout-and-return', 'duplicate-hold', 'expire-holds', 'place-on-hold', 'register-overdue'];
const PILOTS = ['add-book-instance', 'duplicate-hold', 'place-on-hold'];

function contractsFixture(t, verify = VERIFY, flows = FLOWS) {
  const f = fixture(t);
  for (const path of ['docs/architecture', 'tools/verify/g1-modules.ts', 'tools/verify/g2-layers.ts', 'tools/verify/g3-events.ts',
    'tools/verify/g4-data.ts', 'tools/verify/g6-clones.ts', 'tools/verify/g8-standards.ts', 'tools/verify/flows.ts', 'tools/verify/dotnet-extract.ts', 'tools/verify/test-parity.ts', 'tools/verify/engine/containers.ts', 'tools/verify/engine/java-build.ts',
    'apps/node/test/flows', 'apps/dotnet/tests/Library.Tests/Flows',
    // The Docs section, built with the Contracts section: the pages the Docs Standard covers and its root-page config.
    'docs', 'README.md', 'PRINCIPLES.md', 'tools/verify/config/docs-standard.json']) {
    cpSync(join(ROOT, path), join(f.root, path), { recursive: true });
  }
  const options = { contracts: { verify, flows, runUrl: RUN } };
  return { ...f, options, generate: () => writePages(f.root, f.out, COMMIT, options) };
}
const markdownTree = (folder) => readdirSync(join(ROOT, folder), { withFileTypes: true }).flatMap((entry) => (entry.isDirectory()
  ? markdownTree(posix.join(folder, entry.name)) : entry.name.endsWith('.md') ? [posix.join(folder, entry.name)] : []));
const fenceLine = (file) => readFileSync(join(ROOT, file), 'utf8').replace(/\r\n/g, '\n').split('\n')
  .flatMap((line, index) => (line === '```mermaid' ? [index + 1] : []));

test('the Contracts section has an index, four flowchart contracts and one page per flow', (t) => {
  const f = contractsFixture(t);
  const files = f.generate();
  const pages = files.filter((file) => file.startsWith('contracts/')).sort();
  assert.deepEqual(pages, ['contracts/index.md', 'contracts/containers.md', ...CONTRACT_FILES.map((n) => `contracts/${n}.md`),
    ...FLOW_NAMES.map((n) => `contracts/flows/${n}.md`)].sort());
  const index = f.page('contracts/index.md');
  assert.match(index, /^# Contracts$/m);
  for (const name of CONTRACT_FILES) assert.ok(index.includes(`](${name}.md) |`), name);
  assert.ok(index.includes('| [Modules and components](modules.md) | G1, DOTNET | modules 6/6 · 6/6; lending-components 15/16 · 15/16 |'));
  assert.ok(index.includes('| [Data ownership](data.md) | G4, DOTNET | data — · 12/12 |'));
  assert.match(index, /^Status: all four enforced, with no violations in this run\. Ports checked: Node and C#\. /m);
  assert.ok(index.includes('3 of 7 flows are pilots (`pilot: yes` in their front matter). This site run ran the Node and C# flow tests and G5 on this commit: Node G5 passed, 3 of 7 flows recorded; C# G5 passed, 3 of 7 flows recorded.\n'));
  assert.ok(index.includes('| Flow | Configuration | Flow test files | Node G5 in this run | C# G5 in this run |\n|---|---|---|---|---|'));
  for (const name of FLOW_NAMES) {
    const status = PILOTS.includes(name) ? 'Pilot \\(`pilot: yes`\\) \\| Node, C# \\| passed \\| passed' : 'Not a pilot \\(`pilot: no`\\) \\| — \\| not recorded yet \\| not recorded yet';
    assert.match(index, new RegExp(`\\(flows/${name}\\.md\\) \\| ${status} \\|`), name);
  }
  assert.match(index, /\| G5 \(Node and C#\) \| [^\n]* \| Node G5 passed, 3 of 7 flows recorded; C# G5 passed, 3 of 7 flows recorded \|/);
  // What "N of M edges built" means, and the designed edges not built yet, by name, from the report.
  assert.ok(index.includes('Edges built counts the designed edges the code already has: the gates allow a designed edge before its code exists, but fail on a built edge that the diagram does not have. Designed edges not built yet in this run: lending-components `patron --> dailysheet` (Node and C#).'));
  // No record links to docs/architecture/ as a whole, so the index has no Cited by section.
  assert.doesNotMatch(index, /Cited by/);
  assert.ok(index.includes(`CI run [123](${RUN})`));
  for (const checker of ['g1-modules', 'g2-layers', 'g3-events', 'g4-data', 'flows', 'dotnet-extract', 'test-parity']) {
    assert.ok(index.includes(`(${BLOB}/tools/verify/${checker}.ts)`), checker);
  }
});

test('each contract diagram keeps its exact source and names its file and line, directly before the fence', (t) => {
  const f = contractsFixture(t);
  f.generate();
  const sources = [...CONTRACT_FILES.map((n) => [`docs/architecture/${n}.md`, `contracts/${n}.md`]),
    ...FLOW_NAMES.map((n) => [`docs/architecture/flows/${n}.md`, `contracts/flows/${n}.md`])];
  let drawn = 0;
  for (const [source, page] of sources) {
    const text = f.page(page);
    const markers = [...text.matchAll(/^<!-- diagram-source: (.*) -->\n```mermaid$/gm)].map((m) => m[1]);
    assert.deepEqual(markers, fenceLine(source).map((line) => `${source}#L${line}`), page);
    const original = mermaidBlocks(readFileSync(join(ROOT, source), 'utf8').replace(/\r\n/g, '\n'));
    assert.deepEqual(mermaidBlocks(text), original, page);
    for (const block of mermaidBlocks(text)) assert.deepEqual(diagramProblems(block), [], page);
    drawn += original.length;
  }
  assert.equal(drawn, 12);
});

test('trust facts: gates linked at the commit, status, ports, edges from the verify report and the CI run', (t) => {
  const f = contractsFixture(t);
  f.generate();
  const modules = f.page('contracts/modules.md');
  assert.ok(modules.includes(`| Gates | [G1 modules](${BLOB}/tools/verify/g1-modules.ts) · [DOTNET](${BLOB}/tools/verify/dotnet-extract.ts) |`));
  assert.ok(modules.includes('| Ports checked | Node and C# |'));
  assert.ok(modules.includes('| Status | Enforced: G1 0 violations, DOTNET 0 violations in this run |'));
  assert.ok(modules.includes('| Design vs code | modules: Node 6 of 6 edges built, C# 6 of 6 edges built · lending-components: Node 15 of 16 edges built (not built yet: `patron --> dailysheet`), C# 15 of 16 edges built (not built yet: `patron --> dailysheet`) |'));
  assert.ok(modules.includes(`| CI run | [123](${RUN}) |`));
  assert.ok(modules.includes(`| Source | [\`docs/architecture/modules.md\`](${BLOB}/docs/architecture/modules.md) at \`${COMMIT}\` |`));
  assert.match(modules, /```\n\nDesign vs code in this run: Node 15 of 16 edges built \(not built yet: `patron --> dailysheet`\), C# 15 of 16 edges built \(not built yet: `patron --> dailysheet`\)\./);
  assert.ok(modules.includes('| Checks | G1 modules reads the Node source and DOTNET the C# source; each fails on a connection the code has and this diagram does not |'));
  assert.ok(modules.includes('| Flow test files | None: not a flow contract, so no test recording is compared with it |\n| CI run |'));
  assert.ok(modules.includes('\n\nEdges built counts the designed edges the code already has: the gates allow a designed edge before its code exists, but fail on a built edge that the diagram does not have.\n'));
  assert.ok(f.page('contracts/data.md').includes('data: Node not reported, C# 12 of 12 edges built'));
  const pilot = f.page('contracts/flows/place-on-hold.md');
  assert.match(pilot, /\| Checks \| A pilot flow \(`pilot: yes` in its front matter\): G5 fails when an app's flow test writes no log for it or a log that differs from the diagram \|/);
  assert.ok(pilot.includes(`| Flow test files | [Node test file](${BLOB}/apps/node/test/flows/place-on-hold.test.ts) · [C# test file](${BLOB}/apps/dotnet/tests/Library.Tests/Flows/PlaceOnHoldTests.cs) (at this commit) |`));
  assert.ok(pilot.includes('| Ports checked | Node and C# (its flow tests and G5 ran in this site workflow) |'));
  // Each app's own result, each linking the site run that produced it.
  assert.ok(pilot.includes(`| Status | Node: G5 passed in [this run](${RUN}) (the recorded log matches the diagram); C#: G5 passed in [this run](${RUN}) (the recorded log matches the diagram) |`));
  assert.ok(pilot.includes('| Design vs code | Not an edge count: G5 compares the recorded calls and event deliveries with the diagram, message by message (see Status) |'));
  assert.ok(pilot.includes(`| CI run | [123](${RUN}) (G1, G2, G3, G4, G6, G8, DOTNET and PARITY; G5 for Node and C#) |`));
  assert.doesNotMatch(pilot, /Enforced|Recorded by|flows are recorded|Not run in this site workflow:/);
  const open = f.page('contracts/flows/cancel-hold.md');
  assert.match(open, /\| Checks \| Not a pilot \(`pilot: no` in its front matter\): G5 fails on a recorded log that differs from the diagram, but not on a missing log \|/);
  assert.match(open, /\| Flow test files \| None at this commit \|/);
  assert.ok(open.includes('| Status | Node: not recorded yet (this run\'s Node flow tests wrote no log for it; G5 requires one only for a pilot flow); C#: not recorded yet (this run\'s C# flow tests wrote no log for it; G5 requires one only for a pilot flow) |'));
  // Every contract page has the same fact rows, in the same order (Cited by only where a record cites it).
  const rows = (page) => [...page.matchAll(/^\| ([A-Za-z ]+) \| /gm)].map((m) => m[1]).filter((key) => key !== 'Fact');
  const order = ['Source', 'Gates', 'Checks', 'Ports checked', 'Status', 'Design vs code', 'Flow test files', 'CI run'];
  for (const page of ['modules', 'layers', 'events', 'data', 'containers', ...FLOW_NAMES.map((n) => `flows/${n}`)]) {
    assert.deepEqual(rows(f.page(`contracts/${page}.md`)).slice(0, order.length), order, page);
  }
  // A link between contracts stays on the site; a link to another file goes to it at the commit.
  const events = f.page('contracts/events.md');
  assert.ok(events.includes('[duplicate-hold flow](flows/duplicate-hold.md)'));
  assert.ok(events.includes(`[publisher grants](${BLOB}/tools/verify/config/library.json)`));
});

test('a pilot flow with one flow test file missing shows only the file that exists, and its G5 result', (t) => {
  const f = contractsFixture(t);
  rmSync(join(f.root, 'apps/dotnet/tests/Library.Tests/Flows/PlaceOnHoldTests.cs'));
  f.generate();
  const pilot = f.page('contracts/flows/place-on-hold.md');
  assert.ok(pilot.includes(`| Flow test files | [Node test file](${BLOB}/apps/node/test/flows/place-on-hold.test.ts) (at this commit) |`));
  assert.ok(pilot.includes(`| Status | Node: G5 passed in [this run](${RUN}) (the recorded log matches the diagram); C#: G5 passed in [this run](${RUN}) (the recorded log matches the diagram) |`));
  assert.doesNotMatch(pilot, /C# test/);
  assert.match(f.page('contracts/index.md'), /\(flows\/place-on-hold\.md\) \| Pilot \(`pilot: yes`\) \| Node \| passed \| passed \|/);
});

test('C# layer-reference and table-list violations count against the contract they name', (t) => {
  const verify = VERIFY.replace('DOTNET: 0 violation(s)', 'DOTNET: 2 violation(s)').replace('PARITY skipped', [
    'DOTNET apps/dotnet/src/Library.Lending/Infrastructure/X.cs:4: layer reference not in layers: domain -> application (lending)',
    'DOTNET apps/dotnet/src/Library.Commons/Tables.cs:9: Table list lists a table not in data: ghost',
    'PARITY skipped'].join('\n'));
  const f = contractsFixture(t, verify);
  f.generate();
  assert.match(f.page('contracts/layers.md'), /\| Status \| Enforced, failing in this run: DOTNET 1 violation naming this contract's diagrams; the C# app has 1 other DOTNET violation/);
  assert.match(f.page('contracts/data.md'), /\| Status \| Enforced, failing in this run: DOTNET 1 violation naming this contract's diagrams; the C# app has 1 other DOTNET violation/);
  assert.match(f.page('contracts/events.md'), /\| Status \| Enforced: G3 0 violations in this run; the C# app has 2 other DOTNET violations/);
});

test('a pipe in a title or citing record does not break its table row', (t) => {
  const f = contractsFixture(t);
  writeFileSync(layersFile(f), layersText(f).replace('# Layers', '# Layers | tiers'));
  const record = join(f.root, 'brain/records/diagrams-are-the-contract.md');
  writeFileSync(record, `${readFileSync(record, 'utf8').replace(/^title: (.*)$/m, (m, v) => `title: ${v.replace(/"$/, ' | piped"')}`)}\nThe [layers](../../docs/architecture/layers.md).\n`);
  f.generate();
  assert.ok(f.page('contracts/index.md').includes('| [Layers \\| tiers](layers.md) | G2, DOTNET |'));
  assert.match(f.page('contracts/layers.md'), /^\| Cited by \| \[[^\n]*\\\| piped\]\(\.\.\/records\/diagrams-are-the-contract\.md\) \|$/m);
});

test('a G8 or G6 violation shows in the index Gates table, and the summary does not say "no violations"', (t) => {
  const verify = VERIFY.replace('G8: 0 violation(s)', 'G8: 1 violation(s)').replace('G6: 0 violation(s)', 'G6: 2 violation(s)')
    .replace('contracts: 13 parsed', 'contracts: 13 parsed\nG6 apps/node/src/a.ts:3: a clone\nG6 apps/node/src/b.ts:4: a clone\nG8 apps/node/src/example.ts:2: unused export');
  const f = contractsFixture(t, verify);
  f.generate();
  const index = f.page('contracts/index.md');
  assert.match(index, /^\| G6 \(Node\) \| \[`tools\/verify\/g6-clones\.ts`\]\([^)]*\) \| 2 violations \|$/m);
  assert.match(index, /^\| G8 \(Node\) \| \[`tools\/verify\/g8-standards\.ts`\]\([^)]*\) \| 1 violation \|$/m);
  assert.match(index, /^Status: all four enforced, none with a violation naming it in this run; other gates with violations in this run: G6 2 violations, G8 1 violation \(see Gates\)\. /m);
  assert.doesNotMatch(index, /with no violations in this run/);
  const clean = contractsFixture(t);
  clean.generate();
  assert.match(clean.page('contracts/index.md'), /^\| G8 \(Node\) \| [^\n]* \| 0 violations \|$/m);
});

test('a violation line with a space in its file name is counted, not ignored', (t) => {
  const spaced = 'G3 apps/node/src/late fees.ts:17: event not in events';
  const f = contractsFixture(t, `${VERIFY}\n${spaced}`);
  assert.throws(f.generate, /1 G3 violation line\(s\), but the summary counts 0/);
  const g = contractsFixture(t, `${VERIFY.replace('G3: 0 violation(s)', 'G3: 1 violation(s)')}\n${spaced}`);
  g.generate();
  assert.ok(g.page('contracts/events.md').includes('| Status | Enforced, failing in this run: G3 1 violation |'));
  for (const line of ['G3 apps/node/src/a.ts: no line number', 'G5 apps/node/src/a.ts:1: a flow', 'DOTNET something odd']) {
    assert.throws(() => parseVerify(`${VERIFY}\n${line}`), /a malformed violation line/, line);
  }
});

test('a contract diagram above the page heading fails the build, so a page never shows Enforced without its diagram', (t) => {
  const f = contractsFixture(t);
  const text = layersText(f);
  const fence = text.indexOf('```mermaid');
  const end = text.indexOf('```\n', fence + 3) + 4;
  writeFileSync(layersFile(f), text.replace('# Layers\n', '').replace(text.slice(fence, end), `${text.slice(fence, end)}\n# Layers\n`));
  assert.throws(f.generate, /layers\.md: the diagram at line \d+ is above the page heading/);
  assert.equal(existsSync(f.out), false);
});

test('a quoted label with a semicolon and a command word is text, not a statement', (t) => {
  assert.deepEqual(interactionLines(['  a["Receipt; details follow: paid"] --> b', '  c["x; link y: z"] --> d']), []);
  const f = contractsFixture(t);
  writeFileSync(layersFile(f), layersText(f).concat('\n```mermaid\nflowchart LR\n  a["Receipt; details follow: paid"] --> b\n```\n'));
  f.generate();
  assert.match(f.page('contracts/layers.md'), /Receipt; details follow: paid/);
});

test('a non-pilot flow with flow test files says only what the flag establishes', (t) => {
  const f = contractsFixture(t);
  const file = join(f.root, 'docs/architecture/flows/place-on-hold.md');
  writeFileSync(file, readFileSync(file, 'utf8').replace('pilot: yes', 'pilot: no'));
  f.generate();
  const page = f.page('contracts/flows/place-on-hold.md');
  assert.ok(page.includes('| Checks | Not a pilot (`pilot: no` in its front matter): G5 fails on a recorded log that differs from the diagram, but not on a missing log |'));
  // The report still has this flow's result: its log matched.
  assert.ok(page.includes(`| Status | Node: G5 passed in [this run](${RUN}) (the recorded log matches the diagram); C#: G5 passed in [this run](${RUN}) (the recorded log matches the diagram) |`));
  assert.ok(page.includes('[Node test file]') && page.includes('[C# test file]'));
  assert.doesNotMatch(page, /no app test|records it|nothing fails/);
});

test('flow test files come from the %% test: marker, which must be the file name', (t) => {
  const f = contractsFixture(t);
  const file = join(f.root, 'docs/architecture/flows/place-on-hold.md');
  writeFileSync(file, readFileSync(file, 'utf8').replace('%% test: place-on-hold', '%% test: duplicate-hold'));
  assert.throws(f.generate, /place-on-hold\.md: the flow diagram's third line says "%% test: duplicate-hold", not "%% test: place-on-hold"/);
  assert.equal(existsSync(f.out), false);
});

test('an indented fence marker inside a contract diagram (the verifier ends the diagram there, the site does not) fails the build', (t) => {
  // The input of the independent review's probe (review-235/mk2.mjs).
  const f = contractsFixture(t);
  const file = join(f.root, 'docs/architecture/modules.md');
  const text = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const m = /```mermaid\nflowchart LR\n  %% contract: modules\n[\s\S]*?\n```\n/.exec(text)[0];
  writeFileSync(file, text.replace(m, m.replace(/\n```\n$/, '\n    ```\n  FAKE --> NEVER_CHECKED\n```\n    ```\n')));
  assert.throws(f.generate, /docs\/architecture\/modules\.md:\d+: a fence marker inside the diagram that opens at line \d+/);
  assert.equal(existsSync(f.out), false);
});

test('a contract diagram in a tilde fence, which the verifier does not read, fails the build', (t) => {
  const f = contractsFixture(t);
  writeFileSync(layersFile(f), layersText(f).replace('```mermaid\nflowchart LR\n  %% contract: layers', '~~~mermaid\nflowchart LR\n  %% contract: layers').replace('  web --> domain\n```', '  web --> domain\n~~~'));
  assert.match(layersText(f), /^~~~mermaid$/m);
  f.options.contracts.verify = VERIFY.replace('contracts: 13 parsed', 'contracts: 12 parsed');
  assert.throws(() => writePages(f.root, f.out, COMMIT, f.options), /the site's contract diagrams differ from the verifier's: only the site: docs\/architecture\/layers\.md#L14 layers/);
  assert.equal(existsSync(f.out), false);
});

test('a compensated fence mismatch (a fake diagram only the site reads, the real one only the verifier reads) fails the build', (t) => {
  // The input of the independent review's probe (review-235/mk1.mjs): the counts stay equal, the identities do not.
  const f = contractsFixture(t);
  const file = join(f.root, 'docs/architecture/modules.md');
  const text = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const real = /```mermaid\nflowchart LR\n  %% contract: modules\n[\s\S]*?\n```\n/.exec(text)[0];
  const fake = '````mermaid\nflowchart LR\n  %% contract: modules\n  main --> catalogue\n  FAKE --> SHOWN_AS_ENFORCED\n````\n\n~~~text\n    ~~~\n' + real + '   ~~~\n';
  writeFileSync(file, text.replace(real, fake));
  assert.throws(f.generate, /the site's contract diagrams differ from the verifier's: only the site: docs\/architecture\/modules\.md#L\d+ modules; only the verifier: docs\/architecture\/modules\.md#L\d+ modules/);
  assert.equal(existsSync(f.out), false);
});

test('a sequence message from a participant named like a command is not an interaction statement', (t) => {
  assert.deepEqual(interactionLines(['  Details->>Book: Get title', '  Details ->> Book: Get title', '  Link-->>Book: ok', '  Properties ->> Book: ok']), []);
  assert.deepEqual(interactionLines(['  links Book: {"a": "https://example.com"}', '  a-->b; details Book: {"x": "y"}', '  click a "https://x"']), [0, 1, 2]);
  const f = contractsFixture(t);
  const file = join(f.root, 'docs/architecture/flows/place-on-hold.md');
  writeFileSync(file, readFileSync(file, 'utf8').replace('  actor Member\n', '  actor Member\n  participant Details\n  Details->>patron: Get title\n'));
  f.generate();
  assert.match(mermaidBlocks(f.page('contracts/flows/place-on-hold.md'))[0], /Details->>patron: Get title/);
});

test('a standalone README click line may end with a semicolon and is still dropped', (t) => {
  const f = fixture(t);
  const readme = join(f.root, 'brain/README.md');
  const text = readFileSync(readme, 'utf8').replace(/\r\n/g, '\n');
  const line = text.split('\n').find((l) => /^\s*click /.test(l));
  writeFileSync(readme, text.replace(line, `${line};`));
  f.generate();
  assert.doesNotMatch(mermaidBlocks(f.page('MAP.md'))[0], /click/);
});

test('a failing gate and a missing C# result show in the trust facts', (t) => {
  const verify = VERIFY.replace('G1: 0 violation(s)', 'G1: 2 violation(s)').replace(/^(DOTNET|PARITY).*$/gm, '').replace(/^design vs code: dotnet .*$/gm, '')
    .replace('2 designed edge(s) not built', '1 designed edge(s) not built').replace('contracts: 13 parsed', 'contracts: 13 parsed\nG1 apps/node/src/a.ts:1: one\nG1 apps/node/src/b.ts:2: two');
  const f = contractsFixture(t, verify);
  f.generate();
  const modules = f.page('contracts/modules.md');
  assert.ok(modules.includes('| Status | Enforced, failing in this run: G1 2 violations |'));
  const index = f.page('contracts/index.md');
  assert.ok(index.includes('| [Modules and components](modules.md) (failing) | G1, DOTNET |'));
  assert.match(index, /^Status: enforced; a contract marked failing has violations naming it in this run\./m);
  assert.ok(modules.includes('| Ports checked | Node only (no C# result in this run) |'));
  assert.ok(modules.includes('modules: Node 6 of 6 edges built, C# not reported'));
  assert.ok(f.page('contracts/layers.md').includes('| Status | Enforced: G2 0 violations in this run; no C# result in this run |'));
  assert.ok(f.page('contracts/flows/place-on-hold.md').includes(`| CI run | [123](${RUN}) (G1, G2, G3, G4, G6 and G8; G5 for Node and C#) |`));
});

test('a failing G5 report shows on the flow pages and the index; without a C# report, no C# result is shown', (t) => {
  const failing = FLOWS.replace('place-on-hold: matches the diagram', 'place-on-hold: does not match the diagram')
    .replace('duplicate-hold: matches the diagram', 'duplicate-hold: no log').replace('G5 node (full): passed', 'G5 node (full): failed')
    .replace('design vs tests: node flows 3/7', 'FLOWS node duplicate-hold: a pilot flow has no log\nFLOWS node place-on-hold: record 1: [x](https://evil.example/) | y\ndesign vs tests: node flows 2/7');
  const f = contractsFixture(t, VERIFY, failing);
  f.generate();
  assert.ok(f.page('contracts/flows/place-on-hold.md').includes(`| Status | Node: G5 failed in [this run](${RUN}) (the recorded log does not match the diagram); C#: G5 passed in [this run](${RUN})`));
  assert.ok(f.page('contracts/flows/duplicate-hold.md').includes(`| Status | Node: G5 failed in [this run](${RUN}) (a pilot flow with no log);`));
  const index = f.page('contracts/index.md');
  assert.match(index, /\(flows\/place-on-hold\.md\) \(failing\) \| Pilot \(`pilot: yes`\) \| Node, C# \| failed \| passed \|/);
  assert.match(index, /\(flows\/duplicate-hold\.md\) \(failing\) \| Pilot \(`pilot: yes`\) \| Node, C# \| failed \(no log\) \| passed \|/);
  assert.ok(index.includes('Node G5 failed, 2 of 7 flows recorded'));
  // A finding's text never reaches a page.
  for (const page of ['contracts/index.md', 'contracts/flows/place-on-hold.md']) assert.doesNotMatch(f.page(page), /evil|record 1/, page);
  // Only the Node report: the pages say C# has no result in this run and never claim one.
  const g = contractsFixture(t, VERIFY, NODE_FLOWS);
  g.generate();
  const page = g.page('contracts/flows/place-on-hold.md');
  assert.ok(page.includes('| Ports checked | Node (its flow tests and G5 ran in this site workflow); C#: no result in this run\'s G5 reports |'));
  assert.ok(page.includes(`| Status | Node: G5 passed in [this run](${RUN}) (the recorded log matches the diagram); C#: no result in this run's G5 reports, so none is shown |`));
  assert.ok(page.includes(`| CI run | [123](${RUN}) (G1, G2, G3, G4, G6, G8, DOTNET and PARITY; G5 for Node) |`));
  assert.ok(g.page('contracts/flows/cancel-hold.md').includes('; C#: no result in this run\'s G5 reports, so none is shown |'));
  const nodeOnly = g.page('contracts/index.md');
  assert.ok(nodeOnly.includes('This site run ran the Node flow tests and G5 on this commit: Node G5 passed, 3 of 7 flows recorded. This run\'s G5 reports have no C# result, so no page shows a C# G5 result.'));
  assert.ok(nodeOnly.includes('| Flow | Configuration | Flow test files | Node G5 in this run |\n|---|---|---|---|\n'));
  assert.match(nodeOnly, /\| G5 \(Node and C#\) \| [^\n]* \| Node G5 passed, 3 of 7 flows recorded; C#: no result in this run's G5 reports \|/);
  for (const name of FLOW_NAMES) assert.doesNotMatch(g.page(`contracts/flows/${name}.md`), /C#: (G5 passed|G5 failed|not recorded yet)/, name);
});

test('a C# violation fails only the contract whose diagram it names; the total stays at gate level', (t) => {
  const verify = VERIFY.replace('DOTNET: 0 violation(s)', 'DOTNET: 2 violation(s)').replace('PARITY skipped', [
    'DOTNET apps/dotnet/src/Library.Lending/Data.cs:7: table not in data: lending --> book',
    'DOTNET apps/dotnet/src/Library.Catalogue/X.cs:1: type X is declared in two layers (domain, application)',
    'PARITY skipped'].join('\n')).replace('dotnet data 12/12 edges built', 'dotnet data 12/12 edges built (1 not designed)');
  const f = contractsFixture(t, verify);
  f.generate();
  assert.ok(f.page('contracts/data.md').includes('| Status | Enforced, failing in this run: DOTNET 1 violation naming this contract\'s diagrams; the C# app has 1 other DOTNET violation, which names no diagram of this contract (see the Gates table on the Contracts index) |'));
  for (const name of ['modules', 'layers', 'events']) {
    const status = /\| Status \| (.*) \|/.exec(f.page(`contracts/${name}.md`))[1];
    assert.match(status, /^Enforced: G[1-3] 0 violations in this run; the C# app has 2 other DOTNET violations, which name no diagram of this contract/, name);
  }
  const index = f.page('contracts/index.md');
  assert.ok(index.includes('| [Data ownership](data.md) (failing) |'));
  assert.ok(index.includes('| [Layers](layers.md) | G2, DOTNET |'));
  assert.match(index, /\| DOTNET \(C#\) \| [^\n]* \| 2 violations \|/);
});

test('backlinks list the records whose body or cited source links to the contract', (t) => {
  const f = contractsFixture(t);
  const record = join(f.root, 'brain/records/diagrams-are-the-contract.md');
  writeFileSync(record, `${readFileSync(record, 'utf8')}\nThe [event contract](../../docs/architecture/events.md#event-flow).\n`);
  const source = join(f.root, 'brain/sources/flow-comparison.md');
  writeFileSync(source, `${readFileSync(source, 'utf8')}\nThe [pilot flow](../../docs/architecture/flows/place-on-hold.md).\n`);
  f.generate();
  assert.ok(f.page('contracts/events.md').includes('| Cited by | [Mermaid diagrams are the architecture contracts](../records/diagrams-are-the-contract.md) |'));
  assert.ok(f.page('contracts/flows/place-on-hold.md').includes('| Cited by | [Flow checks compare recorded traces with sequence diagrams](../../records/recorded-flow-comparison.md) |'));
  // A contract no record cites has no Cited by row at all.
  assert.doesNotMatch(f.page('contracts/modules.md'), /Cited by|No brain record links/);
});

// The container contract: one section of docs/architecture/README.md, checked by G1's container check, which prints
// findings only (`G1-container <file>:<line>: <message>`), no count.
const README_FILE = 'docs/architecture/README.md';
const readmeFile = (f) => join(f.root, README_FILE);
const readmeText = (f) => readFileSync(readmeFile(f), 'utf8').replace(/\r\n/g, '\n');
const containerFinding = (line, message) => `G1-container ${README_FILE}:${line}: ${message}`;

test('the containers page shows only the containers section of the README, its diagram and its trust facts', (t) => {
  const f = contractsFixture(t);
  f.generate();
  const page = f.page('contracts/containers.md');
  const [context, containers] = fenceLine(README_FILE);
  assert.match(page, /^# C4 level 2: containers$/m);
  assert.equal([...page.matchAll(/^# /gm)].length, 1);
  assert.ok(page.includes(`| Source | [\`${README_FILE}\`](${BLOB}/${README_FILE}) at \`${COMMIT}\` |`));
  assert.ok(page.includes(`| Gates | [G1 container check](${BLOB}/tools/verify/engine/containers.ts) |`));
  assert.ok(page.includes(`[\`tools/verify/config/library.json\`](${BLOB}/tools/verify/config/library.json)`));
  assert.ok(page.includes('| Status | Checked by G1 (container check); this run\'s report has no G1-container line. The check prints findings only, with no count and no line when it passes, so this is the absence of findings, not a recorded pass. In CI a finding fails the verify step and stops this build |'));
  assert.doesNotMatch(page, /Enforced|failing/i);
  assert.ok(page.includes('| Ports checked | Both apps at once: the check reads the repository (`apps/` and the configuration), not one app\'s source |'));
  assert.ok(page.includes('| Design vs code | Not an edge count: the check compares the app boxes, entry files and connections (see Checks) |'));
  assert.ok(page.includes('| Flow test files | None: not a flow contract, so no test recording is compared with it |'));
  assert.ok(page.includes(`| CI run | [123](${RUN}) |`));
  assert.doesNotMatch(page, /Cited by/);
  // Exactly the containers diagram, as written, with the marker naming its README line; not the system context.
  const readme = readmeText(f);
  assert.deepEqual(mermaidBlocks(page), mermaidBlocks(readme).filter((block) => block.includes('%% contract: containers')));
  assert.deepEqual([...page.matchAll(/^<!-- diagram-source: (.*) -->\n```mermaid$/gm)].map((m) => m[1]), [`${README_FILE}#L${containers}`]);
  assert.ok(context < containers);
  for (const block of mermaidBlocks(page)) assert.deepEqual(diagramProblems(block), []);
  assert.doesNotMatch(page, /system context|Regular patron|C4 level 3|Changing the architecture|Source layout/);
  // The section's prose comes along, with its links rewritten to the files at the build commit.
  assert.ok(page.includes('Run either implementation.'));
  assert.ok(page.includes(`[\`createLibrary\`](${BLOB}/apps/node/src/main.ts)`));
  assert.ok(page.includes(`[\`LibraryMain.CreateLibrary\`](${BLOB}/apps/dotnet/src/Library/Main.cs)`));
});

test('the index lists the container contract with its check and this run\'s result', (t) => {
  const f = contractsFixture(t);
  f.generate();
  const index = f.page('contracts/index.md');
  assert.ok(index.includes('| [C4 level 2: containers](containers.md) | G1-container | No G1-container line in the report (the check prints findings only, no count) |'));
  assert.match(index, /^\| G1-container \(Node and C#\) \| \[`tools\/verify\/engine\/containers\.ts`\]\([^)]*\) \| no finding line \(it prints findings only, no count\) \|$/m);
  assert.match(index, /^Status: all four enforced, with no violations in this run\. /m);
});

test('container findings are counted and fail the containers page, the index row and the summary', (t) => {
  const verify = `${VERIFY}\n${containerFinding(27, 'diagram shows ghost but no app ships in apps/ghost/')}\n${containerFinding(1, 'shipped app missing from diagram: apps/node')}`;
  assert.deepEqual(parseVerify(verify).containers, [
    { line: 27, message: 'diagram shows ghost but no app ships in apps/ghost/' },
    { line: 1, message: 'shipped app missing from diagram: apps/node' },
  ]);
  assert.deepEqual(parseVerify(VERIFY).containers, []);
  const f = contractsFixture(t, verify);
  f.generate();
  assert.ok(f.page('contracts/containers.md').includes(`| Status | Failing in this run: 2 G1-container findings (${README_FILE} lines 27, 1) |`));
  const index = f.page('contracts/index.md');
  assert.ok(index.includes(`| [C4 level 2: containers](containers.md) (failing) | G1-container | 2 G1-container findings (${README_FILE} lines 27, 1) |`));
  assert.match(index, /^\| G1-container \(Node and C#\) \| [^\n]* \| 2 findings \|$/m);
  assert.match(index, /^Status: all four enforced, none with a violation naming it in this run; other gates with violations in this run: G1-container 2 findings \(see Gates\)\. /m);
  assert.doesNotMatch(index, /with no violations in this run/);
  // A finding is not a G1 violation: the G1 count and the flowchart pages are unchanged.
  assert.ok(f.page('contracts/modules.md').includes('| Status | Enforced: G1 0 violations, DOTNET 0 violations in this run |'));
  const one = contractsFixture(t, `${VERIFY}\n${containerFinding(29, 'duplicate container node')}`);
  one.generate();
  assert.ok(one.page('contracts/containers.md').includes(`| Status | Failing in this run: 1 G1-container finding (${README_FILE} line 29) |`));
});

test('ADR 0009: the JAVA count and its lines are read strictly, and a Java violation shows in the Gates table', (t) => {
  const java = (n, ...lines) => `${VERIFY}\nJAVA: ${n} violation(s)\n${lines.join('\n')}`;
  const finding = 'JAVA apps/java/build.gradle:1: only the pinned build files may be in apps/java';
  assert.equal(parseVerify(java(0)).violations.get('JAVA'), 0);
  assert.equal(parseVerify(java(1, finding)).violations.get('JAVA'), 1);
  // Negative controls: a count that does not match its lines, two counts, and malformed JAVA lines refuse the report.
  assert.throws(() => parseVerify(java(0, finding)), /1 JAVA violation line\(s\), but the summary counts 0/);
  assert.throws(() => parseVerify(java(2, finding)), /1 JAVA violation line\(s\), but the summary counts 2/);
  assert.throws(() => parseVerify(java(1)), /the summary counts 1 JAVA violation\(s\), but the report lists 0/);
  assert.throws(() => parseVerify(`${VERIFY}\n${finding}`), /1 JAVA violation line\(s\), but the summary counts none/);
  assert.throws(() => parseVerify(`${java(0)}\nJAVA: 0 violation(s)`), /two JAVA counts/);
  for (const line of ['JAVA: 1 violations', 'JAVA: violation(s)', 'JAVA : 0 violation(s)']) {
    assert.throws(() => parseVerify(`${VERIFY}\n${line}`), /a malformed summary line/, line);
  }
  for (const line of ['JAVA apps/java/x.java: no line number', 'JAVA something odd']) {
    assert.throws(() => parseVerify(`${java(0)}\n${line}`), /a malformed violation line/, line);
  }
  const f = contractsFixture(t, java(1, finding));
  f.generate();
  const index = f.page('contracts/index.md');
  assert.match(index, /^\| JAVA \(Java\) \| \[`tools\/verify\/engine\/java-build\.ts`\]\([^)]*\) \| 1 violation \|$/m);
  assert.match(index, /other gates with violations in this run: JAVA 1 violation \(see Gates\)/);
});

test('a malformed G1-container line refuses the report; a finding\'s message carries nothing onto the page', (t) => {
  for (const line of [`G1-container ${README_FILE}:0: zero`, `G1-container ${README_FILE}:x: no number`, 'G1-container: no file', `G1-container  ${README_FILE}:3: two spaces`, `G1-containers ${README_FILE}:3: other rule`]) {
    assert.throws(() => parseVerify(`${VERIFY}\n${line}`), /a malformed container finding|a container finding in/, line);
  }
  const f = contractsFixture(t, `${VERIFY}\n${containerFinding(27, '[click](https://evil.example/) | broken')}`);
  f.generate();
  for (const page of ['contracts/containers.md', 'contracts/index.md']) assert.doesNotMatch(f.page(page), /evil\.example/, page);
});

test('the containers section must hold its diagram alone; the README must hold exactly one containers contract', (t) => {
  const f = contractsFixture(t);
  writeFileSync(readmeFile(f), readmeText(f).replace('Open [`createLibrary`]', '```mermaid\nflowchart LR\n  %% contract: modules\n  a --> b\n```\n\nOpen [`createLibrary`]'));
  f.options.contracts.verify = VERIFY.replace('contracts: 13 parsed', 'contracts: 14 parsed');
  assert.throws(() => writePages(f.root, f.out, COMMIT, f.options), /docs\/architecture\/README\.md: the containers section also holds the diagram at line \d+/);
  assert.equal(existsSync(f.out), false);
  const g = contractsFixture(t);
  writeFileSync(readmeFile(g), readmeText(g).replace('  %% contract: containers\n', ''));
  g.options.contracts.verify = VERIFY.replace('contracts: 13 parsed', 'contracts: 12 parsed');
  assert.throws(() => writePages(g.root, g.out, COMMIT, g.options), /docs\/architecture\/README\.md: expected one containers contract diagram, found 0/);
  assert.equal(existsSync(g.out), false);
  // A heading inside a fence does not end the section.
  const h = contractsFixture(t);
  writeFileSync(readmeFile(h), readmeText(h).replace('Open [`createLibrary`]', '```text\n## not a heading\n```\n\nOpen [`createLibrary`]'));
  h.generate();
  assert.ok(h.page('contracts/containers.md').includes('## not a heading\n```\n\nOpen'));
});

test('a record that links to docs/architecture/README.md is listed as citing the container contract', (t) => {
  const f = contractsFixture(t);
  const record = join(f.root, 'brain/records/diagrams-are-the-contract.md');
  writeFileSync(record, `${readFileSync(record, 'utf8')}\nThe [container view](../../docs/architecture/README.md#c4-level-2-containers).\n`);
  f.generate();
  assert.ok(f.page('contracts/containers.md').includes('| Cited by | [Mermaid diagrams are the architecture contracts](../records/diagrams-are-the-contract.md) |'));
  // The link itself still leads to the file at the build commit: the page shows only one section of it.
  assert.ok(f.page('records/diagrams-are-the-contract.md').includes(`(${BLOB}/docs/architecture/README.md#c4-level-2-containers)`));
});

test('the sections stay out of the map: the home page gains one link to each, every other brain page is unchanged', (t) => {
  const plain = fixture(t);
  const withContracts = contractsFixture(t);
  const before = plain.generate();
  const after = withContracts.generate();
  assert.deepEqual(after.filter((file) => !file.startsWith('contracts/') && !file.startsWith('docs/')), before);
  for (const file of before.filter((p) => p !== 'MAP.md')) assert.equal(withContracts.page(file), plain.page(file), file);
  const home = withContracts.page('MAP.md');
  const line = home.split('\n').find((l) => l.includes('](contracts/index.md)'));
  const docsLine = home.split('\n').find((l) => l.includes('](docs/index.md)'));
  assert.ok(line);
  assert.ok(docsLine);
  assert.equal(home.replace(`${line}\n\n`, '').replace(`${docsLine}\n\n`, ''), plain.page('MAP.md'));
  assert.doesNotMatch(home.replace(line, '').replace(docsLine, ''), /\]\((?:contracts|docs)\//);
  assert.equal([...home.matchAll(/^- \[/gm)].length, 13);
});

const layersFile = (f) => join(f.root, 'docs/architecture/layers.md');
const layersText = (f) => readFileSync(layersFile(f), 'utf8').replace(/\r\n/g, '\n');

for (const [name, statement] of [
  ['a click line', '  click web "https://example.com"'],
  ['a click after a semicolon', '  web --> domain; click web "https://example.com"'],
  ['a click with a callback after a semicolon', '  web --> domain ;click web call cb()'],
  ['an actor menu after a semicolon', '  web --> domain; link web: Home @ https://example.com'],
  ['a click inside a label', '  web["click me"] --> domain'],
]) {
  test(`a contract diagram with ${name} fails the build; the site does not strip it`, (t) => {
    const f = contractsFixture(t);
    writeFileSync(layersFile(f), layersText(f).replace('  web --> domain\n', `  web --> domain\n${statement}\n`));
    assert.throws(f.generate, /docs\/architecture\/layers\.md:\d+: an interaction statement/);
    assert.equal(existsSync(f.out), false);
  });
}

test('a README diagram with a click after a semicolon fails the build; standalone click lines are still dropped', (t) => {
  const f = fixture(t);
  const readme = join(f.root, 'brain/README.md');
  writeFileSync(readme, readFileSync(readme, 'utf8').replace('flowchart TD', 'flowchart TD\n    decision --> review; click decision "https://example.com"'));
  assert.throws(f.generate, /brain\/README\.md: line \d+: an interaction statement/);
  assert.throws(() => withoutClicks('```mermaid\nflowchart TD\n  a --> b;click a call x()\n```'), /an interaction statement/);
});

test('a diagram the kit refuses is linked on GitHub with a fixed line, not drawn, and its text adds no link', (t) => {
  const f = contractsFixture(t);
  const text = layersText(f).concat('\n```mermaid\nstateDiagram-v2 [x](https://evil.example/)\n  [*] --> a\n```\n');
  writeFileSync(layersFile(f), text);
  const refusedAt = text.split('\n').lastIndexOf('```mermaid') + 1;
  f.generate();
  const page = f.page('contracts/layers.md');
  assert.equal(mermaidBlocks(page).length, 1);
  const fallback = page.split('\n').find((line) => line.includes('not drawn on this site'));
  assert.equal(fallback, `*This diagram is not drawn on this site, because the site kit refuses it. [Shown on GitHub](${BLOB}/docs/architecture/layers.md#L${refusedAt}).*`);
  assert.doesNotMatch(page, /evil\.example|stateDiagram/);
  assert.match(f.page('contracts/index.md'), new RegExp(`\\(lines ${refusedAt} not drawn\\)`));
});

test('an unmarked diagram is drawn as an illustration that no gate checks', (t) => {
  const f = contractsFixture(t);
  writeFileSync(layersFile(f), layersText(f).concat('\n```mermaid\nflowchart LR\n  a --> b\n```\n'));
  f.generate();
  const page = f.page('contracts/layers.md');
  assert.equal(mermaidBlocks(page).length, 2);
  assert.match(page, /```\n\n\*An illustration, not a contract: no gate checks this diagram\.\*\n/);
});

for (const [name, change, inventory, error] of [
  ['a removed contract marker', (text) => text.replace('  %% contract: lending-components\n', ''), 12, /modules\.md: expected the contract diagrams lending-components, modules, found modules/],
  ['a contract marker on another diagram', (text) => text.replace('  %% contract: lending-components\n', '  %% contract: layers\n'), 13, /modules\.md: expected the contract diagrams lending-components, modules, found layers, modules/],
  ['a repeated contract marker', (text) => text.replace('  %% contract: lending-components\n', '  %% contract: modules\n'), 13, /modules\.md: expected the contract diagrams lending-components, modules, found modules, modules/],
  ['a marker below the second line', (text) => text.replace('  %% contract: lending-components\n', '').replace(/(%% contract: modules\n[^\n]*\n)/, '$1  %% contract: lending-components\n'), 12, /not its second line/],
]) {
  test(`a contract file with ${name} fails the build, even with a valid report`, (t) => {
    const f = contractsFixture(t);
    const file = join(f.root, 'docs/architecture/modules.md');
    writeFileSync(file, change(readFileSync(file, 'utf8').replace(/\r\n/g, '\n')));
    // The report's inventory follows the files (as the verifier would count them), so only the marker check refuses.
    f.options.contracts.verify = VERIFY.replace('contracts: 13 parsed', `contracts: ${inventory} parsed`);
    assert.throws(() => writePages(f.root, f.out, COMMIT, f.options), error);
    assert.equal(existsSync(f.out), false);
  });
}

test('a link in a contract heading follows the link policy, through the content gate too', (t) => {
  const f = contractsFixture(t);
  writeFileSync(layersFile(f), layersText(f).replace('# Layers', '# Layers of the [domain](../../README.md)'));
  f.generate();
  const page = f.page('contracts/layers.md');
  assert.ok(page.includes(`# Layers of the [domain](${BLOB}/README.md)`));
  assert.ok(f.page('contracts/index.md').includes('| [Layers of the domain](layers.md) |'));
  const out = join(f.root, 'content');
  runGate(f.out, out, JSON.parse(readFileSync(join(ROOT, 'brain-site/folders.json'), 'utf8')),
    { site: JSON.parse(readFileSync(join(ROOT, 'brain-site/site.json'), 'utf8')), diagramsDir: join(f.root, 'diagrams'), revision: COMMIT });
  assert.ok(readFileSync(join(out, 'contracts/layers.md'), 'utf8').includes(`# Layers of the [domain](${BLOB}/README.md)`));

  const g = contractsFixture(t);
  writeFileSync(layersFile(g), layersText(g).replace('# Layers', '# Layers of the [domain](http://example.com/)'));
  assert.throws(g.generate, /expected an HTTPS or relative link: http:\/\/example\.com\//);
  assert.equal(existsSync(g.out), false);
});

test('two flows with the same file name in different folders fail the build', (t) => {
  const f = contractsFixture(t);
  mkdirSync(join(f.root, 'docs/architecture/flows/more'));
  cpSync(join(f.root, 'docs/architecture/flows/cancel-hold.md'), join(f.root, 'docs/architecture/flows/more/cancel-hold.md'));
  f.options.contracts.verify = VERIFY.replace('contracts: 13 parsed', 'contracts: 14 parsed');
  assert.throws(() => writePages(f.root, f.out, COMMIT, f.options), /two flows share the page name cancel-hold/);
  assert.equal(existsSync(f.out), false);
});

test('a backtick fence opener with a backtick in its info string fails the build (CommonMark reads it as prose)', (t) => {
  const f = contractsFixture(t);
  writeFileSync(layersFile(f), layersText(f).concat('\n```x`y\n<b>bold</b>\n```\n'));
  assert.throws(f.generate, /a backtick fence with a backtick in its info string/);
  const g = fixture(t);
  writeFileSync(join(g.root, 'brain/sources/library-commons.md'), '# Source\n\n``` a`b\n<i>x</i>\n');
  assert.throws(g.generate, /a backtick fence with a backtick in its info string/);
  // Inside a fence such a line is content, and a tilde fence may have a backtick in its info string.
  const h = fixture(t);
  writeFileSync(join(h.root, 'brain/sources/library-commons.md'), '# Source\n\n~~~ a`b\n``` c`d\n~~~\n');
  h.generate();
});

for (const [name, contracts, error] of [
  ['no verify result', { runUrl: RUN }, /needs the verify result/],
  ['an incomplete verify result', { verify: VERIFY.replace(/^G1.*$/m, ''), runUrl: RUN }, /not a complete run: no G1 count/],
  ['a verify result of another tool', { verify: 'ok\n', runUrl: RUN }, /not a complete run: no "contracts: N parsed" line/],
  ['no run URL', { verify: VERIFY }, /needs this run's URL/],
  ['a run URL that is not a GitHub Actions run', { verify: VERIFY, runUrl: 'https://example.com/runs/1' }, /needs this run's URL/],
  ['a run URL of another repository', { verify: VERIFY, runUrl: 'https://github.com/someone/else/actions/runs/123' }, /not a run of dashecorp\/diagram-contracts/],
  ['another expected repository', { verify: VERIFY, runUrl: RUN, repository: 'someone/else' }, /built for dashecorp\/diagram-contracts, not someone\/else/],
  ['a zero-contract inventory', { verify: 'contracts: 0 parsed\nG1: 0 violation(s); G2: 0 violation(s); G3: 0 violation(s); G4: 0 violation(s)\n', runUrl: RUN }, /"contracts: N parsed" with N above zero/],
  ['an inventory that does not match docs/architecture/', { verify: VERIFY.replace('13 parsed', '12 parsed'), runUrl: RUN }, /parsed 12 contracts; docs\/architecture\/ has 13/],
  ['a report truncated after the Node summary', { verify: VERIFY.split('\n').slice(0, 2).join('\n'), runUrl: RUN }, /no edge row for Node:modules/],
  ['a report truncated in the C# rows', { verify: VERIFY.split('\n').filter((l) => !l.includes('dotnet data')).join('\n'), runUrl: RUN }, /no edge row for C#:data/],
  ['C# rows without the C# summary', { verify: VERIFY.replace(/^DOTNET.*$/m, ''), runUrl: RUN }, /C# rows without the C# summary/],
  ['a second, conflicting G1 count', { verify: `${VERIFY}\nG1: 2 violation(s); G2: 0 violation(s); G3: 0 violation(s); G4: 0 violation(s); G6: 0 violation(s); G8: 0 violation(s)`, runUrl: RUN }, /two G1 counts/],
  ['a later zero after a failing count', { verify: VERIFY.replace('G1: 0 violation(s)', 'G1: 1 violation(s)').concat('\nG1: 0 violation(s); G2: 0 violation(s); G3: 0 violation(s); G4: 0 violation(s); G6: 0 violation(s); G8: 0 violation(s)'), runUrl: RUN }, /two G1 counts/],
  ['a summary without G6 and G8', { verify: VERIFY.replace('; G6: 0 violation(s); G8: 0 violation(s)', ''), runUrl: RUN }, /a malformed summary line/],
  ['a second DOTNET line of another form', { verify: `${VERIFY}\nDOTNET: result unavailable`, runUrl: RUN }, /a malformed summary line: "DOTNET: result unavailable"/],
  ['a PARITY count without its discrepancy records', { verify: VERIFY.replace('PARITY: 0 violation(s)', 'PARITY: 2 violation(s)'), runUrl: RUN }, /the summary counts 2 PARITY violation\(s\), but the report lists 0/],
  ['a C# summary without the PARITY skipped line', { verify: VERIFY.replace(/^PARITY skipped.*$/m, ''), runUrl: RUN }, /0 PARITY "skipped" lines/],
  ['ports that disagree on a diagram\'s design', { verify: VERIFY.replace('dotnet modules 6/6', 'dotnet modules 6/9'), runUrl: RUN }, /modules: Node counts 6 designed edges, C# 9/],
  ['a C# undesigned edge with no DOTNET violation naming it', { verify: VERIFY.replace('dotnet events 26/26 edges built', 'dotnet events 26/26 edges built (1 not designed)'), runUrl: RUN }, /C#:events: 1 not designed, but 0 DOTNET edge violation\(s\) name it/],
  ['a container finding without a line number', { verify: `${VERIFY}\nG1-container docs/architecture/README.md: two configured entry points for node`, runUrl: RUN }, /a malformed container finding: "G1-container/],
  ['a container finding with no message', { verify: `${VERIFY}\nG1-container docs/architecture/README.md:27: `, runUrl: RUN }, /a malformed container finding/],
  ['a container finding in another file', { verify: `${VERIFY}\nG1-container docs/architecture/modules.md:3: duplicate container node`, runUrl: RUN }, /a container finding in docs\/architecture\/modules\.md, not docs\/architecture\/README\.md/],
  ['another rule ID line', { verify: `${VERIFY}\nG1-cycle apps/node/src/a.ts:1: a cycle`, runUrl: RUN }, /a malformed container finding: "G1-cycle/],
  ['a --without note', { verify: `${VERIFY}\n--without worker: dropped 0 violation(s) of worker rules`, runUrl: RUN }, /a line the report does not have: "--without/],
  ['an error line', { verify: `${VERIFY}\nError: something broke`, runUrl: RUN }, /a line the report does not have: "Error: something broke"/],
  ['a whitespace-only line', { verify: `${VERIFY}\n   `, runUrl: RUN }, /a line the report does not have/],
  ['a Node undesigned edge with its gate at zero', { verify: VERIFY.replace('design vs code: events 26/26 edges built', 'design vs code: events 26/26 edges built (1 not designed)'), runUrl: RUN }, /Node:events: 1 not designed, but G3 counts 0/],
  ['a duplicate edge row', { verify: `${VERIFY}\ndesign vs code: modules 42/6 edges built`, runUrl: RUN }, /two edge rows for Node:modules|42 built of 6/],
  ['a repeated identical edge row', { verify: `${VERIFY}\ndesign vs code: modules 6/6 edges built`, runUrl: RUN }, /two edge rows for Node:modules/],
  ['more built than designed', { verify: VERIFY.replace('modules 6/6', 'modules 7/6'), runUrl: RUN }, /Node:modules: 7 built of 6 designed/],
  ['a malformed edge row', { verify: VERIFY.replace('design vs code: events 26/26 edges built', 'design vs code: events 26 of 26 edges built'), runUrl: RUN }, /a malformed edge row/],
  ['an edge row the verifier does not report', { verify: `${VERIFY}\ndesign vs code: layers 4/5 edges built`, runUrl: RUN }, /edge row for Node:layers, which the verifier does not report/],
  ['a malformed summary line', { verify: VERIFY.replace('DOTNET: 0 violation(s); PARITY: 0 violation(s)', 'DOTNET: 0 violation(s)'), runUrl: RUN }, /a malformed summary line/],
  ['violation lines the summary does not count', { verify: `${VERIFY}\nG2 apps/node/src/a.ts:1: an import`, runUrl: RUN }, /1 G2 violation line\(s\), but the summary counts 0/],
  ['a summary count without its violation lines', { verify: VERIFY.replace('G3: 0 violation(s)', 'G3: 1 violation(s)'), runUrl: RUN }, /the summary counts 1 G3 violation\(s\), but the report lists 0/],
  ['no Docs Standard count', { verify: VERIFY.replace(/^DOCS: .*$/m, ''), runUrl: RUN }, /no DOCS count/],
  ['a second Docs Standard count', { verify: `${VERIFY}\nDOCS: 0 violation(s) in 64 page(s)`, runUrl: RUN }, /two DOCS counts/],
  ['a malformed Docs Standard count', { verify: VERIFY.replace(/in [0-9]+ page\(s\)/, 'in 0 page(s)'), runUrl: RUN }, /a malformed summary line: "DOCS: /],
  ['a Docs Standard count over other pages', { verify: VERIFY.replace(/in [0-9]+ page\(s\)/, 'in 9999 page(s)'), runUrl: RUN }, /its Docs Standard check covered 9999 pages; the Docs Standard covers [0-9]+ at this commit/],
  ['a Docs Standard line the count does not include', { verify: `${VERIFY}\nDOCS docs/x.md:1: no front matter: add title, kind, status and owner`, runUrl: RUN }, /the DOCS count is 0, but the report lists 1 DOCS line/],
  ['a malformed Docs Standard line', { verify: `${VERIFY}\nDOCS docs/x.md: no line`, runUrl: RUN }, /a malformed violation line: "DOCS /],
  ['two inventory lines', { verify: `${VERIFY}\ncontracts: 13 parsed`, runUrl: RUN }, /2 "contracts:" lines/],
  ['no G5 report', { verify: VERIFY, flows: undefined, runUrl: RUN }, /needs the G5 report of this run \(--flows\)/],
  ['no count of edges not built', { verify: VERIFY.replace(/^design vs code: 2 designed.*$/m, ''), runUrl: RUN }, /no count of designed edges not built \(tools\/verify\/not-built\.ts did not run\)/],
  ['a not-built count that differs from the named edges', { verify: VERIFY.replace('2 designed edge(s)', '3 designed edge(s)'), runUrl: RUN }, /the not-built count is 3, but the report names 2 edge/],
  ['an edge row whose unbuilt edges are not named', { verify: VERIFY.replace(/^design vs code: dotnet lending-components not built.*$/m, '').replace('2 designed edge(s)', '1 designed edge(s)'), runUrl: RUN }, /C#:lending-components: 15 of 16 edges built, but the report names 0 designed edge/],
  ['an unbuilt edge named twice', { verify: `${VERIFY.replace('2 designed edge(s)', '3 designed edge(s)')}\ndesign vs code: lending-components not built: patron --> dailysheet`, runUrl: RUN }, /Node:lending-components: the edge patron --> dailysheet is named twice/],
  ['an unbuilt edge of a diagram with no edge row', { verify: `${VERIFY.replace('2 designed edge(s)', '3 designed edge(s)')}\ndesign vs code: layers not built: domain --> web`, runUrl: RUN }, /edges named as not built for Node:layers, which has no edge row/],
  ['a malformed unbuilt edge line', { verify: VERIFY.replace('not built: patron --> dailysheet', 'not built: patron'), runUrl: RUN }, /a malformed edge row/],
  ['a G5 report without the Node verdict', { verify: VERIFY, flows: FLOWS.replace('G5 node (full): passed\n', ''), runUrl: RUN }, /G5 report is not a complete run: no node verdict/],
  ['a G5 report without a flow', { verify: VERIFY, flows: FLOWS.replace('G5 node cancel-hold: no log\n', ''), runUrl: RUN }, /no node result for cancel-hold/],
  ['a G5 result for a flow no file names', { verify: VERIFY, flows: `${FLOWS}G5 node lend-a-unicorn: matches the diagram\n`, runUrl: RUN }, /a result for lend-a-unicorn, which no flow file names/],
  ['two G5 results for one flow', { verify: VERIFY, flows: `${FLOWS}G5 node cancel-hold: no log\n`, runUrl: RUN }, /two node results for cancel-hold/],
  ['a passed verdict with a pilot flow that has no log', { verify: VERIFY, flows: FLOWS.replace('place-on-hold: matches the diagram', 'place-on-hold: no log'), runUrl: RUN }, /node passed, but place-on-hold failed/],
  ['a passed verdict with a differing non-pilot log', { verify: VERIFY, flows: FLOWS.replace('cancel-hold: no log', 'cancel-hold: does not match the diagram'), runUrl: RUN }, /node passed, but cancel-hold failed/],
  ['C# G5 results without a C# verdict', { verify: VERIFY, flows: `${NODE_FLOWS}G5 dotnet cancel-hold: no log\n`, runUrl: RUN }, /dotnet results without a dotnet verdict/],
  ['the C# G5 report twice', { verify: VERIFY, flows: `${FLOWS}${FLOWS.slice(NODE_FLOWS.length)}`, runUrl: RUN }, /two dotnet "design vs tests" lines/],
  ['a G5 verdict in another comparison mode', { verify: VERIFY, flows: FLOWS.replace('G5 node (full): passed', 'G5 node (from-use-case): passed'), runUrl: RUN }, /the node verdict is in mode from-use-case, not full/],
  ['a G5 verdict that names no comparison mode', { verify: VERIFY, flows: FLOWS.replace('G5 node (full): passed', 'G5 node: passed'), runUrl: RUN }, /the node verdict names no comparison mode, not full/],
  ['a G5 report without its count line', { verify: VERIFY, flows: FLOWS.replace('design vs tests: node flows 3/7\n', ''), runUrl: RUN }, /no "design vs tests: node flows" line/],
  ['a G5 count that disagrees with the results', { verify: VERIFY, flows: FLOWS.replace('node flows 3/7', 'node flows 4/7'), runUrl: RUN }, /"design vs tests: node flows 4\/7", but 3 of 7 flows have a log/],
  ['a passed verdict with a FLOWS finding', { verify: VERIFY, flows: `FLOWS node notes.txt: not a flow log\n${FLOWS}`, runUrl: RUN }, /node passed, but the report has 1 FLOWS finding/],
  ['a failed verdict with no FLOWS finding', { verify: VERIFY, flows: FLOWS.replace('G5 node (full): passed', 'G5 node (full): failed'), runUrl: RUN }, /node failed, but the report has no FLOWS finding/],
  ['another line in the G5 report', { verify: VERIFY, flows: `${FLOWS}flows: usage\n`, runUrl: RUN }, /G5 report is not a complete run: a line the report does not have/],
  ['Node gates that did not run', { verify: VERIFY.replace(/^G1: .*$/m, 'G1, G2, G3, G4: src/ does not exist yet; nothing to check'), runUrl: RUN }, /the Node gates did not run/],
]) {
  test(`the Contracts section with ${name} fails before any page is written`, (t) => {
    const f = contractsFixture(t);
    assert.throws(() => writePages(f.root, f.out, COMMIT, { contracts: { flows: FLOWS, ...contracts } }), error);
    assert.equal(existsSync(f.out), false);
  });
}

test('the verify report parser reads gate counts and edges per port, and nothing else', () => {
  const verify = VERIFY.replace('G1: 0 violation(s)', 'G1: 1 violation(s)')
    .replace('contracts: 13 parsed', 'contracts: 13 parsed\nG1 apps/node/src/a.ts:1: G2: 9 violation(s) in a message');
  const { contracts, violations, edges } = parseVerify(`${verify}\n`, { contracts: 13 });
  assert.throws(() => parseVerify(`${verify}\nsome other tool's line\n`), /a line the report does not have: "some other tool's line"/);
  assert.equal(contracts, 13);
  assert.deepEqual(Object.fromEntries(violations), { G1: 1, G2: 0, G3: 0, G4: 0, G6: 0, G8: 0, DOTNET: 0, PARITY: 0 });
  assert.deepEqual(edges.get('Node:lending-components'), { built: 15, designed: 16, notDesigned: 0, notBuilt: ['patron --> dailysheet'] });
  assert.deepEqual(edges.get('C#:data'), { built: 12, designed: 12, notDesigned: 0, notBuilt: [] });
  assert.equal(edges.has('Node:data'), false);
  // An edge the code has and the diagram does not is a violation of the diagram's gate (Node events: G3).
  const undesigned = VERIFY.replace('G3: 0 violation(s)', 'G3: 1 violation(s)')
    .replace('design vs code: events 26/26 edges built', 'G3 apps/node/src/a.ts:1: an event not in the diagram\ndesign vs code: events 26/26 edges built (1 not designed)');
  assert.deepEqual(parseVerify(undesigned).edges.get('Node:events'), { built: 26, designed: 26, notDesigned: 1, notBuilt: [] });
  assert.throws(() => parseVerify(VERIFY.replace('events 26/26 edges built', 'events 26/26 edges built (1 not designed)')), /Node:events: 1 not designed, but G3 counts 0/);
  assert.throws(() => parseVerify(VERIFY.replace('events 26/26 edges built', 'events 26/26 edges built (0 not designed)')), /a malformed edge row/);
});

test('through the site kit content gate, the contract pages carry their own tag and name docs/architecture in each caption', (t) => {
  const f = contractsFixture(t);
  const files = f.generate();
  const site = JSON.parse(readFileSync(join(ROOT, 'brain-site/site.json'), 'utf8'));
  const allow = JSON.parse(readFileSync(join(ROOT, 'brain-site/folders.json'), 'utf8'));
  const out = join(f.root, 'content');
  const diagrams = join(f.root, 'diagrams');
  runGate(f.out, out, allow, { site, diagramsDir: diagrams, revision: COMMIT });
  const modules = readFileSync(join(out, 'contracts/modules.md'), 'utf8');
  assert.match(modules, /^---\ntitle: "Modules and components"\ntags: \["contracts"\]\n---\n/);
  const [first, second] = fenceLine('docs/architecture/modules.md');
  assert.ok(modules.includes(`Diagram source: \`docs/architecture/modules.md\`, line ${first} at revision \`${COMMIT}\``));
  assert.ok(modules.includes(`Diagram source: \`docs/architecture/modules.md\`, line ${second} at revision \`${COMMIT}\``));
  assert.match(readFileSync(join(out, 'records/sqlite-pins.md'), 'utf8'), /^---\ntitle: .*\ntags: \["records"\]\n---\n/);
  const list = Object.values(JSON.parse(readFileSync(join(diagrams, 'diagrams.json'), 'utf8')).diagrams);
  // Each mermaid diagram of docs/architecture/ once: the contract pages and the Docs pages draw the same diagrams.
  const architecture = markdownTree('docs/architecture').flatMap((file) => fenceLine(file).map((line) => `${file}:${line}`));
  assert.deepEqual(list.filter(({ file }) => file.startsWith('docs/architecture/')).map(({ file, line }) => `${file}:${line}`).sort(), architecture.sort());
  assert.equal(files.length, 41 + standardPages(ROOT).length + 1);
  const containers = readFileSync(join(out, 'contracts/containers.md'), 'utf8');
  assert.match(containers, /^---\ntitle: "C4 level 2: containers"\ntags: \["contracts"\]\n---\n/);
  assert.ok(containers.includes(`Diagram source: \`docs/architecture/README.md\`, line ${fenceLine('docs/architecture/README.md')[1]} at revision \`${COMMIT}\``));
  // Kit 1.4.6: no caption carries the 1.4.4 links to the bare SVG files.
  for (const page of [modules, containers]) assert.doesNotMatch(page, /\[Open full size\]/);
});

test('every Contracts page has the public navigation and every link is local or absolute HTTPS', (t) => {
  const f = contractsFixture(t);
  const files = f.generate();
  const published = new Set([...files.filter((file) => file !== 'MAP.md'), 'index.md']);
  for (const file of files.filter((p) => p.startsWith('contracts/') || p === 'MAP.md')) {
    const page = f.page(file);
    assert.ok(page.startsWith(`${NAV}\n\n`), file);
    const prose = page.replace(/^```[^\n]*\n[\s\S]*?^```$/gm, '');
    for (const [, target] of prose.matchAll(/\]\(\s*([^\s)]+)\)/g)) {
      if (target.startsWith('https://')) continue;
      assert.doesNotMatch(target, /^(?:\/|[a-z][a-z0-9+.-]*:)/i);
      const path = target.split(/[?#]/, 1)[0];
      if (path) assert.ok(published.has(posix.join(posix.dirname(file), path)), `${file} links to ${target}`);
    }
  }
});

// site.yml's contracts-dotnet job builds and tests the C# app exactly as ci.yml's dotnet job does: the same job
// environment and, byte for byte, the same steps from the build-file gate to the Test step (the reviewed SDK and the 15
// reviewed packages with their hashes, the native SQLite hash, the exact test count). ci.yml's live hold is left out.
const DOTNET_STEPS = [
  'Gate the .NET build files before any dotnet command (C8, D30, D31)',
  'Install the reviewed .NET SDK 10.0.404 (SHA-512-checked tarball)',
  'Fetch exactly the 15 reviewed packages (SHA-512 each) into the build files\' local feed',
  'Build (C5\'s command line, locked restore, nothing found above apps/dotnet)',
  'The reviewed native SQLite 3.54.0 is the one built in (6.2.4)',
  'Test (MSTest on MTP with dotnet exec; the exact count from tools/verify/expected-tests.json)',
];
function workflowJob(workflow, job) {
  const lines = readFileSync(join(ROOT, '.github/workflows', workflow), 'utf8').split('\n');
  const start = lines.indexOf(`  ${job}:`);
  assert.ok(start >= 0, `${workflow} has no job ${job}`);
  const end = lines.findIndex((line, i) => i > start && /^ {2}[a-z]/.test(line));
  return lines.slice(start, end === -1 ? undefined : end);
}
const jobEnv = (lines) => lines.slice(lines.indexOf('    env:'), lines.indexOf('    steps:')).join('\n');
function stepOf(lines, name) {
  const start = lines.indexOf(`      - name: ${name}`);
  assert.ok(start >= 0, name);
  return lines.slice(start, lines.indexOf('', start)).join('\n');
}

test('site.yml runs the C# tests and C# G5 with ci.yml\'s dotnet steps, pins and hashes', () => {
  const ci = workflowJob('ci.yml', 'dotnet');
  const site = workflowJob('site.yml', 'contracts-dotnet');
  assert.ok(jobEnv(ci).includes('DOTNET_CLI_TELEMETRY_OPTOUT'));
  assert.equal(jobEnv(site), jobEnv(ci));
  // Exactly these job keys: no environment, container, services or anything else that could add secrets or a host.
  assert.deepEqual(site.filter((line) => /^ {4}[a-z-]+:/.test(line)).map((line) => line.trim().split(':')[0]),
    ['name', 'runs-on', 'timeout-minutes', 'permissions', 'env', 'steps']);
  for (const key of ['    runs-on:', '    timeout-minutes:']) assert.equal(site.find((line) => line.startsWith(key)), ci.find((line) => line.startsWith(key)), key);
  // ci.yml's checkout and Node setup have no name; site.yml's do. The action pins and their `with:` blocks are the same.
  for (const [action, name] of [['actions/checkout@', 'Check out'], ['actions/setup-node@', 'Set up Node 24']]) {
    const start = ci.findIndex((line) => line.startsWith(`      - uses: ${action}`));
    assert.ok(start >= 0, action);
    const unnamed = ci.slice(start, ci.indexOf('', start)).join('\n').replace('      - uses: ', '        uses: ');
    assert.equal(stepOf(site, name).split('\n').slice(1).join('\n'), unnamed, name);
  }
  for (const name of DOTNET_STEPS) assert.equal(stepOf(site, name), stepOf(ci, name), name);
  assert.deepEqual(site.filter((line) => line.startsWith('      - name: ')).map((line) => line.slice('      - name: '.length)), [
    'Check out', 'Set up Node 24', ...DOTNET_STEPS, 'The C# tests left the checkout unchanged',
    'Flows (G5, C#), with the per-flow report', 'Upload the C# G5 report',
  ]);
  // Read-only contents and nothing else, a checkout without credentials, and no secret.
  const permissions = site.indexOf('    permissions:');
  assert.deepEqual(site.slice(permissions + 1, permissions + 3), ['      contents: read', '    env:']);
  assert.ok(site.includes('          persist-credentials: false'));
  assert.doesNotMatch(site.join('\n'), /secrets\./);
  assert.ok(stepOf(site, 'The C# tests left the checkout unchanged').endsWith('test "$(git_clean status --porcelain)" = "?? .reviewed-nuget-feed/"'));
  assert.ok(stepOf(site, 'Flows (G5, C#), with the per-flow report').includes('tools/verify/flows.ts --logs "$RUNNER_TEMP/tmp/library-flow-logs" --app dotnet=full --report'));
  // The page step gets both apps' reports.
  assert.ok(workflowJob('site.yml', 'gather').some((line) => line.includes('--flows "$RUNNER_TEMP/verify/flows.txt" --flows "$RUNNER_TEMP/verify/flows-dotnet.txt"')));
});

// The Docs section (issue #292): built with the Contracts section from the same verify report and run.
const docsOf = (f) => docsInventory(f.root);
// The page's own Evidence row: in its facts table, not a row of the doc's text below it.
const evidenceRow = (page) => {
  const lines = page.split('\n');
  const facts = lines.slice(lines.indexOf('| Fact | Value |'), lines.findIndex((line) => line.startsWith('| CI run | ')));
  return facts.find((line) => line.startsWith('| Evidence | '));
};
const docPageOf = (file) => (file.startsWith('docs/') ? file : `docs/${file}`);
const setStatus = (f, file, from, to) => {
  const path = join(f.root, file);
  const text = readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
  assert.ok(text.includes(`\nstatus: ${from}\n`), file);
  writeFileSync(path, text.replace(`\nstatus: ${from}\n`, `\nstatus: ${to}\n`));
};

test('the Docs section has one page per page the Docs Standard covers, each badge its status as all.ts reads it', (t) => {
  const f = contractsFixture(t);
  const files = f.generate();
  const docs = docsOf(f);
  assert.deepEqual(docs.map(({ file }) => file), standardPages(f.root));
  assert.deepEqual(files.filter((file) => file.startsWith('docs/')).sort(), [...docs.map(({ file }) => docPageOf(file)), 'docs/index.md'].sort());
  for (const { file, title, status, kind } of docs) {
    const page = f.page(docPageOf(file));
    // The title is the doc's own first H1, or the front matter's title when it has none.
    const lines = page.split('\n');
    const text = readFileSync(join(f.root, file), 'utf8').replace(/\r\n/g, '\n');
    const own = text.split('\n').find((line) => /^# /.test(line));
    assert.equal(lines[2], own ?? `# ${title}`, file);
    assert.equal(lines[4], statusBadge(status), file);
    assert.ok(page.includes(`| Kind | ${kind} |`), file);
    assert.ok(page.includes(`| Status | ${status} |`), file);
    assert.ok(page.includes(`| Source | [\`${file}\`](${BLOB}/${file}) at \`${COMMIT}\` |`), file);
  }
  // The root README's keys come from the Docs Standard's config, as all.ts reads them.
  const config = JSON.parse(readFileSync(join(ROOT, 'tools/verify/config/docs-standard.json'), 'utf8'));
  assert.ok(f.page('docs/README.md').includes(statusBadge(config.pages['README.md'].status)));
  const index = f.page('docs/index.md');
  const counts = (pages) => ['current', 'draft', 'superseded', 'historical']
    .map((status) => `${pages.filter((d) => d.status === status).length}\u00a0${status}`).join(' · ');
  const contracts = docs.filter((d) => d.kind === 'contract');
  assert.ok(index.includes(`| **All (${docs.length})** | ${counts(docs)} |`));
  assert.ok(index.includes(`| [Contracts](#contracts) (${contracts.length}) | ${counts(contracts)} |`));
  for (const { file } of docs) assert.ok(index.includes(`](${relativePath('docs/index.md', docPageOf(file))})`), file);
});

test('a status change in the front matter changes the badge; nothing on a page is set by hand', (t) => {
  const f = contractsFixture(t);
  setStatus(f, 'docs/brain-site.md', 'draft', 'historical');
  f.generate();
  const page = f.page('docs/brain-site.md');
  assert.ok(page.includes(`\n${statusBadge('historical')}\n\n> Historical: kept as a record of its time and not kept up to date`));
  assert.equal(evidenceRow(page), undefined);
  assert.ok(f.page('docs/index.md').includes(`### Guides, historical\n\n| Status | Document |\n|---|---|\n| ${statusBadge('historical')} | [Diagram Contracts Brain site](brain-site.md) |`));
});

test('a current page names this run and only what passed in it; what only ci.yml runs is not recorded in this run', (t) => {
  const f = contractsFixture(t);
  // The test files the verified-by markers name: a marker counts only when its test is there.
  cpSync(join(ROOT, 'tools/verify'), join(f.root, 'tools/verify'), { recursive: true });
  f.generate();
  const pages = standardPages(f.root).length;
  const passed = `[123](${RUN}): the Docs Standard check passed on all ${pages} pages, this page's \`status: current\` included (\`tools/verify/all.ts\` in job \`${VERIFY_JOB}\`, step "${VERIFY_STEP}")`;
  for (const { file, status } of docsOf(f)) {
    const page = f.page(docPageOf(file));
    const evidence = evidenceRow(page);
    assert.equal(Boolean(evidence), status === 'current', file);
    if (!evidence) continue;
    assert.ok(evidence.startsWith(`| Evidence | ${cell(passed)}`), file);
    // A test, guide step or marker is never shown as passed here: this run does not run them.
    assert.doesNotMatch(evidence.replace(/the Docs Standard check passed/, ''), /\b(?:tests?|steps?|markers?)\b[^;]*\bpassed in\b/, file);
  }
  const guide = evidenceRow(f.page('docs/README.md'));
  assert.match(guide, /its [0-9]+ guide steps?: not recorded in this run \(ci\.yml's Tests step runs these/);
  const reference = evidenceRow(f.page('docs/verification/README.md'));
  assert.match(reference, /verified-by markers?: not recorded in this run/);
  // A current contract's Evidence carries its Contracts page's Status from the same run, and links that page.
  const modules = f.page('docs/architecture/modules.md');
  assert.ok(modules.includes('its contract: Enforced: G1 0 violations, DOTNET 0 violations in this run ([Contracts page](../../contracts/modules.md))'));
  assert.ok(f.page('docs/architecture/flows/place-on-hold.md').includes(`its contract: Node: G5 passed in [this run](${RUN})`));
  assert.ok(f.page('docs/architecture/flows/cancel-hold.md').includes('| Contracts page | [cancel-hold](../../../contracts/flows/cancel-hold.md), with its gate results in this run |'));
});

test('with Docs Standard violations in the report, no page says its status is held', (t) => {
  const verify = VERIFY.replace(/^DOCS: 0 violation\(s\)/m, 'DOCS docs/x.md:1: no front matter: add title, kind, status and owner\nDOCS: 1 violation(s)');
  const f = contractsFixture(t, verify);
  f.generate();
  const evidence = evidenceRow(f.page('docs/README.md'));
  assert.ok(evidence.includes('the Docs Standard check reported 1 violation in this run, so this run does not hold this page\'s status'));
  assert.doesNotMatch(evidence, /check passed/);
  assert.match(f.page('docs/index.md'), /the Docs Standard check reported 1 violation\./);
});

test('a superseded page says so under its badge and links its successor', (t) => {
  const f = contractsFixture(t);
  f.generate();
  const adr = f.page('docs/adr/0007-apps-per-language.md');
  assert.ok(adr.includes(`${statusBadge('superseded')}\n\n> Superseded: kept as a record; it no longer describes the repository. Its successor: D54 in the [decisions log](../decisions-log.md).`));
  assert.ok(adr.includes('| Successor | D54 in the [decisions log](../decisions-log.md) |'));
  // A successor that is a doc links its page; an ADR number links that ADR's page.
  const text = readFileSync(join(f.root, 'docs/adr/0007-apps-per-language.md'), 'utf8').replace(/\r\n/g, '\n');
  writeFileSync(join(f.root, 'docs/adr/0007-apps-per-language.md'), text.replace('superseded_by: D54', 'superseded_by: [0006, docs/runtime.md]'));
  const g = { ...f, out: join(f.root, 'pages-2') };
  writePages(f.root, g.out, COMMIT, f.options);
  const again = readFileSync(join(g.out, 'docs/adr/0007-apps-per-language.md'), 'utf8');
  assert.match(again, /Its successor: ADR 0006, \[[^\]]+\]\(0006-[a-z0-9-]+\.md\), \[Event delivery and persistence \(Node\)\]\(\.\.\/runtime\.md\)\./);
});


test('#352 M2: an active record has no page check even when the Docs Standard run passed', (t) => {
  const f = contractsFixture(t);
  writeFileSync(join(f.root, 'docs/brain-site.md'), [
    '---', 'title: Site', 'owner: lead', 'type: architecture', 'lifecycle: active', '---', '# Site',
  ].join('\n'));
  f.generate();
  assert.equal(evidenceRow(f.page('docs/brain-site.md')), `| Evidence | [123](${RUN}): no check holds this page |`);
  assert.match(evidenceRow(f.page('docs/README.md')), /the Docs Standard check passed/);
});

test('a v0.2 ADR shows its MADR status separately from its lifecycle and is indexed by type', (t) => {
  const f = contractsFixture(t);
  writeFileSync(join(f.root, 'docs/brain-site.md'), [
    '---', 'title: Site decision', 'owner: lead', 'type: adr', 'lifecycle: draft', 'status: proposed', '---', '# Site decision',
  ].join('\n'));
  f.generate();
  const page = f.page('docs/brain-site.md');
  assert.ok(page.includes('| Type | adr |\n| Lifecycle | draft |\n| Status | proposed |'));
  assert.ok(page.includes(statusBadge('draft')));
  assert.ok(f.page('docs/index.md').includes('### ADRs, draft'));
});

test('a doc page drops front matter, its H1, HTML comments and empty anchors, and keeps code as written', (t) => {
  const f = contractsFixture(t);
  writeFileSync(join(f.root, 'docs/zz-test.md'), [
    '---', 'title: A test page', 'kind: working-paper', 'status: historical', 'owner: lead', '---', '',
    '# The page heading', '', 'Prose <!-- verified-by: x.test.ts > y --> with a marker.', '',
    '<a name="old-anchor"></a>', '## Section', '', 'Keep `<!-- in code -->` and [a doc](runtime.md).', '',
    '```text', '<!-- in a fence -->', '```', '',
  ].join('\n'));
  const verify = VERIFY.replace(/in [0-9]+ page\(s\)/, `in ${standardPages(f.root).length} page(s)`);
  writePages(f.root, f.out, COMMIT, { contracts: { ...f.options.contracts, verify } });
  const page = f.page('docs/zz-test.md');
  // The doc's own H1 is the page's title, once; the front matter's title is not used when the doc has one.
  assert.ok(page.startsWith(`${NAV}\n\n# The page heading\n\n${statusBadge('historical')}\n`));
  assert.equal(page.split('\n').filter((line) => line === '# The page heading').length, 1);
  assert.doesNotMatch(page, /A test page|verified-by|old-anchor|^title:/m);
  assert.ok(page.includes('Prose  with a marker.'));
  assert.ok(page.includes('Keep `<!-- in code -->` and [a doc](runtime.md).'));
  assert.ok(page.includes('```text\n<!-- in a fence -->\n```'));
});

test('a doc diagram the kit refuses is linked on GitHub, not drawn; a drawn one names its file and line', (t) => {
  const f = contractsFixture(t);
  writeFileSync(join(f.root, 'docs/zz-diagrams.md'), [
    '---', 'title: Diagrams', 'kind: working-paper', 'status: historical', 'owner: lead', '---', '', '# Diagrams', '',
    '```mermaid', 'flowchart LR', '  a --> b', '  click a "https://example.com"', '```', '',
    '```mermaid', 'flowchart LR', '  c --> d', '```', '',
  ].join('\n'));
  const verify = VERIFY.replace(/in [0-9]+ page\(s\)/, `in ${standardPages(f.root).length} page(s)`);
  writePages(f.root, f.out, COMMIT, { contracts: { ...f.options.contracts, verify } });
  const page = f.page('docs/zz-diagrams.md');
  assert.ok(page.includes(`*This diagram is not drawn on this site, because the site kit refuses it. [Shown on GitHub](${BLOB}/docs/zz-diagrams.md#L10).*`));
  assert.doesNotMatch(page, /click a/);
  assert.ok(page.includes('<!-- diagram-source: docs/zz-diagrams.md#L16 -->\n```mermaid\nflowchart LR\n  c --> d\n```'));
});

test('through the site kit content gate, the Docs pages carry their own tag and name their file in each caption', (t) => {
  const f = contractsFixture(t);
  f.generate();
  const site = JSON.parse(readFileSync(join(ROOT, 'brain-site/site.json'), 'utf8'));
  const allow = JSON.parse(readFileSync(join(ROOT, 'brain-site/folders.json'), 'utf8'));
  const out = join(f.root, 'content');
  runGate(f.out, out, allow, { site, diagramsDir: join(f.root, 'diagrams'), revision: COMMIT });
  const index = readFileSync(join(out, 'docs/index.md'), 'utf8');
  assert.match(index, /^---\ntitle: "Docs"\ntags: \["docs"\]\n---\n/);
  const storming = readFileSync(join(out, 'docs/domain/event-storming.md'), 'utf8');
  const lines = fenceLine('docs/domain/event-storming.md');
  assert.ok(lines.length > 0);
  for (const line of lines) {
    assert.ok(storming.includes(`Diagram source: \`docs/domain/event-storming.md\`, line ${line} at revision \`${COMMIT}\``), `line ${line}`);
  }
  // No HTML comment of a doc reaches the site as text.
  for (const { file } of docsOf(f)) assert.doesNotMatch(readFileSync(join(out, docPageOf(file)), 'utf8'), /&lt;!--/, file);
});

test('every Docs page has the public navigation and every relative link reaches a generated page', (t) => {
  const f = contractsFixture(t);
  const files = f.generate();
  const pages = new Set(files);
  for (const file of files.filter((p) => p.startsWith('docs/'))) {
    const page = f.page(file);
    assert.ok(page.startsWith(`${NAV}\n\n# `), file);
    // Links in prose only: code spans and fenced blocks are text.
    let fence = false;
    const prose = [];
    for (const line of page.split('\n')) {
      if (/^ {0,3}(?:```|~~~)/.test(line)) fence = !fence;
      else if (!fence) prose.push(line.replace(/(`+)[^`]*?\1/g, ''));
    }
    for (const [, target] of prose.join('\n').matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^https:\/\//.test(target) || target.startsWith('#')) continue;
      assert.doesNotMatch(target, /^[a-z][a-z0-9+.-]*:/i, `${file}: ${target}`);
      const [path] = target.split('#');
      const resolved = posix.normalize(posix.join(posix.dirname(file), decodeURIComponent(path)));
      assert.ok(pages.has(resolved), `${file}: ${target}`);
    }
  }
});

test('site.yml writes the verify report the Docs Evidence names: all.ts in the named step of contracts-verify, passed to the page step', () => {
  const verify = workflowJob('site.yml', VERIFY_JOB);
  const step = stepOf(verify, VERIFY_STEP);
  assert.ok(step.includes('node --disallow-code-generation-from-strings tools/verify/all.ts | tee "$RUNNER_TEMP/verify/verify.txt"'));
  assert.ok(workflowJob('site.yml', 'gather').some((line) => line.includes('node scripts/brain-site-pages.mjs') && line.includes('--contracts --verify "$RUNNER_TEMP/verify/verify.txt"')));
});

// Review of PR #293: every "not recorded in this run" clause and every refusal of the Docs guard has a test.
test('Evidence says the tests and rule ids enforced_by names, and a generator check other than the Docs Standard, are not recorded in this run', (t) => {
  const f = contractsFixture(t);
  f.generate();
  const tests = decisionTests(f.root).filter(({ doc }) => doc === 'docs/adr/0001-modular-monolith.md').length;
  assert.ok(tests > 0);
  const adr = evidenceRow(f.page('docs/adr/0001-modular-monolith.md'));
  assert.ok(adr.includes(`its ${tests} tests named in \`enforced_by\`: not recorded in this run (ci.yml's Tests step runs these and \`tools/docs-kit/docs-kit.ts evidence\` checks that they passed; this site run does neither)`), adr);
  // Rule ids: ADR 0008 names only rules.
  const rules = docsInventory(f.root).find(({ file }) => file === 'docs/adr/0008-dotnet-port-layout.md').enforcedBy;
  assert.ok(rules.length > 0 && rules.every((rule) => !rule.includes(' > ')));
  assert.ok(evidenceRow(f.page('docs/adr/0008-dotnet-port-layout.md')).includes(`its ${rules.length} rule ids named in \`enforced_by\`: checked by the gates in CI, not recorded in this run`));
  assert.ok(adr.includes('rule ids named in `enforced_by`: checked by the gates in CI, not recorded in this run'));
  // A generator whose check only ci.yml runs; the Docs Standard's own check is the count that passed above.
  const config = JSON.parse(readFileSync(join(ROOT, 'tools/verify/config/docs-standard.json'), 'utf8'));
  assert.ok(evidenceRow(f.page('docs/repo-map.md')).includes(`its generator's check (\`${config.generators['tools/verify/repo-map.ts'].check}\`): not recorded in this run (ci.yml runs it)`));
  assert.doesNotMatch(evidenceRow(f.page('docs/code-standards.md')), /generator's check/);
});

const withCount = (f, delta = 0) => VERIFY.replace(/in [0-9]+ page\(s\)/, `in ${standardPages(f.root).length + delta} page(s)`);
const rewriteDoc = (f, file, change) => {
  const path = join(f.root, file);
  writeFileSync(path, change(readFileSync(path, 'utf8').replace(/\r\n/g, '\n')));
};
for (const [name, change, error] of [
  ['an unknown kind', (f) => rewriteDoc(f, 'docs/brain-site.md', (text) => text.replace('\nkind: guide\n', '\nkind: manual\n')), /docs\/brain-site\.md: the Docs Standard reads the kind "manual"/],
  ['an unknown status', (f) => rewriteDoc(f, 'docs/brain-site.md', (text) => text.replace('\nstatus: draft\n', '\nstatus: stale\n')), /docs\/brain-site\.md: the Docs Standard reads the status "stale"/],
  ['a page without front matter', (f) => rewriteDoc(f, 'docs/brain-site.md', (text) => text.slice(text.indexOf('\n---\n', 4) + 5)), /the Docs Standard reads no front matter for docs\/brain-site\.md/],
  ['two docs on one site page', (f) => writeFileSync(join(f.root, 'docs/README.md'), '---\ntitle: Docs readme\nkind: guide\nstatus: draft\nowner: lead\ndescribes: [docs]\n---\n\n# Docs readme\n'), /README\.md: its Docs page docs\/README\.md is already taken/],
]) {
  test(`the Docs section with ${name} fails before any page is written`, (t) => {
    const f = contractsFixture(t);
    change(f);
    assert.throws(() => writePages(f.root, f.out, COMMIT, { contracts: { ...f.options.contracts, verify: withCount(f) } }), error);
    assert.equal(existsSync(f.out), false);
  });
}

for (const delta of [-1, 1]) {
  test(`a verify report whose Docs Standard count is ${delta > 0 ? 'one more' : 'one fewer'} than the covered pages is refused`, (t) => {
    const f = contractsFixture(t);
    const n = standardPages(f.root).length;
    assert.throws(() => writePages(f.root, f.out, COMMIT, { contracts: { ...f.options.contracts, verify: withCount(f, delta) } }),
      new RegExp(`its Docs Standard check covered ${n + delta} pages; the Docs Standard covers ${n} at this commit`));
    assert.equal(existsSync(f.out), false);
  });
}

test('a <br> and a <details> block become Markdown with the same content; in code they stay as written', (t) => {
  const f = contractsFixture(t);
  writeFileSync(join(f.root, 'docs/zz-html.md'), [
    '---', 'title: HTML', 'kind: working-paper', 'status: historical', 'owner: lead', '---', '', '# HTML', '',
    '| Id | Decision |', '|---|---|', '| D1 | One thing<br>**Superseded by D2** |', '', 'Keep `<br>` in code.', '',
    '<details>', '<summary>.NET / Library</summary>', '', '- one file', '- another file', '', '</details>', '',
    '```html', '<details><br></details>', '```', '',
  ].join('\n'));
  writePages(f.root, f.out, COMMIT, { contracts: { ...f.options.contracts, verify: withCount(f) } });
  const page = f.page('docs/zz-html.md');
  assert.ok(page.includes('| D1 | One thing · **Superseded by D2** |'));
  assert.ok(page.includes('Keep `<br>` in code.'));
  assert.ok(page.includes('**.NET / Library**\n\n- one file\n- another file'));
  assert.ok(page.includes('```html\n<details><br></details>\n```'));
  assert.doesNotMatch(page.replace(/```html\n[^`]*```/, '').replace(/`<br>`/, ''), /<\/?(?:details|summary|br)\b/);
  // The real docs: the decisions log's superseded rows and the repository map's file lists.
  const log = f.page('docs/decisions-log.md');
  assert.match(log, /\| D23 \| Three ports under one set of diagrams · \*\*Superseded in part by D54 \(Java\)\*\* \|/);
  assert.match(log, /\| D54 \| How a peer review's six points enter the plan · \*\*Supersedes D23, D26, 0007 \(Java\)\*\* · \*\*Superseded in part by D90 \(Java port\)\*\* \|/);
  const map = f.page('docs/repo-map.md');
  assert.ok(map.includes('**.NET / Library.Catalogue**'));
  assert.doesNotMatch(map, /<\/?(?:details|summary)>/);
});

test('a page takes its title from the doc\'s own H1 where it says more than the front matter', (t) => {
  const f = contractsFixture(t);
  f.generate();
  assert.equal(docsInventory(f.root).find(({ file }) => file === 'docs/runtime.md').title, 'Event delivery and persistence');
  assert.ok(f.page('docs/runtime.md').startsWith(`${NAV}\n\n# Event delivery and persistence (Node)\n`));
  assert.ok(f.page('docs/index.md').includes('[Event delivery and persistence (Node)](runtime.md)'));
});
