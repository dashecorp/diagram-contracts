// Docs Standard slice 2b (issue #250, owner decision M168), declared scope: a pull request that changes a path a
// current doc names in `describes` must change that doc too, or re-confirm it with a line `docs-confirmed: <doc path>`
// in the pull request body; issue #286 adds the decisions log's append-only check, and slice 3b review L1 the list of
// the run lines the pull request adds. Docs kit build step C3 (issue #300): the check is the docs kit's
// (../docs-kit/scope.ts); this is this repository's command for it, with its plugin, as ci.yml's scope step runs it.
// Plain Node, no package (ADR 0002).
import path from 'node:path'

import type { StandardSettings } from '../docs-kit/config.ts'
import { baseView as kitBaseView, eventReport, guideRunLines as kitGuideRunLines, pullRequestReport as kitReport, type BaseView,
  type RunLine } from '../docs-kit/scope.ts'
import { pilotPlugin } from './docs-plugin.ts'
import { DOCS_CONFIG, ROOT_PAGES, singleOption } from './docs-standard.ts'

export { changedFiles, confirmationLines, confirmedDocs, contentOf, fileAt, mergeBase, pullRequestOf, runLinesReport, scopeProblems, statusIn,
  type BaseView, type RunLine } from '../docs-kit/scope.ts'

const SETTINGS: Pick<StandardSettings, 'fields' | 'rootPages'> = { fields: DOCS_CONFIG, rootPages: [...ROOT_PAGES] }

/** The view from the merge base, with this repository's fields file and root pages. */
export function baseView(changed: readonly string[], before: (file: string) => string, now: string, head: (file: string) => string): BaseView {
  return kitBaseView(changed, before, now, head, SETTINGS)
}

/** The run lines of the checkout's guides that the pull request adds or changes, with this repository's plugin. */
export function guideRunLines(repo: string, changed: readonly string[], before: (file: string) => string): RunLine[] {
  return kitGuideRunLines(repo, pilotPlugin(), changed, before)
}

/** Everything the scope step checks on one pull request, with this repository's plugin. */
export function pullRequestReport(repo: string, pr: { base: string; head: string; body: string }): { lines: string[]; exitCode: number } {
  return kitReport(repo, pilotPlugin(), pr)
}

/** `--event <file>`: the check on the event in that file (in CI, `$GITHUB_EVENT_PATH`). Exit 1 on any problem, 2 on
 * misuse; 0 with a note for an event that is not a pull request (a push to main). */
if (import.meta.main) {
  const eventFile = singleOption('--event', 'Usage: node tools/verify/docs-scope.ts --event <GitHub event JSON file>')
  if (eventFile !== undefined) {
    const report = eventReport(path.resolve(import.meta.dirname, '../..'), pilotPlugin(), eventFile)
    for (const line of report.lines) console.log(line)
    process.exitCode = report.exitCode
  }
}
