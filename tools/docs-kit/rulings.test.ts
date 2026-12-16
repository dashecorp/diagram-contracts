import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test, { after } from 'node:test'

import { appendOnlyProblems } from './decisions-ledger.ts'
import { NO_PLUGIN } from './plugin.ts'
import { rulingAppendProblems } from './rulings.ts'
import { pullRequestReport } from './scope.ts'
import { checkDocsStandard } from './standard.ts'

const roots: string[] = []
after(() => { for (const root of roots) rmSync(root, { recursive: true, force: true }) })
const intro = '# Rulings\n\nThe words of the owner.\n\n'
const table = '| Id | Date | Speaker | Words | Source |\n| --- | --- | --- | --- | --- |\n'
const header = intro + table
const row = '| R1 | 2024-02-29 | Owner | "Keep the table." | msg-123 |'
const correction = '| R12 | 2026-12-15 | Owner | "Corrects R1: Keep both tables." | msg-125 |'
const adr = '---\ntitle: Decision\nowner: team\ntype: adr\nlifecycle: draft\nstatus: proposed\n'
function fixture() {
  const root = mkdtempSync(path.join(tmpdir(), 'docs-rulings-'))
  roots.push(root)
  const put = (file: string, value: string) => writeFileSync(path.join(root, file), value)
  const configure = (rulings?: string) => put('docs-kit.config.json', JSON.stringify({
    version: 1, pages: { include: ['adr.md'] }, standard: { rulings, fields: 'fields.json', rootPages: [],
      workflow: '.github/workflows/test.yml', pathRoots: [], testRoots: [], run: [], guideRunner: 'test.ts' } }))
  configure('rulings.md')
  put('adr.md', adr + '---\n')
  put('fields.json', '{}')
  const problems = () => checkDocsStandard(root, NO_PLUGIN).violations
  return { root, configure, put, problems }
}

test('check validates the configured table, row shape, chronological id order and correction targets', () => {
  const { put, problems } = fixture()
  assert.equal(problems()[0]?.file, 'rulings.md')
  for (const log of [
    '\`\`\`md\n' + header + row + '\n\`\`\`', header + row + '\ninvalid row',
    header.replace('Speaker', 'Owner') + row, header.replace(' --- |', ' x |') + row,
    header + row.replace('R1', 'R01'), header + row.replace('02-29', '02-30'),
    header + row.replace('Owner', ''), header + row.replaceAll('"', ''), header + row.replace('Keep the table.', ' '),
    header + row.replace('msg-123', ''), header + row.replace('msg-123 |', 'msg | extra |'),
    header + row + '\n' + row, header + correction.replace('Corrects R1: ', '') + '\n' + row,
    header + row + '\n' + correction.replace('Corrects R1:', 'Corrects R2:'),
    header + row + '\n' + correction.replace('R1:', 'R1'), header + row + '\n\n' + header + correction,
  ]) {
    put('rulings.md', log)
    assert.ok(problems().some(p => p.rule === 'DOCS-fields' && p.file === 'rulings.md'), log)
  }
  put('rulings.md', header + row + '\n' + correction)
  assert.deepEqual(problems(), [])
})

test('#352 H1 G1, D6b: check and scope refuse a hidden log, a substitute table and a note withdrawing a ruling', () => {
  const { put, problems } = fixture()
  const original = header + row
  const substitute = (table + row).replace(/^\|/gm, '').replace('Keep', 'Drop')
  for (const log of [
    intro + '<!--\n' + table + row + '\n-->\n\n' + substitute,
    intro + '<table><tr><td>Drop the table.</td></tr></table>\n<div hidden>\n' + table + row + '\n</div>',
    '<!--\n' + original + '\n-->', original + '\n\nR1 is withdrawn.',
    intro + substitute + '\n\n' + table + row, original + '\n\n' + substitute,
    intro + '<div hidden>\n' + table + row, original + '\n\n```\nwithdrawn\n```',
  ]) {
    put('rulings.md', log)
    assert.ok(problems().some(p => p.rule === 'DOCS-fields'), log)
    assert.equal(rulingAppendProblems('rulings.md', original, log)[0]?.rule, 'DOCS-append-only', log)
  }
})

test('#352 H1: one heading and one visible, pipe-led table ending the file, with optional front matter', () => {
  const { put, problems } = fixture()
  for (const log of [table + row, '# Rulings\n\n' + table + row, intro + header + row, intro + table.replace('| ---', ' ---') + row,
    intro + table + row.slice(1), intro + table + row.replace('Keep', '<b>Keep</b>'),
    '---\ntitle: <!-- Hidden -->\n---\n' + header + row, intro + table + row + '\n\n' + table + correction]) {
    put('rulings.md', log)
    assert.ok(problems().some(p => p.rule === 'DOCS-fields'), log)
  }
  const base = '---\ntitle: Rulings\n---\n' + header + row
  put('rulings.md', base + '\n\n')
  assert.deepEqual(problems(), [])
  const compare = (head: string) => rulingAppendProblems('rulings.md', base, head)
  assert.deepEqual(compare((base + '\n' + correction).replaceAll('\n', '\r\n')), [])
  assert.equal(compare(base.replace('title: Rulings', 'title: Withdrawn')).length, 1)
  assert.equal(compare(base.replace('owner', 'editor')).length, 1)
  assert.equal(compare(base + ' extra text').length, 1)
  assert.equal(compare(base + '\n' + table + correction).length, 1)
})

