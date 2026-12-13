// Docs Standard, slice 1 (issue #239; owner decisions M168 and M169): a doc may say it is current only when CI has
// a mechanism that keeps it from drifting. The rules run in all.ts and fail it, unlike the report-only DOCS scripts.
// Docs kit build step C2 (issue #298): the rules themselves are the docs kit's (../docs-kit/standard.ts); this module
// is this repository's binding of them: its plugin (docs-plugin.ts), the settings its docs-kit.config.json gives, the
// functions the other docs commands, the site and the tests call, and the `--check` and `--write` command.
// Plain Node, no package (ADR 0002).
import path from 'node:path'

import { standardSettingsOf } from '../docs-kit/config.ts'
import type { DocsPlugin } from '../docs-kit/plugin.ts'
import {
  checkDocsStandard as checkWith, docsReport as reportWith, guideCheckers, guideSteps as stepsWith, KIT_RULE_IDS, readGuide as readGuideWith,
  referenceTests as referenceTestsWith, unknownRuleIds as unknownWith, writeWholePages as writeWith, type DocsViolation, type GuideStep,
  type VerifiedTest,
} from '../docs-kit/standard.ts'
import { gatedContracts, pilotPlugin, type GatedContracts } from './docs-plugin.ts'
import { repositoryPolicy } from './repository-config.ts'

export { liveCiCommands, liveRunSteps, liveSteps, REPORT_ONLY_RULES, shellCommands, workflowSteps, type CiCommand, type LiveStep,
  type WorkflowStep } from '../docs-kit/ci-workflow.ts'
export { decisionTests, DOC_KINDS, DOC_STATUSES, docsInventory, packageScripts, runPlan, scopedDocs, singleOption, standardPages,
  type DecisionTest, type DocsEntry, type DocsViolation, type GuideStep, type ScopedDoc, type VerifiedTest } from '../docs-kit/standard.ts'
export { gatedContracts, WHOLE_PAGES, type GatedContracts } from './docs-plugin.ts'

const REPO = path.resolve(import.meta.dirname, '../..')
const SETTINGS = standardSettingsOf(REPO)
/** The workflow whose `run:` steps make a generated reference current. Read only, never written. */
export const CI_WORKFLOW = SETTINGS.workflow
/** The root pages' keys and the generators whose `--check` keeps a page current. */
export const DOCS_CONFIG = SETTINGS.fields
/** Root pages GitHub shows to every visitor: front matter there renders as a table, so their keys live in config. */
export const ROOT_PAGES: readonly string[] = SETTINGS.rootPages
/** The test file whose tests run the guide steps; docs-evidence.ts finds each step there by its title. */
export const GUIDE_RUNNER = SETTINGS.guideRunner

/** The plugin without the gates' contracts: for everything but judging whether a contract is current. */
const PLUGIN: DocsPlugin = pilotPlugin()
/** Every named checker, the kit's and this repository's: `doc:check=<name>` resolves here. */
export const GUIDE_CHECKS = guideCheckers(PLUGIN)

/** Every finding of the Docs Standard rules on the covered pages, in path and line order. */
export function checkDocsStandard(repo: string, gated: GatedContracts): { pages: number; violations: DocsViolation[] } {
  return checkWith(repo, pilotPlugin(gated))
}

/** The lines all.ts prints: one per finding and always a count; a tree without docs fails (security review S1, M2). */
export function docsReport(repo: string, gated: GatedContracts): { lines: string[]; exitCode: number } {
  return reportWith(repo, pilotPlugin(gated))
}

/** A guide's (or a reference's) steps and DOCS-guide findings. */
export function readGuide(repo: string, file: string, text: string, status: string, kind: 'guide' | 'reference' = 'guide') {
  return readGuideWith(repo, PLUGIN, file, text, status, kind)
}

/** Every step of the draft and current guides, and the doc:check= steps of draft and current references. */
export function guideSteps(repo: string): GuideStep[] {
  return stepsWith(repo, PLUGIN)
}

/** The tests the verified-by markers of draft and current hand-written references name. */
export function referenceTests(repo: string): VerifiedTest[] {
  return referenceTestsWith(repo, PLUGIN)
}

/** The code spans of a page written as a rule id that neither the kit nor the register holds. */
export function unknownRuleIds(text: string): { line: number; target: string }[] {
  return unknownWith(text, [...new Set([...KIT_RULE_IDS, ...PLUGIN.ruleIds])])
}

/** `--write`: each page this repository's generator writes whole, written again. */
export function writeWholePages(repo: string): string[] {
  return writeWith(repo, PLUGIN)
}

/** `--check`: the Docs Standard on this checkout, as all.ts runs it; the generators map names this command for the
 * pages whose generated blocks it compares and the pages it writes whole. `--write` first writes those pages again,
 * then checks. Exit 1 on any finding, 2 on misuse. */
if (import.meta.main) {
  const mode = process.argv.slice(2).join(' ')
  if (mode !== '--check' && mode !== '--write') {
    console.log('Usage: node tools/verify/docs-standard.ts --check | --write')
    process.exitCode = 2
  } else {
    if (mode === '--write') for (const file of writeWholePages(REPO)) console.log(`Wrote ${file}.`)
    const report = docsReport(REPO, gatedContracts(repositoryPolicy().library))
    for (const line of report.lines) console.log(line)
    process.exitCode = report.exitCode
  }
}
