import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test, { after } from 'node:test'
import { kitConfig } from './config.ts'
import { NO_PLUGIN, type DocsPlugin } from './plugin.ts'
import { checkDocsStandard, docsReport, guideSteps } from './standard.ts'
import { evidenceReport, type Outcome } from './evidence.ts'

const page = 'docs/example.md'
const named = 'tests/facts.test.ts > answers'
const runner = 'tests/guides.test.ts'
const settings = { fields: 'fields.json', rootPages: [], workflow: '.github/workflows/test.yml',
  pathRoots: ['docs'], testRoots: ['tests'], run: [{ program: 'node', script: 'hello.mjs' }], guideRunner: runner }
const header = (fields: string) => ['---', 'title: Example', 'owner: team', fields, '---', '# Example', ''].join('\n')
const diagram = ['```mermaid', '%% contract: loans', 'flowchart TD', '  A --> B', '```'].join('\n')
const guide = ['```sh doc:run', 'node hello.mjs', '```', '```text doc:output', 'hello', '```'].join('\n')
const marker = `The test answers. <!-- verified-by: ${named} -->`
const block = '<!-- generated:count -->\n2\n<!-- /generated:count -->'
const fields = 'type: contract\nlifecycle: draft\ndescribes: [hello.mjs]'
const body = [diagram, guide, marker, block].join('\n\n')
const claim = (check: string, target?: string, file = page) => ({ page: file, check, ...(target !== undefined && { target }) })
const claims = [claim('contract-diagram', 'loans'), claim('guide-steps'), claim('verified-by', named),
  claim('generated', 'count'), claim('describes', 'hello.mjs')]
const plugin: DocsPlugin = { ...NO_PLUGIN, contractReader: (_file, fence) => fence.includes('A --> B') ? undefined : { line: 2, message: 'missing edge' },
  generated: { ...NO_PLUGIN.generated, source: { ...NO_PLUGIN.generated.source, generators: new Map([['count', () => '2']]) } } }
const outcomes = () => new Map<string, Outcome[]>([[named, ['passed']], [`${runner} > ${page} step 1 (run)`, ['passed']]])

// Every fixture folder is removed when the test process exits.
const roots: string[] = []
after(() => { for (const root of roots) rmSync(root, { force: true, recursive: true }) })

function fixture() {
  const root = mkdtempSync(path.join(tmpdir(), 'kit-claims-'))
  roots.push(root)
  mkdirSync(path.join(root, 'docs'))
  mkdirSync(path.join(root, 'tests'))
  const write = (file: string, text: string) => writeFileSync(path.join(root, file), text)
  const config = (extras: object) => write('docs-kit.config.json', JSON.stringify({ version: 1, pages: { include: ['docs/*.md'] },
    standard: { ...settings, ...extras } }))
  const inventory = (items: unknown[]) => write('claims.json', JSON.stringify({ version: 1, claims: items }))
  config({ inventory: 'claims.json' })
  inventory(claims)
  write(page, header(fields) + body)
  write('hello.mjs', "console.log('hello')\n")
  write('tests/facts.test.ts', "import test from 'node:test'\ntest('answers', () => {})\n")
  const check = (withPlugin = plugin) => checkDocsStandard(root, withPlugin, outcomes())
  const errors = () => check().violations.filter(v => v.rule === 'DOCS-inventory').map(v => v.file + ': ' + v.message).join('\n')
  return { root, write, config, inventory, check, errors }
}

test('absent inventory preserves the legacy findings and report exactly', () => {
  const f = fixture()
  f.config({})
  f.write(page, header('kind: contract\nstatus: draft') + body)
  assert.deepEqual(checkDocsStandard(f.root, plugin), { pages: 1, violations: [{ rule: 'DOCS-guide', file: page, line: 14,
    message: "only a guide's or a reference's blocks take a doc: role; this page is a contract" }] })
  f.write(page, header('kind: contract\nstatus: draft') + diagram)
  assert.deepEqual(docsReport(f.root, NO_PLUGIN), { lines: ['DOCS: 0 violation(s) in 1 page(s)'], exitCode: 0 })
  // Without an inventory nothing runs DOCS-inventory, so it cannot stand as a decision's enforcement.
  f.write(page, header(['kind: decision', 'status: current', 'enforced_by: [DOCS-inventory]'].join('\n')))
  assert.match(checkDocsStandard(f.root, NO_PLUGIN).violations[0]?.message ?? '', /no registered rule/)
})

