// Docs Standard slice 2b (issue #250, owner decision M168), declared scope: a pull request that changes a path a
// current doc names in `describes` must change that doc too, or re-confirm it with a line
// `docs-confirmed: <doc path>` in the pull request body (the plan's open question, answered: a body line, recorded by
// this check, so no churn commits). A draft doc claims nothing CI keeps true, so it is only listed in the log as
// "draft, not required" and never fails the step: asking for a confirmation of a draft taught authors to confirm
// without reading. A doc counts as current when it is current at the head or at the merge base, so a pull request
// cannot demote a doc to skip it; a root page (README, PRINCIPLES) counts as changed when its entry in the docs config
// changes, since its front matter lives there. On any other event it does nothing.
//
// The pull request body is untrusted input. It is read here from the event file GitHub writes ($GITHUB_EVENT_PATH),
// never through a shell or a `${{ }}` expression, and only matched line by line against one fixed pattern; nothing in
// it is run, evaluated or used as a path. Git is run without a shell, with fixed arguments and commit ids checked to
// be 40 hex digits. Plain Node, no package (ADR 0002).
//
// Slice 3b review L1 (issue #252): a guide's `doc:run` lines run in the Tests step, so a pull request that changes only
// Markdown can run repository scripts with arguments written in that Markdown. This step lists every added or
// changed run line (and, when package.json changes, every `npm run` line with its script) under one heading in the
// log, so a reviewer sees what the pull request runs without reading each guide.
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { DOCS_CONFIG, guideSteps, packageScripts, readGuide, ROOT_PAGES, scopedDocs, singleOption, type DocsViolation, type ScopedDoc } from './docs-standard.ts'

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

/** What the merge base adds to the head's view: the root pages whose entry in the docs config the pull request changes
 * (their front matter lives there, so changing the entry changes the page), and each doc's status at the base. */
export type BaseView = { edited: readonly string[]; status: (doc: string) => string | undefined }

/** The `status:` value in a page's front matter, or undefined. */
export function statusIn(text: string): string | undefined {
  const lines = text.split(/\r?\n/)
  if (lines[0] !== '---') return undefined
  for (const line of lines.slice(1)) {
    if (line === '---') return undefined
    const status = /^status:\s*(\S+)\s*$/.exec(line)?.[1]
    if (status) return status
  }
  return undefined
}

/** The root pages' entries in a docs config text ('' or unreadable: none). */
function rootEntries(text: string): Record<string, unknown> {
  try {
    const pages: unknown = (JSON.parse(text) as { pages?: unknown }).pages
    return pages !== null && typeof pages === 'object' && !Array.isArray(pages) ? pages as Record<string, unknown> : {}
  } catch {
    return {}
  }
}

/** The view from the merge base: `before` reads a file there, `now` the docs config in the checkout. */
export function baseView(changed: readonly string[], before: (file: string) => string, now: string): BaseView {
  const old = rootEntries(before(DOCS_CONFIG))
  const current = rootEntries(now)
  const edited = !changed.includes(DOCS_CONFIG) ? [] : ROOT_PAGES.filter(page =>
    JSON.stringify(old[page] ?? null) !== JSON.stringify(current[page] ?? null))
  return { edited, status: doc => {
    if (!ROOT_PAGES.includes(doc)) return statusIn(before(doc))
    const entry = old[doc]
    const status = entry !== null && typeof entry === 'object' ? (entry as { status?: unknown }).status : undefined
    return typeof status === 'string' ? status : undefined
  } }
}

/** Each doc current at the head or at the merge base (the stricter of the two) whose described paths the change
 * touches, when the change neither touches the doc (for a root page, its config entry) nor the body confirms it.
 * `confirmed` lists what the body re-confirmed and `drafts` the draft docs the change touches but does not require,
 * both for the log. */
export function scopeProblems(changed: readonly string[], docs: readonly ScopedDoc[], body: string,
  base: BaseView = { edited: [], status: () => undefined }):
  { problems: DocsViolation[]; confirmed: string[]; drafts: string[] } {
  const confirmations = confirmedDocs(body)
  const problems: DocsViolation[] = []
  const confirmed: string[] = []
  const drafts: string[] = []
  for (const { doc, line, describes, status } of docs) {
    if (changed.includes(doc) || base.edited.includes(doc)) continue
    const touched = changed.filter(file => describes.some(described => covers(described, file)))
    if (!touched.length) continue
    if (confirmations.has(doc)) {
      confirmed.push(doc)
      continue
    }
    if (status === 'draft' && base.status(doc) !== 'current') {
      drafts.push(doc)
      continue
    }
    // A path is the pull request author's text: control characters are shown as `?`, so a name cannot start a new
    // log line (and with it a workflow command).
    const shown = touched.slice(0, 3).map(file => file.replace(/[\u0000-\u001f\u007f]/g, '?')).join(', ') +(touched.length > 3 ? ` and ${touched.length - 3} more` : '')
    problems.push({ rule: 'DOCS-scope', file: doc, line,
      message: `this pull request changes what the doc describes (${shown}) but not the doc: update it, or add the line "docs-confirmed: ${doc}" to the pull request body and push a commit (editing the body does not re-run CI, and a re-run reads the old body)` })
  }
  return { problems, confirmed, drafts }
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
  const run = spawnSync('git', [...GIT, 'diff', '--name-only',
    '--no-renames', '--no-ext-diff', '--no-textconv', '-z', `${base}...${head}`, '--'],
  { cwd: repo, encoding: 'utf8', env: gitEnv() })
  if (run.error) throw run.error
  if (run.status !== 0) throw new Error(`git diff ${base}...${head} failed: ${run.stderr.trim()}`)
  return run.stdout.split('\0').filter(Boolean)
}

