// Issue #273 (Docs Standard slice 4b; claude-3 docs/plans/2026-12-11-docs-standard-slice3.md, section 5): the Java
// reference's scenarios and the tests that cite them. The fixture's test files are stored as *.txt so CI never runs or
// builds them in place; each test renames them in a copy.
import assert from 'node:assert/strict'
import { appendFileSync, cpSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { coverageTests, evidenceProblems, evidenceReport, junitOutcomes } from './docs-evidence.ts'
import { generators } from './docs-generators.ts'
import { runGuideStep } from './docs-guides.ts'
import { checkDocsStandard, gatedContracts, guideSteps, liveRunSteps, liveSteps } from './docs-standard.ts'
import { repositoryPolicy } from './repository-config.ts'
import { citedScenarios, citingTests, COVERAGE_BLOCK, coverageTable, emptyCell, scenarioCoverage, SCENARIO_PAGE, SCENARIO_PIN,
  scenarioRowsHash } from './scenario-coverage.ts'

const repo = path.resolve(import.meta.dirname, '../..')
const fixture = path.join(import.meta.dirname, 'fixtures/scenario-coverage')
const NODE_TEST = 'apps/node/test/scenarios.test.ts'
const CSHARP_TEST = 'apps/dotnet/tests/Library.Tests/ScenarioTests.cs'
const CHECK_STEP = `${SCENARIO_PAGE} step 1 (check)`

/** A copy of the fixture with its test files under their real names; the caller removes it. */
function fixtureCopy(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'scenario-coverage-'))
  cpSync(fixture, root, { recursive: true })
  for (const file of ['tools/verify/x.test.ts', NODE_TEST, CSHARP_TEST]) renameSync(path.join(root, `${file}.txt`), path.join(root, file))
  return root
}

/** The Docs Standard's findings on `root` (no gated contracts: the fixture has none). */
function findings(root: string): string[] {
  return checkDocsStandard(root, { root: 'docs/architecture', names: [] }).violations
    .map(({ rule, file, line, message }) => `${rule} ${file}:${line}: ${message}`)
}

/** The sha256 the copy's pin holds. */
function pin(root: string): string {
  return (JSON.parse(readFileSync(path.join(root, SCENARIO_PIN), 'utf8')) as { sha256: string }).sha256
}

/** The scenario rows of a page's text. */
function scenarioRows(text: string): string[] {
  return text.split('\n').filter(line => /^\| S\d+ \|/.test(line))
}

/** The 1-based line of `text` that is exactly `line`. */
function lineOf(text: string, line: string): number {
  return text.split('\n').indexOf(line) + 1
}

