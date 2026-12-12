// Run: node --test "kit/site/test/*.test.mjs"
// Kit 1.4.0: Mermaid diagrams drawn at build time. The extraction, the SVG gate, the install step, the output gate's
// SVG rules, the headers and the render lockfile check, each with negative controls. No Mermaid, no Chrome, no
// network: the SVG files here are written by hand. Every page and diagram here is made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { extractDiagrams, diagramProblems, altOf, sourceLink, fenceOpen, fenceCloses, codeLines } from '../lib/diagrams.mjs';
import { checkSvg, stampSvg, installDiagrams, lockProblems, sizeSvgTag } from '../lib/svg-gate.mjs';
import { runGate, gatePage, brokenLinks, cleanBody, titleOf, linkTargets } from '../lib/content-gate.mjs';
import { gate, checkHtml } from '../lib/output-gate.mjs';
import { HEADERS, DIAGRAM_POLICY } from '../lib/headers.mjs';
import { diagramHeaderProblems, checkLive } from '../lib/live-headers.mjs';
import { POLICY, policyFor } from '../lib/csp.mjs';
import { diagramViews, startsAtRight } from '../lib/diagram-views.mjs';

const kit = new URL('..', import.meta.url);
const pins = JSON.parse(readFileSync(new URL('pins.json', kit), 'utf8'));
const sha256 = (s) => createHash('sha256').update(s).digest('hex');
const HOST = 'example-brain.pages.dev';
const tmp = (p) => mkdtempSync(join(tmpdir(), p));
const tree = (files) => {
  const root = tmp('diagram-root-');
  for (const [f, t] of Object.entries(files)) {
    mkdirSync(join(root, ...f.split('/').slice(0, -1)), { recursive: true });
    writeFileSync(join(root, f), t);
  }
  return root;
};
const FLOW = 'flowchart LR\n  A[Start<br>here] --> B{Done?}';
const SEQ = 'sequenceDiagram\n  Alice->>Bob: Hi\n  Note over Bob: thinks';
const fence = (src, f = '```') => `${f}mermaid\n${src}\n${f}`;
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" id="d1" viewBox="0 0 10 10" style="max-width: 100%; background-color: transparent;"><style>#d1{font-family:Arial;fill:#333;}#d1 .marker{fill:#595959;}</style><defs><marker id="d1-arrow"><path d="M0 0L10 5z"/></marker></defs><g class="node"><rect x="0" y="0" width="5" height="5" fill="url(#grad)"/><text x="1" y="1"><tspan>A &amp; B &lt; C</tspan></text></g><path marker-end="url(#d1-arrow)" d="M0 0"/><use href="#d1-arrow"/></svg>';

test('diagrams: only flowchart, graph and sequenceDiagram are drawn', () => {
  for (const ok of [FLOW, SEQ, 'graph TD;\n  A-->B', '%% a comment\nflowchart TB\n  A', 'flowchart\n  A --> B']) assert.deepEqual(diagramProblems(ok), [], ok);
  for (const bad of ['pie\n  "a": 1', 'classDiagram\n  A <|-- B', 'flowchart-elk LR\n  A-->B', 'graphs\n A', 'erDiagram\n A ||--o{ B : x', 'zenuml\n A->B: x', '', '%% only a comment']) {
    assert.notDeepEqual(diagramProblems(bad), [], bad);
  }
});

test('diagrams: init directives, front matter, click, href, links, callbacks, shape data, url(), javascript: and HTML are refused', () => {
  const cases = {
    '%%{init: {"securityLevel": "loose"}}%%\nflowchart LR\n  A': /%%\{ directive/,
    'flowchart LR\n  %%{ init: { "theme": "dark" } }%%\n  A': /%%\{ directive/,
    '---\nconfig:\n  securityLevel: loose\n---\nflowchart LR\n  A': /front matter/,
    'flowchart LR\n  A --> B\n  click A call alert()': /click statement/,
    'flowchart LR\n  A --> B\n  click A "https://evil.example" _blank': /click statement/,
    'flowchart LR\n  A["see href"]': /href/,
    'flowchart LR\n  A --> B\n  call doIt()': /callback/,
    'sequenceDiagram\n  participant A\n  link A: Dashboard @ https://evil.example': /link statement/,
    'sequenceDiagram\n  participant A\n  links A: {"x": "https://evil.example"}': /links statement/,
    'sequenceDiagram\n  participant A\n  properties A: {"class": "x"}': /properties statement/,
    'flowchart LR\n  A@{ img: "https://evil.example/x.png", label: "x" }': /shape data/,
    'flowchart LR\n  A@{ icon: "fa:user" }': /shape data/,
    'flowchart LR\n  A:::c\n  classDef c fill:url(http://evil.example/x)': /url\(\)/,
    'flowchart LR\n  A["javascript:alert(1)"]': /javascript:/,
    'flowchart LR\n  A["<img src=x onerror=alert(1)>"]': /HTML tag/,
    'flowchart LR\n  A["<a href=x>y</a>"]': /HTML tag/,
    [`flowchart LR\n  A["${'x'.repeat(50001)}"]`]: /longer than/,
  };
  for (const [src, re] of Object.entries(cases)) assert.match(diagramProblems(src).join('; '), re, src.slice(0, 60));
  assert.deepEqual(diagramProblems('flowchart LR\n  A[one<br>two<br/>three] --> B'), [], '<br> stays allowed');
});

test('diagrams (1.4.4): each ";" statement is checked, not only the start of a line', () => {
  const refused = {
    'flowchart TD\n  a --> b; click a "https://x"': /line 2: a click statement/,
    'graph TD;a-->b;click a call x()': /click statement/,
    'flowchart LR\n  a --> b ;  links a: {"x": "https://x"}': /links statement/,
    'flowchart LR\n  a --> b; callback a': /callback statement/,
    'sequenceDiagram\n  participant A\n  A->>A: hi; details A: {"x": "y"}': /details statement/,
    'sequenceDiagram\n  participant A\n  A->>A: "hi; properties A: {}"': /properties statement/,
    'sequenceDiagram\n  participant A; link A: x @ https://x': /link statement/,
  };
  for (const [src, re] of Object.entries(refused)) assert.match(diagramProblems(src).join('; '), re, src);
  for (const ok of [
    'sequenceDiagram\n  participant Details\n  participant Book\n  Details->>Book: Get title',
    'flowchart LR\n  a["x; details x: y"] --> b',
    'flowchart LR\n  a["one; click b"] --> b; b --> c',
    'flowchart LR\n  linker --> clicked; detailsPage --> b',
  ]) assert.deepEqual(diagramProblems(ok), [], ok);
});

test('CSS escapes (1.4.4): a backslash in a style, classDef or linkStyle statement, or in drawn CSS, is refused', () => {
  const bs = '\\';
  for (const src of [
    `flowchart LR\n  a --> b\n  style a fill:#fff,background-image:${bs}75rl(https://e.example/t.png)`,
    `flowchart LR\n  a --> b\n  classDef c fill:${bs}75rl(https://e.example/t.png)`,
    `flowchart LR\n  a --> b; linkStyle 0 stroke:${bs}23f00`,
    `flowchart LR\n  a --> b\n  style a "fill:${bs}75rl(x)"`,
  ]) assert.match(diagramProblems(src).join('; '), /backslash in a (style|classDef|linkStyle) statement/, src);
  assert.deepEqual(diagramProblems('flowchart LR\n  a --> b\n  style a fill:#e8f2f9,stroke:#386783\n  classDef c fill:#fff'), []);
  const svg = (css) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><style>${css}</style><rect width="10" height="10"/></svg>`;
  for (const css of [`rect{fill:${bs}75rl(https://e.example/x)}`, `@${bs}69mport "https://e.example/x.css";`, `@font-face{font-family:x;src:${bs}75rl(https://e.example/f.woff)}`, `rect{content:"${bs}"}`]) {
    assert.match(checkSvg(svg(css)).join(), /backslash/, css);
  }
  assert.match(checkSvg(SVG.replace('<rect ', `<rect style="fill:${bs}75rl(https://e.example/x)" `)).join(), /style>: a backslash/);
  assert.deepEqual(checkSvg(svg('rect{fill:url(#a);stroke:#386783}')), []);
});

test('fences (1.4.4): one CommonMark helper; a backtick opener with a backtick in its info string is refused', () => {
  // ```x`y is a paragraph in CommonMark, so the HTML after it would reach the page unescaped if the gate took it for a
  // fence. The gate refuses the line.
  const root = tree({ 'notes/a.md': '# A\n\n```x`y\n<b>bold</b>\n```\n' });
  assert.throws(() => runGate(root, join(tmp('o-'), 'c'), { folders: ['notes'] }, { site: {}, diagramsDir: join(tmp('d-'), 'd') }), /notes\/a\.md: line 3: a line that starts with backticks/);
  assert.throws(() => runGate(root, join(tmp('o-'), 'c'), { folders: ['notes'] }, { site: {} }), /notes\/a\.md: line 3: a line that starts with backticks/);
  assert.throws(() => cleanBody('```x`y\n<b>bold</b>'), /starts with backticks/);
  assert.throws(() => titleOf('```x`y\n# T', 'a.md'), /starts with backticks/);
  assert.throws(() => linkTargets('```x`y\n[a](b.md)'), /starts with backticks/);
  assert.throws(() => extractDiagrams('```x`y\n```mermaid\nflowchart LR\n  A\n```'), /line 1: a line that starts with backticks/);
  // A tilde fence may have backticks in its info string; inside a fence the line is code.
  assert.deepEqual(codeLines('~~~x`y\n<b>\n~~~\n<i>'), [true, true, true, false]);
  assert.deepEqual(codeLines('````\n```x`y\n````\nz'), [true, true, true, false]);
  // A closer is the same character, at least as long, with only spaces or tabs after it.
  assert.equal(fenceCloses('```` \t', '```'), true);
  assert.equal(fenceCloses('``` x', '```'), false);
  assert.equal(fenceCloses('~~~', '```'), false);
  assert.equal(fenceCloses('``', '```'), false);
  assert.equal(fenceCloses('    ```', '```'), false, 'four spaces in is not a closer');
  assert.deepEqual(fenceOpen('~~~ js `x`'), { fence: '~~~', info: ' js `x`' });
  assert.equal(fenceOpen('    code'), null);
  // Fences in containers are refused, not modelled (review of #201, probe k1): a list-item fence closed by an
  // indented closer would desync the gate, so raw HTML after it would pass unescaped.
  const k1 = readFileSync(new URL('test/fixtures/fence-in-list.md', kit), 'utf8');
  const k1root = tree({ 'notes/a.md': k1 });
  assert.throws(() => runGate(k1root, join(tmp('o-'), 'c'), { folders: ['notes'] }, { site: {} }), /notes\/a\.md: line 6: a code fence in a list item or a block quote is refused/);
  assert.throws(() => cleanBody(k1), /list item or a block quote/);
  assert.throws(() => linkTargets(k1), /list item or a block quote/);
  for (const bad of ['- ```', '* ~~~js', '+ ```', '1. ```', '12) ~~~', '> ```', '>```', '> - ```', '   - ```', '    - ```', '\t- ```', '- > ```']) {
    assert.throws(() => codeLines(`text\n${bad}\ncode\n${bad.replace(/js$/, '')}`), /list item or a block quote/, JSON.stringify(bad));
  }
  for (const bad of [' ```', '  ```', '   ~~~', '    ```', '\t```', '        ~~~ x']) {
    assert.throws(() => codeLines(`- item\n\n${bad}\ncode`), /indented code fence line/, JSON.stringify(bad));
  }
  // Inside a top-level fence, such lines are code and stay allowed; a closer may still be up to three spaces in.
  assert.deepEqual(codeLines('```\n- ```\n> ~~~\n    ```js\n   ```\n<b>'), [true, true, true, true, true, false]);
  assert.deepEqual(codeLines('- item\n- `code` and ``` x ``` inline\n> quote'), [false, false, false]);
  // titleOf and linkTargets no longer close a fence on a shorter or labelled run.
  assert.equal(titleOf('````\n```js\n# Not the title\n````\n# Title', 'a.md'), 'Title');
  assert.deepEqual(linkTargets('~~~~\n~~~ x\n[a](in-code.md)\n~~~~\n[b](out.md)'), ['out.md']);
  const ok = tree({ 'notes/a.md': '# A\n\n````\n```x`y\n<b>code</b>\n````\n\n<b>bold</b>\n' });
  const out = join(tmp('o-'), 'c');
  runGate(ok, out, { folders: ['notes'] }, { site: {} });
  const page = readFileSync(join(out, 'notes', 'a.md'), 'utf8');
  assert.ok(page.includes('```x`y\n<b>code</b>\n````'), 'code stays byte for byte');
  assert.ok(page.includes('\n&lt;b>bold&lt;/b>\n'), 'HTML outside code is escaped');
});

test('diagrams: each mermaid fence is taken out with its line; other fences and their contents are left alone', () => {
  const body = ['# T', '', fence(FLOW), '', '````md', fence('not a diagram'), '````', '', fence(SEQ, '~~~'), ''].join('\n');
  const { body: out, diagrams } = extractDiagrams(body, 3);
  assert.equal(diagrams.length, 2);
  assert.deepEqual(diagrams.map((d) => d.line), [6, 17]);
  assert.equal(diagrams[0].source, FLOW);
  assert.equal(diagrams[0].hash, sha256(FLOW));
  assert.equal(diagrams[1].fence, '~~~');
  assert.match(out, /````md\n```mermaid\nnot a diagram\n```\n````/);
  assert.throws(() => extractDiagrams('```mermaid\nflowchart LR\n  A'), /not closed/);
  assert.throws(() => extractDiagrams('KITDIAGRAM-0'), /placeholder/);
  assert.equal(extractDiagrams('```mermaidx\nA\n```').diagrams.length, 0, 'only the exact info string');
});

test('diagrams: the page shows the light and dark picture, the source file and revision, and the exact code', () => {
  const info = { diagrams: new Map(), revision: 'release-20261210-abcdef012345', sourceUrl: 'https://github.com/example/brain/blob', link: true };
  const page = gatePage('notes/deep/a.md', `---\ntitle: x\n---\n# A\n\n${fence(FLOW)}\n`, null, info);
  const h = sha256(FLOW);
  assert.match(page, new RegExp(`!\\[Flowchart; its source follows\\]\\(\\.\\./\\.\\./static/diagrams/${h}-light\\.svg\\)!\\[Flowchart; its source follows\\]\\(\\.\\./\\.\\./static/diagrams/${h}-dark\\.svg\\)`));
  assert.match(page, /Diagram source: `notes\/deep\/a\.md`, line 6 at revision `release-20261210-abcdef012345` · \[View the file\]\(https:\/\/github\.com\/example\/brain\/blob\/release-20261210-abcdef012345\/notes\/deep\/a\.md\)/);
  assert.ok(page.includes(`\`\`\`mermaid\n${FLOW}\n\`\`\``), 'the exact code');
  assert.equal(info.diagrams.get(h).type, 'flowchart');
  assert.equal(altOf('flowchart LR\n  accTitle: Data [flow] <x>\n  A'), 'Data flow x');
  assert.throws(() => gatePage('a.md', fence(FLOW)), /needs the diagram folder/);
  assert.throws(() => gatePage('a.md', fence('pie\n "a": 1'), null, { diagrams: new Map() }), /a\.md, line 1: the mermaid diagram is refused/);
  assert.equal(sourceLink(null, 'x', 'a.md'), null);
  assert.throws(() => sourceLink('https://evil.example/x/y/blob', 'r', 'a.md'), /sourceUrl/);
});

test('diagrams: the content gate writes each .mmd and the list, links home-page pictures from the top, and checks the picture links', () => {
  const root = tree({ 'maps/MAP.md': `# Map\n\n${fence(FLOW)}\n`, 'notes/a.md': `# A\n\n${fence(SEQ)}\n\n${fence(FLOW)}\n` });
  const out = join(tmp('diagram-out-'), 'content');
  const dia = join(tmp('diagram-mmd-'), 'diagrams');
  runGate(root, out, { files: ['maps/MAP.md'], folders: ['notes'] }, { site: { title: 'B', home: 'maps/MAP.md' }, diagramsDir: dia, revision: 'abc1234' });
  assert.deepEqual(readdirSync(dia).sort(), [`${sha256(FLOW)}.mmd`, `${sha256(SEQ)}.mmd`, 'diagrams.json'].sort());
  assert.equal(readFileSync(join(dia, `${sha256(SEQ)}.mmd`), 'utf8'), SEQ);
  const list = JSON.parse(readFileSync(join(dia, 'diagrams.json'), 'utf8'));
  assert.equal(list.revision, 'abc1234');
  assert.deepEqual(list.diagrams[sha256(SEQ)], { file: 'notes/a.md', line: 3, type: 'sequenceDiagram' });
  assert.match(readFileSync(join(out, 'index.md'), 'utf8'), new RegExp(`\\(\\./static/diagrams/${sha256(FLOW)}-light\\.svg\\)`), 'home page pictures are linked from the top');
  assert.match(readFileSync(join(out, 'notes', 'a.md'), 'utf8'), /^Diagram source: `notes\/a\.md`, line 3 at revision `abc1234`$/m);
  assert.doesNotMatch(readFileSync(join(out, 'notes', 'a.md'), 'utf8'), /View the file/);
  assert.throws(() => runGate(root, join(tmp('o-'), 'c'), { folders: ['notes'] }, { site: {}, diagramsDir: dia }), /not empty/);
  assert.throws(() => runGate(root, join(tmp('o-'), 'c'), { folders: ['notes'] }, { site: {}, diagramsDir: join(tmp('d-'), 'd'), revision: 'a b' }), /revision/);
  assert.throws(() => runGate(root, join(tmp('o-'), 'c'), { folders: ['notes'] }, { site: {}, diagramsDir: join(tmp('d-'), 'd'), revision: 'abc', link: true }), /sourceUrl/);
  const bad = tree({ 'notes/a.md': `# A\n\n${fence('flowchart LR\n  A --> B\n  click A call x()')}\n` });
  assert.throws(() => runGate(bad, join(tmp('o-'), 'c'), { folders: ['notes'] }, { site: {}, diagramsDir: join(tmp('d-'), 'd') }), /notes\/a\.md, line 3: the mermaid diagram is refused: line 3: a click statement/);
  const pages = [{ file: 'notes/a.md', text: `![x](../static/diagrams/${sha256(FLOW)}-light.svg) ![y](../static/diagrams/${'0'.repeat(64)}-dark.svg) ![z](../static/diagrams/other.svg)` }];
  assert.deepEqual(brokenLinks(pages, new Map([[sha256(FLOW), {}]])), [`notes/a.md -> ../static/diagrams/${'0'.repeat(64)}-dark.svg`, 'notes/a.md -> ../static/diagrams/other.svg']);
});

test('SVG gate: a plain Mermaid-like SVG passes', () => {
  assert.deepEqual(checkSvg(SVG), []);
  assert.deepEqual(checkSvg(`<?xml version="1.0" encoding="UTF-8"?>\n${SVG}`), []);
});

test('SVG gate: script, foreignObject, image, links, animation, event attributes and outside references are refused', () => {
  const inject = (s) => SVG.replace('</svg>', `${s}</svg>`);
  const cases = {
    '<script>alert(1)</script>': /<script> is not an allowed/,
    '<foreignObject><div xmlns="http://www.w3.org/1999/xhtml">x</div></foreignObject>': /<foreignObject> is not an allowed/,
    '<image href="https://evil.example/x.png"/>': /<image> is not an allowed/,
    '<a href="https://evil.example"><text>x</text></a>': /<a> is not an allowed/,
    '<set attributeName="href" to="javascript:alert(1)"/>': /<set> is not an allowed/,
    '<animate attributeName="x"/>': /<animate> is not an allowed/,
    '<iframe src="x"></iframe>': /<iframe> is not an allowed/,
    '<g onload="alert(1)"/>': /event attribute/,
    '<rect onclick=\'x()\'/>': /event attribute/,
    '<use href="https://evil.example/s.svg#x"/>': /not a #fragment/,
    '<use xlink:href="/static/x.svg#a"/>': /not a #fragment/,
    '<use href="&#x6a;avascript:alert(1)"/>': /not a #fragment/,
    '<rect fill="url(https://evil.example/x)"/>': /url\(https/,
    '<rect style="fill: url(//evil.example/x)"/>': /style>: url/,
    '<style>@import url(https://evil.example/x.css);</style>': /@import/,
    '<style>#a{background:url("https://evil.example/x")}</style>': /<style>: url/,
    '<style>#a{background:url(data:image/png;base64,AA)}</style>': /<style>: url\(data/,
    '<rect style="behavior: url(#x)"/>': /CSS that runs code/,
    '<g><rect></g>': /not balanced/,
    '<g x=unquoted/>': /opens no well-formed tag/,
    '<rect data-x="data:text/html,x"/>': /javascript: or data: URL/,
  };
  for (const [frag, re] of Object.entries(cases)) assert.match(checkSvg(inject(frag)).join('; '), re, frag);
  assert.match(checkSvg(`<!DOCTYPE svg [<!ENTITY x "y">]>${SVG}`).join(), /does not start with <svg|DOCTYPE/);
  assert.match(checkSvg(SVG.replace('<style>', '<style><![CDATA[').replace('</style>', ']]></style>')).join(), /CDATA/);
  assert.match(checkSvg(SVG.replace('<svg', '<?xml-stylesheet href="https://evil.example/x.css"?><svg')).join(), /processing instruction|does not start/);
  assert.match(checkSvg('<html><svg></svg></html>').join(), /does not start with <svg/);
  assert.match(checkSvg(`${SVG}<svg></svg>`).join(), /2 root elements/);
  assert.match(checkSvg(`<svg>${' '.repeat(1000001)}</svg>`).join(), /larger than/);
});

test('SVG gate: the stamp names the source, line and revision, and cannot end the comment early', () => {
  const s = stampSvg(SVG, { file: 'notes/a--b.md', line: 7, revision: 'r-->x', hash: 'f'.repeat(64), kit: '1.4.0' });
  assert.match(s, /^<svg [^>]*><!-- Brain site diagram\. Source: notes\/a-b\.md, line 7, revision r-x\. Drawn at build time by brain site kit 1\.4\.0 from f{64}\.mmd\. --><style>/);
  assert.deepEqual(checkSvg(s), []);
  assert.equal(sizeSvgTag('<svg id="d" width="100%" stroke-width="2" viewBox="4 4 1276.05 183">'), '<svg width="1277" height="183" id="d" stroke-width="2" viewBox="4 4 1276.05 183">', 'the picture gets its drawn size');
  assert.equal(sizeSvgTag('<svg id="d">'), '<svg id="d">');
});

test('install: exactly the listed diagrams, light and dark, each through the SVG gate, stamped, with a manifest', () => {
  const h = sha256(FLOW);
  const dia = tree({ 'diagrams.json': JSON.stringify({ revision: 'abc', diagrams: { [h]: { file: 'notes/a.md', line: 3, type: 'flowchart' } } }) });
  const rendered = tree({ [`${h}-light.svg`]: SVG, [`${h}-dark.svg`]: SVG, 'rendered.txt': '1 diagram(s)\n' });
  const q = tmp('quartz-');
  const manifest = installDiagrams(rendered, dia, q, '1.4.0');
  const light = readFileSync(join(q, 'quartz', 'static', 'diagrams', `${h}-light.svg`), 'utf8');
  assert.match(light, /Source: notes\/a\.md, line 3, revision abc/);
  assert.deepEqual(manifest, { [`static/diagrams/${h}-light.svg`]: sha256(light), [`static/diagrams/${h}-dark.svg`]: sha256(readFileSync(join(q, 'quartz', 'static', 'diagrams', `${h}-dark.svg`))) });
  assert.throws(() => installDiagrams(tree({ [`${h}-light.svg`]: SVG }), dia, tmp('q-'), '1.4.0'), /-dark\.svg was not rendered/);
  assert.throws(() => installDiagrams(tree({ [`${h}-light.svg`]: SVG, [`${h}-dark.svg`]: SVG, 'extra.svg': SVG }), dia, tmp('q-'), '1.4.0'), /extra\.svg is not a diagram the content gate wrote/);
  const q2 = tmp('q-');
  assert.throws(() => installDiagrams(tree({ [`${h}-light.svg`]: SVG, [`${h}-dark.svg`]: SVG.replace('</svg>', '<script>x</script></svg>') }), dia, q2, '1.4.0'), /dark\.svg: <script>/);
  assert.equal(existsSync(join(q2, 'quartz', 'static', 'diagrams')), false, 'nothing is installed when one file fails');
});

test('output gate: every SVG is checked, static/diagrams holds only the manifest\'s files, and pictures point only at them', () => {
  const h = sha256(FLOW);
  const name = `static/diagrams/${h}-light.svg`;
  const page = (src) => `<html><head><meta http-equiv="Content-Security-Policy" content="x" data-persist="true"><meta name="referrer" content="no-referrer" data-persist="true"><meta name="robots" content="noindex, nofollow" data-persist="true"></head><body><img src="${src}" alt="x"></body></html>`;
  const site = (files) => tree({ _headers: HEADERS, ...files });
  const good = site({ [name]: SVG, 'notes/a.html': page(`../${name}`) });
  assert.deepEqual(gate(good, HOST, {}, { [name]: sha256(SVG) }), []);
  assert.match(gate(good, HOST, {}, { [name]: sha256('other') }).join(), /not in the diagram manifest with this SHA-256/);
  assert.match(gate(good, HOST, {}, {}).join(), /is not a diagram of the manifest/);
  assert.match(gate(good, HOST, {}, {}).join(), /not in the diagram manifest with this SHA-256/);
  assert.match(gate(good, HOST, {}, { [name]: sha256(SVG), 'static/diagrams/gone.svg': 'x' }).join(), /gone\.svg: in the diagram manifest but not in the site/);
  assert.match(gate(site({ 'static/icon.svg': SVG.replace('</svg>', '<script>x</script></svg>') }), HOST, {}, {}).join(), /static\/icon\.svg: <script>/);
  assert.match(checkHtml(page(`../static/diagrams/${'0'.repeat(64)}-light.svg`), HOST, { [name]: 'x' }).join(), /is not a diagram of the manifest/);
  assert.deepEqual(checkHtml(page(`../${name}`), HOST, { [name]: 'x' }), []);
});

test('headers: the diagram folder gets its own restrictive policy; every path keeps the 1.3.2 headers', () => {
  assert.ok(HEADERS.startsWith("/*\n  Referrer-Policy: no-referrer\n  X-Robots-Tag: noindex, nofollow\n  Content-Security-Policy: frame-ancestors 'none'\n  X-Frame-Options: DENY\n  X-Content-Type-Options: nosniff\n\n"));
  assert.ok(HEADERS.endsWith("/static/diagrams/*\n  ! Content-Security-Policy\n  Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; frame-ancestors 'none'\n"));
  assert.equal(HEADERS.split('\n\n').length, 2, 'two rules');
});

// Cloudflare Pages' _headers rules as its documentation states them (pages/configuration/headers, read 2026-12-11):
// rules apply in file order, every matching rule adds its headers, a header set twice is joined with ", ", and
// "! Name" removes what earlier rules added.
function pagesHeaders(text, path) {
  const out = new Map();
  for (const block of text.trim().split(/\n\s*\n/)) {
    const [pattern, ...lines] = block.split('\n');
    const re = new RegExp(`^${pattern.trim().replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`);
    if (!re.test(path)) continue;
    for (const line of lines.map((l) => l.trim())) {
      if (line.startsWith('! ')) { out.delete(line.slice(2).trim().toLowerCase()); continue; }
      const i = line.indexOf(':');
      const name = line.slice(0, i).trim().toLowerCase(), value = line.slice(i + 1).trim();
      out.set(name, out.has(name) ? `${out.get(name)}, ${value}` : value);
    }
  }
  return out;
}
// What the live response showed on 2026-12-10 and 2026-12-11 (seb-source#197) is what a layer that cuts the policy at
// ";", drops the part naming frame-ancestors and appends its own gives for Pages' comma-joined header. The router in
// front of Pages re-asserts frame-ancestors (plan 3.3 of the public brain plan); this models that observed effect.
const reassert = (csp) => [...csp.split(';').map((s) => s.trim()).filter((s) => s && !/frame-ancestors/i.test(s)), "frame-ancestors 'none'"].join('; ');

test('headers (1.4.4): a diagram file gets one whole policy through Pages and the router (seb-source#197)', async () => {
  const before = "/*\n  Content-Security-Policy: frame-ancestors 'none'\n  X-Content-Type-Options: nosniff\n\n/static/diagrams/*\n  Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:\n";
  const joined = pagesHeaders(before, '/static/diagrams/x.svg').get('content-security-policy');
  assert.equal(joined, "frame-ancestors 'none', default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:");
  assert.equal(reassert(joined), "style-src 'unsafe-inline'; img-src data:; font-src data:; frame-ancestors 'none'", 'the live header of #197');
  const now = pagesHeaders(HEADERS, '/static/diagrams/x.svg');
  assert.equal(now.get('content-security-policy'), DIAGRAM_POLICY, 'one policy, not joined');
  assert.equal(now.get('x-content-type-options'), 'nosniff');
  assert.deepEqual(diagramHeaderProblems({ 'content-type': 'image/svg+xml', 'x-content-type-options': 'nosniff', 'content-security-policy': reassert(now.get('content-security-policy')) }), [], 'the router keeps it whole');
  assert.equal(pagesHeaders(HEADERS, '/index.html').get('content-security-policy'), "frame-ancestors 'none'", 'pages keep only frame-ancestors');
  // The post-deploy check: the live header of #197 fails, the fixed one passes.
  const live = { 'content-type': 'image/svg+xml', 'x-content-type-options': 'nosniff' };
  assert.match(diagramHeaderProblems({ ...live, 'content-security-policy': reassert(joined) }).join(), /default-src is null/);
  assert.match(diagramHeaderProblems({ ...live, 'content-security-policy': joined }).join(), /more than one policy/);
  assert.match(diagramHeaderProblems({ ...live, 'content-security-policy': `${DIAGRAM_POLICY}; script-src 'self'` }).join(), /extra directive script-src/);
  assert.match(diagramHeaderProblems({ 'content-type': 'text/html', 'content-security-policy': DIAGRAM_POLICY }).join(), /not image\/svg\+xml.*nosniff/);
  const h = 'a'.repeat(64);
  const fake = (responses) => async (url) => { const r = responses[String(url)]; return { status: r ? 200 : 404, headers: new Headers(r?.headers ?? {}), text: async () => r?.body ?? '' }; };
  const site = 'https://brains.example/b/';
  const homeHeaders = { 'content-security-policy': "frame-ancestors 'none'", 'x-content-type-options': 'nosniff' };
  const svgUrl = `${site}static/diagrams/${h}-light.svg`;
  const ok = await checkLive(site, null, fake({ [site]: { headers: homeHeaders, body: `<img src="./static/diagrams/${h}-light.svg">` }, [svgUrl]: { headers: { ...live, 'content-security-policy': DIAGRAM_POLICY } } }));
  assert.deepEqual(ok, { problems: [], checked: svgUrl });
  const bad = await checkLive(site, null, fake({ [site]: { headers: homeHeaders, body: `<img src="./static/diagrams/${h}-light.svg">` }, [svgUrl]: { headers: { ...live, 'content-security-policy': reassert(joined) } } }));
  assert.match(bad.problems.join(), /default-src is null/);
  assert.deepEqual(await checkLive(site, null, fake({ [site]: { headers: homeHeaders, body: 'no diagrams' } })), { problems: [], nothing: true });
  await assert.rejects(checkLive(site, 'https://evil.example/static/diagrams/x.svg', fake({ [site]: { headers: homeHeaders } })), /not a diagram of this site/);
});

test('diagram source captions retain their provenance, and direct SVG requests retain the inert policy', () => {
  const info = { diagrams: new Map(), revision: 'abc1234', sourceUrl: 'https://github.com/example/brain/blob', link: true };
  const h = sha256(FLOW);
  const page = gatePage('notes/deep/a.md', `# A\n\n${fence(FLOW)}\n`, null, info);
  const caption = page.split('\n').find((l) => l.startsWith('Diagram source:'));
  assert.ok(caption.endsWith(' · [View the file](https://github.com/example/brain/blob/abc1234/notes/deep/a.md)'), caption);
  // The home page's links are written from the top, like its pictures.
  const root = tree({ 'MAP.md': `# Map\n\n${fence(FLOW)}\n` });
  const out = join(tmp('full-out-'), 'c');
  runGate(root, out, { files: ['MAP.md'] }, { site: { home: 'MAP.md' }, diagramsDir: join(tmp('full-d-'), 'd') });
  assert.ok(readFileSync(join(out, 'index.md'), 'utf8').includes(`](./static/diagrams/${h}-light.svg)`));
  // The links are not broken links, and the output gate takes a plain <a> to a diagram of the manifest.
  assert.deepEqual(brokenLinks([{ file: 'notes/deep/a.md', text: page }, { file: 'index.md', text: '' }], info.diagrams), []);
  const html = `<html><head><meta http-equiv="Content-Security-Policy" content="x" data-persist="true"><meta name="referrer" content="no-referrer" data-persist="true"><meta name="robots" content="noindex, nofollow" data-persist="true"></head><body><a href="../../static/diagrams/${h}-light.svg" class="internal">Open full size</a></body></html>`;
  assert.deepEqual(checkHtml(html, HOST, { [`static/diagrams/${h}-light.svg`]: 'x' }), []);
  // Opened at the top level, the SVG is served under /static/diagrams/*: one policy with no script source at all
  // (default-src 'none'), nothing loaded but data: images and fonts, inline styles only, no framing; the /* rule adds
  // nosniff, so the browser keeps the .svg content type.
  const [all, svgRule] = HEADERS.split('\n\n');
  assert.match(svgRule, /^\/static\/diagrams\/\*\n  ! Content-Security-Policy\n  Content-Security-Policy: default-src 'none'; /);
  assert.doesNotMatch(svgRule, /script-src|unsafe-eval|'self'|https?:/);
  assert.match(svgRule, /frame-ancestors 'none'/);
  assert.match(all, /^\/\*\n[\s\S]*X-Content-Type-Options: nosniff/);
  // And the SVG gate refuses what could run in a top-level SVG document.
  for (const bad of ['<script>x</script>', '<a href="https://x"><text>x</text></a>', '<foreignObject><div/></foreignObject>', '<rect onclick="x"/>', '<set attributeName="href" to="javascript:x"/>']) {
    assert.notDeepEqual(checkSvg(SVG.replace('</svg>', `${bad}</svg>`)), [], bad);
  }
});

test('build: full-size controls use the same gated images, keep source code escaped and return to the opener', () => {
  const hash = sha256(FLOW);
  const img = (theme) => `<img src="../../static/diagrams/${hash}-${theme}.svg#w2050" alt="A &quot;label&quot;"/>`;
  const pair = `<p>${img('light')}${img('dark')}</p>`;
  const source = '<pre><code>&lt;img src="diagram"&gt;</code></pre>';
  const read = (h) => { assert.equal(h, hash); return SVG; };
  const page = diagramViews(pair + source + pair, read);
  assert.equal(page, diagramViews(pair + source + pair, read));
  assert.equal(diagramViews(page, read), page, 'a repeated build pass is idempotent');
  assert.ok(page.includes(source));
  for (const n of [1, 2]) {
    const id = `diagram-reader-${hash}-${n}`;
    assert.ok(page.includes(`popover id="${id}"`));
    assert.ok(page.includes(`popovertarget="${id}">Open full size</button>`));
    assert.ok(page.includes(`popovertarget="${id}" popovertargetaction="hide"`));
  }
  assert.equal(page.split(img('light')).length - 1, 4);
  assert.equal(page.split(img('dark')).length - 1, 4);
  assert.doesNotMatch(page, /<script|on(?:click|load)=/);
  assert.equal(diagramViews('<p>Ordinary article.</p>', read), '<p>Ordinary article.</p>');
  assert.equal(diagramViews(pair.replace('-dark.svg', '-light.svg'), read).includes('popover'), false);
  assert.match(diagramViews(pair.replaceAll('#w2050', ''), read), /data-width="unknown"/);
});

test('table scroll hints carry the tab stop, preserve native tables and survive repeated builds', () => {
  const table = '<table><thead><tr><th>Flow</th><th>This run</th></tr></thead></table>';
  const wrapper = '<div class="table-container">';
  const other = table + wrapper + '<p>Ordinary text</p></div>' +
    '<code>&lt;div class="table-container"&gt;&lt;table&gt;</code>';
  const body = wrapper + table + '</div>' + other + wrapper + '\n' + table + '</div>';
  const source = '<html><head></head><body>' + body + '</body></html>';
  const region = '<div class="table-container" role="region" aria-label="Table" tabindex="-1">';
  const hint = '<div class="table-overflow"><span class="table-hint" tabindex="0">Scroll sideways</span></div>';
  const href = '../table-hints.css';
  const expected = `<html><head><link rel="stylesheet" href="${href}"/></head><body>` +
    region + hint + table + '</div>' + other + region + hint + '\n' + table + '</div></body></html>';
  assert.equal(diagramViews(source, undefined, href), expected);
  assert.equal(diagramViews(expected, undefined, href), expected);
  assert.equal(diagramViews('<head></head>' + other), '<head></head>' + other);
});

test('the table tab stop is displayed only when the overflow track has positive width', () => {
  const css = readFileSync(new URL('assets/table-hints.css', kit), 'utf8');
  assert.match(css, /\.table-hint\s*\{\s*display: none;/);
  assert.match(css, /@container table-overflow \(width > 0px\)\s*\{\s*\.table-hint\s*\{\s*display: block;/);
});

test('wide maps start on the right only when it has substantially more nodes in the upper half', () => {
  const nodes = (xs) => `<svg viewBox="4 4 2000 1000">${xs.map(x => `<g class="node default" id="n${x}" transform="translate(${x}, 110)"></g>`).join('')}</svg>`;
  assert.equal(startsAtRight(nodes([100, 1450, 1550, 1650, 1750])), true);
  assert.equal(startsAtRight(nodes([100, 200, 1450, 1550, 1650, 1750])), false);
  assert.equal(startsAtRight(nodes([1500, 1600, 1700]).replaceAll(', 110)', ', 800)')), false);
  assert.equal(startsAtRight(SVG), false);
});

test('csp: the page policy is byte-identical to kit 1.3.2\'s', () => {
  const v132 = "default-src 'none'; script-src 'self' %HASHES%; style-src 'self'; style-src-attr 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none'; frame-src 'none'; worker-src 'none'";
  assert.equal(POLICY.join('; '), v132);
  assert.equal(policyFor('<head></head>'), v132.replace("'self' %HASHES%;", "'self';"));
});

test('render lockfile: the committed lockfile matches its pins; any change is refused', () => {
  const text = readFileSync(new URL('render/package-lock.json', kit), 'utf8');
  assert.deepEqual(lockProblems(text, pins.render), []);
  assert.deepEqual(Object.fromEntries(Object.entries(pins.render.packages).map(([n, p]) => [n, p.version])), { mermaid: '12.3.0', '@mermaid-js/mermaid-cli': '12.2.0', puppeteer: '25.19.0' });
  const pkg = JSON.parse(readFileSync(new URL('render/package.json', kit), 'utf8'));
  assert.deepEqual(pkg.dependencies, { '@mermaid-js/mermaid-cli': '12.2.0', mermaid: '12.3.0', puppeteer: '25.19.0' });
  const lock = JSON.parse(text);
  const edit = (f) => { const l = structuredClone(lock); f(l); return JSON.stringify(l, null, 2); };
  const repin = (t) => ({ ...pins.render, lockfileSha256: sha256(t) });
  const moved = edit((l) => { l.packages['node_modules/mermaid'].resolved = 'https://evil.example/mermaid.tgz'; });
  assert.match(lockProblems(moved, repin(moved)).join(), /node_modules\/mermaid does not come from registry\.npmjs\.org/);
  const script = edit((l) => { l.packages['node_modules/ws'].hasInstallScript = true; });
  assert.match(lockProblems(script, repin(script)).join(), /node_modules\/ws has an install script/);
  const version = edit((l) => { l.packages['node_modules/mermaid'].version = '12.4.1'; });
  assert.match(lockProblems(version, repin(version)).join(), /mermaid is not 12\.3\.0/);
  const noint = edit((l) => { delete l.packages['node_modules/ws'].integrity; });
  assert.match(lockProblems(noint, repin(noint)).join(), /ws has no sha512 integrity/);
  assert.match(lockProblems(`${text} `, pins.render).join(), /has SHA-256 [0-9a-f]{64}, pinned/);
});

test('widths (kit 1.4.1): picture links of installed diagrams get their drawn width, rounded up to 50 px', async () => {
  const { widthBucket, tagWidths, tagContent } = await import('../lib/svg-gate.mjs');
  assert.equal(widthBucket('<svg width="1277" height="183" viewBox="4 4 1276 183">'), 1300);
  assert.equal(widthBucket('<svg width="20">'), 50);
  assert.equal(widthBucket('<svg width="99999">'), 3000);
  assert.equal(widthBucket('<svg viewBox="0 0 1 1">'), null);
  const h = sha256(FLOW), other = '0'.repeat(64);
  assert.equal(tagWidths(`![a](../static/diagrams/${h}-light.svg)![a](../static/diagrams/${h}-dark.svg) ![b](static/diagrams/${other}-light.svg) [c](x.md)`, { [h]: 700 }),
    `![a](../static/diagrams/${h}-light.svg#w700)![a](../static/diagrams/${h}-dark.svg#w700) ![b](static/diagrams/${other}-light.svg) [c](x.md)`);
  const q = tmp('quartz-');
  mkdirSync(join(q, 'quartz', 'static', 'diagrams'), { recursive: true });
  writeFileSync(join(q, 'quartz', 'static', 'diagrams', `${h}-light.svg`), '<svg width="640" height="10"></svg>');
  const content = tree({ 'notes/a.md': `![a](../static/diagrams/${h}-light.svg)`, 'b.md': 'no pictures' });
  assert.equal(tagContent(content, q), 1);
  assert.equal(readFileSync(join(content, 'notes', 'a.md'), 'utf8'), `![a](../static/diagrams/${h}-light.svg#w650)`);
  assert.deepEqual(checkHtml(`<html><head><meta http-equiv="Content-Security-Policy" content="x" data-persist="true"><meta name="referrer" content="no-referrer" data-persist="true"><meta name="robots" content="noindex, nofollow" data-persist="true"></head><body><img src="../static/diagrams/${h}-light.svg#w650"></body></html>`, HOST, { [`static/diagrams/${h}-light.svg`]: 'x' }), [], 'the output gate reads the name without its fragment');
});

test('render config (1.4.4): each theme\'s SVG carries that theme\'s paper, the colour of its card', async () => {
  const { THEMES, paperOf } = await import('../render/config.mjs');
  assert.deepEqual([paperOf('light'), paperOf('dark')], ['#f8fbfd', '#101d28']);
  for (const t of ['light', 'dark']) assert.equal(THEMES[t].background, paperOf(t));
  const render = readFileSync(new URL('render/render.mjs', kit), 'utf8');
  assert.match(render, /backgroundColor: paperOf\(theme\), mermaidConfig: mermaidConfig\(hash, theme\)/, 'the renderer sets it on each SVG');
  assert.doesNotMatch(render, /'transparent'/);
  const scss = readFileSync(new URL('assets/custom.scss', kit), 'utf8');
  assert.match(scss, /--diagram-paper: light-dark\(#f8fbfd, #101d28\);/, 'the card uses the same paper');
  assert.doesNotMatch(scss, /mix-blend-mode:/, 'the scroll cue sits outside the drawing');
  // What mermaid-cli writes for that option passes the SVG gate.
  for (const t of ['light', 'dark']) assert.deepEqual(checkSvg(SVG.replace('background-color: transparent;', `background-color: ${paperOf(t)};`)), []);
});

test('render config: strict, plain SVG labels, deterministic ids, a wrapping width that keeps dotted names whole', async () => {
  const { BASE, THEMES, WRAPPING_WIDTH, mermaidConfig } = await import('../render/config.mjs');
  assert.equal(BASE.securityLevel, 'strict');
  assert.equal(BASE.htmlLabels, false);
  assert.equal(BASE.flowchart.htmlLabels, false);
  assert.equal(BASE.deterministicIds, true);
  assert.deepEqual([BASE.maxTextSize, BASE.maxEdges], [50000, 500]);
  assert.ok(WRAPPING_WIDTH >= 400, 'Mermaid\'s 200 px default splits names like Microsoft.Data.Sqlite');
  assert.equal(BASE.flowchart.wrappingWidth, WRAPPING_WIDTH);
  assert.deepEqual(Object.keys(THEMES), ['light', 'dark']);
  const c = mermaidConfig('abc', 'dark');
  assert.equal(c.deterministicIDSeed, 'abc');
  assert.equal(c.themeVariables.darkMode, true);
  assert.equal(c.securityLevel, 'strict');
  assert.equal(JSON.stringify(c).includes('iconPacks'), false);
});

test('diagram-source marker: a generated page names the real source in the caption, the link and the list; bad markers are refused', () => {
  const marked = (m) => `# Map\n\n${m}\n${fence(FLOW)}\n`;
  // Without a marker: the page's own file and the fence's line, as before.
  const plain = runGateFor({ 'MAP.md': `# Map\n\n${fence(FLOW)}\n` }, {});
  assert.match(plain.page, /Diagram source: `MAP\.md`, line 3 at revision `r1` · \[View the file\]\(https:\/\/github\.com\/example\/brain\/blob\/r1\/MAP\.md\)/);
  // A file of the gathered tree.
  const inTree = runGateFor({ 'MAP.md': marked('<!-- diagram-source: notes/source.md#L14 -->'), 'notes/source.md': '# Source' }, {}, { files: ['MAP.md'], folders: ['notes'] });
  assert.match(inTree.page, /Diagram source: `notes\/source\.md`, line 14 at revision `r1` · \[View the file\]\(https:\/\/github\.com\/example\/brain\/blob\/r1\/notes\/source\.md#L14\)/);
  assert.doesNotMatch(inTree.page, /diagram-source:/, 'the marker line leaves the page');
  assert.deepEqual(inTree.list.diagrams[sha256(FLOW)], { file: 'notes/source.md', line: 14, type: 'flowchart' });
  // A file outside the gathered tree that site.json allows, without a line.
  const allowed = runGateFor({ 'MAP.md': marked('<!-- diagram-source: brain/README.md -->') }, { diagramSources: ['brain/'] });
  assert.match(allowed.page, /Diagram source: `brain\/README\.md` at revision `r1`/);
  assert.deepEqual(allowed.list.diagrams[sha256(FLOW)], { file: 'brain/README.md', line: null, type: 'flowchart' });
  // Refused.
  assert.throws(() => runGateFor({ 'MAP.md': marked('<!-- diagram-source: brain/README.md#L14 -->') }, {}), /neither a file the folder allowlist takes in nor in site\.json diagramSources/);
  for (const bad of ['<!-- diagram-source: ../secret.md -->', '<!-- diagram-source: /etc/passwd -->', '<!-- diagram-source: a/./b.md -->', '<!-- diagram-source: a\b.md -->', '<!-- diagram-source: a.md#L0 -->', '<!-- diagram-source: a.md#x -->', '<!-- diagram-source:-->', '<!-- diagram-source: a.md']) {
    assert.throws(() => runGateFor({ 'MAP.md': marked(bad), 'a.md': 'x' }, { diagramSources: ['a.md'] }), /diagram-source marker is not/, bad);
  }
  assert.throws(() => runGateFor({ 'MAP.md': `# Map\n\n<!-- diagram-source: a.md -->\n\n${fence(FLOW)}\n`, 'a.md': 'x' }, {}), /directly before a mermaid fence/);
  assert.throws(() => runGateFor({ 'MAP.md': `# Map\n\n<!-- diagram-source: a.md -->\ntext\n`, 'a.md': 'x' }, {}), /directly before a mermaid fence/);
});

function runGateFor(files, site, allow = { files: ['MAP.md'] }) {
  const root = tree(files);
  const out = join(tmp('o-'), 'c');
  const dia = join(tmp('d-'), 'd');
  runGate(root, out, allow, { site: { title: 'B', home: 'MAP.md', sourceUrl: 'https://github.com/example/brain/blob', ...site }, diagramsDir: dia, revision: 'r1', link: true });
  return { page: readFileSync(join(out, 'index.md'), 'utf8'), list: JSON.parse(readFileSync(join(dia, 'diagrams.json'), 'utf8')) };
}

test('diagram-source marker: a file outside the folder allowlist is never named, even when it is on disk (Review-E)', () => {
  const files = { 'public/MAP.md': `# Map\n\n<!-- diagram-source: private/secret.md#L1 -->\n${fence(FLOW)}\n`, 'private/secret.md': 'secret', 'public/notes.md': '# Notes' };
  const site = { title: 'B', home: 'public/MAP.md', sourceUrl: 'https://github.com/example/brain/blob' };
  const run = (f, extra = {}) => {
    const root = tree(f);
    const out = join(tmp('o-'), 'c');
    runGate(root, out, { folders: ['public'] }, { site: { ...site, ...extra }, diagramsDir: join(tmp('d-'), 'd'), revision: 'r1', link: true });
    return readFileSync(join(out, 'index.md'), 'utf8');
  };
  assert.throws(() => run(files), /private\/secret\.md is neither a file the folder allowlist takes in nor in site\.json diagramSources/);
  const inside = run({ ...files, 'public/MAP.md': files['public/MAP.md'].replace('private/secret.md#L1', 'public/notes.md#L1') });
  assert.match(inside, /Diagram source: `public\/notes\.md`, line 1 at revision `r1`/);
  assert.throws(() => run(files, { diagramSources: ['../private/'] }), /diagramSources is a list of plain relative paths/);
  assert.throws(() => run(files, { diagramSources: ['/private/'] }), /diagramSources is a list of plain relative paths/);
});
