import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { resolveImport, scanImports, tokenize } from './imports.ts'
import { parse, scanTree } from './source.ts'
import type { ImportRef } from './scanned.ts'

const root = import.meta.dirname
const parser = '../../node_modules/typescript/lib/typescript.js'
const excludedDirectories = new Set(['fixtures', 'test-support', 'test', 'tests', '__tests__', 'types', 'node_modules'])
const safeFacades = ['contracts.ts', 'flows.ts']
// Issue #296: the docs commands import the docs kit, the verifier's one sibling (keyed from here as ../docs-kit/).
const kit = '../docs-kit'
// Issue #302: the kit's command loads the repository's plugin module with one import() whose specifier is a variable,
// which the TypeScript scanner refuses. Each scan below reads docs-kit.ts with that one call made inert, after checking
// it is there exactly once, so every other import of the file is still checked; the last kit test shows the scanner
// refuses the call itself.
const PLUGIN_IMPORT = 'await import(pluginUrl)'

/** A kit file's text for the scanner: docs-kit.ts with its one plugin import made inert. */
function scannable(file: string, text: string): string {
  if (path.basename(file) !== 'docs-kit.ts') return text
  assert.equal(text.split(PLUGIN_IMPORT).length, 2, `${file} holds exactly one ${PLUGIN_IMPORT}`)
  return text.replace(PLUGIN_IMPORT, 'await Promise.resolve(pluginUrl)')
}

function closure(entries: string[], children: (file: string) => string[]): Set<string> {
  const reached = new Set(entries)
  for (const file of reached) for (const child of children(file)) reached.add(child)
  return reached
}

// Node erases a whole import type or export type statement. Production types also have to resolve inside the verifier. The scanner
// conservatively reports import() type queries among its dynamic references.
function runtime(refs: ImportRef[]): ImportRef[] { return refs.filter(ref => !ref.typeOnly) }

const readers = new Set(['existsSync', 'lstatSync', 'readFileSync', 'readdirSync'])
const descriptorReader = 'engine/config-snapshot.ts'

function checkSafeModule(file: string, text: string): void {
  const tree = parse(text, file)
  const { refs, hazards } = scanTree(tree)
  const builtins = runtime(refs).filter(ref => ref.specifier.startsWith('node:'))
  const allowed = new Set(['node:fs', 'node:assert/strict', 'node:path', 'node:util', 'node:crypto'])
  for (const ref of builtins) assert.ok(allowed.has(ref.specifier), file + ': unexpected capability ' + ref.specifier)
  assert.deepEqual(hazards.filter(hazard => !['regex literal', 'process', 'process.argv'].includes(hazard.name)), [], file)
  const tokens = tokenize(text, file)
  for (const [at, token] of tokens.entries()) {
    if (token.type !== 'identifier' || token.value !== 'process') continue
    assert.ok(file === 'flows.ts' && tokens[at + 1]?.value === '.' && ['argv', 'exitCode'].includes(tokens[at + 2]?.value ?? ''),
      file + ': unexpected process access')
  }

  if (file === descriptorReader) {
    // openSync can also create or truncate files. Only this implementation opens descriptors
    // with fixed O_RDONLY flags and reads through them. Do not grant openSync to other modules.
    assert.equal(createHash('sha256').update(text).digest('hex'),
      'f27cc72892506d6d4fb2cd771655860bc2e1b7fffacdd9f7aca3b60836e42f64',
      'review descriptor open flags and all uses before updating the read-only snapshot digest')
    return
  }

  // Account for every reference to these built-ins, including a re-export or dynamic import.
  // Only a named import of the listed operations can satisfy that count.
  const permissions: ReadonlyMap<string, ReadonlySet<string>> = new Map([
    ['node:fs', readers], ['node:crypto', new Set(['createHash'])], ['node:util', new Set(['TextDecoder'])],
  ])
  let named = 0
  for (const statement of tree.statements) {
    if (!('importClause' in statement)) continue
    const clause = tokenize(text.slice(statement.pos, statement.end), file)
    if (clause.at(-1)?.value === ';') clause.pop()
    const specifier = clause.at(-1)
    if (specifier?.type !== 'string' || clause[1]?.value === 'type') continue
    const names = permissions.get(specifier.value)
    if (!names) continue
    assert.ok(clause[1]?.value === '{' && clause.at(-3)?.value === '}' && clause.at(-2)?.value === 'from',
      file + ': import ' + specifier.value + ' operations by name')
    for (const part of clause.slice(2, -3)) {
      assert.ok(part.value === ',' || (part.type === 'identifier' && names.has(part.value)),
        file + ': unexpected ' + specifier.value + ' binding ' + part.value)
    }
    named += 1
  }
  assert.equal(named, builtins.filter(ref => permissions.has(ref.specifier)).length, file + ': unaccounted capability')
}

