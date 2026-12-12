// Docs Standard slice 2b (issue #250, owner decision M168): the tests current decisions name, the guide steps (slice
// 3b), the verified-by markers (slice 4a) and the Node tests a scenario-coverage block lists (slice 4b, issue #273)
// must each be passed in the Tests step's own JUnit report. Docs kit build step C3 (issue #300): the check is the docs
// kit's (../docs-kit/evidence.ts); this is this repository's command for it. The scenario coverage comes in through
// the plugin's `provenTests` hook, set here rather than in docs-plugin.ts, so the modules that load the plugin (all.ts
// and the site's verify step) keep loading scenario-coverage.ts only through docs-generators.ts's guarded import().
// Plain Node, no package (ADR 0002).
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { markdownBody } from '../docs-kit/docs-check.ts'
import { evidenceProblems as kitProblems, evidenceReport as kitReport, guideTests as kitGuideTests, markerTests as kitMarkerTests,
  repeatedOption, type Outcome, type ProvenTest as KitProvenTest } from '../docs-kit/evidence.ts'
import type { DocsPlugin } from '../docs-kit/plugin.ts'
import type { DocsViolation } from '../docs-kit/standard.ts'
import { pilotPlugin } from './docs-plugin.ts'
import { standardPages } from './docs-standard.ts'
import { COVERAGE_BLOCK, listedNodeTests, scenarioCoverage } from './scenario-coverage.ts'

export { junitOutcomes, mergedOutcomes, type Outcome } from '../docs-kit/evidence.ts'

/** A test that must have passed, as the kit has it; `coverage` marks one a scenario-coverage block lists. */
export type ProvenTest = KitProvenTest & { coverage?: true }

/** How a finding names a listed scenario test, and its rule. */
const COVERAGE = { names: `the ${COVERAGE_BLOCK} block lists a Node test`, rule: 'DOCS-blocks' }

/** The opening marker of a scenario-coverage block (COVERAGE_BLOCK), as generated-blocks.ts reads it. */
const COVERAGE_MARKER = /^ {0,3}<!-- generated:scenario-coverage -->[ \t]*$/

/** Every Node test a scenario-coverage block lists, once per page that holds the block (at its opening marker). The
 * tests come from the generator itself; a block that differs from it already fails all.ts (DOCS-blocks). */
export function coverageTests(repo: string): ProvenTest[] {
  const holders = standardPages(repo).flatMap(doc => {
    const at = markdownBody(readFileSync(path.join(repo, doc), 'utf8')).findIndex(line => COVERAGE_MARKER.test(line))
    return at < 0 ? [] : [{ doc, line: at + 1 }]
  })
  if (!holders.length) return []
  const tests = listedNodeTests(scenarioCoverage(repo))
  return holders.flatMap(({ doc, line }) => tests.map(({ file, title }) => ({ doc, line, file, title, coverage: true as const, extra: COVERAGE })))
}

/** The scenario coverage as the plugin's proven tests (the hook docs-kit-plugin.ts also sets for the kit's command). */
export const COVERAGE_TESTS: NonNullable<DocsPlugin['provenTests']> = { label: 'scenario test(s)', ...COVERAGE, tests: coverageTests }

/** This repository's plugin with the scenario coverage as its proven tests. */
export function evidencePlugin(): DocsPlugin {
  return { ...pilotPlugin(), provenTests: COVERAGE_TESTS }
}

/** Each named test the report does not show as passed (a listed scenario test named as such). */
export function evidenceProblems(named: readonly ProvenTest[], outcomes: Map<string, Outcome[]>): DocsViolation[] {
  return kitProblems(named.map(test => test.coverage ? { ...test, extra: COVERAGE } : test), outcomes)
}

/** Every step of the draft and current guides, as the test the runner defines for it. */
export function guideTests(repo: string): ProvenTest[] {
  return kitGuideTests(repo, pilotPlugin())
}

/** Every verified-by marker of the draft and current hand-written references, as the test it names. */
export function markerTests(repo: string): ProvenTest[] {
  return kitMarkerTests(repo, pilotPlugin())
}

/** The lines the CI step prints for one report or several: one per problem and a count. */
export function evidenceReport(repo: string, xml: string | readonly string[]): { lines: string[]; exitCode: number } {
  return kitReport(repo, evidencePlugin(), typeof xml === 'string' ? [xml] : xml)
}

/** `--junit <report>`, once or more: the named tests, guide steps, verified-by markers and listed scenario tests
 * against node:test JUnit reports. Exit 1 on any problem, 2 on misuse. */
if (import.meta.main) {
  const reports = repeatedOption('--junit', 'Usage: node tools/verify/docs-evidence.ts --junit <node:test JUnit report> [--junit <report> ...]')
  if (reports !== undefined) {
    const report = evidenceReport(path.resolve(import.meta.dirname, '../..'), reports.map(file => readFileSync(file, 'utf8')))
    console.log(report.lines.join('\n'))
    process.exitCode = report.exitCode
  }
}
