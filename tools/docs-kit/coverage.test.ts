// Issue #359: the coverage command counts what the judging check judges, and its generated block cannot drift.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test, { after } from 'node:test'

import { kitConfig } from './config.ts'
import { coverageReport } from './coverage.ts'
import { NO_PLUGIN } from './plugin.ts'
import { checkDocsStandard, coverageText, docsCoverage } from './standard.ts'

const BLOCK = 'docs-coverage'
const FIGURE = 'CI holds 1 of 5 pages and enforces 1 of 2 decisions; 1 active page has no check.'
const settings = { fields: 'fields.json', rootPages: [], workflow: '.github/workflows/test.yml', pathRoots: ['docs'],
  testRoots: ['tests'], run: [], guideRunner: 'tests/guides.test.ts' }
const page = (fields: string, body = '') => ['---', 'title: Page', 'owner: team', fields, '---', '# Page', '', body].join('\n')
const block = (text: string, name = BLOCK) => `<!-- generated:${name} -->\n${text}\n<!-- /generated:${name} -->\n`
const index = 'docs/index.md'

const roots: string[] = []
after(() => { for (const root of roots) rmSync(root, { force: true, recursive: true }) })

/** Five pages: an enforced decision, a draft decision, an active record no check holds, and two drafts. */
function fixture(extras: object = { coverage: BLOCK }) {
  const root = mkdtempSync(path.join(tmpdir(), 'kit-coverage-'))
  roots.push(root)
  mkdirSync(path.join(root, 'docs'))
  const write = (file: string, text: string) => writeFileSync(path.join(root, file), text)
  const read = (file: string) => readFileSync(path.join(root, file), 'utf8')
  const config = (standard: object) => write('docs-kit.config.json', JSON.stringify({ version: 1, pages: { include: ['docs/*.md'] },
    standard: { ...settings, ...standard } }))
  config(extras)
  write('docs/adr-1.md', page('kind: decision\nstatus: current\nenforced_by: [DOCS-fields]'))
  write('docs/adr-2.md', page('kind: decision\nstatus: draft'))
  write('docs/notes.md', page('type: architecture\nlifecycle: active'))
  write('docs/paper.md', page('kind: working-paper\nstatus: draft'))
  write(index, page('kind: working-paper\nstatus: draft', block(FIGURE)))
  const cli = (...args: string[]) => spawnSync(process.execPath,
    ['--disallow-code-generation-from-strings', path.join(import.meta.dirname, 'docs-kit.ts'), ...args],
    { cwd: root, encoding: 'utf8', env: { PATH: process.env.PATH ?? '' } })
  const blocks = () => checkDocsStandard(root, NO_PLUGIN).violations.filter(v => v.rule === 'DOCS-blocks')
  return { root, write, read, config, cli, blocks }
}

test('#359: the counts are the judging check\'s own: held pages, enforced decisions and the unheld list', () => {
  const f = fixture()
  const judged = checkDocsStandard(f.root, NO_PLUGIN)
  assert.deepEqual(judged.violations, [])
  assert.deepEqual(docsCoverage(f.root, NO_PLUGIN), { pages: judged.pages, held: 1, decisions: 2, enforced: 1, unheld: judged.unheld?.length })
  assert.deepEqual(docsCoverage(f.root, NO_PLUGIN), { pages: 5, held: 1, decisions: 2, enforced: 1, unheld: 1 })
  assert.equal(coverageText(docsCoverage(f.root, NO_PLUGIN)), FIGURE)
  // A current decision that DOCS-current refuses is counted as a decision, and as neither held nor enforced.
  f.write('docs/adr-2.md', page('kind: decision\nstatus: current'))
  assert.deepEqual(checkDocsStandard(f.root, NO_PLUGIN).violations.map(v => v.rule + ' ' + v.file), ['DOCS-current docs/adr-2.md'])
  assert.deepEqual(docsCoverage(f.root, NO_PLUGIN), { pages: 5, held: 1, decisions: 2, enforced: 1, unheld: 1 })
  f.write('docs/adr-2.md', page('type: adr\nlifecycle: active\nstatus: accepted\nenforced_by: [DOCS-fields]'))
  assert.deepEqual(docsCoverage(f.root, NO_PLUGIN), { pages: 5, held: 2, decisions: 2, enforced: 2, unheld: 0 + 1 })
  assert.equal(coverageText({ pages: 1, held: 1, decisions: 1, enforced: 0, unheld: 2 }),
    'CI holds 1 of 1 page and enforces 0 of 1 decision; 2 active pages have no check.')
})