test('production verifier modules exclude test code, standalone commands exclude the parser, and app test facades only read', () => {
  const production = (file: string) => file.endsWith('.ts') &&
    !/\.(?:test|spec|d)\.ts$/.test(file) && !file.split(path.sep).some(part => excludedDirectories.has(part))
  const files = new Set([...readdirSync(root, { recursive: true }).filter(production),
    ...readdirSync(path.join(root, kit), { recursive: true }).filter(production).map(file => path.join(kit, file))])
  const edges = new Map<string, string[]>()
  for (const file of files) {
    const absolute = path.join(root, file)
    const refs = scanImports(scannable(file, readFileSync(absolute, 'utf8')), file)
    const imports: string[] = []
    for (const ref of refs) {
      if (ref.specifier === parser) {
        assert.equal(file, 'source.ts', 'only the reviewed module loads the parser')
        continue
      }
      const target = resolveImport(absolute, ref.specifier, path.dirname(root), 'tools/verify and tools/docs-kit')
      if (target.kind === 'builtin') {
        assert.ok(target.name !== 'test' && !target.name.startsWith('test/'), file + ': production import from node:test')
        continue
      }
      const relative = path.relative(root, target.path)
      assert.ok(files.has(relative), file + ':' + ref.line + ': production import of ' + relative)
      if (!ref.typeOnly) imports.push(relative)
    }
    edges.set(file, imports)
  }
  const children = (file: string) => {
    const targets = edges.get(file)
    assert.ok(targets, 'missing production module ' + file)
    return targets
  }
  for (const file of [...safeFacades, 'dotnet-build-files.ts', 'lockfile.ts']) {
    assert.ok(!closure([file], children).has('source.ts'), file + ' reaches the TypeScript loader')
  }
  for (const file of closure(safeFacades, children)) checkSafeModule(file, readFileSync(path.join(root, file), 'utf8'))
})

test('the dependency walk follows re-exports, literal dynamic imports and cycles, and refuses unreadable loads', () => {
  const samples: Record<string, string> = {
    face: "export type { T } from 'types'\nexport * from 'bridge'",
    bridge: "import type { T } from 'types'\nexport const load = () => import('reader')",
    reader: "import 'face'",
  }
  const refs = (file: string) => scanImports(samples[file] ?? '', file + '.ts')
  assert.deepEqual(refs('face').map(ref => [ref.specifier, ref.typeOnly]), [['types', true], ['bridge', false]])
  assert.deepEqual([...closure(['face'], file => runtime(refs(file)).map(ref => ref.specifier))], ['face', 'bridge', 'reader'])
  assert.throws(() => scanImports('const read = name => import(name)', 'unknown.ts'), /non-literal dynamic import/)
  for (const source of ["export * from 'node:fs'", "const load = () => import('node:fs')",
    "import { writeFileSync as emit } from 'node:fs'", "import { openSync } from 'node:fs'", "import 'node:child_process'"]) {
    assert.throws(() => checkSafeModule('bridge.ts', source))
  }
})

// Issue #296, review of PR #297 (M1): the docs kit's own guard reads imports with a small tokenizer. The TypeScript-based
// scanner cross-checks it here: every import of every tools/docs-kit file must resolve inside tools/docs-kit.
const kitRoot = path.join(root, kit)

function kitEscapes(file: string, text: string): string[] {
  return scanTree(parse(text, file)).refs.flatMap(ref => {
    try {
      resolveImport(path.join(kitRoot, file), ref.specifier, kitRoot, 'tools/docs-kit')
      return []
    } catch (error) {
      return [`${file}:${ref.line}: ${error instanceof Error ? error.message : String(error)}`]
    }
  })
}

test('issue #296: the TypeScript scanner finds no import of a docs kit file that leaves tools/docs-kit', () => {
  const files = readdirSync(kitRoot, { recursive: true }).filter(file => file.endsWith('.ts')).sort()
  assert.ok(files.includes('import-guard.ts'), files.join(', '))
  assert.deepEqual(files.flatMap(file => kitEscapes(file, scannable(file, readFileSync(path.join(kitRoot, file), 'utf8')))), [])
})

test('issue #302: the TypeScript scanner refuses docs-kit.ts as written only at its one plugin import', () => {
  const text = readFileSync(path.join(kitRoot, 'docs-kit.ts'), 'utf8')
  const line = text.slice(0, text.indexOf(PLUGIN_IMPORT)).split('\n').length
  assert.throws(() => scanImports(text, 'docs-kit.ts'), (error: unknown) =>
    error instanceof Error && error.message.includes('non-literal dynamic import') && error.message.includes(`docs-kit.ts:${line}`))
  assert.ok(scanImports(scannable('docs-kit.ts', text), 'docs-kit.ts').length > 0)
  assert.throws(() => scannable('docs-kit.ts', `${text}\nexport const again = async (pluginUrl: string) => ${PLUGIN_IMPORT}\n`), /exactly one/)
})

test('issue #296: an import hidden from a tokenizer by a regular expression after a condition still fails the kit cross-check', () => {
  // The two repros of the review: a `/'/` after `if (a)` that a tokenizer reading it as division takes for a string.
  const hidden = [
    ['h1.ts', "const a = 1\nconst s = 'x'\nif (a) /'/.test(s); import { x } from \"../outside.ts\"; if (a) /'/.test(s)\nexport { x }\n"],
    ['h2.ts', "const a = 1\nconst s = 'x'\nexport const f = () => { if (a) /'/.test(s); return import(\"../outside.ts\") || /'/.test(s) }\n"],
  ] as const
  for (const [file, text] of hidden) {
    const escapes = kitEscapes(file, text)
    assert.ok(escapes.length > 0 && escapes.every(escape => escape.includes('import leaves tools/docs-kit: ../outside.ts')), escapes.join('\n'))
  }
})
