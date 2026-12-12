// Issue #286 (Docs Standard, owner question Q9): docs/decisions-log.md is current through an append-only check on each
// pull request and the decision-ledger check of its table in the Tests step. The fixtures under
// tools/verify/fixtures/decisions-ledger hold a base log, one head per case, and a small repository for the checker.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { appendOnlyProblems, ledgerTableProblems } from '../docs-kit/decisions-ledger.ts'
import { LOG } from '../docs-kit/decisions.ts'
import { runGuideStep } from './docs-guides.ts'
import { fileAt, pullRequestReport } from './docs-scope.ts'
import { checkDocsStandard, DOCS_CONFIG, gatedContracts, guideSteps } from './docs-standard.ts'
import { repositoryPolicy } from './repository-config.ts'

const repo = path.resolve(import.meta.dirname, '../..')
const fixture = path.join(import.meta.dirname, 'fixtures/decisions-ledger')
const history = (name: string) => readFileSync(path.join(fixture, 'history', `${name}.md`), 'utf8')
/** The append-only findings from the fixture base to the named head, as docs-scope.ts prints them. */
const against = (name: string) => appendOnlyProblems(history('base'), history(name))
  .map(({ rule, file, line, message }) => `${rule} ${file}:${line}: ${message}`)
const MAY_GAIN = 'an existing row changes only by appending <br>**Superseded by D2** or <br>**Superseded in part by D2 (scope)** to its Decision cell'
const STEP = `${LOG} step 1 (check)`

test('issue #286: an appended row and an appended Superseded by marker pass the append-only check; text outside the rows may change', () => {
  assert.deepEqual(against('base'), [])
  // appended-row also rewrites the intro; appended-marker also respaces D1's pipes, which changes no cell.
  assert.deepEqual(against('appended-row'), [])
  assert.deepEqual(against('appended-marker'), [])
  // Review L2: a partial supersession may name its scope in parentheses.
  const partial = history('base').replace('| D2 | Old rule |', '| D2 | Old rule<br>**Superseded in part by D4 (Java)** |')
  assert.deepEqual(appendOnlyProblems(history('base'), partial), [])
  // A log with no rows at the merge base (a new log) holds nothing to keep; CRLF and a byte order mark change nothing.
  assert.deepEqual(appendOnlyProblems('', history('base')), [])
  assert.deepEqual(appendOnlyProblems(history('base'), '\uFEFF' + history('appended-marker').replace(/\n/g, '\r\n')), [])
})

test('issue #286: a deleted row fails the append-only check', () => {
  assert.deepEqual(against('deleted-row'), [
    `DOCS-append-only ${LOG}:16: D2 (this line at the merge base) is deleted: a decision row is never removed; mark it superseded instead`,
  ])
  // Deleting the whole log deletes every row.
  assert.equal(appendOnlyProblems(history('base'), '').length, 3)
})

test('issue #286: a reordered row fails the append-only check', () => {
  assert.deepEqual(against('reordered'), [
    `DOCS-append-only ${LOG}:16: the rows are reordered: D3 stands where D2 stood at the merge base; existing rows keep their order`,
  ])
  // An existing id written again after the last row is no new decision.
  const again = history('base') + '| D2 | Old rule | Keep the old rule | Claude as owner |\n'
  assert.deepEqual(appendOnlyProblems(history('base'), again).map(({ line, message }) => `${line}: ${message}`),
    ['18: D2 is written again: a decision id is used by one row'])
})

test('issue #286: an edited row fails the append-only check', () => {
  assert.deepEqual(against('edited-row'), [`DOCS-append-only ${LOG}:15: D1's text changed: ${MAY_GAIN}`])
  // Text glued to the Decision cell without a <br>, and a cell dropped, are edits too.
  const base = history('base')
  const glued = base.replace('| D2 | Old rule |', '| D2 | Old rule (amended) |')
  const dropped = base.replace('| Keep the old rule | Claude as owner |', '| Keep the old rule |')
  assert.deepEqual(appendOnlyProblems(base, glued).map(({ message }) => message),
    [`D2's Decision cell gains text that is not a marker after a <br>: ${MAY_GAIN}`])
  assert.deepEqual(appendOnlyProblems(base, dropped).map(({ message }) => message), [`D2's text changed: ${MAY_GAIN}`])
})