test('#352 M1 B5 and B1b: adding an unmarked paragraph fails even with evidence for the original reference', () => {
  const f = fixture()
  f.inventory([claim('describes', 'hello.mjs'), claim('verified-by', named)])
  const reference = header('type: reference\nlifecycle: active\ndescribes: [hello.mjs]') + marker
  f.write(page, reference)
  assert.deepEqual(f.check().violations, [])
  f.write(page, reference + '\n\nThe fee is 99, and nothing checks it.')
  const result = f.check()
  assert.deepEqual(result.violations.map(v => v.rule), ['DOCS-verified'])
  assert.match(result.violations[0]?.message ?? '', /paragraph.*verified-by/)
  assert.ok(result.inventoryLines?.includes('DOCS inventory ' + page + ': failed'))
})

test('#352 M1 B5: an active guide with a claimed step still rejects an untagged fence and inline command', () => {
  const f = fixture()
  f.inventory([claim('describes', 'hello.mjs'), claim('guide-steps')])
  const active = header('type: guide\nlifecycle: active\ndescribes: [hello.mjs]') + guide
  f.write(page, active)
  assert.deepEqual(f.check().violations, [])
  f.write(page, active + '\n\n```sh\nnode hello.mjs\n```\n\nRun `git push --force`.')
  const findings = f.check().violations.filter(v => v.rule === 'DOCS-guide')
  assert.equal(findings.length, 2)
  assert.match(findings[0]?.message ?? '', /fence in a current guide/)
  assert.match(findings[1]?.message ?? '', /inline code.*git push --force/)
})

test('inventory config accepts only a relative repository file path', () => {
  const f = fixture()
  for (const inventory of [12, '../claims.json', '/claims.json', '.git/claims.json', 'a//b.json']) {
    f.config({ inventory })
    assert.throws(() => kitConfig(f.root), /standard.inventory/)
  }
})

test('missing files, duplicate JSON keys, malformed entries and unknown check ids fail the inventory rule', () => {
  const f = fixture()
  rmSync(path.join(f.root, 'claims.json'))
  assert.match(f.errors(), /claims.json/)
  for (const value of ['{', '{"version":1,"version":1,"claims":[]}', '{"version":2,"claims":[]}', '{"version":1,"claims":{}}']) {
    f.write('claims.json', value)
    assert.match(f.errors(), /^claims.json:/m)
  }
  for (const entry of [false, {}, { check: 'describes' }, claim('generated'), claim('generated', ' '),
    { ...claim('guide-steps'), typo: true }, claim('guide-steps', 'typo')]) {
    f.inventory([entry])
    assert.match(f.errors(), /claims\[0\]/)
  }
  f.inventory([claim('unknown', 'loans')])
  assert.match(f.errors(), /unknown check "unknown"/)
  f.inventory([claim('guide-steps'), claim('guide-steps', 'steps')])
  assert.match(f.errors(), /duplicate claim: guide-steps/)
})

test('a removed page and an existing page outside the standard page set both fail with their claim', () => {
  const f = fixture()
  rmSync(path.join(f.root, page))
  f.write('outside.md', header(fields) + body)
  f.inventory([claim('generated', 'count'), claim('generated', 'count', 'outside.md')])
  const errors = f.errors()
  for (const file of [page, 'outside.md']) assert.ok(errors.includes(file + ': generated "count": missing page or outside'))
})

