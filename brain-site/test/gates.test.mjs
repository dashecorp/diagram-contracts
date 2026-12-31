// Run: node --test "kit/site/test/*.test.mjs"
// The site kit's gates are pure functions over text; these tests need no Quartz, no install and
// no network. Every page and site here is made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, mkdirSync, readdirSync, cpSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { escapeInline, cleanBody, stripFrontmatter, titleOf, gatePage, checkPage, runGate, listAllowed, safeString, navLine, homeLabelOf, linkTargets, brokenLinks, indexPage, homePage, allowProblem, neutraliseLine } from '../lib/content-gate.mjs';
import { symlinkSync } from 'node:fs';
import { checkConfig, checkTree } from '../lib/config-gate.mjs';
import { removeLine, siteConfig, basePathOf, siteEnv, pinProblems, installTheme } from '../lib/prepare-quartz.mjs';
import { patchText } from '../lib/patch-graph.mjs';
import { patchSearchText } from '../lib/patch-search.mjs';
import { addPolicy, policyFor, inlineScripts } from '../lib/csp.mjs';
import { checkHtml, checkCss, checkJs, external, VENDOR_EXEMPT, gate, PAGES_SPECIAL, decode } from '../lib/output-gate.mjs';
import { HEADERS } from '../lib/headers.mjs';
import { stripSourceMap } from '../lib/vendor.mjs';
import { checkLock, kitFiles, lockOf, treeHash, WALL_FILES, assertKitSource, manifestOf } from '../lib/kit-lock.mjs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';

const kit = new URL('..', import.meta.url);
const KIT_DIR = fileURLToPath(kit);
const pins = JSON.parse(readFileSync(new URL('pins.json', kit), 'utf8'));
const config = JSON.parse(readFileSync(new URL('quartz.config.yaml', kit), 'utf8'));
const HOST = 'example-brain.pages.dev';
const SITE = { title: 'Example brain', baseUrl: HOST };

const tree = (files) => {
  const root = mkdtempSync(join(tmpdir(), 'site-root-'));
  for (const [f, t] of Object.entries(files)) {
    mkdirSync(join(root, ...f.split('/').slice(0, -1)), { recursive: true });
    writeFileSync(join(root, f), t);
  }
  return root;
};
const fresh = () => join(mkdtempSync(join(tmpdir(), 'site-out-')), 'content');

test('content gate: raw HTML is escaped outside code, code spans and fences are kept', () => {
  assert.equal(escapeInline('a <script>x</script> b'), 'a &lt;script>x&lt;/script> b');
  assert.equal(escapeInline('keep `<div>` and ``a ` <b> ``'), 'keep `<div>` and ``a ` <b> ``');
  assert.equal(escapeInline('3 < 4 and x<y'), '3 < 4 and x&lt;y');
  assert.equal(escapeInline('<!-- c --> <?php ?>'), '&lt;!-- c --> &lt;?php ?>');
  const body = 'text <img src=x onerror=alert(1)>\n```html\n<div>kept</div>\n```\nafter <b>';
  assert.equal(cleanBody(body), 'text &lt;img src=x onerror=alert(1)>\n```html\n<div>kept</div>\n```\nafter &lt;b>');
});

test('content gate: remote images become alt text, script links become text, normal links stay', () => {
  assert.equal(cleanBody('![chart](https://evil.example/x.png) and ![l](//cdn/x.png) ![d](data:image/png;base64,AA)'), 'chart and l d');
  assert.equal(cleanBody('![ref][r]'), 'ref');
  assert.equal(cleanBody('[click](javascript:alert(1)) [ok](https://example.com) [rel](notes/x.md)'), 'click [ok](https://example.com) [rel](notes/x.md)', 'no stray ) is left');
  assert.equal(neutraliseLine('![x](https://evil.example/a(1).png) and [d](data:text/html,<b>(x)</b>) end'), 'x and d end');
  assert.equal(neutraliseLine('[c]( <javascript:alert(1)> )'), 'c');
});

test('content gate: a reference definition that points at a script or data URL is dropped, so its reference stays text', () => {
  for (const def of ['[r]: javascript:alert(1)', '  [r]: <JavaScript:alert(1)>', '[r]: data:text/html;base64,AA', '[r]: vbscript:x']) {
    assert.equal(cleanBody(`[click][r]\n\n${def}`), '[click][r]\n\n', def);
  }
  assert.equal(cleanBody('[ok][r]\n\n[r]: https://example.com'), '[ok][r]\n\n[r]: https://example.com');
  assert.equal(cleanBody('```\n[r]: javascript:x\n```'), '```\n[r]: javascript:x\n```', 'code is kept');
});