test('issue #286: an appended marker in the wrong form fails the append-only check', () => {
  assert.deepEqual(against('wrong-marker'), [
    `DOCS-append-only ${LOG}:16: D2's Decision cell gains "Superseded by D4", which is not a marker an existing row may gain: ${MAY_GAIN}`,
    `DOCS-append-only ${LOG}:17: D3's Decision cell gains "**Supersedes D1**", which is not a marker an existing row may gain: ${MAY_GAIN}`,
  ])
  // Review L2: a full supersession takes no scope; only a partial one does.
  const scoped = history('base').replace('| D2 | Old rule |', '| D2 | Old rule<br>**Superseded by D4 (Java)** |')
  assert.deepEqual(appendOnlyProblems(history('base'), scoped).map(({ message }) => message),
    [`D2's Decision cell gains "**Superseded by D4 (Java)**", which is not a marker an existing row may gain: ${MAY_GAIN}`])
})

test('issue #286 review L1: row text in a finding cannot start a log line, so it cannot forge a workflow command', async () => {
  const forged = history('base').replace('| D2 | Old rule |', '| D2 | Old rule<br>x\r::error file=a::forged |')
  const [problem] = appendOnlyProblems(history('base'), forged)
  assert.equal(problem?.message, `D2's Decision cell gains "x?::error file=a::forged", which is not a marker an existing row may gain: ${MAY_GAIN}`)
  // The checker's findings, which the Tests step prints, are made safe the same way.
  const root = fixtureCopy()
  try {
    const file = path.join(root, LOG)
    writeFileSync(file, readFileSync(file, 'utf8').replace('| D4 | Pinned compiler |', '| D4 | Pinned compiler<br>y\r::error::forged |'))
    const found = await ledgerCheck(root) ?? ''
    assert.ok(!/[\u0000-\u0009\u000b-\u001f\u007f]/.test(found), JSON.stringify(found))
    assert.match(found, /"y\?::error::forged" in D4's Decision cell is not a supersession marker/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('issue #286: a row inserted before the last row fails the append-only check', () => {
  assert.deepEqual(against('inserted-row'), [
    `DOCS-append-only ${LOG}:16: D4 is inserted among the existing rows: a new row goes after the last row (D3)`,
  ])
})

/** Run git in `root` with no user or system config. */
function git(root: string, ...args: string[]): string {
  const run = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...args],
    { cwd: root, encoding: 'utf8', env: { PATH: process.env.PATH ?? '', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' } })
  assert.equal(run.status, 0, run.stderr)
  return run.stdout.trim()
}

test('issue #286: the declared-scope step compares the log at the merge base and the head, and fails a rewritten row', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'decisions-ledger-'))
  const write = (file: string, text: string) => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    writeFileSync(path.join(root, file), text)
  }
  /** The step's report on a branch from the base commit whose log is the named head. */
  const report = (base: string, name: string) => {
    git(root, 'switch', '-q', '-c', name, base)
    write(LOG, history(name))
    git(root, 'commit', '-q', '-a', '-m', name)
    return pullRequestReport(root, { base, head: git(root, 'rev-parse', 'HEAD'), body: '' })
  }
  try {
    git(root, 'init', '-q', '-b', 'main')
    write(DOCS_CONFIG, '{ "schemaVersion": 1, "pages": {} }\n')
    write(LOG, history('base'))
    git(root, 'add', '-A')
    git(root, 'commit', '-q', '-m', 'base')
    const base = git(root, 'rev-parse', 'HEAD')
    const edited = report(base, 'edited-row')
    assert.equal(edited.exitCode, 1)
    assert.deepEqual(edited.lines.slice(-2), [
      `DOCS ${LOG}:15: D1's text changed: ${MAY_GAIN}`,
      'DOCS decisions log: 1 problem(s); rows are only appended, and an existing row only gains a supersession marker',
    ])
    // Review L6: a path the commit does not hold reads as empty; an unknown commit is an error, not an empty file.
    assert.equal(fileAt(root, base, 'docs/none.md'), '')
    assert.equal(fileAt(root, base, LOG), history('base'))
    assert.throws(() => fileAt(root, 'f'.repeat(40), LOG), /git ls-tree at f{40} failed/)
    const appended = report(base, 'appended-marker')
    assert.equal(appended.exitCode, 0, appended.lines.join('\n'))
    assert.equal(appended.lines.at(-1), 'DOCS decisions log: 0 problem(s); rows are only appended, and an existing row only gains a supersession marker')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

/** A copy of the fixture repository (its docs/ only); the caller removes it. */
function fixtureCopy(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'decisions-ledger-repo-'))
  cpSync(path.join(fixture, 'docs'), path.join(root, 'docs'), { recursive: true })
  return root
}

/** The fixture log's decision-ledger step, run. */
async function ledgerCheck(root: string): Promise<string | undefined> {
  const step = guideSteps(root).find(candidate => candidate.title === STEP)
  assert.ok(step, STEP)
  return runGuideStep(root, step)
}

