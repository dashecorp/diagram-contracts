import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { kitConfig } from './config.ts'
import { evidenceReport } from './evidence.ts'
import { checkFrontmatter } from './frontmatter.ts'
import { NO_PLUGIN } from './plugin.ts'
import { baseView, contentOf, statusIn } from './scope.ts'
import { checkDocsStandard, decisionTests, docsInventory, docsReport, guideSteps, referenceTests, scopedDocs } from './standard.ts'

const settings = { fields: 'fields.json', rootPages: ['README.md'], workflow: '.github/workflows/check.yml',
  pathRoots: ['src'], testRoots: ['tests'], run: [], guideRunner: 'tests/guides.test.ts' }
const common = { title: 'Record', owner: 'team' }
const draft = { ...common, type: 'research', lifecycle: 'draft' }
type Fields = Record<string, string>
const page = (fields: Fields) => ['---', ...Object.entries(fields).map(([k, v]) => k + ': ' + v), '---', '# Record', ''].join('\n')

function repository(use: (root: string, set: (fields: Fields, body?: string) => void) => void, types: unknown = ['user-story']) {
  const root = mkdtempSync(path.join(tmpdir(), 'kit-schema-'))
  try {
    mkdirSync(path.join(root, 'docs'))
    writeFileSync(path.join(root, 'docs-kit.config.json'), JSON.stringify({ version: 1,
      pages: { include: ['docs/**/*.md'] }, standard: { ...settings, types } }))
    use(root, (fields, body = '') => writeFileSync(path.join(root, 'docs/page.md'), page(fields) + body))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}
const findings = (root: string) => checkDocsStandard(root, NO_PLUGIN).violations

test('required v0.2 keys and enumerations name the field and the allowed values', () => repository((root, set) => {
  for (const [field, values] of Object.entries({
    type: 'architecture, adr, proposal', lifecycle: 'draft, active, archived', form: 'tutorial, how-to, reference, explanation',
    maintenance: 'manual, generated', audience: 'human, agent, both', status: 'proposed, accepted, rejected, deprecated, superseded',
  })) {
    set({ ...draft, type: 'adr', status: 'accepted', [field]: 'unknown' })
    assert.ok(findings(root).some(f => f.rule === 'DOCS-fields' && f.message.includes(field) && f.message.includes(values)), field)
  }
  for (const field of ['title', 'owner', 'type', 'lifecycle', 'status']) {
    const fields: Fields = { ...draft, type: 'adr', status: 'accepted' }
    delete fields[field]
    set(fields)
    assert.ok(findings(root).some(f => f.rule === 'DOCS-fields' && f.message.includes(field)), field)
  }
  set({ ...draft, type: 'user-story', form: 'how-to', maintenance: 'manual', audience: 'agent', compliance_refs: '[A, B]' })
  assert.deepEqual(findings(root), [])
  assert.deepEqual(checkFrontmatter(root), [])
  for (const refs of ['A', '"[A]"']) {
    set({ ...draft, compliance_refs: refs })
    assert.match(findings(root)[0]?.message ?? '', /compliance_refs.*list/)
  }
  set({ ...draft, type: 'architecture', lifecycle: 'active', maintenance: 'manual' })
  assert.equal(findings(root).filter(f => /YYYY-MM-DD/.test(f.message)).length, 2)
}))

test('v0.1 pages keep their rules and cannot mix either vocabulary', () => repository((root, set) => {
  const legacy = { ...common, kind: 'reference', status: 'draft', describes: 'docs' }
  set(legacy)
  assert.deepEqual(findings(root), [])
  // Existing v0.1 pages carry other keys (an older `type`, `audience`): they stay v0.1 pages.
  for (const key of ['type', 'form', 'audience', 'maintenance', 'compliance_refs']) {
    set({ ...legacy, [key]: 'unexpected' })
    assert.deepEqual(findings(root), [])
  }
  set({ ...legacy, type: 'security-review' })
  assert.deepEqual(checkFrontmatter(root), [], 'the front matter check also reads a page with kind as v0.1')
  set({ ...legacy, lifecycle: 'active' })
  assert.match(findings(root)[0]?.message ?? '', /cannot mix v0.1 kind with v0.2 lifecycle/)
  set({ ...draft, status: 'draft' })
  assert.match(findings(root)[0]?.message ?? '', /only on an adr/)
}))

test('supersession distinguishes archived history, replacements and independent MADR decisions', () => repository((root, set) => {
  for (const status of ['proposed', 'accepted', 'deprecated', 'rejected']) {
    set({ ...draft, type: 'adr', status })
    assert.deepEqual(findings(root), [])
  }
  set({ ...draft, type: 'adr', status: 'superseded' })
  assert.match(findings(root)[0]?.message ?? '', /superseded_by/)
  set({ ...draft, type: 'adr', status: 'superseded', superseded_by: 'D1' })
  assert.deepEqual(findings(root), [])
  set({ ...draft, superseded_by: 'D1' })
  assert.match(findings(root)[0]?.message ?? '', /requires lifecycle archived/)
  set({ ...draft, lifecycle: 'archived' })
  assert.equal(docsInventory(root)[0]?.status, 'historical')
  set({ ...draft, lifecycle: 'archived', superseded_by: 'D1' })
  assert.deepEqual(findings(root), [])
  assert.equal(docsInventory(root)[0]?.status, 'superseded')
  set({ ...draft, lifecycle: 'archived', superseded_by: 'missing.md' })
  assert.equal(findings(root)[0]?.rule, 'DOCS-scope')
}))

test('mapped record types receive the same findings and evidence as the corresponding legacy kind', () => repository((root, set) => {
  const body = 'An unmarked paragraph.\n\n```sh doc:run\nnode missing.mjs\n```\n'
  const result = () => ({
    problems: findings(root).map(({ rule, message }) => [rule, message]),
    steps: guideSteps(root, NO_PLUGIN).map(s => s.title), markers: referenceTests(root, NO_PLUGIN).map(m => m.title),
    scope: scopedDocs(root).map(s => [s.status, s.describes]),
  })
  for (const [type, kind] of Object.entries({ guide: 'guide', runbook: 'guide', adr: 'decision', contract: 'contract',
    reference: 'reference', illustration: 'illustration', 'working-paper': 'working-paper', research: 'working-paper',
    proposal: 'working-paper', postmortem: 'working-paper', architecture: 'reference', 'use-case': 'reference',
    security: 'reference', register: 'reference' })) {
    for (const [status, lifecycle] of Object.entries({ current: 'active', historical: 'archived', draft: 'draft', superseded: 'archived' })) {
      const fields: Fields = { ...common, describes: 'docs' }
      if (status === 'superseded') fields.superseded_by = 'D1'
      set({ ...fields, kind, status }, body)
      const expected = result()
      set({ ...fields, type, lifecycle, ...(type === 'adr' ? { status: 'accepted' } : {}) }, body)
      assert.deepEqual(result(), expected, type + ' ' + lifecycle)
    }
  }
  for (const type of ['architecture', 'use-case', 'security', 'register', 'user-story']) {
    set({ ...draft, type, lifecycle: 'active' })
    assert.deepEqual(findings(root), [])
  }
}))

test('active ADRs and described architecture pages supply named tests to the evidence runner', () => repository((root, set) => {
  const file = 'tests/domain.test.ts'
  const title = 'the claim holds'
  mkdirSync(path.join(root, 'tests'))
  writeFileSync(path.join(root, file), `import test from 'node:test'\ntest('${title}', () => {})\n`)
  const target = file + ' > ' + title
  set({ ...common, type: 'adr', lifecycle: 'active', status: 'accepted', enforced_by: target })
  assert.deepEqual(findings(root), [])
  assert.equal(decisionTests(root)[0]?.title, title)
  set({ ...common, type: 'architecture', lifecycle: 'active', describes: 'docs' }, `A claim. <!-- verified-by: ${target} -->\n`)
  assert.deepEqual(findings(root), [])
  assert.equal(referenceTests(root, NO_PLUGIN)[0]?.title, title)
}))

test('#352 M2 A3, A4: check lists unheld active pages once in path order without failing them', () => repository((root, set) => {
  set({ ...draft, type: 'user-story', lifecycle: 'active' })
  writeFileSync(path.join(root, 'docs/a.md'), page({ ...draft, type: 'architecture', lifecycle: 'active' }))
  writeFileSync(path.join(root, 'docs/b.md'), page({ ...draft, type: 'security' }))
  assert.deepEqual(docsReport(root, NO_PLUGIN), { exitCode: 0, lines: [
    'DOCS unheld: docs/a.md: active, and no check holds it',
    'DOCS unheld: docs/page.md: active, and no check holds it',
    'DOCS: 0 violation(s) in 3 page(s)',
  ] })
}))

test('#352 M2 A5: markers on every live type need a runnable test and passing evidence', () => repository((root, set) => {
  mkdirSync(path.join(root, 'tests'))
  const file = 'tests/domain.test.ts'
  writeFileSync(path.join(root, file), "import test from 'node:test'\ntest('holds', () => {})\ntest('skipped', { skip: true }, () => {})\n")
  const live: Fields[] = [{ ...draft, type: 'architecture', lifecycle: 'active' }, draft, { ...common, kind: 'contract', status: 'draft' }]
  for (const fields of live) {
    for (const marker of ['verified_by: x', 'verified-by: tests/missing.test.ts > absent', 'verified-by: ' + file + ' > skipped']) {
      set(fields, 'A claim. <!-- ' + marker + ' -->')
      assert.ok(findings(root).some(f => f.rule === 'DOCS-verified'), marker)
    }
    set(fields, 'A claim. <!-- verified-by: ' + file + ' > holds -->')
    assert.deepEqual(findings(root), [])
    assert.equal(referenceTests(root, NO_PLUGIN)[0]?.title, 'holds')
    const report = (name: string) => evidenceReport(root, NO_PLUGIN, [`<testsuite><testcase name="${name}" file="${file}"/></testsuite>`])
    assert.equal(report('other').exitCode, 1)
    assert.equal(report('holds').exitCode, 0)
  }
  set({ ...draft, lifecycle: 'archived' }, 'History. <!-- verified-by: gone -->')
  assert.deepEqual(findings(root), [])
}))

test('#352 M4: an ADR status added by migration is cosmetic, but the same keys in the body count', () => {
  const old = { ...common, kind: 'decision', status: 'current' }
  const now = { ...common, type: 'adr', lifecycle: 'active', status: 'accepted' }
  assert.equal(contentOf(page(old)), contentOf(page(now)))
  assert.notEqual(contentOf(page(old)), contentOf(page(now) + 'type: example'))
  const sidecar = (entry: Fields) => JSON.stringify({ pages: { 'README.md': entry } })
  const base = baseView([settings.fields], () => sidecar(old), sidecar(now), () => '', settings)
  assert.deepEqual(base.edited, [])
  assert.deepEqual(base.statusOnly, ['README.md'])
})

test('repository types are validated before use', () => {
  for (const value of ['story', [42], ['has space'], ['adr'], ['story', 'story']]) {
    repository(root => assert.throws(() => kitConfig(root), /standard.types/), value)
  }
})

test('sidecar and Markdown scope checks retain the active merge-base status after a demotion', () => repository(root => {
  const active = { ...draft, type: 'architecture', lifecycle: 'active' }
  const sidecar = (lifecycle: string) => JSON.stringify({ pages: { 'README.md': { ...active, lifecycle } } })
  writeFileSync(path.join(root, 'README.md'), '# Record')
  writeFileSync(path.join(root, settings.fields), sidecar('active'))
  assert.equal(docsInventory(root)[0]?.type, 'architecture')
  assert.deepEqual(findings(root), [])
  const before = (file: string) => file === settings.fields ? sidecar('active') : page(active)
  const base = baseView([settings.fields], before, sidecar('draft'), () => page({ ...active, lifecycle: 'draft' }), settings)
  assert.deepEqual(base.statusOnly, ['README.md'])
  assert.equal(base.status('README.md'), 'current')
  assert.equal(statusIn(page(active)), 'current')
  assert.equal(base.changedContent('docs/page.md'), false)
}))
