// Docs Standard slice 2b (issue #250, owner decision M168): a test that a current decision names in `enforced_by`
// counts only if the CI run's own test report shows it passed. Reading the test file (docs-standard.ts) stays as a
// fast pre-check; this reads the JUnit report node:test's built-in reporter writes in ci.yml's Tests step, so a test
// that skipped itself, was marked todo, failed or did not run at all is caught whatever its source looks like.
// Slice 3b (issue #252): every step of a draft or current guide is a test in docs-guides.test.ts, and must be passed in
// the same report, so a runner that skips a step, or a step that failed, fails here too.
// Slice 4a (issue #271): each verified-by marker of a draft or current hand-written reference names a test that must
// be passed in the same report, so a reference's statement is held by a test that ran.
// Plain Node, no package (ADR 0002).
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { decisionTests, GUIDE_RUNNER, guideSteps, referenceTests, singleOption, type DecisionTest, type DocsViolation } from './docs-standard.ts'

export type Outcome = 'passed' | 'skipped' | 'todo' | 'failed'

const ENTITIES: Record<string, string> = { quot: '"', amp: '&', lt: '<', gt: '>', apos: "'" }

/** The text of an XML attribute value: the five named entities and numeric character references decoded. */
function decode(value: string): string {
  return value.replace(/&(?:#(\d+)|#x([0-9A-Fa-f]+)|([a-z]+));/g, (match, decimal?: string, hex?: string, name?: string) =>
    decimal ? String.fromCodePoint(Number(decimal)) : hex ? String.fromCodePoint(parseInt(hex, 16))
      : name && name in ENTITIES ? ENTITIES[name] ?? match : match)
}

/** The outcomes of each test case in a node:test JUnit report, keyed `<file relative to repo> > <title>`. A test case
 * passed only when its element is empty (`<testcase .../>`): node:test writes `<skipped type="todo">` for a todo test,
 * `<skipped>` for a skipped one and `<failure>` for a failure, and any other content is not counted as a pass. A test
 * with subtests is written as a `<testsuite>`, not a test case, so it is never found here. Attribute values are in
 * double quotes with `"` escaped, so a title holding `>` does not end the tag early. */
export function junitOutcomes(xml: string, repo: string): Map<string, Outcome[]> {
  const outcomes = new Map<string, Outcome[]>()
  const tag = /<testcase((?:\s+[A-Za-z_:][-\w:.]*="[^"]*")*)\s*(\/?)>/g
  for (const match of xml.matchAll(tag)) {
    const attributes = new Map<string, string>()
    for (const [, key = '', value = ''] of (match[1] ?? '').matchAll(/\s+([A-Za-z_:][-\w:.]*)="([^"]*)"/g)) {
      attributes.set(key, decode(value))
    }
    let outcome: Outcome = 'passed'
    if (match[2] !== '/') {
      const start = match.index + match[0].length
      const close = xml.indexOf('</testcase>', start)
      const body = xml.slice(start, close < 0 ? xml.length : close)
      outcome = /<skipped\b[^>]*\btype="todo"/.test(body) ? 'todo' : /<skipped\b/.test(body) ? 'skipped' : 'failed'
    }
    if (attributes.has('failure')) outcome = 'failed'
    const file = attributes.get('file') ?? ''
    const relative = path.isAbsolute(file) ? path.relative(repo, file).split(path.sep).join('/') : file
    const key = `${relative} > ${attributes.get('name') ?? ''}`
    outcomes.set(key, [...outcomes.get(key) ?? [], outcome])
  }
  return outcomes
}

/** A test that must have passed: one a current decision names, a guide step (`step`) the runner defines, or one a
 * reference's verified-by marker names (`marker`). */
export type ProvenTest = DecisionTest & { step?: true; marker?: true }

/** Each named test that the report does not show as passed: absent, or any run of it skipped, todo or failed. */
export function evidenceProblems(named: ProvenTest[], outcomes: Map<string, Outcome[]>): DocsViolation[] {
  const problems: DocsViolation[] = []
  for (const { doc, line, file, title, step, marker } of named) {
    const runs = outcomes.get(`${file} > ${title}`) ?? []
    const bad = runs.find(outcome => outcome !== 'passed')
    const message = marker
      ? !runs.length ? `a verified-by marker names a test this run's report does not hold (not run, renamed, or a test with subtests): ${file} > ${title}`
        : bad ? `a verified-by marker names a test this run reports as ${bad}, not passed: ${file} > ${title}` : undefined
      : step
      ? !runs.length ? `this run's report does not hold the guide step (not run by ${file}): ${title}`
        : bad ? `this run reports the guide step as ${bad}, not passed: ${title}` : undefined
      : !runs.length ? `names a test this run's report does not hold (not run, renamed, or a test with subtests): ${file} > ${title}`
        : bad ? `names a test this run reports as ${bad}, not passed: ${file} > ${title}` : undefined
    if (message) problems.push({ rule: marker ? 'DOCS-verified' : step ? 'DOCS-guide' : 'DOCS-current', file: doc, line, message })
  }
  return problems
}

/** Every step of the draft and current guides, as the test the runner defines for it. */
export function guideTests(repo: string): ProvenTest[] {
  return guideSteps(repo).map(({ doc, line, title }) => ({ doc, line, file: GUIDE_RUNNER, title, step: true }))
}

/** Every verified-by marker of the draft and current hand-written references, as the test it names. */
export function markerTests(repo: string): ProvenTest[] {
  return referenceTests(repo).map(test => ({ ...test, marker: true }))
}

/** The lines the CI step prints: one per problem and a count. An empty report is a problem in itself. */
export function evidenceReport(repo: string, xml: string): { lines: string[]; exitCode: number } {
  const outcomes = junitOutcomes(xml, repo)
  const named = decisionTests(repo)
  const steps = guideTests(repo)
  const markers = markerTests(repo)
  const problems = evidenceProblems([...named, ...steps, ...markers], outcomes)
  const lines = problems.map(({ file, line, message }) => `DOCS ${file}:${line}: ${message}`)
  const cases = [...outcomes.values()].reduce((sum, runs) => sum + runs.length, 0)
  if (cases === 0) lines.push('DOCS evidence: the report holds no test case; was it written by the Tests step?')
  lines.push(`DOCS evidence: ${problems.length} problem(s) for ${named.length} named test(s), ${steps.length} guide step(s) and ` +
    `${markers.length} verified-by marker(s) in ${cases} reported test case(s)`)
  return { lines, exitCode: problems.length || cases === 0 ? 1 : 0 }
}

/** `--junit <report>`: the named tests, guide steps and verified-by markers against a node:test JUnit report. Exit 1 on any problem, 2 on misuse. */
if (import.meta.main) {
  const junit = singleOption('--junit', 'Usage: node tools/verify/docs-evidence.ts --junit <node:test JUnit report>')
  if (junit !== undefined) {
    const report = evidenceReport(path.resolve(import.meta.dirname, '../..'), readFileSync(junit, 'utf8'))
    console.log(report.lines.join('\n'))
    process.exitCode = report.exitCode
  }
}
