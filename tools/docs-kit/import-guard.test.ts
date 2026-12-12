// Docs kit (issue #296): the kit's own tests of its import guard (import-guard.ts) and its config (config.ts).
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

import { CONFIG_FILE, DEFAULT_PAGES, DEFAULT_STANDARD, kitConfig, pagesOf, pathMatches } from './config.ts'
import { importProblems, importSpecifiers, PLUGIN_IMPORT } from './import-guard.ts'

const kit = import.meta.dirname

function withFolder(files: Record<string, string>, use: (root: string) => void): void {
  const root = mkdtempSync(path.join(tmpdir(), 'docs-kit-'))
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

test('issue #296: no kit file imports anything outside the kit', () => {
  assert.deepEqual(importProblems(kit), [])
})

test('issue #296: every kit module loads in a fresh Node with nothing but the kit', () => {
  const modules = readdirSync(kit, { recursive: true }).map(file => file.split(path.sep).join('/'))
    .filter(file => file.endsWith('.ts') && !file.endsWith('.test.ts') && !file.startsWith('fixtures/')).sort()
  assert.ok(modules.includes('docs-check.ts') && modules.includes('import-guard.ts'), modules.join(', '))
  withFolder({}, root => {
    // A copy of the kit alone: a module that reached outside its folder would fail to load here.
    const copy = path.join(root, 'kit')
    cpSync(kit, copy, { recursive: true })
    const loader = path.join(root, 'load.mjs')
    for (const file of modules) {
      writeFileSync(loader, `await import(${JSON.stringify(pathToFileURL(path.join(copy, file)).href)})\nconsole.log('loaded')\n`)
      const result = spawnSync(process.execPath, ['--disallow-code-generation-from-strings', loader],
        { cwd: root, encoding: 'utf8', env: { PATH: process.env.PATH ?? '' } })
      assert.equal(result.status, 0, `${file}: ${result.stderr}`)
      assert.equal(result.stdout, 'loaded\n', file)
      assert.equal(result.stderr, '', file)
    }
  })
})

test('issue #296: the import reader finds static, re-exported, bare and dynamic imports, and nothing in comments, strings or regular expressions', () => {
  const text = [
    "import { a } from './a.ts'",
    "import type { B } from \"./b.ts\"",
    "import './side.ts'",
    "export { c } from './c.ts'",
    "export * as d from '../d.ts'",
    "const e = await import('./e.ts')",
    'const f = await import(name)',
    'const g = await import(`./g.ts`)',
    "const h = require('./h.ts')",
    "// import { x } from '../comment.ts'",
    "/* import('../block.ts') */",
    "const s = \"import('../string.ts')\"",
    "const r = /from '[^']*'|import\\('x'\\)/",
    "const t = `text ${await import('./in-template.ts')} more`",
    "const u = Array.from('abc')",
    'const v = import.meta.dirname',
    "if (v) /re'/.test(s)",
    "const w = (a) / 2 / ('b')",
    "const y = process.getBuiltinModule('node:module').createRequire(import.meta.url)",
  ].join('\n')
  assert.deepEqual(importSpecifiers(text).map(({ line, kind, value }) => [line, kind, value ?? null]), [
    [1, 'static', './a.ts'],
    [2, 'static', './b.ts'],
    [3, 'static', './side.ts'],
    [4, 'static', './c.ts'],
    [5, 'static', '../d.ts'],
    [6, 'dynamic', './e.ts'],
    [7, 'dynamic', null],
    [8, 'dynamic', null],
    [9, 'require', './h.ts'],
    [14, 'dynamic', './in-template.ts'],
    [19, 'loader', 'getBuiltinModule'],
    [19, 'loader', 'createRequire'],
  ])
  assert.throws(() => importSpecifiers("const x = 'open\n", 'x.ts'), /^Error: x\.ts:1: unclosed string$/)
})

test('issue #296: the import guard fails an import that leaves the kit, a package, a non-literal or swallowed import() and require()', () => {
  withFolder({
    'kit/ok.ts': "import { readFileSync } from 'node:fs'\nimport { b } from './inner/b.ts'\nexport const a = [readFileSync, b]\n",
    'kit/inner/b.ts': "export { a } from '../ok.ts'\nexport const b = 1\n",
    'kit/leaves.ts': "import { x } from '../outside.ts'\nexport * from '../../verify/docs-standard.ts'\n",
    'kit/package.ts': "import ts from 'typescript'\nimport fs from 'fs'\nimport { createRequire } from 'node:module'\n",
    'kit/dynamic.ts': 'const name = "./ok.ts"\nawait import(name)\nawait import(`./ok.ts`)\n',
    // A module that catches its failed import() still loads; the guard fails it because the file is missing.
    'kit/swallowed.ts': "let loaded\ntry {\n  loaded = await import('./missing.ts')\n} catch (error) {\n  loaded = error\n}\nexport { loaded }\n",
    'kit/required.ts': "const fs = require('node:fs')\n",
    'kit/compiled.js': 'export {}\n',
    'kit/loader.ts': "const m = process.getBuiltinModule('node:module')\nexport const r = m.createRequire(import.meta.url)\n",
    // The two repros of the review of PR #297: a regular expression after `if (a)` must not hide the import.
    'kit/h1.ts': "const a = 1\nconst s = 'x'\nif (a) /'/.test(s); import { x } from \"../outside.ts\"; if (a) /'/.test(s)\nexport { x }\n",
    'kit/h2.ts': "const a = 1\nconst s = 'x'\nexport const f = () => { if (a) /'/.test(s); return import(\"../outside.ts\") || /'/.test(s) }\n",
    'outside.ts': 'export const x = 1\n',
  }, root => {
    assert.deepEqual(importProblems(path.join(root, 'kit')), [
      "compiled.js: the kit's code is .ts files only",
      'dynamic.ts:2: an import() whose specifier is not a string literal cannot be checked',
      'dynamic.ts:3: an import() whose specifier is not a string literal cannot be checked',
      'h1.ts:3: "../outside.ts" leaves the kit folder',
      'h2.ts:3: "../outside.ts" leaves the kit folder',
      'leaves.ts:1: "../outside.ts" leaves the kit folder',
      'leaves.ts:2: "../../verify/docs-standard.ts" leaves the kit folder',
      'loader.ts:1: getBuiltinModule loads modules at run time; the kit uses static imports only',
      'loader.ts:2: createRequire loads modules at run time; the kit uses static imports only',
      'package.ts:1: "typescript" is a package or a path outside the kit',
      'package.ts:2: "fs" is a package or a path outside the kit',
      'package.ts:3: createRequire loads modules at run time; the kit uses static imports only',
      'package.ts:3: node:module can load code outside the kit',
      'required.ts:1: require() is not allowed in the kit; use a static import',
      'swallowed.ts:3: "./missing.ts" names no file in the kit',
    ])
    // Negative control: the module that swallows its failed import() loads without an error.
    const loaded = spawnSync(process.execPath, ['--disallow-code-generation-from-strings', path.join(root, 'kit/swallowed.ts')],
      { cwd: root, encoding: 'utf8', env: { PATH: process.env.PATH ?? '' } })
    assert.equal(loaded.status, 0, loaded.stderr)
  })
})

test('issue #302: the one non-literal import() the guard allows is import(pluginUrl) in docs-kit.ts, once', () => {
  assert.deepEqual(PLUGIN_IMPORT, { file: 'docs-kit.ts', argument: 'pluginUrl' })
  const loader = 'export const load = async (pluginUrl: string) => await import(pluginUrl)\n'
  withFolder({
    'kit/docs-kit.ts': loader,
    'kit/inner/docs-kit.ts': loader,
    'kit/other.ts': loader,
  }, root => {
    assert.deepEqual(importProblems(path.join(root, 'kit')), [
      'inner/docs-kit.ts:1: an import() whose specifier is not a string literal cannot be checked',
      'other.ts:1: an import() whose specifier is not a string literal cannot be checked',
    ])
  })
  withFolder({
    'kit/docs-kit.ts': [loader + 'export const again = async (pluginUrl: string) => await import(pluginUrl)',
      'export const other = async (url: string) => await import(url)',
      'export const joined = async (pluginUrl: string) => await import(pluginUrl + "")', ''].join('\n'),
  }, root => {
    assert.deepEqual(importProblems(path.join(root, 'kit')), [
      'docs-kit.ts:2: an import() whose specifier is not a string literal cannot be checked',
      'docs-kit.ts:3: an import() whose specifier is not a string literal cannot be checked',
      'docs-kit.ts:4: an import() whose specifier is not a string literal cannot be checked',
    ])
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

test('issue #296: the page set comes from docs-kit.config.json, with the old docs/ and README set as the default', () => {
  const docs = { 'docs/a.md': '', 'docs/deep/b.md': '', 'docs/c.txt': '', 'README.md': '', 'NOTES.md': '', 'other/d.md': '' }
  withFolder(docs, root => {
    assert.deepEqual(kitConfig(root), { pages: DEFAULT_PAGES, source: 'default', standard: DEFAULT_STANDARD })
    assert.deepEqual(pagesOf(root, DEFAULT_PAGES), ['README.md', 'docs/a.md', 'docs/deep/b.md'])
    writeFileSync(path.join(root, CONFIG_FILE), JSON.stringify({ version: 1, pages: { include: ['*.md', 'other/**'], exclude: ['NOTES.md'] } }))
    const { pages, source } = kitConfig(root)
    assert.equal(source, 'config')
    assert.deepEqual(pagesOf(root, pages), ['README.md', 'other/d.md'])
    // Review of PR #297 (L8): a ** walk never enters .git or node_modules.
    for (const file of ['.git/x.md', 'node_modules/p/y.md', 'other/node_modules/z.md']) {
      mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
      writeFileSync(path.join(root, file), '')
    }
    assert.deepEqual(pagesOf(root, { include: ['**/*.md'], exclude: [] }),
      ['NOTES.md', 'README.md', 'docs/a.md', 'docs/deep/b.md', 'other/d.md'])
    for (const [config, message] of [
      [{ version: 2, pages: { include: [] } }, 'version must be 1'],
      [{ version: 1, pages: { include: ['../x.md'] } }, 'pages.include must be a list of relative path patterns'],
      [{ version: 1, pages: { include: ['docs/a**.md'] } }, 'pages.include must be a list of relative path patterns'],
      [{ version: 1, pages: { include: [], extra: [] } }, 'unknown key(s) in pages: extra'],
      [{ version: 1, pages: { include: [] }, rules: {} }, 'unknown key(s) in the config: rules'],
      [{ version: 1, pages: { include: [], exclude: null } }, 'pages.exclude must be a list of relative path patterns'],
      [{ version: 1, pages: { include: [], allowEmpty: 'yes' } }, 'pages.allowEmpty must be true or false'],
    ] as const) {
      writeFileSync(path.join(root, CONFIG_FILE), JSON.stringify(config))
      assert.equal(configError(root), `${CONFIG_FILE}: ${message}`)
    }
    writeFileSync(path.join(root, CONFIG_FILE), '{')
    assert.ok(configError(root).startsWith(`${CONFIG_FILE}: `), configError(root))
  })
})

test('issue #296: a page pattern matches one segment with * and any number of folders with **', () => {
  const cases: [string, string, boolean][] = [
    ['docs/**/*.md', 'docs/a.md', true],
    ['docs/**/*.md', 'docs/x/y/a.md', true],
    ['docs/**/*.md', 'docs/a.txt', false],
    ['docs/**/*.md', 'other/docs/a.md', false],
    ['*.md', 'README.md', true],
    ['*.md', 'docs/README.md', false],
    ['a*b*c.md', 'abc.md', true],
    ['a*b*c.md', 'axxbyyc.md', true],
    ['a*b*c.md', 'acb.md', false],
    ['**', 'any/thing.md', true],
    ['README.md', 'README.md', true],
  ]
  for (const [pattern, file, expected] of cases) assert.equal(pathMatches(pattern, file), expected, `${pattern} ${file}`)
})
