// Docs Standard slice 4f (issue #283; claude-3 docs/plans/2026-12-11-docs-standard-slice3.md, section 5): the source
// rules reference is current. Its rule table is generated from the register and the rule notes, each source rule is
// named by its id in a paragraph that ends with the test asserting it, a backticked rule id on a current page must be
// in the register (DOCS-exists), and its manifest example is a `ts doc:check=g3-manifest` step that G3's own reader
// reads. The fixtures are under fixtures/source-rules-reference, the module manifests stored as .txt so no gate reads
// them as source.
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { generators } from './docs-generators.ts'
import { runGuideStep } from './docs-guides.ts'
import { checkDocsStandard, gatedContracts, guideSteps, unknownRuleIds } from './docs-standard.ts'
import { ruleIds } from './engine/rule-register.ts'
import { repositoryPolicy } from './repository-config.ts'

const repo = path.resolve(import.meta.dirname, '../..')
const fixture = path.join(import.meta.dirname, 'fixtures/source-rules-reference')
const PAGE = 'docs/verification/source-rules.md'
const NOTES = 'docs/verification/source-rules-notes.md'

/** The fixture in a fresh directory, with the two module manifests under their real names; the caller removes it. */
function staged(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'source-rules-'))
  cpSync(fixture, root, { recursive: true })
  for (const module of ['catalogue', 'lending']) {
    const manifest = path.join(root, 'apps/node/src', module, 'module.ts')
    renameSync(`${manifest}.txt`, manifest)
  }
  return root
}

/** What the guide runner reports for the step titled `title` in `root`. */
async function stepResult(root: string, title: string): Promise<string | undefined> {
  const step = guideSteps(root).find(candidate => candidate.title === title)
  assert.ok(step, title)
  return runGuideStep(root, step)
}

/** The fixture's findings of one rule, as `<file>:<line>: <message>`. */
function findingsOf(root: string, rule: string): string[] {
  return checkDocsStandard(root, { root: 'docs/architecture', names: [] }).violations
    .filter(violation => violation.rule === rule).map(({ file, line, message }) => `${file}:${line}: ${message}`)
}

test('slice 4f: a backticked rule id on a current page must be in the rule register', () => {
  const root = staged()
  try {
    // A span claims a rule id when it starts with a register prefix (in the register's case) or G and a digit, then a
    // dash and more: whatever follows counts, so a wrong case or punctuation inside the span is refused, not passed over.
    assert.deepEqual(findingsOf(root, 'DOCS-exists'), [
      'docs/ids.md:11: names a rule the register does not hold: G1-scanner',
      'docs/ids.md:11: names a rule the register does not hold: CS-nothing',
      'docs/ids.md:11: names a rule the register does not hold: G5-flow',
      'docs/ids.md:12: names a rule the register does not hold: G1-Scan',
      'docs/ids.md:12: names a rule the register does not hold: G4-scan.',
    ])
    assert.deepEqual(unknownRuleIds('`G4-table-owner`, `G4-table-owners` and `DOCS-verified`.\n`NET-pin-`, `PARITY-x` and `NET-`'), [
      { line: 1, target: 'G4-table-owners' },
      { line: 2, target: 'NET-pin-' },
      { line: 2, target: 'PARITY-x' },
    ])
    // Not ids: a range, a glob and a finding's template; the same spans without the mark are claims.
    assert.deepEqual(unknownRuleIds('`G1-G4`, `PARITY-*`, `G1-container <file>:<line>: <message>` and `DOCS-G` are no ids.'), [
      { line: 1, target: 'DOCS-G' },
    ])
    assert.deepEqual(unknownRuleIds('`G1-to-G4`, `PARITY-all` and `G1-containers`'), [
      { line: 1, target: 'G1-to-G4' },
      { line: 1, target: 'PARITY-all' },
      { line: 1, target: 'G1-containers' },
    ])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('slice 4f: the g3-manifest check reads the example with the G3 reader and holds it to a real manifest', async () => {
  const root = staged()
  const shape = (step: number) => stepResult(root, `docs/broken/shape.md step ${step} (check)`)
  try {
    assert.equal(await stepResult(root, 'docs/good.md step 1 (check)'), undefined)
    // The shapes G3's reader refuses, at the line of the page where it stops.
    assert.equal(await shape(1), "line 13: G3's manifest reader refuses the example (G3-manifest-shape): manifest not in the accepted shape")
    assert.equal(await shape(2), "line 19: G3's manifest reader refuses the example (G3-manifest-shape): manifest not in the accepted shape")
    assert.equal(await shape(3), "line 25: G3's manifest reader refuses the example (G3-manifest-shape): character not allowed (ASCII and LF only): U+00E9")
    // What G3 refuses after reading: a component or an event listed twice.
    assert.equal(await shape(4), [
      'line 31: G3 refuses the example (G3-manifest-shape): component listed twice: publishes patron',
      'line 32: G3 refuses the example (G3-manifest-shape): event listed twice: book handles BookPlacedOnHold',
    ].join('\n'))
    // No fiction: each entry is listed so in a real manifest, all in one module's.
    const manifests = 'apps/node/src/catalogue/module.ts, apps/node/src/lending/module.ts'
    assert.equal(await shape(5), [
      `line 38: no module's manifest (${manifests}) lists BookTeleported under publishes patron`,
      `line 39: no module's manifest (${manifests}) lists BookPlacedOnHold under handles patron`,
    ].join('\n'))
    assert.equal(await shape(6), "line 43: no one module's manifest lists every entry of the example; it mixes modules")
    assert.equal(await shape(7), "line 50: the example lists no event, so no module's manifest can back it")
    // The block is TypeScript: a json block cannot carry the check.
    assert.deepEqual(findingsOf(root, 'DOCS-guide'), [
      'docs/broken/language.md:11: doc:check=g3-manifest checks a ts block: ```ts doc:check=g3-manifest',
    ])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('slice 4f: source-rules.md is current, its rule table generated, each source rule named, its manifest a check step', async () => {
  const page = readFileSync(path.join(repo, PAGE), 'utf8')
  assert.match(page, /^status: current$/m)
  const table = generators.get('source-rules')?.(repo)
  assert.ok(table && page.includes(`<!-- generated:source-rules -->\n${table}\n<!-- /generated:source-rules -->`))
  assert.deepEqual(checkDocsStandard(repo, gatedContracts(repositoryPolicy().library)).violations
    .filter(({ file }) => file === PAGE || file === NOTES), [])
  // Every rule of G1 to G4 is a row of the table and is named again where the hand-written text explains it.
  const sourceRules = ruleIds.filter(id => /^G[1-4]-/.test(id))
  assert.deepEqual(table.split('\n').slice(2).map(row => row.split('`')[1]), sourceRules)
  const written = page.slice(page.indexOf('<!-- /generated:source-rules -->'))
  assert.deepEqual(sourceRules.filter(id => !written.includes(`\`${id}\``)), [])
  const steps = guideSteps(repo).filter(step => step.doc === PAGE)
  assert.deepEqual(steps.map(step => [step.title, step.check?.name]), [[`${PAGE} step 1 (check)`, 'g3-manifest']])
  const [step] = steps
  assert.ok(step)
  assert.equal(await runGuideStep(repo, step), undefined)
  // The prose no test holds moved to a draft, linked from the page.
  assert.match(readFileSync(path.join(repo, NOTES), 'utf8'), /^status: draft$/m)
  assert.match(page, /^\[Source rules: the C# app and background\]\(source-rules-notes\.md\)$/m)
})