test('removing each target leaves a failing obligation even when the remaining page is valid Markdown', () => {
  const f = fixture()
  for (const [part, id] of [[diagram, 'contract-diagram'], [guide, 'guide-steps'], [marker, 'verified-by'],
    [block, 'generated'], ['describes: [hello.mjs]', 'describes']] as const) {
    f.write(page, (header(fields) + body).replace(part, ''))
    assert.match(f.errors(), new RegExp(id + ' .*missing target'))
  }
  f.write(page, header('kind: decision\nstatus: current'))
  f.inventory([claim('enforced', named)])
  assert.match(f.errors(), /enforced .*missing target/)
})

test('every checkable addition needs a declaration, including enforcement on a current decision', () => {
  const f = fixture()
  assert.deepEqual(f.check().violations, [])
  f.write(page, header(fields) + body + '\n\n' + diagram.replace('contract: loans', 'contract: books'))
  assert.match(f.errors(), /undeclared contract-diagram "books"/)
  f.inventory([])
  const errors = f.errors()
  for (const { check } of claims) assert.match(errors, new RegExp('undeclared ' + check))
  assert.match(errors, /add a claim or remove the marker in a reviewed change/)
  f.write(page, header('type: adr\nlifecycle: active\nstatus: accepted\nenforced_by: [DOCS-fields]'))
  assert.match(f.errors(), /undeclared enforced "DOCS-fields"/)
})

test('one passing occurrence cannot hide another stale block or misplaced marker with the same target', () => {
  const f = fixture()
  f.write(page, header(fields) + block.replace('\n2\n', '\n3\n') + '\n\n' + marker + ' More prose.\n\n' + body)
  const result = f.check()
  assert.ok(result.inventoryLines?.includes('  generated "count": failed'))
  assert.ok(result.inventoryLines?.includes('  verified-by "' + named + '": failed'))
  assert.match(result.violations.map(v => v.message).join('\n'), /ends its paragraph/)
})

test('both contract vocabularies require at least one claim, including sidecar fields', () => {
  const f = fixture()
  f.inventory([])
  for (const contract of ['type: contract\nlifecycle: archived', 'kind: contract\nstatus: draft']) {
    f.write(page, header(contract))
    assert.match(f.errors(), /contract page has no claim/)
  }
  f.write(page, '# Contract\n')
  f.write('fields.json', JSON.stringify({ pages: { [page]: { title: 'Contract', owner: 'team', type: 'contract', lifecycle: 'draft' } } }))
  f.config({ inventory: 'claims.json', nestedPages: [page] })
  assert.match(f.errors(), /contract page has no claim/)
})

test('matching targets still fail when their diagram, generator, path, enforcement or step fails its checker', () => {
  const f = fixture()
  f.write(page, (header(fields) + body).replace('A --> B', 'A --> C').replace('\n2\n', '\n7\n')
    .replace('node hello.mjs', 'node missing.mjs'))
  rmSync(path.join(f.root, 'hello.mjs'))
  const errors = f.errors()
  for (const check of ['contract-diagram', 'guide-steps', 'generated', 'describes']) assert.ok(errors.includes(page + ': ' + check))
  assert.match(errors, /missing edge/)
  assert.match(errors, /stale generated block/)
  assert.match(f.check(NO_PLUGIN).violations.map(v => v.message).join('\n'), /not recognized by the contract reader/)
  f.write(page, header('kind: decision\nstatus: current\nenforced_by: [DOCS-diagrams, unknown-rule]'))
  f.inventory([claim('enforced', 'DOCS-diagrams'), claim('enforced', 'unknown-rule')])
  assert.match(f.errors(), /report-only/)
  assert.match(f.errors(), /no registered rule/)
})

test('bound evidence is mandatory and every reported run must have passed', () => {
  const f = fixture()
  f.write('docs/decision.md', header('kind: decision\nstatus: current\nenforced_by: [' + named + ']'))
  f.inventory([...claims, claim('enforced', named, 'docs/decision.md')])
  for (const outcome of [undefined, 'skipped', 'failed', 'todo'] as const) {
    const evidence = outcomes()
    for (const key of evidence.keys()) evidence.set(key, outcome ? ['passed', outcome] : [])
    const result = checkDocsStandard(f.root, plugin, evidence)
    for (const check of ['guide-steps', 'verified-by', 'enforced']) {
      assert.ok(result.violations.some(v => v.rule === 'DOCS-inventory' && v.message.startsWith(check)))
    }
    assert.ok(result.inventoryLines?.includes('DOCS inventory ' + page + ': failed'))
  }
})

