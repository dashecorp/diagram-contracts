import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { runGate } from '../brain-site/lib/content-gate.mjs';
import { diagramProblems } from '../brain-site/lib/diagrams.mjs';
import { cell, evidenceSection, parseVerify, withoutClicks, writePages } from './brain-site-pages.mjs';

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
    '| Links | [shared-port-contracts](shared-port-contracts.md) |',
    '| Unknowns | — |',
  ].join('\n')));
  const unknowns = f.page('records/j07-worker-results.md');
  assert.match(unknowns, /\| Unknowns \| What exact DeepSeek model ID .+same conditions\? \|/);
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
  const listed = [...home.matchAll(/\((records\/[^)]+)\) — (current|superseded)$/gm)];
  assert.equal(listed.length, 11);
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
  assert.match(diagramProblems(readme).join('\n'), /a click line/);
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
].join('\n');
const CONTRACT_FILES = ['modules', 'layers', 'events', 'data'];
const FLOW_NAMES = ['add-book-instance', 'cancel-hold', 'checkout-and-return', 'duplicate-hold', 'expire-holds', 'place-on-hold', 'register-overdue'];
const PILOTS = ['add-book-instance', 'duplicate-hold', 'place-on-hold'];

function contractsFixture(t, verify = VERIFY) {
  const f = fixture(t);
  for (const path of ['docs/architecture', 'tools/verify/g1-modules.ts', 'tools/verify/g2-layers.ts', 'tools/verify/g3-events.ts',
    'tools/verify/g4-data.ts', 'tools/verify/flows.ts', 'tools/verify/dotnet-extract.ts', 'tools/verify/test-parity.ts',
    'apps/node/test/flows', 'apps/dotnet/tests/Library.Tests/Flows']) {
    cpSync(join(ROOT, path), join(f.root, path), { recursive: true });
  }
  const options = { contracts: { verify, runUrl: RUN } };
  return { ...f, options, generate: () => writePages(f.root, f.out, COMMIT, options) };
}
const fenceLine = (file) => readFileSync(join(ROOT, file), 'utf8').replace(/\r\n/g, '\n').split('\n')
  .flatMap((line, index) => (line === '```mermaid' ? [index + 1] : []));