test('#359: without standard.coverage the command only prints, --check is misuse, and other arguments are refused', () => {
  const f = fixture({})
  f.write(index, page('kind: working-paper\nstatus: draft'))
  const printed = f.cli('coverage')
  assert.equal(printed.status, 0, printed.stdout + printed.stderr)
  assert.deepEqual(printed.stdout.trimEnd().split('\n').slice(1), [
    'DOCS coverage: 1 of 5 page(s) held by CI',
    'DOCS coverage: 1 of 2 decision(s) enforced',
    'DOCS coverage: 1 active page(s) that no check holds',
    'DOCS coverage: 0 problem(s)',
  ])
  assert.match(printed.stdout, /^docs-kit \S+ coverage\n/)
  const misuse = f.cli('coverage', '--check')
  assert.equal(misuse.status, 2)
  assert.match(misuse.stdout, /standard\.coverage/)
  for (const args of [['--write'], ['--check', '--check']]) assert.equal(f.cli('coverage', ...args).status, 2)
  // A block of that name is then an unknown generator, as any other.
  f.write(index, page('kind: working-paper\nstatus: draft', block(FIGURE)))
  assert.match(f.blocks()[0]?.message ?? '', /unknown generator "docs-coverage"/)
})

test('#359: a stale coverage block fails check and coverage --check, and coverage writes it again', () => {
  const f = fixture()
  assert.deepEqual(f.blocks(), [])
  assert.equal(f.cli('coverage', '--check').status, 0)
  // The figure drifts when what CI holds changes, not only when the block is edited.
  f.write('docs/adr-2.md', page('kind: decision\nstatus: current\nenforced_by: [DOCS-fields]'))
  const stale = f.blocks()
  assert.deepEqual(stale.map(v => v.file + ':' + v.line), [index + ':9'])
  assert.match(stale[0]?.message ?? '', /stale generated block "docs-coverage"; run the kit's coverage command/)
  const before = f.read(index)
  const checked = f.cli('coverage', '--check')
  assert.equal(checked.status, 1)
  assert.match(checked.stdout, /DOCS docs\/index\.md:9: stale generated block "docs-coverage"/)
  assert.match(checked.stdout, /DOCS coverage: 1 problem\(s\)\n$/)
  assert.equal(f.read(index), before)
  const written = f.cli('coverage')
  assert.equal(written.status, 0, written.stdout + written.stderr)
  assert.match(written.stdout, /DOCS coverage: wrote docs\/index\.md/)
  assert.equal(f.read(index), before.replace(FIGURE, 'CI holds 2 of 5 pages and enforces 2 of 2 decisions; 1 active page has no check.'))
  assert.deepEqual(f.blocks(), [])
  assert.equal(f.cli('coverage', '--check').status, 0)
  // Writing twice changes nothing, and a hand edit of the figure is stale again.
  assert.ok(!f.cli('coverage').stdout.includes('wrote'))
  f.write(index, f.read(index).replace('holds 2 of 5', 'holds 5 of 5'))
  assert.equal(f.blocks().length, 1)
})

test('#359: the write command writes the block too, a CRLF page keeps its line ends, and two blocks are both held', () => {
  const f = fixture()
  const crlf = page('kind: working-paper\nstatus: draft', block('old') + '\nText.\n\n' + block('older')).replace(/\n/g, '\r\n')
  f.write(index, crlf)
  assert.equal(f.blocks().length, 2)
  assert.equal(coverageReport(f.root, NO_PLUGIN, true).exitCode, 1)
  assert.equal(f.read(index), crlf)
  assert.equal(coverageReport(f.root, NO_PLUGIN, false).exitCode, 0)
  assert.equal(f.read(index), crlf.replace('old\r\n', FIGURE + '\r\n').replace('older\r\n', FIGURE + '\r\n'))
  f.write(index, page('kind: working-paper\nstatus: draft', block('old')))
  const written = f.cli('write')
  assert.equal(written.status, 0, written.stdout + written.stderr)
  assert.equal(f.read(index), page('kind: working-paper\nstatus: draft', block(FIGURE)))
})

test('#359: a configured block that no page holds, or that is not closed, is a problem of the command', () => {
  const f = fixture()
  f.write(index, page('kind: working-paper\nstatus: draft'))
  for (const check of [true, false]) {
    const none = coverageReport(f.root, NO_PLUGIN, check)
    assert.equal(none.exitCode, 1)
    assert.match(none.lines.join('\n'), /no covered page holds a <!-- generated:docs-coverage --> block/)
  }
  f.write(index, page('kind: working-paper\nstatus: draft', '<!-- generated:docs-coverage -->\n' + FIGURE + '\n'))
  const open = coverageReport(f.root, NO_PLUGIN, false)
  assert.equal(open.exitCode, 1)
  assert.match(open.lines.join('\n'), /docs\/index\.md:9: the generated block "docs-coverage" is not closed/)
  assert.match(f.blocks()[0]?.message ?? '', /unclosed generated block/)
})

test('#359: the block name is one name: the config refuses a bad or doubled one, and check a plugin generator of it', () => {
  const f = fixture()
  for (const coverage of [12, '', 'two words', '-x', 'a/b']) {
    f.config({ coverage })
    assert.throws(() => kitConfig(f.root), /standard\.coverage must be a block name/)
  }
  f.config({ coverage: BLOCK, generatedCommands: { [BLOCK]: { command: 'node hello.mjs' } } })
  assert.throws(() => kitConfig(f.root), /standard\.coverage and standard\.generatedCommands both name docs-coverage/)
  f.config({ coverage: BLOCK })
  const plugin = { ...NO_PLUGIN, generated: { ...NO_PLUGIN.generated,
    source: { ...NO_PLUGIN.generated.source, generators: new Map([[BLOCK, () => FIGURE]]) } } }
  assert.match(checkDocsStandard(f.root, plugin).violations.map(v => v.message).join('\n'),
    /"docs-coverage" is both a plugin generator and the standard\.coverage block/)
})

test('#359: with an inventory the coverage block needs its generated claim, and a stale one fails the claim', () => {
  const f = fixture({ coverage: BLOCK, inventory: 'claims.json' })
  const claims = (items: object[]) => f.write('claims.json', JSON.stringify({ version: 1, claims: items }))
  const enforced = { page: 'docs/adr-1.md', check: 'enforced', target: 'DOCS-fields' }
  claims([enforced])
  assert.match(checkDocsStandard(f.root, NO_PLUGIN).violations.map(v => v.message).join('\n'), /undeclared generated "docs-coverage"/)
  claims([enforced, { page: index, check: 'generated', target: BLOCK }])
  const held = checkDocsStandard(f.root, NO_PLUGIN)
  assert.deepEqual(held.violations, [])
  assert.ok(held.inventoryLines?.includes('  generated "docs-coverage": passed'))
  f.write(index, page('kind: working-paper\nstatus: draft', block('CI holds everything.')))
  const stale = checkDocsStandard(f.root, NO_PLUGIN)
  assert.deepEqual(stale.violations.map(v => v.rule).sort(), ['DOCS-blocks', 'DOCS-inventory'])
  assert.ok(stale.inventoryLines?.includes('  generated "docs-coverage": failed'))
})