test('a current contract diagram must also pass the repository\'s existing page gate', () => {
  const f = fixture()
  f.write(page, header('kind: contract\nstatus: current') + diagram)
  f.inventory([claim('contract-diagram', 'loans')])
  const result = f.check({ ...plugin, contract: () => 'no gate reads this page' })
  assert.ok(result.violations.some(v => v.rule === 'DOCS-inventory' && v.message.includes('no gate reads this page')))
})

test('all six claims pass on their own targets and the per-page results have stable order', () => {
  const f = fixture()
  const decision = 'docs/decision.md'
  f.write(decision, header('type: adr\nlifecycle: active\nstatus: accepted\nenforced_by: [DOCS-fields, ' + named + ']'))
  const all = [...claims, claim('enforced', 'DOCS-fields', decision), claim('enforced', named, decision)]
  f.inventory(all)
  const result = f.check()
  assert.deepEqual(result.violations, [])
  assert.deepEqual(guideSteps(f.root, plugin).map(s => s.title), [page + ' step 1 (run)'])
  assert.equal(result.inventoryLines?.filter(line => line.endsWith(': passed')).length, all.length)
  assert.ok(result.inventoryLines?.includes('DOCS inventory ' + page + ': verified'))
  f.inventory(all.reverse())
  assert.deepEqual(f.check(), result)
})

test('#352 M5 B6: pending evidence defers only the run, never a missing target or a static error', () => {
  const f = fixture()
  f.write(page, header(fields) + marker)
  f.inventory([claim('describes', 'hello.mjs'), claim('verified-by', named)])
  const pending = docsReport(f.root, plugin)
  assert.equal(pending.exitCode, 0)
  assert.ok(pending.lines.includes('DOCS inventory ' + page + ': claims pending evidence'))
  assert.ok(pending.lines.includes('  verified-by "' + named + '": pending'))
  assert.ok(pending.lines.includes('  describes "hello.mjs": passed'))
  assert.ok(!pending.lines.includes('DOCS inventory ' + page + ': verified'))
  f.write(page, header(fields))
  const missing = docsReport(f.root, plugin)
  assert.equal(missing.exitCode, 1)
  assert.match(missing.lines.join('\n'), /verified-by .*missing target/)
  f.write(page, header(fields) + marker)
  rmSync(path.join(f.root, 'hello.mjs'))
  const broken = docsReport(f.root, plugin)
  assert.equal(broken.exitCode, 1)
  assert.ok(broken.lines.includes('  verified-by "' + named + '": pending'))
  assert.ok(broken.lines.includes('DOCS inventory ' + page + ': failed'))
})