test('content gate: every frontmatter kind is replaced; title, tags and strings are safe', () => {
  for (const fm of ['---\npermalink: ../../x\naliases: [..]\n---\n', '---toml\npermalink = "../x"\n---\n', '---json\n{"permalink":"/x"}\n---\n']) {
    const out = gatePage('notes/a.md', `${fm}# Real title\nbody`);
    assert.ok(out.startsWith('---\ntitle: "Real title"\ntags: ["notes"]\n---\n'), out);
    assert.ok(!/permalink|aliases/.test(out));
    assert.deepEqual(checkPage(out), []);
  }
  assert.equal(stripFrontmatter('no frontmatter\n---\nx'), 'no frontmatter\n---\nx');
  assert.equal(titleOf('```\n# not a title\n```\n# **Bold** [link](x)\n', 'f.md'), 'Bold link');
  assert.equal(titleOf('no heading', 'notes/2026-11-19-week-note.md'), '2026 11 19 week note');
  assert.equal(safeString('/etc/../passwd'), 'etc/‥/passwd');
  assert.match(checkPage('---\ntitle: "x"\npermalink: "y"\n---\n').join(), /permalink is not allowed/);
  assert.match(checkPage('---\ntitle: "x"\ntags: ["../up"]\n---\n').join(), /does not match/);
  assert.match(checkPage('---toml\ntitle = "x"\n---\n').join(), /not exactly ---/);
});