const gitEnv = () => ({ PATH: process.env.PATH ?? '', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' })
const GIT = ['-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null']

/** The merge base of two commits: where the pull request's changes start. */
export function mergeBase(repo: string, base: string, head: string): string {
  if (!COMMIT.test(base) || !COMMIT.test(head)) throw new Error('base and head must be 40-digit commit ids')
  const run = spawnSync('git', [...GIT, 'merge-base', base, head], { cwd: repo, encoding: 'utf8', env: gitEnv() })
  if (run.error) throw run.error
  const found = run.stdout.trim()
  if (run.status !== 0 || !COMMIT.test(found)) throw new Error(`git merge-base ${base} ${head} failed: ${run.stderr.trim()}`)
  return found
}

/** The text of `file` at commit `at`, or '' when the file does not exist there (an added page). */
export function fileAt(repo: string, at: string, file: string): string {
  if (!COMMIT.test(at)) throw new Error('expected a 40-digit commit id')
  const run = spawnSync('git', [...GIT, 'show', '--no-textconv', `${at}:${file}`], { cwd: repo, encoding: 'utf8', env: gitEnv() })
  if (run.error) throw run.error
  return run.status === 0 ? run.stdout : ''
}

/** A run line the pull request adds or changes, and for `npm run` the package script it expands to. */
export type RunLine = { doc: string; line: number; text: string; script?: string }

/** The `doc:run` lines of the checkout's guides that the pull request adds or changes: in each changed guide, the
 * lines its merge-base version (`before`) does not hold as often; when package.json changes, also every `npm run`
 * line, since its script may have changed under it. */
export function guideRunLines(repo: string, changed: readonly string[], before: (file: string) => string): RunLine[] {
  const scripts = packageScripts(repo)
  const packageChanged = changed.includes('package.json')
  const lines: RunLine[] = []
  const byDoc = new Map<string, ReturnType<typeof guideSteps>>()
  for (const step of guideSteps(repo).filter(step => step.role === 'run')) byDoc.set(step.doc, [...byDoc.get(step.doc) ?? [], step])
  for (const [doc, steps] of byDoc) {
    const old = new Map<string, number>()
    if (changed.includes(doc)) {
      for (const step of readGuide(repo, doc, before(doc), 'draft').steps) {
        for (const { text } of step.commands) old.set(text, (old.get(text) ?? 0) + 1)
      }
    }
    for (const { commands } of steps) {
      for (const { line, text } of commands) {
        const npm = /^npm\s+run\s+(\S+)$/.exec(text)?.[1]
        const kept = old.get(text) ?? 0
        if (kept) old.set(text, kept - 1)
        const isNew = changed.includes(doc) && !kept
        if (!isNew && !(packageChanged && npm !== undefined)) continue
        const script = npm === undefined ? undefined : scripts[npm]
        lines.push(script === undefined ? { doc, line, text } : { doc, line, text, script })
      }
    }
  }
  return lines
}

/** The log lines for `guideRunLines`: a heading, then one line per run line, with control characters shown as `?`
 * so a command written in Markdown cannot start a new log line (and with it a workflow command). */
export function runLinesReport(lines: readonly RunLine[]): string[] {
  const safe = (text: string) => text.replace(/[\u0000-\u001f\u007f]/g, '?')
  const heading = 'DOCS guide steps this pull request runs (added or changed doc:run lines; the Tests step runs each as written):'
  if (!lines.length) return [heading + ' none']
  return [heading, ...lines.map(({ doc, line, text, script }) =>
    `DOCS run ${safe(doc)}:${line}: ${safe(text)}` + (script === undefined ? '' : ` (package script: ${safe(script)})`))]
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
    const start = mergeBase(repo, pr.base, pr.head)
    for (const line of runLinesReport(guideRunLines(repo, changed, file => fileAt(repo, start, file)))) console.log(line)
    const docs = scopedDocs(repo)
    const base = baseView(changed, file => fileAt(repo, start, file), readFileSync(path.join(repo, DOCS_CONFIG), 'utf8'))
    const { problems, confirmed, drafts } = scopeProblems(changed, docs, pr.body, base)
    for (const doc of confirmed) console.log(`DOCS scope: ${doc} re-confirmed in the pull request body`)
    for (const doc of drafts) console.log(`DOCS scope: ${doc} describes a changed path; draft, not required`)
    for (const { file, line, message } of problems) console.log(`DOCS ${file}:${line}: ${message}`)
    console.log(`DOCS scope: ${problems.length} problem(s), ${confirmed.length} re-confirmed, ${drafts.length} draft(s) not required, ${changed.length} changed path(s), ${docs.length} scoped doc(s)`)
    process.exitCode = problems.length ? 1 : 0
  }
}