test('the Contracts section has an index, four flowchart contracts and one page per flow', (t) => {
  const f = contractsFixture(t);
  const files = f.generate();
  const pages = files.filter((file) => file.startsWith('contracts/')).sort();
  assert.deepEqual(pages, ['contracts/index.md', ...CONTRACT_FILES.map((n) => `contracts/${n}.md`),
    ...FLOW_NAMES.map((n) => `contracts/flows/${n}.md`)].sort());
  const index = f.page('contracts/index.md');
  assert.match(index, /^# Contracts$/m);
  for (const name of CONTRACT_FILES) assert.ok(index.includes(`](${name}.md) |`), name);
  assert.ok(index.includes('| [Modules and components](modules.md) | G1, DOTNET | modules 6/6 · 6/6; lending-components 15/16 · 15/16 |'));
  assert.ok(index.includes('| [Data ownership](data.md) | G4, DOTNET | data — · 12/12 |'));
  assert.match(index, /^Status: all four enforced, with no violations in this run\. Ports checked: Node and C#\. /m);
  assert.match(index, /G5 records 3 of 7 flows\./);
  for (const name of FLOW_NAMES) {
    const status = PILOTS.includes(name) ? 'Enforced \\| Node, C#' : 'Not yet recorded \\| —';
    assert.match(index, new RegExp(`\\(flows/${name}\\.md\\) \\| ${status} \\|`), name);
  }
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
  assert.ok(modules.includes('| Design vs code | modules: Node 6 of 6 edges built, C# 6 of 6 edges built · lending-components: Node 15 of 16 edges built, C# 15 of 16 edges built |'));
  assert.ok(modules.includes(`| CI run | [123](${RUN}) |`));
  assert.ok(modules.includes(`| Source | [\`docs/architecture/modules.md\`](${BLOB}/docs/architecture/modules.md) at \`${COMMIT}\` |`));
  assert.match(modules, /```\n\nDesign vs code in this run: Node 15 of 16 edges built, C# 15 of 16 edges built\./);
  assert.ok(f.page('contracts/data.md').includes('data: Node not reported, C# 12 of 12 edges built'));
  const pilot = f.page('contracts/flows/place-on-hold.md');
  assert.match(pilot, /\| Status \| Enforced: a pilot flow/);
  assert.ok(pilot.includes(`[Node test](${BLOB}/apps/node/test/flows/place-on-hold.test.ts) · [C# test](${BLOB}/apps/dotnet/tests/Library.Tests/Flows/PlaceOnHoldTests.cs)`));
  const open = f.page('contracts/flows/cancel-hold.md');
  assert.match(open, /\| Status \| Not yet recorded: `pilot: no`/);
  assert.match(open, /\| Ports checked \| None yet \|/);
  assert.match(open, /\| Recorded by \| No flow test yet \|/);
  // A link between contracts stays on the site; a link to another file goes to it at the commit.
  const events = f.page('contracts/events.md');
  assert.ok(events.includes('[duplicate-hold flow](flows/duplicate-hold.md)'));
  assert.ok(events.includes(`[publisher grants](${BLOB}/tools/verify/config/library.json)`));
});

test('a failing gate and a missing C# result show in the trust facts', (t) => {
  const verify = VERIFY.replace('G1: 0 violation(s)', 'G1: 2 violation(s)').replace(/^DOTNET.*$/m, '').replace(/^design vs code: dotnet .*$/gm, '');
  const f = contractsFixture(t, verify);
  f.generate();
  const modules = f.page('contracts/modules.md');
  assert.ok(modules.includes('| Status | Enforced, failing in this run: G1 2 violations |'));
  const index = f.page('contracts/index.md');
  assert.ok(index.includes('| [Modules and components](modules.md) (failing) | G1, DOTNET |'));
  assert.match(index, /^Status: enforced; a contract marked failing has violations in this run\./m);
  assert.ok(modules.includes('| Ports checked | Node only (no C# result in this run) |'));
  assert.ok(modules.includes('modules: Node 6 of 6 edges built, C# not reported'));
  assert.ok(f.page('contracts/layers.md').includes('| Status | Enforced: G2 0 violations in this run; no C# result in this run |'));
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
  assert.ok(f.page('contracts/modules.md').includes('| Cited by | No brain record links to this contract yet |'));
});

test('the section stays out of the map: the home page gains one link, every other brain page is unchanged', (t) => {
  const plain = fixture(t);
  const withContracts = contractsFixture(t);
  const before = plain.generate();
  const after = withContracts.generate();
  assert.deepEqual(after.filter((file) => !file.startsWith('contracts/')), before);
  for (const file of before.filter((p) => p !== 'MAP.md')) assert.equal(withContracts.page(file), plain.page(file), file);
  const home = withContracts.page('MAP.md');
  const line = home.split('\n').find((l) => l.includes('](contracts/index.md)'));
  assert.ok(line);
  assert.equal(home.replace(`${line}\n\n`, ''), plain.page('MAP.md'));
  assert.doesNotMatch(home.replace(line, ''), /\]\(contracts\//);
  assert.equal([...home.matchAll(/^- \[/gm)].length, 11);
});

test('a click line is dropped with a note; a diagram the kit refuses is linked on GitHub, not drawn', (t) => {
  const f = contractsFixture(t);
  const layers = join(f.root, 'docs/architecture/layers.md');
  const text = readFileSync(layers, 'utf8').replace(/\r\n/g, '\n')
    .replace('  web --> domain\n', '  web --> domain\n  click web "https://example.com"\n')
    .concat('\n```mermaid\nstateDiagram-v2\n  [*] --> a\n```\n');
  writeFileSync(layers, text);
  const refusedAt = text.split('\n').lastIndexOf('```mermaid') + 1;
  f.generate();
  const page = f.page('contracts/layers.md');
  assert.equal(mermaidBlocks(page).length, 1);
  assert.doesNotMatch(mermaidBlocks(page)[0], /click/);
  assert.match(page, /Drawn without its `click` lines, which the site kit refuses/);
  assert.ok(page.includes(`not drawn on this site: the site kit refuses type "stateDiagram-v2" is not one of flowchart, graph, sequenceDiagram. [Shown on GitHub](${BLOB}/docs/architecture/layers.md#L${refusedAt})`));
  assert.doesNotMatch(page, /^stateDiagram/m);
  assert.match(f.page('contracts/index.md'), new RegExp(`\\(lines ${refusedAt} not drawn\\)`));
});

for (const [name, contracts, error] of [
  ['no verify result', { runUrl: RUN }, /needs the verify result/],
  ['an incomplete verify result', { verify: VERIFY.replace(/^G1.*$/m, ''), runUrl: RUN }, /not a complete run: no G1 count/],
  ['a verify result of another tool', { verify: 'ok\n', runUrl: RUN }, /not a complete run: no "contracts: N parsed" line/],
  ['no run URL', { verify: VERIFY }, /needs this run's URL/],
  ['a run URL that is not a GitHub Actions run', { verify: VERIFY, runUrl: 'https://example.com/runs/1' }, /needs this run's URL/],
]) {
  test(`the Contracts section with ${name} fails before any page is written`, (t) => {
    const f = contractsFixture(t);
    assert.throws(() => writePages(f.root, f.out, COMMIT, { contracts }), error);
    assert.equal(existsSync(f.out), false);
  });
}

test('the verify report parser reads gate counts and edges per port, and nothing else', () => {
  const { violations, edges } = parseVerify(`${VERIFY}\nG1 apps/node/src/a.ts:1: G2: 9 violation(s) in a message\n`);
  assert.deepEqual(Object.fromEntries(violations), { G1: 0, G2: 0, G3: 0, G4: 0, G6: 0, G8: 0, DOTNET: 0, PARITY: 0 });
  assert.deepEqual(edges.get('Node:lending-components'), { built: 15, designed: 16, notDesigned: 0 });
  assert.deepEqual(edges.get('C#:data'), { built: 12, designed: 12, notDesigned: 0 });
  assert.equal(edges.has('Node:data'), false);
  assert.deepEqual(parseVerify(`${VERIFY}\ndesign vs code: layers 4/5 edges built (1 not designed)`).edges.get('Node:layers'), { built: 4, designed: 5, notDesigned: 1 });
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
  assert.equal(list.filter(({ file }) => file.startsWith('docs/architecture/')).length, 12);
  assert.equal(files.length, 36);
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