test('content gate: only allowlisted Markdown, a generated home page, nothing outside the output folder', () => {
  const root = tree({ 'BRAIN.md': '# Brain', 'events.ndjson': '{}', 'notes/a.md': '# A', 'notes/.hidden/b.md': '# B', 'notes/data.json': '{}', 'drafts/letter.md': '# private' });
  const allow = { files: ['BRAIN.md', 'missing.md'], folders: ['notes'] };
  assert.deepEqual(listAllowed(root, allow), ['BRAIN.md', 'notes/a.md']);
  const out = fresh();
  assert.deepEqual(runGate(root, out, allow, { site: SITE }), ['BRAIN.md', 'notes/a.md', 'index.md']);
  assert.deepEqual(readdirSync(out).sort(), ['BRAIN.md', 'index.md', 'notes']);
  const home = readFileSync(join(out, 'index.md'), 'utf8');
  assert.match(home, /^---\ntitle: "Example brain"\ntags: \["home"\]\n---\n# Example brain\n/);
  assert.match(home, /\n- \[Brain\]\(BRAIN\.md\)\n[\s\S]*## notes\n\n- \[A\]\(notes\/a\.md\)/);
  assert.throws(() => runGate(root, out, allow, { site: SITE }), /not empty/);
  assert.throws(() => runGate(tree({ 'index.md': '# I' }), fresh(), { files: ['index.md'] }), /index\.md is the home page/);
});

test('content gate: an allowlist entry that is absolute, climbs or holds a backslash is refused before anything is listed; so is a symbolic link', () => {
  for (const bad of ['../x', 'a/../b', '/etc', 'C:/x', 'a\\b', './a', 'a//b', '', 7]) assert.ok(allowProblem(bad), String(bad));
  for (const good of ['records', 'notes/a.md', 'BRAIN.md']) assert.equal(allowProblem(good), null, good);
  const root = tree({ 'a.md': '# A' });
  for (const allow of [{ folders: ['..'] }, { files: ['../a.md'] }, { files: '/a.md' }, { folders: [root] }, { folders: [''] }]) assert.throws(() => listAllowed(root, allow), /folders\.json/, JSON.stringify(allow));
  try {
    symlinkSync(join(root, 'a.md'), join(root, 'link.md'));
  } catch {
    return; // no symbolic links on this machine without a privilege; the check runs in CI
  }
  assert.throws(() => listAllowed(root, { files: ['link.md'] }), /symbolic link/);
});

test('content gate: the site may name an allowlisted file as its home page; its links are rebased to the top', () => {
  const root = tree({ 'maps/MAP.md': '# Title map\n\n- [A](../notes/a.md)\n- [web](https://example.com)\n<b>x</b>', 'notes/a.md': '# A\n[map home](../index.md)' });
  const allow = { files: ['maps/MAP.md'], folders: ['notes'] };
  const out = fresh();
  assert.deepEqual(runGate(root, out, allow, { site: { ...SITE, home: 'maps/MAP.md' } }), ['index.md', 'notes/a.md']);
  const home = readFileSync(join(out, 'index.md'), 'utf8');
  assert.match(home, /^---\ntitle: "Title map"\ntags: \["home"\]\n---\n# Title map\n/);
  assert.match(home, /- \[A\]\(notes\/a\.md\)\n- \[web\]\(https:\/\/example\.com\)\n&lt;b>x&lt;\/b>/);
  assert.doesNotMatch(home, /Brain home/, 'the home page has no link home');
  assert.deepEqual(checkPage(homePage('MAP.md', '---toml\nx = 1\n---\n# M', 'T')), []);
  assert.throws(() => runGate(root, fresh(), allow, { site: { ...SITE, home: 'notes/missing.md' } }), /not an allowlisted file/);
  assert.match(indexPage([{ file: 'x.md', title: 'X' }], 'T'), /^---\ntitle: "T"\ntags: \["home"\]\n---\n# T\n/);
});

test('content gate: each page links home and says when it last changed', () => {
  assert.equal(navLine('BRAIN.md', '2026-11-19'), '[← Brain home](index.md) · Last changed 2026-11-19\n\n');
  assert.equal(navLine('notes/x/y/z.md', null), '[← Brain home](../../../index.md)\n\n');
  const out = gatePage('notes/a.md', '# A\nbody', '2026-11-01');
  assert.match(out, /^---\ntitle: "A"\ntags: \["notes"\]\n---\n\[← Brain home\]\(\.\.\/index\.md\) · Last changed 2026-11-01\n\n# A\n/);
  assert.deepEqual(checkPage(out), []);
});

test('content gate: links must point at a page of the site; code and outside links are not checked', () => {
  assert.deepEqual(linkTargets('see [a](../a.md#x) and [web](https://x.org) and [top](#t)\n`[c](c.md)`\n```\n[d](d.md)\n```'), ['../a.md#x']);
  const pages = [{ file: 'index.md', text: '[k](notes/k.md)' }, { file: 'notes/k.md', text: '[home](../index.md) [rules](../AGENTS.md) [data](../data/policy.json) [gone](missing.md)' }];
  assert.deepEqual(brokenLinks(pages), ['notes/k.md -> ../AGENTS.md', 'notes/k.md -> ../data/policy.json', 'notes/k.md -> missing.md']);
  const root = tree({ 'BRAIN.md': '# Brain\n[rules](AGENTS.md)' });
  assert.throws(() => runGate(root, fresh(), { files: ['BRAIN.md'] }, { site: SITE }), /broken link BRAIN\.md -> AGENTS\.md/);
});

test('prepare: the site sets only its title and base URL; the base path follows the base URL', () => {
  const out = siteConfig(config, SITE);
  assert.equal(out.configuration.pageTitle, 'Example brain');
  assert.equal(out.configuration.baseUrl, HOST);
  assert.deepEqual(checkConfig(out, HOST), []);
  assert.equal(config.configuration.baseUrl, 'example.pages.dev', 'the kit config is not changed');
  for (const bad of [{ title: 'x', baseUrl: 'https://x.pages.dev' }, { title: 'x', baseUrl: 'x.pages.dev/../y' }, { title: 'x', baseUrl: 'localhost' }, { title: 'a\nb', baseUrl: HOST }, { baseUrl: HOST }]) {
    assert.throws(() => siteConfig(config, bad), /site\.json/, JSON.stringify(bad));
  }
  assert.equal(siteEnv(SITE), `BASE_URL=${HOST}\nSITE_HOST=${HOST}\nBASE_PATH=\n`);
  assert.equal(siteEnv({ baseUrl: 'x.pages.dev/brain' }), 'BASE_URL=x.pages.dev/brain\nSITE_HOST=x.pages.dev\nBASE_PATH=/brain\n');
  for (const bad of ['x.pages.dev\nNODE_OPTIONS=--require=/tmp/x', 'x.pages.dev/a=b', 'x.pages.dev ', 'X.pages.dev', 7]) assert.throws(() => siteEnv({ baseUrl: bad }), /baseUrl/, String(bad));
  assert.equal(basePathOf('x.pages.dev'), '');
  assert.equal(basePathOf('x.pages.dev/brain'), '/brain');
});

test('config gate: the kit config passes; each condition is enforced', () => {
  const ok = siteConfig(config, SITE);
  assert.deepEqual(checkConfig(ok, HOST), []);
  const bad = structuredClone(ok);
  bad.configuration.analytics = { provider: 'plausible' };
  bad.configuration.theme.fontOrigin = 'googleFonts';
  bad.configuration.theme.cdnCaching = true;
  bad.configuration.links.externalLinkIcon = true;
  bad.plugins.push({ source: 'quartz-community/graph', enabled: true }, { source: { evil: 1 }, enabled: true }, { source: '@quartz-community/explorer', enabled: true });
  bad.plugins[0].layout = { group: 'toolbar' };
  bad.layout = { groups: { toolbar: {} } };
  const p = checkConfig(bad, HOST).join('\n');
  for (const want of [/analytics/, /fontOrigin/, /cdnCaching/, /externalLinkIcon/, /"quartz-community\/graph" is not one/, /is not a string/, /explorer/, /layout group/, /layout groups are not allowed/]) assert.match(p, want);
  const missing = structuredClone(ok);
  missing.plugins = missing.plugins.filter((x) => x.source !== '@quartz-community/description');
  assert.match(checkConfig(missing, HOST).join(), /description is missing/, 'search needs the description plugin');
  assert.match(checkConfig(ok, 'other.host').join(), /baseUrl/);
  const dir = mkdtempSync(join(tmpdir(), 'site-q-'));
  writeFileSync(join(dir, 'quartz.ts'), 'tampered');
  writeFileSync(join(dir, 'quartz.lock.json'), '{}');
  mkdirSync(join(dir, '.quartz'));
  const t = checkTree(dir, pins, { CI: 'false', QUARTZ_ALLOW_BROKEN_PLUGINS: '1', ESBUILD_BINARY_PATH: '/x' }).join('\n');
  for (const want of [/not the stock file/, /quartz\.lock\.json/, /\.quartz\//, /QUARTZ_ALLOW_BROKEN_PLUGINS/, /ESBUILD_BINARY_PATH/, /CI is not/]) assert.match(t, want);
  const loaders = checkTree(dir, pins, { CI: 'true', NODE_OPTIONS: '--require /tmp/x.js', NODE_PATH: '/tmp' }).join('\n');
  assert.match(loaders, /NODE_OPTIONS is set/);
  assert.match(loaders, /NODE_PATH is set/);
  const shells = checkTree(dir, pins, { CI: 'true', LD_PRELOAD: '/tmp/x.so', LD_LIBRARY_PATH: '/tmp', BASH_ENV: '/tmp/x.sh', ENV: '/tmp/y.sh', npm_config_ignore_scripts: 'false', NPM_CONFIG_REGISTRY: 'https://evil.example/' }).join('\n');
  for (const name of ['LD_PRELOAD', 'LD_LIBRARY_PATH', 'BASH_ENV', 'ENV', 'npm_config_ignore_scripts', 'NPM_CONFIG_REGISTRY']) assert.match(shells, new RegExp(`(^|\\n)${name} is set`), name);
  assert.doesNotMatch(checkTree(dir, pins, { CI: 'true', NPM_TOKENISH: 'x', PATH: '/usr/bin' }).join('\n'), /NPM_TOKENISH|PATH is set/, 'other variables pass');
  const indexed = structuredClone(ok);
  indexed.configuration.contentIndex.enableSiteMap = true;
  indexed.configuration.contentIndex.enableRSS = true;
  assert.match(checkConfig(indexed, HOST).join(), /enableSiteMap must be false/);
  assert.match(checkConfig(indexed, HOST).join(), /enableRSS must be false/);
  assert.equal(config.configuration.contentIndex.enableSiteMap, false, 'no sitemap.xml: the site is not indexed');
});

test('prepare: every pin a build needs is recorded; a missing tree or graph hash stops the build', () => {
  assert.deepEqual(pinProblems(pins), []);
  const noTree = structuredClone(pins);
  noTree.quartz.tree = null;
  assert.deepEqual(pinProblems(noTree), ['pins.json has no Quartz tree hash']);
  const noGraph = structuredClone(pins);
  noGraph.graph.sha256Before = null;
  assert.deepEqual(pinProblems(noGraph), ['pins.json has no graph sha256Before']);
  const noSearch = structuredClone(pins);
  delete noSearch.search;
  assert.deepEqual(pinProblems(noSearch), ['pins.json has no search sha256Before', 'pins.json does not name the two search files']);
  const noFiles = structuredClone(pins);
  noFiles.search.files = [];
  assert.deepEqual(pinProblems(noFiles), ['pins.json does not name the two search files']);
  for (const f of ['prepare-quartz.mjs', 'patch-graph.mjs']) assert.doesNotMatch(readFileSync(new URL(`lib/${f}`, kit), 'utf8'), /=== null/, `${f} has no path for an unrecorded pin`);
});

test('prepare: the preconnect line is removed only when it is exactly the reviewed line', () => {
  const text = ['a', 'b', '        <link rel="preconnect" href="https://cdnjs.cloudflare.com" crossOrigin="anonymous" />', 'c'].join('\n');
  assert.equal(removeLine(text, 3, pins.quartz.removeLine.text), 'a\nb\nc');
  assert.throws(() => removeLine(text, 2, pins.quartz.removeLine.text), /line 2/);
});

test('config gate: either palette, any typeface, or any extra theme key is refused', () => {
  for (const change of [
    (theme) => { theme.colors.lightMode.light = '#ffffff'; },
    (theme) => { theme.colors.darkMode.light = '#000000'; },
    (theme) => { theme.typography.code = 'monospace'; },
    (theme) => { theme.typography.title = 'Inter'; },
  ]) {
    const changed = siteConfig(config, SITE);
    change(changed.configuration.theme);
    assert.match(checkConfig(changed, HOST).join(), /must match the kit theme exactly/);
  }
});

const customPath = 'quartz/styles/custom.scss';
const stockStyle = '@use "./variables.scss" as *;\n\n// put your custom CSS here!\n';

test('prepare: a missing or changed stock or replacement stylesheet is refused before writing', () => {
  const stylePins = pins.quartz.customStyle;
  assert.throws(() => installTheme(tree({}), KIT_DIR, stylePins), /ENOENT.*custom\.scss/);
  assert.throws(() => installTheme(tree({ [customPath]: 'changed' }), KIT_DIR, stylePins), /custom\.scss has SHA-256/);

  const dir = tree({ [customPath]: stockStyle });
  assert.throws(() => installTheme(dir, tree({}), stylePins), /ENOENT.*custom\.scss/);
  const changedKit = tree({ 'assets/custom.scss': 'changed' });
  assert.throws(() => installTheme(dir, changedKit, stylePins), /custom\.scss has SHA-256/);
  assert.equal(readFileSync(join(dir, customPath), 'utf8'), stockStyle);
});

test('prepare: the installed stylesheet matches its pin and the font assets are copied byte for byte', () => {
  const dir = tree({ [customPath]: stockStyle });
  installTheme(dir, KIT_DIR, pins.quartz.customStyle);
  const stylesheet = readFileSync(join(dir, customPath));
  assert.equal(createHash('sha256').update(stylesheet).digest('hex'), pins.quartz.customStyle.sha256After);
  const css = stylesheet.toString('utf8');
  const fontPaths = [...css.matchAll(/url\("([^"]+)"\)/g)].map(([, path]) => path);
  assert.deepEqual(fontPaths, ['static/fonts/inter-latin.woff2', 'static/fonts/jetbrains-mono-latin.woff2']);
  const stylesheetUrl = new URL(`https://${HOST}/brain/index-example.css`);
  for (const path of [...fontPaths, 'static/fonts/Inter-OFL.txt', 'static/fonts/JetBrainsMono-OFL.txt']) {
    assert.equal(new URL(path, stylesheetUrl).pathname, `/brain/${path}`);
    assert.deepEqual(readFileSync(join(dir, 'quartz', path)), readFileSync(join(KIT_DIR, 'assets', path.replace(/^static\//, ''))));
  }
  const osDarkMode = css.split(':root:not([saved-theme]) {')[1].split('}')[0];
  for (const [name, value] of Object.entries(config.configuration.theme.colors.darkMode)) {
    assert.ok(osDarkMode.includes(`--${name}: ${value};`), `OS dark mode matches the configured ${name} token`);
  }
});

test('patch-graph: both URLs replaced once, under the base path; a second copy or a leftover fails', () => {
  const src = 'loadScript("https://cdn.jsdelivr.net/npm/d3@7/dist/d3.min.js"),loadScript("https://cdn.jsdelivr.net/npm/pixi.js@8/dist/pixi.js")';
  assert.equal(patchText(src, pins.graph.urls, '/brain'), 'loadScript("/brain/static/vendor/d3-7.9.0.min.js"),loadScript("/brain/static/vendor/pixi-8.22.0-csp.min.js")');
  assert.equal(patchText(src, pins.graph.urls, ''), 'loadScript("/static/vendor/d3-7.9.0.min.js"),loadScript("/static/vendor/pixi-8.22.0-csp.min.js")', 'a site at its host\'s root');
  assert.throws(() => patchText(src + src, pins.graph.urls, '/brain'), /occurs 2 times/);
  assert.throws(() => patchText(src + 'https://cdn.jsdelivr.net/other', pins.graph.urls, '/brain'), /left after/);
});

// The plugin's splitter as it stands in the dist file, inside a template literal, with an index that keeps the function.
const SPLITTER = 'var script = `var Ci=t=>{let e=[],n=-1,r=-1,i=t.toLowerCase(),s=0;for(let u of i){let o=u.codePointAt(0);o===32||o===10?n!==-1&&(e.push(i.slice(n,r)),n=-1):(n===-1&&(n=s),r=s+1),s+=u.length}return n!==-1&&e.push(i.slice(n)),e},le=new ln.Document({encode:Ci}),hit=(r,t)=>{let l=c=>r.some(g=>c.toLowerCase().startsWith(g.toLowerCase()));return t.filter(l)};`;';
const splitterOf = (dist) => {
  const script = runInNewContext(`${dist} script`);
  return (text) => [...runInNewContext(`var ln={Document:class{constructor(o){this.encode=o.encode}}};${script} le.encode(text)`, { text })];
};

test('patch-search: each piece is indexed from the start of every word in it, in the pages and in the query', () => {
  const before = splitterOf(SPLITTER);
  const after = splitterOf(patchSearchText(SPLITTER));
  assert.deepEqual(before('see *.pages.dev docs/ci.yml'), ['see', '*.pages.dev', 'docs/ci.yml'], 'as published: only from the start of a piece');
  assert.deepEqual(after('see *.pages.dev docs/ci.yml'), ['see', 'pages.dev', 'dev', 'docs/ci.yml', 'ci.yml', 'yml']);
  assert.deepEqual(after('(Blåbær-saft) --'), ['blåbær-saft)', 'saft)', '--'], 'letters beyond ASCII are letters; marks alone stay as they are');
  assert.deepEqual(after(`x/${'a'.repeat(50)}`), [`x/${'a'.repeat(30)}`, 'a'.repeat(32)], 'cut at 32 characters');
  const finds = (page, query) => after(query).every((q) => after(page).some((w) => w.startsWith(q)));
  for (const [page, query] of [['*.pages.dev', 'pages.dev'], ['docs/ci.yml', 'ci.yml'], ['(word)', 'word'], ['v1.13.13', '13.13'], [`docs/${'long-'.repeat(12)}name.md`, `docs/${'long-'.repeat(12)}name.md`]]) assert.ok(finds(page, query), `${query} finds ${page}`);
  assert.ok(!finds('docs/ci.yml', 'cy.yml'));
});

test('patch-search: a splitter that is missing or stands twice fails', () => {
  assert.throws(() => patchSearchText('nothing here'), /occurs 0 times/);
  assert.throws(() => patchSearchText(SPLITTER + SPLITTER), /occurs 2 times/);
});

test('patch-search: the words under a result are chosen around a word inside a piece', () => {
  const hits = (dist) => [...runInNewContext(`var ln={Document:class{}};${runInNewContext(`${dist} script`)} hit(['CI'],['docs/ci.yml','ci','decision'])`)];
  assert.deepEqual(hits(SPLITTER), ['ci']);
  assert.deepEqual(hits(patchSearchText(SPLITTER)), ['docs/ci.yml', 'ci'], 'a word start counts, the middle of a word does not');
});

test('patch-graph, as the build runs it: graph and search are patched; a wrong hash writes nothing', () => {
  const copy = fresh();
  cpSync(fileURLToPath(new URL('lib', kit)), join(copy, 'lib'), { recursive: true });
  const graph = 'load("https://cdn.jsdelivr.net/npm/d3@7/dist/d3.min.js","https://cdn.jsdelivr.net/npm/pixi.js@8/dist/pixi.js")';
  const own = structuredClone(pins);
  own.graph.sha256Before = createHash('sha256').update(graph).digest('hex');
  own.search.sha256Before = createHash('sha256').update(SPLITTER).digest('hex');
  writeFileSync(join(copy, 'pins.json'), JSON.stringify(own));
  // The real path: a script runs only when its own path is the one it was started with, and macOS's temp folder is a link.
  const script = join(realpathSync(copy), 'lib', 'patch-graph.mjs');
  const quartz = (search) => tree(Object.fromEntries([...pins.graph.files.map((f) => [f, graph]), ...pins.search.files.map((f, i) => [f, i ? search : SPLITTER])]));
  const run = (dir) => spawnSync(process.execPath, [script, dir, '/brain'], { encoding: 'utf8' });
  const good = quartz(SPLITTER);
  assert.equal(run(good).status, 0);
  for (const f of pins.graph.files) assert.match(readFileSync(join(good, f), 'utf8'), /\/brain\/static\/vendor\/d3/);
  for (const f of pins.search.files) assert.equal(readFileSync(join(good, f), 'utf8'), patchSearchText(SPLITTER));
  const bad = quartz(`${SPLITTER} `);
  const failed = run(bad);
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /search dist .* pinned/);
  for (const f of pins.graph.files) assert.equal(readFileSync(join(bad, f), 'utf8'), graph, 'no file is written when any file differs');
});

test('content gate: the link home has the name site.json gives it, plain words only', () => {
  assert.equal(homeLabelOf({}), 'Brain home');
  assert.equal(homeLabelOf({ homeLabel: 'All pages' }), 'All pages');
  assert.equal(navLine('a/b.md', null, 'All pages'), '[← All pages](../index.md)\n\n');
  assert.throws(() => runGate(tree({ 'notes/a.md': '# A' }), fresh(), { files: [], folders: ['notes'] }, { site: { ...SITE, homeLabel: '<b>' } }), /homeLabel is 1 to 40/);
  const out = fresh();
  runGate(tree({ 'notes/a.md': '# A' }), out, { files: [], folders: ['notes'] }, { site: { ...SITE, homeLabel: 'All pages' } });
  assert.match(readFileSync(join(out, 'notes', 'a.md'), 'utf8'), /\[← All pages\]\(\.\.\/index\.md\)/);
  for (const homeLabel of ['', ' x', 'x ', 'a](https://e.test)', '<b>x</b>', 'a\nb', 'x'.repeat(41), 5, null]) assert.throws(() => homeLabelOf({ homeLabel }), /homeLabel is 1 to 40/, JSON.stringify(homeLabel));
});

test('csp: the policy hashes each inline script and comes first in <head>', () => {
  const html = '<!DOCTYPE html><html><head><meta charset="utf-8"><script data-persist="true">const a=1</script><script src="./x.js"></script></head><body></body></html>';
  assert.deepEqual(inlineScripts(html), ['const a=1']);
  assert.match(policyFor(html), /script-src 'self' 'sha256-[A-Za-z0-9+/]+=*'; style-src 'self'/);
  assert.match(policyFor('<head></head>'), /script-src 'self'; style-src/);
  assert.match(policyFor(html), /worker-src 'none'/);
  const out = addPolicy(html);
  assert.match(out, /^<!DOCTYPE html><html><head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; [^"]+" data-persist="true"><meta name="referrer" content="no-referrer" data-persist="true"><meta name="robots" content="noindex, nofollow" data-persist="true"><meta charset/);
  assert.deepEqual(checkHtml(out, HOST), []);
  assert.throws(() => addPolicy(out), /already has a CSP/);
});

test('output gate: outside loads, banned hosts, handlers and missing policy are refused; links and prose are not', () => {
  const ok = addPolicy(`<html><head><link rel="stylesheet" href="./index.css"><link rel="canonical" href="https://${HOST}/x"></head><body><a href="https://example.com/cdn.jsdelivr.net">jsDelivr is a CDN</a><img src="data:image/png;base64,AA"></body></html>`);
  assert.deepEqual(checkHtml(ok, HOST), []);
  const bad = addPolicy('<html><head><script src="https://cdn.jsdelivr.net/npm/d3@7"></script><link rel="preconnect" href="https://cdnjs.cloudflare.com"></head><body onload="x()"><img srcset="a.png 1x, https://evil.example/b.png 2x"><a href="javascript:alert(1)">x</a><style>p{}</style><div style="background:url(https://evil.example/x)"></div></body></html>');
  const p = checkHtml(bad, HOST).join('\n');
  for (const want of [/<script src=.*outside/, /<link href=.*outside/, /onload/, /srcset/, /javascript:/, /<style> element/, /style attribute: url\(https:\/\/evil/]) assert.match(p, want);
  assert.match(checkHtml('<html><head></head></html>', HOST).join(), /does not start with the policy/);
  assert.equal(external(`//${HOST}/x`, HOST), false);
  assert.equal(external('//evil.example/x', HOST), true);
  assert.deepEqual(checkCss('a{background:url(data:image/svg+xml;utf8,<svg/>)} b{background:url(../x.png)}', HOST), []);
  assert.match(checkCss('@import url("https://fonts.googleapis.com/css2?x");', HOST).join(), /@import|googleapis/);
  assert.deepEqual(checkJs(`const ns="http://www.w3.org/2000/svg";fetch("https://${HOST}/static/contentIndex.json")`, HOST), []);
  assert.match(checkJs('import("https://cdnjs.cloudflare.com/x.mjs")', HOST).join(), /cdnjs/);
  const tr = 'u="https://cdn.jsdelivr.net/npm/pixi.js/transcoders/basis/basis.js"';
  assert.equal(checkJs(tr, HOST).length, 1, 'not exempt outside the vendored file');
  assert.deepEqual(checkJs(tr, HOST, VENDOR_EXEMPT['static/vendor/pixi-8.22.0-csp.min.js']), []);
  assert.deepEqual(checkJs('/*! d3 https://d3js.org */', HOST, VENDOR_EXEMPT['static/vendor/d3-7.9.0.min.js']), []);
  assert.equal(checkJs('fetch("https://d3js.org/x")', HOST, VENDOR_EXEMPT['static/vendor/d3-7.9.0.min.js']).length, 1, 'only the exact banner URL');
});

test('headers: every path gets no referrer, no indexing, no framing and nosniff; the page policy stays in each page', () => {
  const all = HEADERS.split('\n\n')[0];
  assert.equal(all, "/*\n  Referrer-Policy: no-referrer\n  X-Robots-Tag: noindex, nofollow\n  Content-Security-Policy: frame-ancestors 'none'\n  X-Frame-Options: DENY\n  X-Content-Type-Options: nosniff");
  assert.doesNotMatch(all, /script-src|default-src/, 'the header policy for every path adds frame-ancestors only');
});

test('output gate: built CSS accepts the local fonts and refuses remote imports and URLs', () => {
  const css = readFileSync(new URL('assets/custom.scss', kit), 'utf8');
  const dir = tree({ '_headers': HEADERS, 'index-theme.css': css });
  assert.deepEqual(gate(dir, HOST, {}), []);
  for (const [outside, message] of [
    ['@import"https://outside.example/theme.css";', /index-theme\.css: @import .*outside\.example/],
    ['@font-face{src:url(http://outside.example/font.woff2)}', /index-theme\.css: url\(http:\/\/outside\.example/],
  ]) {
    writeFileSync(join(dir, 'index-theme.css'), outside);
    assert.match(gate(dir, HOST, {}).join('\n'), message);
  }
});

test('output gate: the site carries exactly the kit\'s _headers, and no other file Pages reads as configuration or code', () => {
  const site = () => {
    const dir = mkdtempSync(join(tmpdir(), 'site-built-'));
    writeFileSync(join(dir, 'index.html'), addPolicy('<html><head></head><body><a href="./x.html">x</a></body></html>'));
    return dir;
  };
  const missing = site();
  assert.deepEqual(gate(missing, HOST, {}), ['_headers is missing: node kit/site/lib/headers.mjs writes it']);
  const ok = site();
  writeFileSync(join(ok, '_headers'), HEADERS);
  assert.deepEqual(gate(ok, HOST, {}), []);
  const changed = site();
  writeFileSync(join(changed, '_headers'), HEADERS.replace('DENY', 'SAMEORIGIN'));
  assert.deepEqual(gate(changed, HOST, {}), ["_headers is not the kit's (kit/site/lib/headers.mjs)"]);
  for (const name of PAGES_SPECIAL) {
    const extra = site();
    writeFileSync(join(extra, '_headers'), HEADERS);
    if (name === 'functions') mkdirSync(join(extra, name)); else writeFileSync(join(extra, name), '/x https://evil.example 301\n');
    assert.equal(gate(extra, HOST, {})[0], `${name}: Cloudflare Pages reads it as configuration or code; the site holds none`, name);
  }
});

test('vendor: only the trailing source map comment is removed', () => {
  assert.equal(stripSourceMap('a();\n//# sourceMappingURL=d3.min.js.map\n'), 'a();\n');
  assert.equal(stripSourceMap('x="//# sourceMappingURL=y";z()'), 'x="//# sourceMappingURL=y";z()');
});

test('kit lock: the tree hash covers the kit, not the wall\'s files; a changed copy fails its lock', () => {
  const copy = join(mkdtempSync(join(tmpdir(), 'site-kit-')), 'brain-site');
  cpSync(KIT_DIR, copy, { recursive: true });
  const lock = lockOf(copy);
  assert.equal(lock.kit, 'brain-site-kit');
  assert.match(lock.version, /^\d+\.\d+\.\d+$/);
  assert.equal(lock.sha256, lockOf(KIT_DIR).sha256, 'a copy hashes as the kit');
  assert.deepEqual(checkLock(copy, lock), []);
  for (const name of WALL_FILES) writeFileSync(join(copy, name), '{"wall": true}\n');
  assert.deepEqual(checkLock(copy, lock), [], 'the wall\'s own files are not part of the kit');
  assert.ok(!kitFiles(copy).some((f) => WALL_FILES.includes(f)));
  const gate = join(copy, 'lib', 'content-gate.mjs');
  writeFileSync(gate, readFileSync(gate, 'utf8').replace(/\n/g, '\r\n'));
  assert.equal(treeHash(copy), lock.sha256, 'CRLF line endings do not change it');
  writeFileSync(gate, `${readFileSync(gate, 'utf8')}// changed\n`);
  assert.match(checkLock(copy, lock).join(), /the kit was changed outside a kit update/);
  writeFileSync(join(copy, 'lib', 'extra.mjs'), 'x');
  rmSync(gate);
  assert.notEqual(treeHash(copy), lock.sha256, 'an added or removed file changes it');
  assert.match(checkLock(copy, { ...lock, version: '0.0.1' }).join(), /version 0\.0\.1/);
  assert.match(checkLock(copy, { ...lock, kit: 'other' }).join(), /not brain-site-kit/);
});

test('kit lock: the kit itself holds no wall file; its manifest is what sha256sum -c reads', () => {
  assert.doesNotThrow(() => assertKitSource(KIT_DIR));
  const copy = join(mkdtempSync(join(tmpdir(), 'site-kit-')), 'kit');
  cpSync(KIT_DIR, copy, { recursive: true });
  for (const name of WALL_FILES) {
    writeFileSync(join(copy, name), '{}');
    assert.throws(() => assertKitSource(copy), new RegExp(name.replace('.', '\\.')));
    rmSync(join(copy, name));
  }
  const lines = manifestOf(KIT_DIR).trim().split('\n');
  assert.deepEqual(lines.map((l) => l.slice(66)), kitFiles(KIT_DIR));
  for (const line of lines) {
    const [hash, path] = [line.slice(0, 64), line.slice(66)];
    assert.equal(line[64] + line[65], '  ');
    assert.equal(hash, createHash('sha256').update(readFileSync(join(KIT_DIR, ...path.split('/')))).digest('hex'), path);
  }
});

test('output gate decodes character references once, as a browser does (kit 1.3.2)', () => {
  assert.equal(decode('&amp;lt;'), '&lt;');
  assert.equal(decode('&#x2F;&#47;&sol;'), '///');
  assert.equal(decode('&unknown;'), '&unknown;');
  const host = 'brains.dashecorp.com';
  assert.equal(external('&#x2F;&#x2F;evil.example/x.js', host), true);
  assert.equal(external('https&colon;//evil.example/x.js', host), true);
  assert.equal(external('&#47;engineering/static/x.js', host), false);
  assert.ok(checkHtml('<html><head></head><body><script src="&#x2F;&#x2F;evil.example/x.js"></script></body></html>', host).length > 0);
});

test('CSP hashes inline scripts whose end tag carries whitespace or junk (kit 1.3.2)', () => {
  assert.deepEqual(inlineScripts('<script>a()</script >'), ['a()']);
  assert.deepEqual(inlineScripts('<script>b()</script\t\n bar>'), ['b()']);
  assert.deepEqual(inlineScripts('<script src="/x.js"></script>'), []);
});

test('kit 1.4.11: every selector of the What\'s new look is scoped to the page or the front page, inside .center (never a preview), and every rule on a list or an entry holds ul:has(> li > em)', () => {
  const scss = readFileSync(join(KIT_DIR, 'assets', 'custom.scss'), 'utf8');
  const start = scss.indexOf("/* What's new.");
  assert.ok(start > 0, 'the block starts with its comment');
  const block = scss.slice(start).replace(/\/\*[\s\S]*?\*\//g, '');
  // The text before each "{" is a selector list, or an at-rule such as @media; split a list at commas outside brackets.
  const lists = block.split('{').map((part) => part.split(/[;}]/).pop().trim()).filter((part) => part && !part.startsWith('@'));
  const cond = 'ul:has(> li > em)';
  let selectors = 0;
  for (const list of lists) {
    let depth = 0;
    let cur = '';
    const parts = [];
    for (const ch of list) {
      if (ch === '(' || ch === '[') depth += 1;
      if (ch === ')' || ch === ']') depth -= 1;
      if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; } else cur += ch;
    }
    parts.push(cur);
    for (const sel of parts.map((x) => x.trim())) {
      selectors += 1;
      assert.match(sel, /^body\[data-slug="(whats-new|index)"\] \.center article > /, `selector not scoped: ${sel}`);
      // A rule on a list or an entry carries the condition on every ul; the heading and the paragraph beside a list carry it too.
      assert.equal(sel.split('ul').length, sel.split(cond).length + sel.split('ul > li > em').length - 1, `a ul without the condition: ${sel}`);
      if (/\b(h2|li|em|a)\b/.test(sel.replace(/#whats-new \+ p:has.*$/, ''))) assert.ok(sel.includes(cond) || sel.includes('ul > li > em'), `no condition: ${sel}`);
    }
  }
  assert.ok(selectors > 20, `${selectors} selectors read`);
  assert.match(block, /li:not\(:has\(> a\)\) > em:only-child \{\n  color: inherit;/, 'the sweep note keeps the card\'s colour');
  // The look itself: the action column, and nothing in a rule's content but an empty string.
  assert.match(block, /grid-template-columns: minmax\(0, 1fr\) 4\.75rem;/);
  assert.deepEqual([...block.matchAll(/content:\s*([^;]+);/g)].map((m) => m[1]), ['""', '""']);
});
