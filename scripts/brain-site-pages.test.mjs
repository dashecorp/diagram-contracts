import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { runGate } from '../brain-site/lib/content-gate.mjs';
import { diagramProblems } from '../brain-site/lib/diagrams.mjs';
import { cell, evidenceSection, withoutClicks, writePages } from './brain-site-pages.mjs';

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
