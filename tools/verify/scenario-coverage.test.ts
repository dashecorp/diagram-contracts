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
import { citedScenarios, COVERAGE_BLOCK, SCENARIO_PAGE } from './scenario-coverage.ts'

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
    rmSync(path.join(root, 'docs/broken/stale.md'))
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

test('slice 4b: the scenario-table check refuses rows out of order, a row with the wrong number of cells and a test citing a scenario the table lacks', async () => {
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
    writeFileSync(file, page.replace('| S2 | Two | Held |\n| S3 | Three | Held |', '| S3 | Three | Held |\n| S2 | Two | Held |')
      .replace('| S4 | Four | Not tested yet |', '| S4 | Four |'))
    appendFileSync(path.join(root, NODE_TEST), "test('S9: a scenario the table lacks', () => {})\n")
    const header = lineOf(page, '| # | Scenario | Expected in the port |')
    assert.equal(await run(), [
      `line ${header + 5}: the row has 2 cells, its header 3`,
      `line ${header}: the rows are S1, S3, S2, S4; the scenarios are numbered in order, S1 to S4`,
      `${NODE_TEST}: the test "S9: a scenario the table lacks" cites S9, which the scenario table does not list`,
    ].join('\n'))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('slice 4b: a Node test the scenario-coverage block lists that failed, was skipped or did not run fails the evidence step', () => {
  const root = fixtureCopy()
  try {
    rmSync(path.join(root, 'docs/broken/stale.md'))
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
  assert.deepEqual(liveRunSteps(ci).filter(line => line.includes('docs-evidence.ts')),
    ['node --disallow-code-generation-from-strings tools/verify/docs-evidence.ts --junit "$RUNNER_TEMP/node-tests.junit.xml"'])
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
  // The findings are a dated record of their own, linked from the page.
  assert.match(readFileSync(path.join(repo, 'docs/java-reference/findings.md'), 'utf8'), /^kind: working-paper\nstatus: historical$/m)
  assert.match(page, /^\[Findings in the Java original, 2026-11-26\]\(findings\.md\)$/m)
})
