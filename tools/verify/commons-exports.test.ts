// Issue #278 (Docs Standard slice 4d; claude-3 docs/plans/2026-12-11-docs-standard-slice3.md, section 5): docs/runtime.md's
// generated export table and the retry numbers it states. The fixture's source and test files are stored as *.txt so CI
// never runs, builds or type-checks them in place; each test renames them in a copy.
import assert from 'node:assert/strict'
import { appendFileSync, cpSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import * as commons from '../../apps/node/src/commons/index.ts'
import { commonsExports, COMMONS_FACE, EXPORTS_BLOCK } from './commons-exports.ts'
import { generators } from './docs-generators.ts'
import { runGuideStep } from './docs-guides.ts'
import { checkDocsStandard, gatedContracts, guideSteps } from './docs-standard.ts'
import { repositoryPolicy } from './repository-config.ts'

const repo = path.resolve(import.meta.dirname, '../..')
const fixture = path.join(import.meta.dirname, 'fixtures/runtime-reference')
const RUNTIME = 'docs/runtime.md'
const OPEN = `<!-- generated:${EXPORTS_BLOCK} -->`

/** A copy of the fixture with its *.txt files under their real names; the caller removes it. */
function fixtureCopy(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'runtime-reference-'))
  cpSync(fixture, root, { recursive: true })
  for (const file of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
    if (file.endsWith('.txt')) renameSync(path.join(root, file), path.join(root, file.slice(0, -'.txt'.length)))
  }
  return root
}

/** The Docs Standard's findings on `root` (no gated contracts: the fixture has none). */
function findings(root: string): string[] {
  return checkDocsStandard(root, { root: 'docs/architecture', names: [] }).violations
    .map(({ rule, file, line, message }) => `${rule} ${file}:${line}: ${message}`)
}

/** The 1-based line of `text` that is exactly `line`. */
function lineOf(text: string, line: string): number {
  return text.split('\n').indexOf(line) + 1
}

/** What the check step of `doc` reports in `root`. */
async function checkStep(root: string, doc: string): Promise<string | undefined> {
  const title = `${doc} step 1 (check)`
  const step = guideSteps(root).find(candidate => candidate.title === title)
  assert.ok(step, title)
  return runGuideStep(root, step)
}

