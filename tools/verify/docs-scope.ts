// Docs Standard slice 2b (issue #250, owner decision M168), declared scope: a pull request that changes a path a
// draft or current doc names in `describes` must change that doc too, or re-confirm it with a line
// `docs-confirmed: <doc path>` in the pull request body (the plan's open question, answered: a body line, recorded by
// this check, so no churn commits). On any other event it does nothing.
//
// The pull request body is untrusted input. It is read here from the event file GitHub writes ($GITHUB_EVENT_PATH),
// never through a shell or a `${{ }}` expression, and only matched line by line against one fixed pattern; nothing in
// it is run, evaluated or used as a path. Git is run without a shell, with fixed arguments and commit ids checked to
// be 40 hex digits. Plain Node, no package (ADR 0002).
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { scopedDocs, singleOption, type DocsViolation, type ScopedDoc } from './docs-standard.ts'

const CONFIRMED = /^[ \t]*docs-confirmed:[ \t]*(\S+)[ \t]*$/
const COMMIT = /^[0-9a-f]{40}$/

/** The doc paths a pull request body re-confirms: each line that is exactly `docs-confirmed: <path>` (spaces around
 * allowed, CRLF or LF). Anything else in the body is ignored. */
export function confirmedDocs(body: string): Set<string> {
  const confirmed = new Set<string>()
  for (const line of body.split(/\r?\n/)) {
    const doc = CONFIRMED.exec(line)?.[1]
    if (doc) confirmed.add(doc)
  }
  return confirmed
}

/** Whether `described` (a file, or a directory meaning everything under it) covers the changed path. */
function covers(described: string, changed: string): boolean {
  return changed === described || changed.startsWith(described + '/')
}

/** Each doc whose described paths the change touches, when the change neither touches the doc nor the body confirms
 * it. `confirmed` lists what the body re-confirmed, for the log. */
export function scopeProblems(changed: readonly string[], docs: readonly ScopedDoc[], body: string):
  { problems: DocsViolation[]; confirmed: string[] } {
  const confirmations = confirmedDocs(body)
  const problems: DocsViolation[] = []
  const confirmed: string[] = []
  for (const { doc, line, describes } of docs) {
    if (changed.includes(doc)) continue
    const touched = changed.filter(file => describes.some(described => covers(described, file)))
    if (!touched.length) continue
    if (confirmations.has(doc)) {
      confirmed.push(doc)
      continue
    }
    // A path is the pull request author's text: control characters are shown as `?`, so a name cannot start a new
    // log line (and with it a workflow command).
    const shown = touched.slice(0, 3).map(file => file.replace(/[\u0000-\u001f\u007f]/g, '?')).join(', ') +(touched.length > 3 ? ` and ${touched.length - 3} more` : '')
    problems.push({ rule: 'DOCS-scope', file: doc, line,
      message: `this pull request changes what the doc describes (${shown}) but not the doc: update it, or add the line "docs-confirmed: ${doc}" to the pull request body and push a commit (editing the body does not re-run CI, and a re-run reads the old body)` })
  }
  return { problems, confirmed }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

/** From a GitHub event payload: the pull request's base and head commits and its body, or undefined for any event
 * that is not a pull request. A malformed pull request payload throws. */
export function pullRequestOf(event: unknown): { base: string; head: string; body: string } | undefined {
  const pr = isObject(event) ? event.pull_request : undefined
  if (pr === undefined) return undefined
  const sha = (side: string) => {
    const ref = isObject(pr) ? pr[side] : undefined
    const value = isObject(ref) ? ref.sha : undefined
    if (typeof value !== 'string' || !COMMIT.test(value)) throw new Error(`the event's pull_request.${side}.sha is not a commit id`)
    return value
  }
  const body = isObject(pr) ? pr.body : undefined
  if (body !== null && body !== undefined && typeof body !== 'string') throw new Error("the event's pull_request.body is not text")
  return { base: sha('base'), head: sha('head'), body: body ?? '' }
}

/** The paths the pull request changes: `git diff --name-only` from the merge base of base and head to head, renames
 * listed as a deletion and an addition, NUL-separated so no path is quoted. No shell, no user or system git config. */
export function changedFiles(repo: string, base: string, head: string): string[] {
  if (!COMMIT.test(base) || !COMMIT.test(head)) throw new Error('base and head must be 40-digit commit ids')
  const run = spawnSync('git', ['-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', 'diff', '--name-only',
    '--no-renames', '--no-ext-diff', '--no-textconv', '-z', `${base}...${head}`, '--'],
  { cwd: repo, encoding: 'utf8', env: { PATH: process.env.PATH ?? '', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' } })
  if (run.error) throw run.error
  if (run.status !== 0) throw new Error(`git diff ${base}...${head} failed: ${run.stderr.trim()}`)
  return run.stdout.split('\0').filter(Boolean)
}

/** `--event <file>`: the check on the event in that file (in CI, `$GITHUB_EVENT_PATH`). Exit 1 on any problem, 2 on
 * misuse; 0 with a note for an event that is not a pull request (a push to main). */
if (import.meta.main) {
  const eventFile = singleOption('--event', 'Usage: node tools/verify/docs-scope.ts --event <GitHub event JSON file>')
  const pr = eventFile === undefined ? undefined : pullRequestOf(JSON.parse(readFileSync(eventFile, 'utf8')))
  if (eventFile !== undefined && !pr) console.log('DOCS scope: not a pull request, nothing to check')
  if (pr) {
    const repo = path.resolve(import.meta.dirname, '../..')
    const changed = changedFiles(repo, pr.base, pr.head)
    const docs = scopedDocs(repo)
    const { problems, confirmed } = scopeProblems(changed, docs, pr.body)
    for (const doc of confirmed) console.log(`DOCS scope: ${doc} re-confirmed in the pull request body`)
    for (const { file, line, message } of problems) console.log(`DOCS ${file}:${line}: ${message}`)
    console.log(`DOCS scope: ${problems.length} problem(s), ${confirmed.length} re-confirmed, ${changed.length} changed path(s), ${docs.length} scoped doc(s)`)
    process.exitCode = problems.length ? 1 : 0
  }
}
