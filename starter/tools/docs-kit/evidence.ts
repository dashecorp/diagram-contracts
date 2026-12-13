// Docs Standard slice 2b (issue #250, an owner decision): a test that a current decision names in `enforced_by`
// counts only if the CI run's own test report shows it passed. Reading the test file (standard.ts) stays as a fast
// pre-check; this reads the JUnit report node:test's built-in reporter writes in the Tests step, so a test that
// skipped itself, was marked todo, failed or did not run at all is caught whatever its source looks like.
// Slice 3b (issue #252): every step of a draft or current guide is a test in the guide runner file
// (StandardSettings.guideRunner), and must be passed in the same report, so a runner that skips a step, or a step that
// failed, fails here too.
// Slice 4a (issue #271): each verified-by marker of a draft or current hand-written reference names a test that must
// be passed in the same report, so a reference's statement is held by a test that ran.
// Docs kit build step C3 (issue #300; the owner's milestone C plan, sections 2 and 3.4): moved
// into the kit from the pilot's tools/verify/docs-evidence.ts. It reads one or more reports (a repository may write
// one per test runner, each in node:test's dialect), and the tests a repository's own generated blocks list come in
// through the plugin's `provenTests` hook (the pilot's scenario coverage, slice 4b).
// Plain Node, no package (ADR 0002).
import path from 'node:path'

import { standardSettingsOf } from './config.ts'
import type { DocsPlugin, ProvenTest as ProvenBy } from './plugin.ts'
import { decisionTests, guideSteps, referenceTests, type DecisionTest, type DocsViolation } from './standard.ts'

export type Outcome = 'passed' | 'skipped' | 'todo' | 'failed'

const ENTITIES: Record<string, string> = { quot: '"', amp: '&', lt: '<', gt: '>', apos: "'" }

/** The text of an XML attribute value: the five named entities and numeric character references decoded. */
function decode(value: string): string {
  return value.replace(/&(?:#(\d+)|#x([0-9A-Fa-f]+)|([a-z]+));/g, (match, decimal?: string, hex?: string, name?: string) =>
    decimal ? String.fromCodePoint(Number(decimal)) : hex ? String.fromCodePoint(parseInt(hex, 16))
      : name && name in ENTITIES ? ENTITIES[name] ?? match : match)
}

/** The outcomes of each test case in a node:test JUnit report, keyed `<file relative to repo> > <title>` (a `.py` file's
 * case with a `classname`: `<file> > <classname>.<name>`). A test case
 * passed only when its element is empty (`<testcase .../>`): node:test writes `<skipped type="todo">` for a todo test,
 * `<skipped>` for a skipped one and `<failure>` for a failure, and any other content is not counted as a pass. A test
 * with subtests is written as a `<testsuite>`, not a test case, so it is never found here. Attribute values are in
 * double quotes with `"` escaped, so a title holding `>` does not end the tag early. */
export function junitOutcomes(report: string, repo: string): Map<string, Outcome[]> {
  const outcomes = new Map<string, Outcome[]>()
  const xml = withoutMarkup(report)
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
    const name = attributes.get('name') ?? ''
    // Kit 0.1.1 part 1 (issue #312): a Python test (its file a `.py` file) is keyed by its class too, as a marker names
    // it, `<file> > <Class>.<method>`: the repository's unittest runner writes `classname`, `name` and `file`.
    const classname = attributes.get('classname') ?? ''
    const key = `${relative} > ${relative.endsWith('.py') && classname ? `${classname}.` : ''}${name}`
    // Security review S1 (finding L2): one list per test, appended to, so many runs of one title stay linear.
    const runs = outcomes.get(key)
    if (runs) runs.push(outcome)
    else outcomes.set(key, [outcome])
  }
  return outcomes
}

/** Security review S1 (issue #304, finding L2): the report with every XML comment (`<!-- ... -->`) and CDATA section
 * (`<![CDATA[ ... ]]>`) blanked to spaces, so a test case tag written inside one is not read as an outcome. An unclosed
 * one blanks the rest of the report. Read with indexOf, one pass, so it cannot backtrack. */
export function withoutMarkup(xml: string): string {
  const parts: string[] = []
  let at = 0
  for (;;) {
    const comment = xml.indexOf('<!--', at)
    const cdata = xml.indexOf('<![CDATA[', at)
    const start = comment < 0 ? cdata : cdata < 0 ? comment : Math.min(comment, cdata)
    if (start < 0) break
    const close = start === comment ? '-->' : ']]>'
    const found = xml.indexOf(close, start + (start === comment ? 4 : 9))
    const end = found < 0 ? xml.length : found + close.length
    parts.push(xml.slice(at, start), ' '.repeat(end - start))
    at = end
  }
  parts.push(xml.slice(at))
  return parts.join('')
}

/** The outcomes of several reports together: a test reported in two of them has every run of it, so it counts as
 * passed only when it passed in each. */
