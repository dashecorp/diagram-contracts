// Docs Standard slice 3b (issue #252, owner decision M168): the runner for guide steps. Only the Tests step reaches it,
// through docs-guides.test.ts (the guide runner docs-kit.config.json names); all.ts and the site workflow import
// docs-standard.ts, which reads the roles and never runs a block. Docs kit build step C3 (issue #300): the runner is
// the docs kit's (../docs-kit/guides.ts): no shell, this Node only, on a script the config's run allowlist names, with
// PATH as its only environment variable, a timeout, capped output and a process-group kill. This module binds it to
// this repository's plugin; the app code the checkers run is handed in by the test file.
// Plain Node, no package (ADR 0002).
import { guideTest as kitGuideTest, runGuideStep as kitRunGuideStep } from '../docs-kit/guides.ts'
import type { GuideStep } from '../docs-kit/standard.ts'
import type { AppCode } from './docs-guide-checks.ts'
import { pilotPlugin } from './docs-plugin.ts'

/** Runs one guide step with this repository's checkers and run allowlist; returns why it failed, or undefined. `code`
 * is the app code a checker runs (docs-guide-checks.ts), handed in by the test file. */
export function runGuideStep(repo: string, step: GuideStep, signal?: AbortSignal, code?: AppCode): Promise<string | undefined> {
  return kitRunGuideStep(repo, pilotPlugin(), step, signal, code)
}

/** The test of one guide step, as `test(...)` takes it. The caller makes the `test()` call: node:test records the file
 * of that call in the report, and docs-evidence.ts expects GUIDE_RUNNER there. */
export function guideTest(repo: string, step: GuideStep, code?: AppCode): [string, { timeout: number }, (t: { readonly signal: AbortSignal }) => Promise<void>] {
  return kitGuideTest(repo, pilotPlugin(), step, code)
}
