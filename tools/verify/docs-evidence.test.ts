// Issue #250 (Docs Standard slice 2b, M168): a test a current decision names counts only when the CI run's own
// node:test JUnit report shows it passed.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { evidenceProblems, evidenceReport, junitOutcomes } from './docs-evidence.ts'
import { decisionTests } from './docs-standard.ts'

const repo = path.resolve(import.meta.dirname, '../..')
/** A real report: node 24.22.3's junit reporter on two test files under /work/repo (hostname and timestamps fixed). */
const sample = readFileSync(path.join(import.meta.dirname, 'fixtures/docs-evidence/report.xml'), 'utf8')

test('slice 2b: the JUnit reader tells passed, skipped, todo and failed apart, per file', () => {
  const outcomes = junitOutcomes(sample, '/work/repo')
  assert.deepEqual(Object.fromEntries(outcomes), {
    'apps/node/test/y.test.ts > passes here, fails in y': ['failed'],
    'apps/node/test/y.test.ts > passes': ['passed'],
    'tools/verify/x.test.ts > passes': ['passed'],
    'tools/verify/x.test.ts > skips itself': ['skipped'],
    'tools/verify/x.test.ts > skipped by option': ['skipped'],
    'tools/verify/x.test.ts > to do': ['todo'],
    'tools/verify/x.test.ts > fails': ['failed'],
    'tools/verify/x.test.ts > a > b & "c" <d>': ['passed'],
    'tools/verify/x.test.ts > passes here, fails in y': ['passed'],
    'tools/verify/x.test.ts > inside a describe': ['passed'],
    'tools/verify/x.test.ts > child': ['passed'],
  })
})

test('slice 2b: a named test must have passed; skipped, todo, failed, absent and a test with subtests do not count', () => {
  const outcomes = junitOutcomes(sample, '/work/repo')
  const named = (file: string, title: string) => ({ doc: 'docs/adr.md', line: 6, file, title })
  const problems = evidenceProblems([
    named('tools/verify/x.test.ts', 'passes'),
    named('tools/verify/x.test.ts', 'a > b & "c" <d>'),
    named('tools/verify/x.test.ts', 'inside a describe'),
    named('tools/verify/x.test.ts', 'skips itself'),
    named('tools/verify/x.test.ts', 'skipped by option'),
    named('tools/verify/x.test.ts', 'to do'),
    named('tools/verify/x.test.ts', 'fails'),
    named('tools/verify/x.test.ts', 'never written'),
    named('tools/verify/x.test.ts', 'has subtests'),
    // The same title in another file is another test: y's copy failed, x's passed.
    named('tools/verify/x.test.ts', 'passes here, fails in y'),
    named('apps/node/test/y.test.ts', 'passes here, fails in y'),
  ], outcomes)
  assert.deepEqual(problems.map(problem => `${problem.rule} ${problem.file}:${problem.line}: ${problem.message}`), [
    'DOCS-current docs/adr.md:6: names a test this run reports as skipped, not passed: tools/verify/x.test.ts > skips itself',
    'DOCS-current docs/adr.md:6: names a test this run reports as skipped, not passed: tools/verify/x.test.ts > skipped by option',
    'DOCS-current docs/adr.md:6: names a test this run reports as todo, not passed: tools/verify/x.test.ts > to do',
    'DOCS-current docs/adr.md:6: names a test this run reports as failed, not passed: tools/verify/x.test.ts > fails',
    "DOCS-current docs/adr.md:6: names a test this run's report does not hold (not run, renamed, or a test with subtests): tools/verify/x.test.ts > never written",
    "DOCS-current docs/adr.md:6: names a test this run's report does not hold (not run, renamed, or a test with subtests): tools/verify/x.test.ts > has subtests",
    'DOCS-current docs/adr.md:6: names a test this run reports as failed, not passed: apps/node/test/y.test.ts > passes here, fails in y',
  ])
  // A title run twice in one file counts only if every run passed.
  assert.equal(evidenceProblems([named('a.test.ts', 't')], new Map([['a.test.ts > t', ['passed', 'skipped']]]))[0]?.message,
    'names a test this run reports as skipped, not passed: a.test.ts > t')
})