export function mergedOutcomes(xmls: readonly string[], repo: string): Map<string, Outcome[]> {
  const merged = new Map<string, Outcome[]>()
  for (const xml of xmls) {
    for (const [key, runs] of junitOutcomes(xml, repo)) {
      const known = merged.get(key)
      if (known) known.push(...runs)
      else merged.set(key, runs)
    }
  }
  return merged
}

/** A test that must have passed: one a current decision names, a guide step (`step`) the runner defines, one a
 * reference's verified-by marker names (`marker`), or one the plugin's `provenTests` hook lists (`extra`: how a
 * finding names it, and its rule). */
export type ProvenTest = DecisionTest & { step?: true; marker?: true; extra?: { names: string; rule: string } }

/** Each named test that the report does not show as passed: absent, or any run of it skipped, todo or failed. */
export function evidenceProblems(named: readonly ProvenTest[], outcomes: Map<string, Outcome[]>): DocsViolation[] {
  const problems: DocsViolation[] = []
  for (const { doc, line, file, title, step, marker, extra } of named) {
    const runs = outcomes.get(`${file} > ${title}`) ?? []
    const bad = runs.find(outcome => outcome !== 'passed')
    const names = marker ? 'a verified-by marker names a test' : extra ? extra.names : 'names a test'
    const message = step
      ? !runs.length ? `this run's report does not hold the guide step (not run by ${file}): ${title}`
        : bad ? `this run reports the guide step as ${bad}, not passed: ${title}` : undefined
      : !runs.length ? `${names} this run's report does not hold (not run, renamed, or a test with subtests): ${file} > ${title}`
        : bad ? `${names} this run reports as ${bad}, not passed: ${file} > ${title}` : undefined
    const rule = marker ? 'DOCS-verified' : extra ? extra.rule : step ? 'DOCS-guide' : 'DOCS-current'
    if (message) problems.push({ rule, file: doc, line, message })
  }
  return problems
}

/** Every step of the draft and current guides, as the test the runner (StandardSettings.guideRunner) defines for it. */
export function guideTests(repo: string, plugin: DocsPlugin): ProvenTest[] {
  const runner = standardSettingsOf(repo).guideRunner
  return guideSteps(repo, plugin).map(({ doc, line, title }) => ({ doc, line, file: runner, title, step: true }))
}

/** Every verified-by marker of the draft and current hand-written references, as the test it names. */
export function markerTests(repo: string, plugin: DocsPlugin): ProvenTest[] {
  return referenceTests(repo, plugin).map(test => ({ ...test, marker: true }))
}

/** The tests the plugin's `provenTests` hook lists, each marked with how a finding names it; none without the hook. */
export function pluginTests(repo: string, plugin: DocsPlugin): ProvenTest[] {
  const hook = plugin.provenTests
  if (!hook) return []
  return hook.tests(repo).map(({ doc, line, file, title }: ProvenBy) => ({ doc, line, file, title, extra: { names: hook.names, rule: hook.rule } }))
}

/** The lines the CI step prints: one per problem and a count. An empty report (all reports together hold no test
 * case) is a problem in itself, and so is no report at all. */
export function evidenceReport(repo: string, plugin: DocsPlugin, xmls: readonly string[]): { lines: string[]; exitCode: number } {
  const outcomes = mergedOutcomes(xmls, repo)
  const named = decisionTests(repo)
  const steps = guideTests(repo, plugin)
  const markers = markerTests(repo, plugin)
  const extra = pluginTests(repo, plugin)
  const problems = evidenceProblems([...named, ...steps, ...markers, ...extra], outcomes)
  const lines = problems.map(({ file, line, message }) => `DOCS ${file}:${line}: ${message}`)
  const cases = [...outcomes.values()].reduce((sum, runs) => sum + runs.length, 0)
  if (cases === 0) lines.push(`DOCS evidence: the report${xmls.length === 1 ? '' : 's'} hold${xmls.length === 1 ? 's' : ''} no test case; was it written by the Tests step?`)
  const hook = plugin.provenTests
  lines.push(`DOCS evidence: ${problems.length} problem(s) for ${named.length} named test(s), ${steps.length} guide step(s)` +
    (hook ? `, ${markers.length} verified-by marker(s) and ${extra.length} ${hook.label}` : ` and ${markers.length} verified-by marker(s)`) +
    ` in ${cases} reported test case(s)`)
  return { lines, exitCode: problems.length || cases === 0 ? 1 : 0 }
}

/** For a command: the values of a flag that may be given more than once (`--junit a.xml --junit b.xml`), at least one;
 * on anything else, prints `usage`, sets exit code 2 (misuse, not findings) and returns undefined. */
export function repeatedOption(flag: string, usage: string, args: readonly string[] = process.argv.slice(2)): string[] | undefined {
  const values: string[] = []
  for (let index = 0; index < args.length; index += 2) {
    const value = args[index + 1]
    if (args[index] !== flag || !value) {
      values.length = 0
      break
    }
    values.push(value)
  }
  if (values.length) return values
  console.log(usage)
  process.exitCode = 2
  return undefined
}