test('slice 4b: a title cites the scenario ids before its colon, a range covers each id in it, and a scenario no title cites shows none', () => {
  assert.deepEqual(citedScenarios('S1: one'), ['S1'])
  assert.deepEqual(citedScenarios('S18/S19/F2: a duplicate'), ['S18', 'S19'])
  assert.deepEqual(citedScenarios('W9/S19: a cause'), ['S19'])
  assert.deepEqual(citedScenarios('S4-S7: policies'), ['S4', 'S5', 'S6', 'S7'])
  // Review ids, other prefixes, an id after the colon and a title without one cite nothing.
  for (const title of ['S-10: a review id', 'J07-3: a job', 'Event delivery: S1 is named after the colon', 'S1 has no colon', 'S1:no space']) {
    assert.deepEqual(citedScenarios(title), [], title)
  }
  assert.throws(() => citedScenarios('S7-S4: backwards'), /cites S7-S4, which is not a range from a lower id to a higher one/)
  const root = fixtureCopy()
  try {
    const page = readFileSync(path.join(root, SCENARIO_PAGE), 'utf8')
    const block = page.slice(page.indexOf(`<!-- generated:${COVERAGE_BLOCK} -->\n`) + `<!-- generated:${COVERAGE_BLOCK} -->\n`.length,
      page.indexOf(`\n<!-- /generated:${COVERAGE_BLOCK} -->`))
    assert.equal(generators.get(COVERAGE_BLOCK)?.(root), [
      '| Scenario | Test title | Node test | C# test |',
      '|---|---|---|---|',
      `| **S1** | S1: one scenario | \`${NODE_TEST}\` | \`${CSHARP_TEST}\` |`,
      `| **S1** | S1/S2: two scenarios | \`${NODE_TEST}\` | none |`,
      `| **S2** | S1/S2: two scenarios | \`${NODE_TEST}\` | none |`,
      `| **S2** | F1/S2-S3: a range of scenarios after a finding | \`${NODE_TEST}\` | none |`,
      `| **S2** | S2: another test of one scenario | \`${NODE_TEST}\` | none |`,
      `| **S3** | F1/S2-S3: a range of scenarios after a finding | \`${NODE_TEST}\` | none |`,
      `| **S3** | S3/R1: a C# test only | none | \`${CSHARP_TEST}\` |`,
      '| **S4** | none | none | none |',
    ].join('\n'))
    // The fixture's page holds exactly that table: it is the passing fixture.
    assert.equal(block, generators.get(COVERAGE_BLOCK)?.(root))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('slice 4b: a stale scenario-coverage block fails all.ts, and a test citing an unlisted scenario fails its generator', () => {
  const root = fixtureCopy()
  try {
    const stale = readFileSync(path.join(root, 'docs/broken/stale.md'), 'utf8')
    // The current page passes as is; the page written before the C#-only test and the range is stale.
    assert.deepEqual(findings(root), [
      `DOCS-blocks docs/broken/stale.md:${lineOf(stale, `<!-- generated:${COVERAGE_BLOCK} -->`)}: stale generated block "${COVERAGE_BLOCK}"; ` +
        'run node tools/verify/generated-blocks.ts --write',
    ])
    // A test that cites a scenario the table does not list fails the block instead of being dropped from it.
    rmSync(path.join(root, 'docs/broken'), { recursive: true })
    appendFileSync(path.join(root, NODE_TEST), "test('S9: a scenario the table lacks', () => {})\n")
    const page = readFileSync(path.join(root, SCENARIO_PAGE), 'utf8')
    assert.deepEqual(findings(root), [
      `DOCS-blocks ${SCENARIO_PAGE}:${lineOf(page, `<!-- generated:${COVERAGE_BLOCK} -->`)}: generator "${COVERAGE_BLOCK}" failed: ` +
        `${NODE_TEST}: the test "S9: a scenario the table lacks" cites S9, which the scenario table does not list`,
    ])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('slice 4b: the scenario-table check refuses rows out of order, a wrong number of cells, an empty or placeholder cell and a test citing a scenario the table lacks', async () => {
  const root = fixtureCopy()
  try {
    const run = async () => {
      const step = guideSteps(root).find(candidate => candidate.title === CHECK_STEP)
      assert.ok(step, CHECK_STEP)
      return runGuideStep(root, step)
    }
    // The table is a check step, and the passing fixture's table holds (an escaped pipe stays in its cell).
    assert.equal(await run(), undefined)
    const file = path.join(root, SCENARIO_PAGE)
    const page = readFileSync(file, 'utf8')
    const edited = page.replace('| S2 | Two | Held |\n| S3 | Three | Held |', '| S3 | Three | Held |\n| S2 | n/a | Held |')
      .replace('| S4 | Four | Not tested yet |', '| S4 | Four |')
    writeFileSync(file, edited)
    appendFileSync(path.join(root, NODE_TEST), "test('S9: a scenario the table lacks', () => {})\n")
    const header = lineOf(page, '| # | Scenario | Expected in the port |')
    assert.equal(await run(), [
      `line ${header + 4}: cell 2 is empty or a placeholder; each cell of a scenario states it`,
      `line ${header + 5}: the row has 2 cells, its header 3`,
      `line ${header}: the rows are S1, S3, S2, S4; the scenarios are numbered in order, S1 to S4`,
      `line ${header}: the rows' SHA-256 is ${scenarioRowsHash(scenarioRows(edited))}, not the approved ${pin(root)} pinned in ` +
        `${SCENARIO_PIN}; a change to the owner-approved scenarios updates the pin in the same pull request`,
      `${NODE_TEST}: the test "S9: a scenario the table lacks" cites S9, which the scenario table does not list`,
    ].join('\n'))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('slice 4b: a Node test the scenario-coverage block lists that failed, was skipped or did not run fails the evidence step', () => {
  const root = fixtureCopy()
  try {
    rmSync(path.join(root, 'docs/broken'), { recursive: true })
    const line = lineOf(readFileSync(path.join(root, SCENARIO_PAGE), 'utf8'), `<!-- generated:${COVERAGE_BLOCK} -->`)
    // Each listed Node test once, though S1/S2 and the range cite two scenarios; the C#-only test is not listed.
    assert.deepEqual(coverageTests(root).map(({ doc, line, file, title }) => `${doc}:${line} ${file} > ${title}`), [
      'S1: one scenario', 'S1/S2: two scenarios', 'F1/S2-S3: a range of scenarios after a finding', 'S2: another test of one scenario',
    ].map(title => `${SCENARIO_PAGE}:${line} ${NODE_TEST} > ${title}`))
    const node = path.join(root, NODE_TEST)
    const xml = ['<testsuites>',
      `<testcase name="S1: one scenario" file="${node}"/>`,
      `<testcase name="S1/S2: two scenarios" file="${node}"><failure message="no"/></testcase>`,
      `<testcase name="F1/S2-S3: a range of scenarios after a finding" file="${node}"><skipped/></testcase>`,
      `<testcase name="${CHECK_STEP}" file="${path.join(root, 'tools/verify/docs-guides.test.ts')}"/>`,
      `<testcase name="passes" file="${path.join(root, 'tools/verify/x.test.ts')}"/>`,
      '</testsuites>', ''].join('\n')
    const listed = `${SCENARIO_PAGE}:${line}: the ${COVERAGE_BLOCK} block lists a Node test`
    assert.deepEqual(evidenceReport(root, xml), {
      lines: [
        `DOCS ${listed} this run reports as failed, not passed: ${NODE_TEST} > S1/S2: two scenarios`,
        `DOCS ${listed} this run reports as skipped, not passed: ${NODE_TEST} > F1/S2-S3: a range of scenarios after a finding`,
        `DOCS ${listed} this run's report does not hold (not run, renamed, or a test with subtests): ${NODE_TEST} > S2: another test of one scenario`,
        'DOCS evidence: 3 problem(s) for 0 named test(s), 1 guide step(s), 1 verified-by marker(s) and 4 scenario test(s) in 5 reported test case(s)',
      ],
      exitCode: 1,
    })
    assert.deepEqual(evidenceProblems(coverageTests(root), junitOutcomes(xml, root)).map(problem => problem.rule),
      ['DOCS-blocks', 'DOCS-blocks', 'DOCS-blocks'])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('slice 4b: a deleted last row, a deleted and renumbered row and emptied or TBD cells each fail the scenario-table check against the pin', async () => {
  const root = fixtureCopy()
  try {
    const run = async (doc: string) => {
      const step = guideSteps(root).find(candidate => candidate.title === `${doc} step 1 (check)`)
      assert.ok(step, doc)
      return runGuideStep(root, step)
    }
    const pinned = `the approved table pinned in ${SCENARIO_PIN} has 4, the last S4`
    // Each edit keeps the ids in order and every cited scenario listed: only the pin and the cells catch it.
    assert.equal(await run('docs/broken/deleted-last.md'), `line 13: the table has 3 rows, the last S3; ${pinned}`)
    assert.equal(await run('docs/broken/renumbered.md'), `line 13: the table has 3 rows, the last S3; ${pinned}`)
    const emptied = scenarioRows(readFileSync(path.join(root, 'docs/broken/placeholder.md'), 'utf8'))
    assert.equal(await run('docs/broken/placeholder.md'), [
      'line 16: cell 2 is empty or a placeholder; each cell of a scenario states it',
      'line 17: cell 3 is empty or a placeholder; each cell of a scenario states it',
      `line 13: the rows' SHA-256 is ${scenarioRowsHash(emptied)}, not the approved ${pin(root)} pinned in ${SCENARIO_PIN}; ` +
        'a change to the owner-approved scenarios updates the pin in the same pull request',
    ].join('\n'))
    // Every placeholder in any case is refused; spacing and outer pipes do not change the hash, a cell's text does.
    for (const cell of ['TBD', 'TODO', 'todo', '-', '?', 'N/A', '']) assert.ok(emptyCell(cell), cell)
    assert.ok(!emptyCell('Held'))
    assert.equal(scenarioRowsHash(['| S1 | One |']), scenarioRowsHash(['|S1|   One']))
    assert.notEqual(scenarioRowsHash(['| S1 | One |']), scenarioRowsHash(['| S1 | One. |']))
    // A missing pin is refused, not passed.
    rmSync(path.join(root, SCENARIO_PIN))
    const header = lineOf(readFileSync(path.join(root, SCENARIO_PAGE), 'utf8'), '| # | Scenario | Expected in the port |')
    assert.equal(await run(SCENARIO_PAGE), `line ${header}: ${SCENARIO_PIN} does not exist: it pins the owner-approved scenario rows`)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('slice 4b: a backslash or pipe in a test title is escaped in the coverage table, and a title in two files lists both', () => {
  assert.equal(coverageTable([{ id: 'S1', tests: [{ title: 'S1: a \\ and a | in a title', ids: ['S1'], node: ['a.test.ts'], csharp: [] }] }]),
    ['| Scenario | Test title | Node test | C# test |', '|---|---|---|---|', '| **S1** | S1: a \\\\ and a \\| in a title | `a.test.ts` | none |'].join('\n'))
  const root = fixtureCopy()
  try {
    writeFileSync(path.join(root, 'apps/node/test/again.test.ts'), "import test from 'node:test'\n\ntest('S1: one scenario', () => {})\n")
    const shared = citingTests(root).find(candidate => candidate.title === 'S1: one scenario')
    assert.deepEqual(shared?.node, ['apps/node/test/again.test.ts', NODE_TEST])
    assert.deepEqual(shared?.csharp, [CSHARP_TEST])
    // The evidence step holds each file's test to the report.
    assert.deepEqual(coverageTests(root).filter(proven => proven.title === 'S1: one scenario' && proven.doc === SCENARIO_PAGE)
      .map(proven => proven.file), ['apps/node/test/again.test.ts', NODE_TEST])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('slice 4b: the dotnet job passes only when every C# test passed and none was skipped; the evidence step reads only the Node report', () => {
  const ci = readFileSync(path.join(repo, '.github/workflows/ci.yml'), 'utf8')
  const steps = liveSteps(ci)
  const dotnetTests = steps.filter(step => step.job === 'dotnet' && step.script.includes('--minimum-expected-tests'))
  assert.equal(dotnetTests.length, 1)
  const script = dotnetTests[0]?.script ?? ''
  // The exact count from expected-tests.json, and the last summary must say Passed! with nothing failed or skipped.
  for (const check of ['set -euo pipefail', 'tools/verify/expected-tests.json', "grep -q '^Test run summary: Passed!'",
    '[ "$(n total)" = "$want" ]', '[ "$(n succeeded)" = "$want" ]', '[ "$(n failed)" = 0 ]', '[ "$(n skipped)" = 0 ]']) {
    assert.ok(script.includes(check), check)
  }
  // No step of the dotnet job writes a JUnit report, and the evidence step reads only the Tests step's Node report.
  assert.ok(steps.filter(step => step.job === 'dotnet').every(step => !/junit/i.test(step.script)))
  assert.deepEqual(liveRunSteps(ci).filter(line => line.includes(' evidence --junit')),
    ['node --disallow-code-generation-from-strings tools/docs-kit/docs-kit.ts evidence --junit "$RUNNER_TEMP/node-tests.junit.xml"'])
  assert.ok(steps.some(step => step.job === 'check' && step.script.includes('--test-reporter-destination="$RUNNER_TEMP/node-tests.junit.xml"')))
})

test('slice 4b: java-reference is a current reference: its scenario table is a check step and its coverage table lists the citing tests', () => {
  const page = readFileSync(path.join(repo, SCENARIO_PAGE), 'utf8')
  assert.match(page, /^status: current$/m)
  const library = repositoryPolicy().library
  assert.deepEqual(checkDocsStandard(repo, gatedContracts(library)).violations.filter(({ file }) => file.startsWith('docs/java-reference/')), [])
  assert.ok(guideSteps(repo).some(step => step.title === CHECK_STEP))
  // Every Node test the block lists is a Node test file's own title; the evidence step holds each to the JUnit report.
  const listed = coverageTests(repo)
  assert.ok(listed.length >= 30, String(listed.length))
  for (const { file } of listed) assert.match(file, /^apps\/node\/test\/.+\.test\.ts$/)
  // Review L3: the repository map lists, per scenario, the same test files as the coverage table (one matcher).
  const map = readFileSync(path.join(repo, 'docs/repo-map.md'), 'utf8')
  for (const { id, tests } of scenarioCoverage(repo)) {
    const row = map.split('\n').find(candidate => candidate.startsWith(`- **${id}** / `)) ?? ''
    const files = new Set(tests.flatMap(covering => [...covering.node, ...covering.csharp]).map(file => path.basename(file)))
    assert.deepEqual(new Set([...row.matchAll(/\[([^\]]+)\]\(/g)].map(match => match[1])), files, id)
  }
  // The findings are a dated record of their own, linked from the page.
  assert.match(readFileSync(path.join(repo, 'docs/java-reference/findings.md'), 'utf8'), /^kind: working-paper\nstatus: historical$/m)
  assert.match(page, /^\[Findings in the Java original, 2026-11-26\]\(findings\.md\)$/m)
})
