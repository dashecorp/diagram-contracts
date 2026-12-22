// ADR 0009, "Test runs": the JUnit run check on hand-written console output in JUnit 6.1.3's summary format
// (MutableTestExecutionSummary.printTo). No JDK runs here (D24); CI's jdk job runs the real console on the smoke test
// and on each negative-control fixture. Every refusal has a run that passes beside it.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { expectedJavaTests, judgeRun, readSummary } from './engine/java-tests.ts'

type Counts = [found: number, skipped: number, started: number, aborted: number, successful: number, failed: number]

/** Console output ending in a summary with these container and test counts. */
function run(tests: Counts, containers: Counts = [3, 0, 3, 0, 3, 0], before = '╷\n└─ JUnit Jupiter ✔\n'): string {
  const names = ['found', 'skipped', 'started', 'aborted', 'successful', 'failed']
  const block = (kind: string, counts: Counts) => counts.map((n, i) => `[${String(n).padStart(10)} ${kind} ${(names[i] ?? '').padEnd(kind === 'tests' ? 16 : 11)}]`)
  return [before, 'Test run finished after 64 ms', ...block('containers', containers), ...block('tests', tests), '', ''].join('\n')
}

test('ADR 0009: a run passes only with exit 0 and exactly the expected tests found, started and successful', () => {
  const passing = run([2, 0, 2, 0, 2, 0])
  assert.deepEqual(readSummary(passing), { containers: { found: 3, skipped: 0, started: 3, aborted: 0, successful: 3, failed: 0 },
    tests: { found: 2, skipped: 0, started: 2, aborted: 0, successful: 2, failed: 0 } })
  assert.deepEqual(judgeRun(passing, 0, 2), [])
  // Each refusal, with its own message.
  assert.deepEqual(judgeRun(passing, 0, 3), ['expected 3 test(s) (tools/verify/expected-tests.json, D29), found 2'])
  assert.deepEqual(judgeRun(passing, 1, 2), ['the JUnit console exited 1'])
  assert.deepEqual(judgeRun(run([1, 0, 1, 0, 0, 1]), 1, 1), ['1 test(s) failed', '1 test(s) found, 1 started, 0 successful: every test must start and succeed',
    'the JUnit console exited 1'])
  assert.deepEqual(judgeRun(run([1, 1, 0, 0, 0, 0]), 0, 1), ['1 test(s) skipped: @Disabled or a condition is refused (D27)',
    '1 test(s) found, 0 started, 0 successful: every test must start and succeed'])
  assert.deepEqual(judgeRun(run([1, 0, 1, 1, 0, 0]), 0, 1), ['1 test(s) aborted: an assumption or an abort is refused (D27)',
    '1 test(s) found, 1 started, 0 successful: every test must start and succeed'])
  assert.deepEqual(judgeRun(run([1, 0, 1, 0, 1, 0], [3, 0, 3, 0, 2, 1]), 0, 1), ['1 container(s) failed'])
})

test('ADR 0009: only the last summary counts, it must be whole, and nothing may follow it', () => {
  // A test that prints a passing summary before failing: the console's own summary comes last.
  const faked = run([1, 0, 1, 0, 0, 1], undefined, run([1, 0, 1, 0, 1, 0]))
  assert.deepEqual(judgeRun(faked, 1, 1).slice(0, 1), ['1 test(s) failed'])
  assert.equal(readSummary('no summary here\n'), 'no JUnit summary ("Test run finished after ...") in the output')
  const passing = run([1, 0, 1, 0, 1, 0])
  assert.match(String(readSummary(passing.replace(/\[ +1 tests started +\]\n/, ''))), /is not "\[ <n> tests started \]"/)
  assert.match(String(readSummary(passing.replace(' tests aborted ', ' tests skipped '))), /is not "\[ <n> tests aborted \]"/)
  assert.equal(readSummary(passing + 'late line\n'), 'output follows the last JUnit summary')
  assert.equal(typeof readSummary(passing + '\n\n'), 'object')
})

test('ADR 0009: the Java count comes from expected-tests.json and must be a positive integer (D29)', () => {
  const pinned = readFileSync(path.join(import.meta.dirname, 'expected-tests.json'), 'utf8')
  assert.equal(expectedJavaTests(pinned), 104)
  for (const java of ['null', '0', '1.5', '"2"', '-1']) {
    assert.throws(() => expectedJavaTests(`{"dotnet": 239, "java": ${java}}`), /no Java test count/)
  }
  assert.throws(() => expectedJavaTests('{"dotnet": 239}'), /no Java test count/)
})