test('slice 4d: the commons export table lists every name the face re-exports, in order, with the members of object types', () => {
  const root = fixtureCopy()
  try {
    const table = [
      '| Export | Kind | Module | Members |',
      '|---|---|---|---|',
      '| `Clock` | type | `event.ts` | `now`, `label`, `nested`, `tick` |',
      '| `Publisher` | type | `event.ts` |  |',
      '| `newEvent` | function | `event.ts` |  |',
      '| `WiringError` | class | `bus.ts` |  |',
      '| `noBus` | const | `bus.ts` |  |',
    ].join('\n')
    assert.equal(generators.get(EXPORTS_BLOCK)?.(root), table)
    // The fixture's page holds exactly that table: it is the passing fixture.
    const page = readFileSync(path.join(root, RUNTIME), 'utf8')
    assert.ok(page.includes(`${OPEN}\n${table}\n<!-- /generated:${EXPORTS_BLOCK} -->`))
    // A face line other than `export * from './<module>.ts'`, an export form the reader does not know and a name two
    // modules export each fail instead of leaving a name out.
    const face = path.join(root, COMMONS_FACE)
    writeFileSync(face, "export * from './event.ts'\nexport { WiringError } from './bus.ts'\n")
    assert.throws(() => commonsExports(root), /index\.ts: line 2 is not "export \* from '\.\/<module>\.ts'"/)
    writeFileSync(face, "export * from './event.ts'\nexport * from './bus.ts'\n")
    appendFileSync(path.join(root, 'apps/node/src/commons/bus.ts'), 'export default noBus\n')
    assert.throws(() => commonsExports(root), /bus\.ts: line 8 exports in a form the commons export table cannot read \(only a top-level/)
    writeFileSync(path.join(root, 'apps/node/src/commons/bus.ts'), 'function wrap() {\n  return 1\n}\nexport namespace Inner {\n  export const x = wrap()\n}\n')
    assert.throws(() => commonsExports(root), /bus\.ts: line 4 exports in a form the commons export table cannot read/)
    // An export inside a block is not one of the face's names, even in a form the reader knows.
    writeFileSync(path.join(root, 'apps/node/src/commons/bus.ts'), "declare module 'other' {\n  export const inner: number\n}\n")
    assert.throws(() => commonsExports(root), /bus\.ts: line 2 exports in a form the commons export table cannot read/)
    writeFileSync(face, "export * from './event.ts'\nexport * from './event.ts'\n")
    assert.throws(() => commonsExports(root), /event\.ts: line 3 exports Clock, which apps\/node\/src\/commons\/event\.ts exports too/)
    // Review M1: an export is read wherever it stands in code: after a byte order mark, indented, or after another
    // statement on its line. Text in a template literal is not code, so an export written there is no row.
    writeFileSync(face, ['bom', 'indented', 'same-line', 'template'].map(module => `export * from './${module}.ts'`).join('\n') + '\n')
    assert.equal(generators.get(EXPORTS_BLOCK)?.(root), [
      '| Export | Kind | Module | Members |',
      '|---|---|---|---|',
      '| `Bom` | type | `bom.ts` | `first` |',
      '| `Indented` | type | `indented.ts` | `inner` |',
      '| `SameLine` | type | `same-line.ts` | `only` |',
      '| `text` | const | `template.ts` |  |',
    ].join('\n'))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
  // On this repository the table names exactly the values the face exports at run time, besides its types.
  const entries = commonsExports(repo)
  assert.deepEqual(entries.filter(({ kind }) => kind !== 'type').map(({ name }) => name).sort(), Object.keys(commons).sort())
  assert.deepEqual(entries.find(({ name }) => name === 'DomainEvent')?.members,
    ['eventId', 'type', 'schemaVersion', 'occurredAt', 'aggregateId', 'causationId', 'correlationId', 'payload'])
})

test('slice 4d: a stale commons-exports block fails all.ts, and an export the reader cannot read fails its generator', () => {
  const root = fixtureCopy()
  try {
    const stale = readFileSync(path.join(root, 'docs/broken/stale.md'), 'utf8')
    // The fixture's runtime.md passes as is; the page written before noBus was exported is stale.
    assert.deepEqual(findings(root), [
      `DOCS-blocks docs/broken/stale.md:${lineOf(stale, OPEN)}: stale generated block "${EXPORTS_BLOCK}"; run node tools/verify/generated-blocks.ts --write`,
    ])
    rmSync(path.join(root, 'docs/broken'), { recursive: true })
    appendFileSync(path.join(root, 'apps/node/src/commons/event.ts'), 'export enum Kind { A }\n')
    const page = readFileSync(path.join(root, RUNTIME), 'utf8')
    assert.deepEqual(findings(root), [
      `DOCS-blocks ${RUNTIME}:${lineOf(page, OPEN)}: generator "${EXPORTS_BLOCK}" failed: apps/node/src/commons/event.ts: line 17 ` +
        'exports in a form the commons export table cannot read (only a top-level export type, function, class or const)',
    ])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('slice 4d: the delivery-attempts check refuses a wrong number of attempts, wrong delays and sources that disagree', async () => {
  const root = fixtureCopy()
  try {
    assert.equal(await checkStep(root, RUNTIME), undefined)
    const main = 'MAXIMUM_DELIVERY_ATTEMPTS in apps/node/src/main.ts'
    assert.equal(await checkStep(root, 'docs/broken/wrong-number.md'), [
      `line 12: the paragraph states 6 attempts; ${main} is 5`,
      'line 12: the paragraph lists delays of 100, 200, 400, 800, 1600 ms; with 5 attempts and a first delay of 100 ms ' +
        '(the backoff in apps/node/src/commons/dispatcher.ts) they are 100, 200, 400, 800 ms',
      `line 13: the paragraph states 6 attempts; ${main} is 5`,
    ].join('\n'))
    // A paragraph that states neither number holds nothing, so it fails too.
    const page = path.join(root, 'docs/broken/wrong-number.md')
    writeFileSync(page, readFileSync(page, 'utf8').replace(/A handler gets[\s\S]*$/, 'A handler gets a few tries.\n'))
    assert.equal(await checkStep(root, 'docs/broken/wrong-number.md'), [
      'line 11: the paragraph states no number of attempts ("N attempts" or "attempt N")',
      'line 11: the paragraph lists no delays before "ms" (such as "100, 200, 400, 800 ms")',
    ].join('\n'))
    // The page holds both apps to one number: a C# entry point or C# backoff that differs fails the step.
    const csharp = path.join(root, 'apps/dotnet/src/Library/Main.cs')
    writeFileSync(csharp, readFileSync(csharp, 'utf8').replace('= 5;', '= 6;'))
    const dispatcher = path.join(root, 'apps/dotnet/src/Library.Commons/Dispatcher.cs')
    writeFileSync(dispatcher, readFileSync(dispatcher, 'utf8').replace('100L', '200L'))
    assert.equal(await checkStep(root, RUNTIME), [
      `${main} is 5 but MaximumDeliveryAttempts in apps/dotnet/src/Library/Main.cs is 6`,
      'the backoff in apps/node/src/commons/dispatcher.ts is 100 but the backoff in apps/dotnet/src/Library.Commons/Dispatcher.cs is 200',
    ].join('\n'))
    writeFileSync(csharp, readFileSync(csharp, 'utf8').replace('= 6;', '= 5;'))
    writeFileSync(dispatcher, readFileSync(dispatcher, 'utf8').replace('200L', '100L'))
    assert.equal(await checkStep(root, RUNTIME), undefined)
    // Review L1: each entry point must pass its constant to its dispatcher, and the C# exponent cap must leave room for
    // the last delay.
    writeFileSync(csharp, readFileSync(csharp, 'utf8').replace('MaximumDeliveryAttempts, recorder', '3, recorder'))
    writeFileSync(dispatcher, readFileSync(dispatcher, 'utf8').replace('attempt - 1, 30)', 'attempt - 1, 2)'))
    const mainTs = path.join(root, 'apps/node/src/main.ts')
    writeFileSync(mainTs, readFileSync(mainTs, 'utf8').replace('maxAttempts: MAXIMUM_DELIVERY_ATTEMPTS', 'maxAttempts: 3'))
    assert.equal(await checkStep(root, RUNTIME), [
      'the checker cannot find maxAttempts: MAXIMUM_DELIVERY_ATTEMPTS passed to createDispatcher in apps/node/src/main.ts; the constant may not be what the dispatcher uses',
      'the checker cannot find MaximumDeliveryAttempts passed to DispatcherOptions in apps/dotnet/src/Library/Main.cs; the constant may not be what the dispatcher uses',
      'apps/dotnet/src/Library.Commons/Dispatcher.cs caps the backoff exponent at 2, below the 3 the last delay needs',
    ].join('\n'))
    rmSync(path.join(root, 'apps/node/src/main.ts'))
    assert.match(await checkStep(root, RUNTIME) ?? '', /^the checker cannot find MAXIMUM_DELIVERY_ATTEMPTS in apps\/node\/src\/main\.ts;/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('slice 4d: runtime.md is a current reference: its retry numbers are a check step and its export table is generated', () => {
  const page = readFileSync(path.join(repo, RUNTIME), 'utf8')
  assert.match(page, /^status: current$/m)
  assert.ok(page.includes(`${OPEN}\n${generators.get(EXPORTS_BLOCK)?.(repo)}\n<!-- /generated:${EXPORTS_BLOCK} -->`))
  assert.deepEqual(checkDocsStandard(repo, gatedContracts(repositoryPolicy().library)).violations
    .filter(({ file }) => file === RUNTIME || file === 'docs/runtime-j06.md'), [])
  assert.ok(guideSteps(repo).some(step => step.title === `${RUNTIME} step 1 (check)` && step.role === 'check'))
  // The J06 rulings and the J05 limits are a dated record of their own, linked from the page.
  assert.match(readFileSync(path.join(repo, 'docs/runtime-j06.md'), 'utf8'), /^kind: working-paper\nstatus: historical$/m)
  assert.match(page, /^\[J06 rulings: SQLite and the pilot slice, 2026-11-27\]\(runtime-j06\.md\)$/m)
})
