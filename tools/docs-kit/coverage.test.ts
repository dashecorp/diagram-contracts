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
const FIGURE = 'CI holds 1 of 5 pages and enforces 1 of 2 decision records; 1 active page has no check.'
const settings = { fields: 'fields.json', rootPages: [], workflow: '.github/workflows/test.yml', pathRoots: ['docs'],
  testRoots: ['tests'], run: [], guideRunner: 'tests/guides.test.ts' }
const page = (fields: string, body = '') => ['---', 'title: Page', 'owner: team', fields, '---', '# Page', '', body].join('\n')
const block = (text: string, name = BLOCK) => `<!-- generated:${name} -->\n${text}\n<!-- /generated:${name} -->\n`
const index = 'docs/index.md'

const roots: string[] = []
after(() => { for (const root of roots) rmSync(root, { force: true, recursive: true }) })

/** Five pages: an enforced decision, a draft decision, an active record no check holds, and two drafts. The page set
 * is `docs/*.md`, so a file elsewhere is not covered. */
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
    'CI holds 1 of 1 page and enforces 0 of 1 decision record; 2 active pages have no check.')
})

test('#359 D94: only a decision record that can be in force counts: superseded, historical and archived ones do not', () => {
  const f = fixture()
  const others = () => checkDocsStandard(f.root, NO_PLUGIN).violations.filter(v => v.rule !== 'DOCS-blocks')
  f.write('docs/adr-3.md', page('kind: decision\nstatus: superseded\nsuperseded_by: docs/adr-1.md'))
  f.write('docs/adr-4.md', page('kind: decision\nstatus: historical'))
  f.write('docs/adr-5.md', page('type: adr\nlifecycle: archived\nstatus: superseded\nsuperseded_by: docs/adr-1.md'))
  f.write('docs/adr-6.md', page('type: adr\nlifecycle: archived\nstatus: accepted'))
  assert.deepEqual(others(), [])
  assert.deepEqual(docsCoverage(f.root, NO_PLUGIN), { pages: 9, held: 1, decisions: 2, enforced: 1, unheld: 1 })
  // A draft can still come into force, in either vocabulary, so it counts, as neither held nor enforced.
  f.write('docs/adr-7.md', page('type: adr\nlifecycle: draft\nstatus: proposed'))
  assert.deepEqual(others(), [])
  assert.deepEqual(docsCoverage(f.root, NO_PLUGIN), { pages: 10, held: 1, decisions: 3, enforced: 1, unheld: 1 })
  // The figure follows: superseding the enforced decision takes it out of both counts.
  f.write('docs/adr-1.md', page('kind: decision\nstatus: superseded\nsuperseded_by: docs/adr-2.md'))
  assert.deepEqual(docsCoverage(f.root, NO_PLUGIN), { pages: 10, held: 0, decisions: 2, enforced: 0, unheld: 1 })
})

test('#359: a coverage block on a Markdown file the standard does not cover fails check and coverage --check', () => {
  const f = fixture()
  mkdirSync(path.join(f.root, 'notes'))
  f.write('notes/site.md', '# Site\n\n' + block(FIGURE))
  f.write('notes/open.md', '# Open\n\n<!-- generated:docs-coverage -->\n')
  // A marker inside a fence is an example, not a block, and a block of another name is not this check's.
  f.write('notes/howto.md', '# How\n\n```markdown\n' + block(FIGURE) + '```\n')
  f.write('notes/other.md', '# Other\n\n' + block('text', 'other-block'))
  const stray = f.blocks()
  assert.deepEqual(stray.map(v => v.file + ':' + v.line), ['notes/open.md:3', 'notes/site.md:3'])
  assert.match(stray[0]?.message ?? '', /"docs-coverage" stands on a page the standard does not cover, where no check compares it/)
  const checked = f.cli('coverage', '--check')
  assert.equal(checked.status, 1)
  assert.match(checked.stdout, /DOCS notes\/open\.md:3: the generated block "docs-coverage" stands on a page the standard does not cover/)
  assert.match(checked.stdout, /DOCS notes\/site\.md:3: the generated block/)
  assert.match(checked.stdout, /DOCS coverage: 2 problem\(s\)\n$/)
  const before = f.read('notes/site.md')
  assert.equal(coverageReport(f.root, NO_PLUGIN, false).exitCode, 1)
  assert.equal(f.read('notes/site.md'), before)
  // Without standard.coverage no other file is read for it.
  f.config({})
  f.write(index, page('kind: working-paper\nstatus: draft'))
  assert.deepEqual(f.blocks(), [])
})