test('#358 review: a log ending in blank lines still takes a new ruling, and both guards agree', () => {
  const { put, problems } = fixture()
  const base = intro + table + row
  for (const tail of ['\n\n', '\n \n\t\n', '\n']) {
    const head = base + '\n' + correction + tail
    put('rulings.md', head)
    assert.deepEqual(problems(), [], JSON.stringify(tail))
    assert.deepEqual(rulingAppendProblems('rulings.md', base + tail, head), [], JSON.stringify(tail))
  }
  // The rows and the preamble above the blank lines stay protected.
  const kept = base + '\n\n'
  assert.equal(rulingAppendProblems('rulings.md', kept, base.replace('Keep', 'Drop') + '\n' + correction + '\n\n').length, 1)
  assert.equal(rulingAppendProblems('rulings.md', kept, base + ' grown\n\n').length, 1)
  assert.equal(rulingAppendProblems('rulings.md', kept, intro.replace('#', '##') + table + row + '\n\n').length, 1)
  assert.equal(rulingAppendProblems('rulings.md', kept, base + '\n\nR1 is withdrawn.\n').length, 1)
})

test('#352 H1 G2: the real decisions log passes, but opening a comment or raw HTML outside its rows fails', () => {
  const log = readFileSync(path.join(import.meta.dirname, '../../docs/decisions-log.md'), 'utf8')
  assert.deepEqual(appendOnlyProblems(log, log), [])
  for (const hidden of ['<!--\n' + log + '\n-->', '<div hidden>\n' + log + '\n</div>', 'Intro <!--\n' + log,
    '<!-- verified-by: not closed\n' + log, '<details\n open>\n' + log]) {
    assert.equal(appendOnlyProblems(log, hidden)[0]?.rule, 'DOCS-append-only')
  }
})

test('ADR ruling ids must exist when a log is configured and absent config preserves earlier behavior', () => {
  const { put, configure, problems } = fixture()
  put('rulings.md', header + row + '\n' + correction)
  for (const refs of ['R1', '"[R1]"', '[R1, R3]']) {
    put('adr.md', adr + 'rulings: ' + refs + '\n---\n')
    assert.ok(problems().some(p => p.rule === 'DOCS-fields' && p.file === 'adr.md'))
  }
  put('adr.md', adr + 'rulings: [R1, R12]\n---\n')
  assert.deepEqual(problems(), [])
  configure()
  put('rulings.md', 'malformed')
  put('adr.md', adr + 'rulings: [R44]\n---\n')
  assert.deepEqual(problems(), [])
  configure('../rulings.md')
  assert.throws(problems, /standard.rulings/)
})

test('PR scope allows appends and protects the merge-base rows against edits, removals, insertions and moves', () => {
  const { root, put, configure } = fixture()
  const git = (...args: string[]) => {
    const run = spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.org',
      '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: root, encoding: 'utf8', env: { PATH: process.env.PATH ?? '' } })
    assert.equal(run.status, 0, run.stderr)
    return run.stdout.trim()
  }
  const commit = () => {
    git('add', '.')
    git('commit', '-qm', 'Fixture')
    return git('rev-parse', 'HEAD')
  }
  git('init', '-q')
  const original = header + row + '\n' + correction
  put('rulings.md', original)
  const base = commit()
  const more = row.replace('R1', 'R15')
  for (const [log, expected] of [
    [original + '\n' + more, 0], [original.replace('Keep the table.', 'Keep one.'), 1],
    [original.replace('owner', 'editor'), 1], ['<!--\n' + original + '\n-->', 1],
    [header + row, 1], [header + correction + '\n' + row, 1], [header + row + '\n' + more + '\n' + correction, 1],
  ] as const) {
    put('rulings.md', log)
    const result = pullRequestReport(root, NO_PLUGIN, { base, head: commit(), body: '' })
    assert.equal(result.exitCode, expected, result.lines.join('\n'))
    assert.equal(result.lines.some(line => line.includes('[DOCS-append-only]')), expected === 1)
  }
  configure('moved.md')
  put('moved.md', original.replace('Keep the table.', 'Drop it.'))
  assert.equal(pullRequestReport(root, NO_PLUGIN, { base, head: commit(), body: '' }).exitCode, 1)
  put('moved.md', original + '\n' + more)
  assert.equal(pullRequestReport(root, NO_PLUGIN, { base, head: commit(), body: '' }).exitCode, 0)
  configure()
  put('rulings.md', header)
  assert.equal(pullRequestReport(root, NO_PLUGIN, { base, head: commit(), body: '' }).exitCode, 1)
})

test('a proposal may cite rulings that must exist, and any other type may not carry the field (#335)', () => {
  const { put, problems } = fixture()
  put('rulings.md', header + row + '\n' + correction)
  const page = (type: string, refs: string) => `---\ntitle: Page\nowner: team\ntype: ${type}\nlifecycle: draft\nrulings: ${refs}\n---\n`
  put('adr.md', page('proposal', '[R1]'))
  assert.deepEqual(problems(), [])
  put('adr.md', page('proposal', '[R9]'))
  assert.ok(problems().some(p => p.rule === 'DOCS-fields' && /existing ruling ids/.test(p.message)))
  put('adr.md', page('research', '[R1]'))
  assert.ok(problems().some(p => p.rule === 'DOCS-fields' && /belongs on an adr or a proposal/.test(p.message)))
})
