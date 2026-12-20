// ADR 0009, "Test runs" (JAVA-test-run): judge one run of the JUnit console from its captured output and exit status.
// The run passes only when JUnit exited 0 and its last summary shows exactly the expected number of tests found,
// started and successful, with nothing failed, aborted or skipped, and no container failed, aborted or skipped (D27,
// D29; junit-sqlite-jdbc-review.md condition 7.1.5). The summary is the console's own text (MutableTestExecutionSummary
// in JUnit 6.1.3): no report file is written (condition 7.1.2). Reads text only; JUnit runs in CI and the worker VM.

const COUNTS = ['found', 'skipped', 'started', 'aborted', 'successful', 'failed'] as const
type Count = typeof COUNTS[number]
export type JunitSummary = Record<'containers' | 'tests', Record<Count, number>>

const FINISHED = /^Test run finished after \d+ ms$/
const SUMMARY_LINE = /^\[ *(\d+) (containers|tests) ([a-z]+) *\]$/

/** The last summary in the console output, or why there is none. Test code prints before the summary, never after
 * it, so a summary a test prints is an earlier one; after the last one only blank lines may follow. */
export function readSummary(output: string): JunitSummary | string {
  const lines = output.split('\n')
  const start = lines.findLastIndex(line => FINISHED.test(line))
  if (start < 0) return 'no JUnit summary ("Test run finished after ...") in the output'
  const summary: JunitSummary = { containers: { found: 0, skipped: 0, started: 0, aborted: 0, successful: 0, failed: 0 },
    tests: { found: 0, skipped: 0, started: 0, aborted: 0, successful: 0, failed: 0 } }
  let at = start + 1
  for (const kind of ['containers', 'tests'] as const) {
    for (const count of COUNTS) {
      const line = lines[at++] ?? ''
      const match = SUMMARY_LINE.exec(line)
      if (match?.[2] !== kind || match[3] !== count) return `the JUnit summary line "${line.slice(0, 80)}" is not "[ <n> ${kind} ${count} ]"`
      summary[kind][count] = Number(match[1])
    }
  }
  if (lines.slice(at).some(line => line.trim() !== '')) return 'output follows the last JUnit summary'
  return summary
}

/** Every reason the run is not accepted; none means it passed. */
export function judgeRun(output: string, status: number, expected: number): string[] {
  const summary = readSummary(output)
  if (typeof summary === 'string') return [summary]
  const { tests, containers } = summary
  const problems: string[] = []
  if (tests.found !== expected) problems.push(`expected ${expected} test(s) (tools/verify/expected-tests.json, D29), found ${tests.found}`)
  if (tests.failed > 0) problems.push(`${tests.failed} test(s) failed`)
  if (tests.aborted > 0) problems.push(`${tests.aborted} test(s) aborted: an assumption or an abort is refused (D27)`)
  if (tests.skipped > 0) problems.push(`${tests.skipped} test(s) skipped: @Disabled or a condition is refused (D27)`)
  if (tests.started !== tests.found || tests.successful !== tests.found) {
    problems.push(`${tests.found} test(s) found, ${tests.started} started, ${tests.successful} successful: every test must start and succeed`)
  }
  for (const count of ['failed', 'aborted', 'skipped'] as const) {
    if (containers[count] > 0) problems.push(`${containers[count]} container(s) ${count}`)
  }
  if (status !== 0) problems.push(`the JUnit console exited ${status}`)
  return problems
}

/** The expected Java test count from expected-tests.json's text: a positive integer, or the run cannot pass (D29). */
export function expectedJavaTests(text: string): number {
  const parsed: unknown = JSON.parse(text)
  const count = typeof parsed === 'object' && parsed !== null && 'java' in parsed ? parsed.java : undefined
  if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 1) throw new Error('no Java test count in tools/verify/expected-tests.json (D29)')
  return count
}