test('#359: without standard.coverage the command only prints, --check is misuse, and other arguments are refused', () => {
  const f = fixture({})
  f.write(index, page('kind: working-paper\nstatus: draft'))
  const printed = f.cli('coverage')
  assert.equal(printed.status, 0, printed.stdout + printed.stderr)
  assert.deepEqual(printed.stdout.trimEnd().split('\n').slice(1), [
    'DOCS coverage: 1 of 5 page(s) held by CI',
    'DOCS coverage: 1 of 2 decision record(s) enforced',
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
  assert.equal(f.read(index), before.replace(FIGURE, 'CI holds 2 of 5 pages and enforces 2 of 2 decision records; 1 active page has no check.'))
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

test('#359: write writes the block on a root page and a nested page that the page set leaves out, as coverage does', () => {
  const f = fixture({ coverage: BLOCK, rootPages: ['README.md'], nestedPages: ['guide/deep/page.md'] })
  const fields = { title: 'Page', kind: 'working-paper', status: 'draft', owner: 'team' }
  f.write('fields.json', JSON.stringify({ pages: { 'README.md': fields, 'guide/deep/page.md': fields } }))
  mkdirSync(path.join(f.root, 'guide', 'deep'), { recursive: true })
  f.write(index, page('kind: working-paper\nstatus: draft'))
  f.write('README.md', '# Repo\n\n' + block('old'))
  f.write('guide/deep/page.md', '# Deep\n\n' + block('older'))
  const figure = 'CI holds 1 of 7 pages and enforces 1 of 2 decision records; 1 active page has no check.'
  assert.deepEqual(f.blocks().map(v => v.file + ':' + v.line), ['README.md:3', 'guide/deep/page.md:3'])
  assert.equal(f.cli('coverage', '--check').status, 1)
  const written = f.cli('write')
  assert.equal(written.status, 0, written.stdout + written.stderr)
  assert.match(written.stdout, /DOCS coverage: wrote README\.md\nDOCS coverage: wrote guide\/deep\/page\.md\n/)
  assert.equal(f.read('README.md'), '# Repo\n\n' + block(figure))
  assert.equal(f.read('guide/deep/page.md'), '# Deep\n\n' + block(figure))
  assert.deepEqual(f.blocks(), [])
  assert.equal(f.cli('coverage', '--check').status, 0)
  // Writing again changes nothing; a block problem the coverage command finds makes write fail too.
  assert.ok(!f.cli('write').stdout.includes('wrote'))
  f.write('README.md', '# Repo\n\n<!-- generated:docs-coverage -->\n')
  const open = f.cli('write')
  assert.equal(open.status, 1)
  assert.match(open.stdout, /DOCS README\.md:3: the generated block "docs-coverage" is not closed/)
})

test('#359: plain check fails a configured block that no covered page holds, absent from the start or deleted last', () => {
  const missing = 'docs-kit.config.json:1: no covered page holds a <!-- generated:docs-coverage --> block, which standard.coverage names'
  const absent = fixture()
  absent.write(index, page('kind: working-paper\nstatus: draft'))
  assert.deepEqual(absent.blocks().map(v => `${v.file}:${v.line}: ${v.message}`), [missing])
  const checked = absent.cli('check')
  assert.equal(checked.status, 1)
  assert.match(checked.stdout, /\nDOCS docs-kit\.config\.json:1: no covered page holds a <!-- generated:docs-coverage --> block/)
  assert.equal(absent.cli('coverage', '--check').status, 1)
  // Two blocks hold the figure; deleting one leaves it held, deleting the last fails.
  const f = fixture()
  f.write('docs/paper.md', page('kind: working-paper\nstatus: draft', block(FIGURE)))
  assert.deepEqual(f.blocks(), [])
  f.write(index, page('kind: working-paper\nstatus: draft'))
  assert.deepEqual(f.blocks(), [])
  assert.equal(f.cli('check').status, 0)
  f.write('docs/paper.md', page('kind: working-paper\nstatus: draft'))
  assert.deepEqual(f.blocks().map(v => `${v.file}:${v.line}: ${v.message}`), [missing])
  assert.equal(f.cli('check').status, 1)
  // An unclosed block is reported as unclosed, not also as missing.
  f.write(index, page('kind: working-paper\nstatus: draft', '<!-- generated:docs-coverage -->\n'))
  assert.deepEqual(f.blocks().map(v => v.message), ['unclosed generated block "docs-coverage"'])
  // Without standard.coverage nothing is missing.
  f.config({})
  f.write(index, page('kind: working-paper\nstatus: draft'))
  assert.deepEqual(f.blocks(), [])
})

test('#359: with an inventory, plain check fails a configured block that no covered page holds the same way', () => {
  const f = fixture({ coverage: BLOCK, inventory: 'claims.json' })
  f.write('claims.json', JSON.stringify({ version: 1, claims: [{ page: 'docs/adr-1.md', check: 'enforced', target: 'DOCS-fields' }] }))
  f.write(index, page('kind: working-paper\nstatus: draft'))
  const judged = checkDocsStandard(f.root, NO_PLUGIN)
  assert.deepEqual(judged.violations.map(v => `${v.rule} ${v.file}:${v.line}`), ['DOCS-blocks docs-kit.config.json:1'])
  assert.match(judged.violations[0]?.message ?? '', /no covered page holds a <!-- generated:docs-coverage --> block/)
  assert.equal(f.cli('check').status, 1)
})