/** This process's environment without node:test's own variables, so a nested `node --test` uses its reporters. */
function childEnv(): Record<string, string> {
  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(process.env)) if (value !== undefined && !key.startsWith('NODE_TEST')) env[key] = value
  return env
}

test('slice 2b: the reader matches what this Node writes (a fresh run of the built-in junit reporter)', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'docs-junit-'))
  try {
    mkdirSync(path.join(root, 'tools/verify'), { recursive: true })
    writeFileSync(path.join(root, 'tools/verify/z.test.ts'), [
      "import test from 'node:test'",
      "test('runs', () => {})",
      "test('skips', t => { t.skip() })",
      "test('to do', { todo: true }, () => {})",
      '',
    ].join('\n'))
    const report = path.join(root, 'report.xml')
    const run = spawnSync(process.execPath, ['--test', '--test-reporter=junit', `--test-reporter-destination=${report}`,
      'tools/verify/z.test.ts'], { cwd: root, encoding: 'utf8', env: childEnv() })
    assert.equal(run.status, 0, run.stderr)
    assert.deepEqual(Object.fromEntries(junitOutcomes(readFileSync(report, 'utf8'), root)), {
      'tools/verify/z.test.ts > runs': ['passed'],
      'tools/verify/z.test.ts > skips': ['skipped'],
      'tools/verify/z.test.ts > to do': ['todo'],
    })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('slice 2b: only current decisions name tests to prove; drafts and other kinds are not asked', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'docs-named-'))
  const page = (file: string, kind: string, status: string) => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    writeFileSync(path.join(root, file), `---\ntitle: T\nkind: ${kind}\nstatus: ${status}\nowner: lead\n` +
      `enforced_by: [G1-scan, "tools/verify/x.test.ts > a, with a comma", 'apps/node/test/y.test.ts > b']\n---\n\n# T\n`)
  }
  try {
    page('docs/adr/current.md', 'decision', 'current')
    page('docs/adr/draft.md', 'decision', 'draft')
    page('docs/guide.md', 'guide', 'current')
    assert.deepEqual(decisionTests(root), [
      { doc: 'docs/adr/current.md', line: 6, file: 'tools/verify/x.test.ts', title: 'a, with a comma' },
      { doc: 'docs/adr/current.md', line: 6, file: 'apps/node/test/y.test.ts', title: 'b' },
    ])
    const xml = '<testsuites>\n<testcase name="a, with a comma" file="' + path.join(root, 'tools/verify/x.test.ts') + '"/>\n</testsuites>\n'
    assert.deepEqual(evidenceReport(root, xml), {
      lines: [
        "DOCS docs/adr/current.md:6: names a test this run's report does not hold (not run, renamed, or a test with subtests): apps/node/test/y.test.ts > b",
        'DOCS evidence: 1 problem(s) for 2 named test(s) and 0 guide step(s) in 1 reported test case(s)',
      ],
      exitCode: 1,
    })
    // An empty or foreign report proves nothing, even with nothing named.
    rmSync(path.join(root, 'docs'), { recursive: true })
    assert.equal(evidenceReport(root, '<testsuites></testsuites>').exitCode, 1)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('slice 2b: every test this repository\'s current decisions name is a node:test file and title, never C#', () => {
  // The C# tests are proven by the dotnet job's MTP summary and PARITY rules, not named one by one: a C# test entry
  // is refused by DOCS-scope (the named-test pattern takes .test.ts and .test.mjs files only).
  const named = decisionTests(repo)
  assert.ok(named.length >= 10, String(named.length))
  for (const { file } of named) assert.match(file, /\.test\.(?:ts|mjs)$/)
})

test('docs-evidence.ts exits 2 on misuse', () => {
  const run = spawnSync(process.execPath, ['--disallow-code-generation-from-strings', path.join(import.meta.dirname, 'docs-evidence.ts')],
    { cwd: tmpdir(), encoding: 'utf8', env: { PATH: process.env.PATH ?? '' } })
  assert.equal(run.status, 2)
  assert.match(run.stdout, /^Usage: node tools\/verify\/docs-evidence\.ts --junit /)
})
