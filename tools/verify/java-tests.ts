// ADR 0009, "Test runs": judge a JUnit console run that CI's jdk job captured outside the checkout. Never runs Java
// itself, and is not part of all.ts (D24).
//   node tools/verify/java-tests.ts --output <captured stdout> --status <JUnit's exit status> [--expect <count>]
// Without --expect, the count is the Java count in tools/verify/expected-tests.json (D29); --expect is for the
// negative controls' fixtures.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { expectedJavaTests, judgeRun } from './engine/java-tests.ts'

const repo = path.resolve(import.meta.dirname, '../..')
const RULE = 'JAVA-test-run'

function runJavaTests(args: string[]): number {
  const option = (name: string) => { const at = args.indexOf(name); return at >= 0 && at % 2 === 0 ? args[at + 1] : undefined }
  const output = option('--output')
  const status = option('--status')
  const expect = option('--expect')
  if (output === undefined || status === undefined || !/^\d+$/.test(status) || args.length !== (expect === undefined ? 4 : 6)
    || (expect !== undefined && !/^[1-9]\d*$/.test(expect))) {
    console.log('usage: node tools/verify/java-tests.ts --output <file> --status <n> [--expect <count>]')
    return 2
  }
  const expected = expect === undefined ? expectedJavaTests(readFileSync(path.join(repo, 'tools/verify/expected-tests.json'), 'utf8')) : Number(expect)
  const problems = judgeRun(readFileSync(path.resolve(output), 'utf8'), Number(status), expected)
  for (const problem of problems) console.log(RULE + ' ' + problem)
  console.log(problems.length === 0 ? `java tests: ${expected} passed` : `java tests: ${problems.length} problem(s)`)
  return problems.length > 0 ? 1 : 0
}

if (import.meta.main) process.exitCode = runJavaTests(process.argv.slice(2))