test('#352 M5 B6: plain check defers a command-generated block and check --junit requires its runner case', () => {
  const f = fixture()
  f.config({ inventory: 'claims.json', generatedCommands: { greeting: { command: 'node hello.mjs' } } })
  // A draft: a current contract would also need a contract reader (DOCS-current), which this test is not about.
  f.write(page, header('type: contract\nlifecycle: draft') + '<!-- generated:greeting -->\nhello\n<!-- /generated:greeting -->')
  assert.deepEqual(guideSteps(f.root, NO_PLUGIN), [])
  f.inventory([claim('generated', 'greeting')])
  const moduleUrl = (file: string) => {
    const absolute = path.resolve(import.meta.dirname, file).replaceAll('\\', '/')
    return JSON.stringify((absolute.startsWith('/') ? 'file://' : 'file:///') + absolute)
  }
  f.write(runner, [
    "import test from 'node:test'",
    'import { guideSteps } from ' + moduleUrl('./standard.ts'),
    'import { guideTest } from ' + moduleUrl('./guides.ts'),
    'import { NO_PLUGIN } from ' + moduleUrl('./plugin.ts'),
    'for (const step of guideSteps(process.cwd(), NO_PLUGIN)) test(...guideTest(process.cwd(), NO_PLUGIN, step))',
  ].join('\n'))
  const run = (...args: string[]) => spawnSync(process.execPath, ['--disallow-code-generation-from-strings', ...args],
    { cwd: f.root, encoding: 'utf8', env: { PATH: process.env.PATH ?? '' } })
  const cli = path.join(import.meta.dirname, 'docs-kit.ts')
  const pending = run(cli, 'check')
  assert.equal(pending.status, 0, pending.stdout + pending.stderr)
  assert.match(pending.stdout, /docs\/example\.md: claims pending evidence/)
  assert.match(pending.stdout, /generated "greeting": pending/)
  f.write('cases.xml', '<testsuites/>')
  const missing = run(cli, 'check', '--junit', 'cases.xml')
  assert.equal(missing.status, 1)
  assert.match(missing.stdout, /no JUnit evidence/)
  const reports = run('--test', '--test-reporter=junit', runner)
  assert.equal(reports.status, 0, reports.stdout + reports.stderr)
  f.write('cases.xml', reports.stdout)
  const checked = run(cli, 'check', '--junit', 'cases.xml')
  assert.equal(checked.status, 0, checked.stdout + checked.stderr)
  assert.match(checked.stdout, /generated "greeting": passed/)
  assert.equal(run(cli, 'check', '--junit-python', 'cases.xml').status, 1)
})

test('#352 M5: evidence holds a deferred claim that no other evidence rule reads, so skipping check --junit cannot pass', () => {
  const f = fixture()
  // An archived page is not live: before this, only check --junit read the test its marker names.
  f.write(page, header('type: reference\nlifecycle: archived\ndescribes: [hello.mjs]') + marker)
  f.inventory([claim('describes', 'hello.mjs'), claim('verified-by', named)])
  const plain = docsReport(f.root, plugin)
  assert.equal(plain.exitCode, 0, plain.lines.join('\n'))
  assert.ok(plain.lines.includes('  verified-by "' + named + '": pending'))
  const report = (name: string) => '<testsuites><testcase name="' + name + '" classname="test" file="tests/facts.test.ts"/></testsuites>'
  const unproven = evidenceReport(f.root, plugin, [report('another test')])
  assert.equal(unproven.exitCode, 1)
  assert.ok(unproven.lines.includes('DOCS ' + page + ':9: [DOCS-inventory] verified-by "' + named + '": no JUnit evidence for ' + named))
  assert.match(unproven.lines.at(-1) ?? '', /^DOCS evidence: 1 problem\(s\)/)
  const proven = evidenceReport(f.root, plugin, [report('answers')])
  assert.equal(proven.exitCode, 0, proven.lines.join('\n'))
  // A static inventory finding stays check's own: evidence adds only the runs.
  f.inventory([claim('describes', 'hello.mjs')])
  assert.equal(evidenceReport(f.root, plugin, [report('answers')]).exitCode, 0)
  assert.equal(docsReport(f.root, plugin).exitCode, 1)
})

test('a whole-page generator needs a claim, and a claimed one without a checker fails', () => {
  const f = fixture()
  f.write(page, header(fields + '\ngenerated_by: hello.mjs') + body)
  assert.match(f.errors(), /undeclared generated "hello\.mjs"/)
  f.inventory([...claims, claim('generated', 'hello.mjs')])
  assert.ok(!f.errors().includes('undeclared generated "hello.mjs"'))
  assert.match(f.errors(), /generated "hello\.mjs": no whole-page checker for this generator/)
})

test('an inventory never switches DOCS-current off: a current decision without enforced_by still fails', () => {
  const f = fixture()
  f.write(page, header(['kind: decision', 'status: current'].join('\n')))
  f.inventory([])
  const current = f.check().violations.filter(v => v.rule === 'DOCS-current')
  assert.equal(current.length, 1)
  assert.match(current[0]?.message ?? '', /enforced_by/)
})
