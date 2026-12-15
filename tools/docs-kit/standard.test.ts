// Docs kit build step C2 (issue #298): the Docs Standard's rules as the kit holds them, with no plugin and with one,
// on a small repository of its own; the settings of docs-kit.config.json; and the run-time proof that the kit loads
// nothing outside its folder (so never the TypeScript compiler) while it checks a whole repository.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

import { CONFIG_FILE, DEFAULT_STANDARD, kitConfig } from './config.ts'
import { NO_PLUGIN, type DocsPlugin } from './plugin.ts'
import { checkDocsStandard, guideCheckers, guideSteps, KIT_RULE_IDS, readGuide, referenceTests, standardOf, standardPages } from './standard.ts'

const kit = import.meta.dirname

function withFolder(files: Record<string, string>, use: (root: string) => void): void {
  const root = mkdtempSync(path.join(tmpdir(), 'docs-kit-standard-'))
  try {
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
      writeFileSync(path.join(root, file), text)
    }
    use(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

const page = (fields: Record<string, string>, body: string) =>
  ['---', ...Object.entries(fields).map(([key, value]) => `${key}: ${value}`), '---', '', body, ''].join('\n')

/** A repository that is not the pilot: its own fields file, root page, test, run and path folders, and one broken page
 * per moved rule. */
const REPOSITORY: Record<string, string> = {
  [CONFIG_FILE]: JSON.stringify({
    version: 1,
    pages: { include: ['docs/**/*.md', 'README.md'] },
    standard: {
      fields: 'docs-fields.json', rootPages: ['README.md'], workflow: '.github/workflows/docs.yml',
      pathRoots: ['src'], testRoots: ['checks'], run: [{ program: 'node', script: 'bin/hello.mjs' }], guideRunner: 'checks/guides.test.ts',
    },
  }),
  'docs-fields.json': JSON.stringify({
    pages: { 'README.md': { title: 'Read me', kind: 'guide', status: 'current', owner: 'lead', describes: ['bin/hello.mjs'] } },
    generators: {},
  }),
  'README.md': '# Read me\n\n```sh doc:run\nnode bin/hello.mjs\n```\n',
  'bin/hello.mjs': "console.log('hello')\n",
  'src/kept.ts': 'export {}\n',
  'checks/kept.test.ts': "import test from 'node:test'\ntest('it holds', () => {})\n",
  '.github/workflows/docs.yml': 'jobs:\n  docs:\n    steps:\n      - run: node bin/hello.mjs\n',
  'docs/fields.md': '# No front matter\n',
  'docs/scope.md': page({ title: 'Scope', kind: 'reference', status: 'draft', owner: 'lead', describes: '[src/gone.ts]' }, '# Scope'),
  'docs/contract.md': page({ title: 'Contract', kind: 'contract', status: 'current', owner: 'lead' }, '# Contract'),
  'docs/exists.md': page({ title: 'Exists', kind: 'decision', status: 'current', owner: 'lead', enforced_by: '[DOCS-fields]' },
    '# Exists\n\nIt keeps `src/kept.ts` and names `src/missing.ts`, `DOCS-fields` and `DOCS-nope`.'),
  'docs/blocks.md': page({ title: 'Blocks', kind: 'working-paper', status: 'draft', owner: 'lead' },
    '# Blocks\n\n<!-- generated:nothing -->\nx\n<!-- /generated:nothing -->'),
  'docs/guide.md': page({ title: 'Guide', kind: 'guide', status: 'current', owner: 'lead', describes: '[bin/hello.mjs]' },
    '# Guide\n\n```sh\nnode bin/hello.mjs\n```\n\n```sh doc:run\nnode tools/hello.mjs\n```'),
  'docs/verified.md': page({ title: 'Verified', kind: 'reference', status: 'current', owner: 'lead', describes: '[src/kept.ts]' },
    '# Verified\n\nIt holds. <!-- verified-by: checks/kept.test.ts > it holds -->\n\nIt does not. <!-- verified-by: checks/kept.test.ts > gone -->\n\nNothing marks this.'),
  'docs/check.md': page({ title: 'Check', kind: 'guide', status: 'draft', owner: 'lead', describes: '[src/kept.ts]' },
    '# Check\n\n<!-- doc:check=local -->\nA paragraph the checker reads.'),
}

const shown = (root: string, plugin: DocsPlugin) =>
  checkDocsStandard(root, plugin).violations.map(({ rule, file, line, message }) => `${rule} ${file}:${line}: ${message}`)

test('issue #298: with no plugin the kit fails each moved rule on a repository of its own settings', () => {
  withFolder(REPOSITORY, root => {
    assert.deepEqual(standardPages(root), ['README.md', 'docs/blocks.md', 'docs/check.md', 'docs/contract.md', 'docs/exists.md',
      'docs/fields.md', 'docs/guide.md', 'docs/scope.md', 'docs/verified.md'])
    assert.deepEqual(shown(root, NO_PLUGIN), [
      'DOCS-blocks docs/blocks.md:10: unknown generator "nothing"',
      'DOCS-guide docs/check.md:11: no checker named "local" is registered (the kit and the plugin have decision-ledger)',
      'DOCS-current docs/contract.md:4: no contract is current here: the repository plugs in no contract reader that its gates use',
      'DOCS-exists docs/exists.md:11: names a missing path: src/missing.ts',
      'DOCS-exists docs/exists.md:11: names a rule the register does not hold: DOCS-nope',
      'DOCS-fields docs/fields.md:1: no front matter: add title, kind, status and owner',
      'DOCS-guide docs/guide.md:11: a fence in a current guide takes a role: doc:run, doc:output, doc:ci, doc:server, doc:check=<name> or doc:illustrative',
      'DOCS-guide docs/guide.md:16: node runs only a script the run allowlist names (standard.run in docs-kit.config.json), not tools/hello.mjs',
      'DOCS-scope docs/scope.md:6: describes a missing path: src/gone.ts',
      'DOCS-verified docs/verified.md:13: a verified-by marker names no test that runs (a test( or it( with this exact title, not skipped, outside fixtures): checks/kept.test.ts > gone',
      'DOCS-verified docs/verified.md:15: this paragraph is neither in a generated block nor verified: end it with <!-- verified-by: <test file> > <title> --> naming a test that asserts it',
    ])
    // The root page's fields come from the config's fields file, and its run step from the config's run allowlist.
    assert.deepEqual(guideSteps(root, NO_PLUGIN).map(step => step.title), ['README.md step 1 (run)', 'docs/check.md step 1 (check)',
      'docs/guide.md step 1 (run)'])
    assert.deepEqual(referenceTests(root, NO_PLUGIN).map(({ file, title }) => `${file} > ${title}`), ['checks/kept.test.ts > it holds'])
  })
})

test('issue #298: a plugin adds rule ids, a checker, generators, a contract reader and another test form', () => {
  const plugin: DocsPlugin = {
    ruleIds: ['DOCS-nope', 'X1-rule'],
    checkers: { local: { takes: 'prose', check: async () => undefined } },
    generated: { source: { generators: new Map([['nothing', () => 'x']]), projectSourceLink: /(?!)/ }, write: 'node bin/blocks.mjs --write' },
    contract: (_repo, { file }) => file === 'docs/contract.md' ? undefined : 'not read',
    extraTests: { reference: /^(checks\/helper\.ts) > (\S.*)$/, runs: (_repo, _file, title) => title === 'gone' },
  }
  withFolder({ ...REPOSITORY, 'docs/verified.md': REPOSITORY['docs/verified.md']?.replace('checks/kept.test.ts > gone', 'checks/helper.ts > gone') ?? '' }, root => {
    assert.deepEqual(shown(root, plugin), [
      'DOCS-exists docs/exists.md:11: names a missing path: src/missing.ts',
      'DOCS-fields docs/fields.md:1: no front matter: add title, kind, status and owner',
      'DOCS-guide docs/guide.md:11: a fence in a current guide takes a role: doc:run, doc:output, doc:ci, doc:server, doc:check=<name> or doc:illustrative',
      'DOCS-guide docs/guide.md:16: node runs only a script the run allowlist names (standard.run in docs-kit.config.json), not tools/hello.mjs',
      'DOCS-scope docs/scope.md:6: describes a missing path: src/gone.ts',
      'DOCS-verified docs/verified.md:15: this paragraph is neither in a generated block nor verified: end it with <!-- verified-by: <test file> > <title> --> naming a test that asserts it',
    ])
    assert.deepEqual(readGuide(root, plugin, 'docs/check.md', '<!-- doc:check=local -->\nText.\n', 'current').findings, [])
  })
  // One name runs one checker: a plugin may not bring a checker under the kit's own name.
  assert.throws(() => guideCheckers({ ...NO_PLUGIN, checkers: { 'decision-ledger': { takes: 'prose', check: async () => undefined } } }),
    /^Error: the plugin's checker\(s\) decision-ledger have the name of a kit checker$/)
  assert.ok(KIT_RULE_IDS.every(id => id.startsWith('DOCS-')))
})

test('issue #298: the Docs Standard settings come from docs-kit.config.json, which gives every key (issue #300)', () => {
  const run = [{ program: 'node', script: 'bin/x.mjs' }]
  withFolder({ [CONFIG_FILE]: JSON.stringify({ version: 1, pages: { include: ['README.md'] }, standard: { ...DEFAULT_STANDARD, run } }) }, root => {
    assert.deepEqual(kitConfig(root).standard, { ...DEFAULT_STANDARD, run })
    assert.deepEqual(standardOf(root).settings.run, run)
    for (const [standard, message] of [
      [{ run: 'bin' }, 'standard.run must be a list of { "program", "script" } entries'],
      [{ testRoots: ['a/b'] }, 'standard.testRoots must be a list of names at the root'],
      [{ pathRoots: ['..'] }, 'standard.pathRoots must be a list of names at the root'],
      [{ fields: '../x.json' }, 'standard.fields must be a relative file path'],
      [{ workflow: '/abs.yml' }, 'standard.workflow must be a relative file path'],
      [{ guideRunner: 'a/*.ts' }, 'standard.guideRunner must be a relative file path'],
      [{ extra: 1 }, 'unknown key(s) in standard: extra'],
    ] as const) {
      writeFileSync(path.join(root, CONFIG_FILE), JSON.stringify({ version: 1, pages: { include: ['README.md'] }, standard: { ...DEFAULT_STANDARD, ...standard } }))
      assert.equal(configError(root), `${CONFIG_FILE}: ${message}`)
    }
    writeFileSync(path.join(root, CONFIG_FILE), JSON.stringify({ version: 1, pages: { include: ['README.md'] }, standard: [] }))
    assert.equal(configError(root), `${CONFIG_FILE}: standard must be an object`)
    // Issue #300 (the stance of the C2 review): a key left out is refused, never filled with the pilot's value, and a
    // config without the section runs the always-on checks but not the Docs Standard.
    const { guideRunner: _left, ...partial } = DEFAULT_STANDARD
    writeFileSync(path.join(root, CONFIG_FILE), JSON.stringify({ version: 1, pages: { include: ['README.md'] }, standard: partial }))
    assert.equal(configError(root), `${CONFIG_FILE}: standard lacks guideRunner; a config gives every key, so no default of the pilot applies`)
    writeFileSync(path.join(root, CONFIG_FILE), JSON.stringify({ version: 1, pages: { include: ['README.md'] } }))
    assert.equal(kitConfig(root).standard, undefined)
    assert.throws(() => standardOf(root), /^Error: docs-kit\.config\.json: the Docs Standard reads its "standard" section, which this file lacks; give every key there$/)
    // A key given twice is refused, not read as the last one.
    writeFileSync(path.join(root, CONFIG_FILE), '{"version": 1, "pages": {"include": ["README.md"]}, "version": 1}')
    assert.equal(configError(root), `${CONFIG_FILE}: duplicate key: version`)
  })
})

/** A module that loads only the files under `allowed` (and Node's own modules), refusing every other one by its URL,
 * and lists what it loaded. */
function hooksSource(allowed: string[]): string {
  return [
    "import { registerHooks } from 'node:module'",
    `const allowed = ${JSON.stringify(allowed.map(dir => pathToFileURL(dir).href + '/'))}`,
    'globalThis.loaded = []',
    'registerHooks({ resolve(specifier, context, next) {',
    '  const result = next(specifier, context)',
    "  if (result.url.startsWith('node:')) return result",
    "  if (!allowed.some(prefix => result.url.startsWith(prefix))) throw new Error('refused ' + result.url)",
    '  globalThis.loaded.push(result.url)',
    '  return result',
    '} })',
    '',
  ].join('\n')
}

/** Runs `body` (a module) under hooks that allow only the kit folder and the runner's own folder. */
function runConfined(root: string, body: string): { status: number | null; stdout: string; stderr: string } {
  const runner = path.join(root, 'runner')
  mkdirSync(runner, { recursive: true })
  writeFileSync(path.join(runner, 'hooks.mjs'), hooksSource([kit, runner]))
  writeFileSync(path.join(runner, 'run.mjs'), body)
  const result = spawnSync(process.execPath, ['--disallow-code-generation-from-strings', '--import', pathToFileURL(path.join(runner, 'hooks.mjs')).href,
    path.join(runner, 'run.mjs')], { cwd: root, encoding: 'utf8', env: { PATH: process.env.PATH ?? '' } })
  return { status: result.status, stdout: result.stdout, stderr: result.stderr }
}

test('issue #298: the kit checks a whole repository loading no module outside its folder, so never TypeScript', () => {
  const standard = JSON.stringify(pathToFileURL(path.join(kit, 'standard.ts')).href)
  const plugin = JSON.stringify(pathToFileURL(path.join(kit, 'plugin.ts')).href)
  // This repository, where node_modules/typescript is two folders up: nothing the kit runs may reach it.
  const repository = JSON.stringify(path.resolve(kit, '../..'))
  withFolder(REPOSITORY, root => {
    const result = runConfined(root, [
      `const { checkDocsStandard, guideSteps, referenceTests } = await import(${standard})`,
      `const { NO_PLUGIN } = await import(${plugin})`,
      `for (const repo of [${repository}, ${JSON.stringify(root)}]) {`,
      '  const { pages } = checkDocsStandard(repo, NO_PLUGIN)',
      '  console.log(pages > 0, guideSteps(repo, NO_PLUGIN).length > 0, referenceTests(repo, NO_PLUGIN).length > 0)',
      '}',
      "console.log(globalThis.loaded.filter(url => !url.endsWith('/run.mjs')).map(url => url.slice(url.lastIndexOf('/') + 1)).filter((name, index, all) => all.indexOf(name) === index).sort().join(' '))",
      '',
    ].join('\n'))
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.stderr, '')
    const [pilot, own, loaded] = result.stdout.trimEnd().split('\n')
    assert.equal(pilot, 'true true true')
    assert.equal(own, 'true true true')
    assert.deepEqual(loaded?.split(' '), ['ci-workflow.ts', 'config.ts', 'decisions-ledger.ts', 'decisions.ts', 'diagrams.ts',
      'docs-check.ts', 'generated-blocks.ts', 'inventory.ts', 'links.ts', 'plugin.ts', 'python-tests.ts', 'review-dates.ts',
      'rulings.ts', 'schema.ts', 'standard.ts', 'tables.ts'])
    // Negative control: under the same hooks, the pilot's binding, which loads the plugin and through it TypeScript, is refused.
    const refused = runConfined(root, `await import(${JSON.stringify(pathToFileURL(path.resolve(kit, '../verify/docs-standard.ts')).href)})\n`)
    assert.notEqual(refused.status, 0)
    assert.match(refused.stderr, /refused file:\/\/\S+\/tools\/verify\/docs-standard\.ts/)
  })
})

/** The message kitConfig throws for the folder's config file; empty when it throws none. */
function configError(root: string): string {
  try {
    kitConfig(root)
    return ''
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}