test('issue #286: the decision-ledger check refuses rows out of order, a wrong number of cells, a row that is not a decision, a non-marker after <br>, a row outside the table and a one-ended supersession', async () => {
  const root = fixtureCopy()
  try {
    assert.equal(await ledgerCheck(root), undefined)
    const file = path.join(root, LOG)
    const page = readFileSync(file, 'utf8')
    const edited = page
      .replace('| D4 | Pinned compiler | Pin it exactly | Claude as owner |', '| D4 | Pinned compiler | Pin it exactly |\n| X5 | Not a decision | x | y |')
      .replace('| D2 | Old rule<br>**Superseded by D3** |', '| D2 | Old rule<br>Superseded by D3 |')
      .replace(/(\| D2 .*\n)(\| D3 .*\n)/, '$2$1') + '\n| D6 | Outside | Below the table | Claude as owner |\n'
    writeFileSync(file, edited)
    const marker = 'Superseded by D3'
    assert.equal(await ledgerCheck(root), [
      'line 17: D3 follows D1; the rows are numbered in order from D1',
      'line 18: D2 follows D3; the rows are numbered in order from D1',
      `line 18: "${marker}" in D2's Decision cell is not a supersession marker (<br>**Supersedes D1, 0001**, <br>**Superseded by D2** or ` +
        '<br>**Superseded in part by D2 (scope)**)',
      'line 19: D4 follows D2; the rows are numbered in order from D1',
      'line 19: D4 has 3 cells, the header 4',
      'line 20: not a decision row: each row starts | D<number> |',
      'line 22: D6 is a decision row outside the checked table; every decision is a row of it',
      `DOCS-decisions ${LOG}:17: D3 declares supersedes D2 but D2 lacks superseded_by D3`,
    ].join('\n'))
    // A table that is not the log's: the header is checked first.
    writeFileSync(file, page.replace('| # | Decision | Decided | By |', '| # | Decision | Why |'))
    assert.equal(await ledgerCheck(root), 'line 13: the marker is not followed by the log\'s table: | # | Decision | Decided | By |, a delimiter row, then the rows')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('issue #286: the decision-ledger table is a record: its quoted paths, commands and rule ids are not read, and only the decisions log may hold one', async () => {
  const root = fixtureCopy()
  try {
    const findings = () => checkDocsStandard(root, { root: 'docs/architecture', names: [] }).violations
      .filter(({ rule }) => rule === 'DOCS-guide' || rule === 'DOCS-exists').map(({ rule, file, line, message }) => `${rule} ${file}:${line}: ${message}`)
    // D1 quotes a missing path, a command and an unknown rule id. On the log they are the owner's words; another page
    // may not hold the checker, so its copy of the row is read like any prose.
    assert.deepEqual(findings(), [
      'DOCS-guide docs/other.md:11: doc:check=decision-ledger holds a record and only on docs/decisions-log.md',
      'DOCS-guide docs/other.md:14: a command in inline code is a step CI never runs: put `npm ci` in a doc:ci block',
      'DOCS-exists docs/other.md:14: names a missing path: apps/java',
      'DOCS-exists docs/other.md:14: names a rule the register does not hold: G9-nothing',
    ])
    const other = guideSteps(root).find(step => step.doc === 'docs/other.md')
    assert.ok(other)
    assert.equal(ledgerTableProblems(root, other.doc, other.line, other.check?.lines ?? []),
      'line 11: the decision-ledger check holds only docs/decisions-log.md\'s table, not docs/other.md')
    // Without its marker the log's table is prose again: the same words are read.
    writeFileSync(path.join(root, LOG), readFileSync(path.join(root, LOG), 'utf8').replace('<!-- doc:check=decision-ledger -->\n', ''))
    assert.deepEqual(findings().filter(finding => finding.includes(` ${LOG}:`)), [
      `DOCS-guide ${LOG}:15: a command in inline code is a step CI never runs: put \`npm ci\` in a doc:ci block`,
      `DOCS-exists ${LOG}:15: names a missing path: apps/java`,
      `DOCS-exists ${LOG}:15: names a rule the register does not hold: G9-nothing`,
    ])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('issue #286: decisions-log.md is a current reference whose table is the decision-ledger check step, and it passes', async () => {
  const page = readFileSync(path.join(repo, LOG), 'utf8')
  assert.match(page, /^status: current$/m)
  assert.match(page, /^enforced_by: \[DOCS-verified, DOCS-guide, DOCS-append-only, DOCS-decisions\]$/m)
  assert.deepEqual(checkDocsStandard(repo, gatedContracts(repositoryPolicy().library)).violations.filter(({ file }) => file === LOG), [])
  const step = guideSteps(repo).find(candidate => candidate.title === STEP)
  assert.ok(step, STEP)
  assert.ok((step.check?.lines.length ?? 0) > 60)
  assert.equal(await runGuideStep(repo, step), undefined)
})
