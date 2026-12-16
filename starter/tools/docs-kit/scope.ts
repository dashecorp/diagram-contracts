// Docs Standard slice 2b (issue #250, an owner decision), declared scope: a pull request that changes a path a
// current doc names in `describes` must change that doc too, or re-confirm it with a line
// `docs-confirmed: <doc path>` in the pull request body (the plan's open question, answered: a body line, recorded by
// this check, so no churn commits). A draft doc claims nothing CI keeps true, so it is only listed in the log as
// "draft, not required" and never fails the step: asking for a confirmation of a draft taught authors to confirm
// without reading. A doc counts as current when it is current at the head or at the merge base, so a pull request
// cannot demote a doc to skip it; a root page (README, PRINCIPLES) counts as changed when its entry in the docs config
// changes, since its front matter lives there. On any other event it does nothing.
//
// Issue #269: an empty confirmation does not count. A `docs-confirmed:` line naming no doc, or a doc the change does
// not require, confirms nothing (the log counts such lines). A change to the doc counts only when it changes the text
// beyond spacing, the front matter's type and status keys, HTML comments and invisible format characters: an edit of only
// those (a demotion such as current to draft included) leaves the doc required. For a root page the same holds for its
// entry in the docs config.
//
// The pull request body is untrusted input. It is read here from the event file GitHub writes ($GITHUB_EVENT_PATH),
// never through a shell or a `${{ }}` expression, and only matched line by line against expected confirmations; nothing in
// it is run, evaluated or used as a path. Git is run without a shell, with fixed arguments and commit ids checked to
// be 40 hex digits. Plain Node, no package (ADR 0002).
//
// Issue #286: the same step holds docs/decisions-log.md append-only (decisions-ledger.ts, rule DOCS-append-only): its
// rows at the merge base and at the head are compared, and a deleted, moved, inserted or edited row fails it.
//
// Slice 3b review L1 (issue #252): a guide's `doc:run` lines run in the Tests step, so a pull request that changes only
// Markdown can run repository scripts with arguments written in that Markdown. This step lists every added or
// changed run line (and, when package.json changes, every `npm run` line with its script) under one heading in the
// log, so a reviewer sees what the pull request runs without reading each guide.
//
// Docs kit build step C3 (issue #300; the owner's milestone C plan, section 2): moved into the
// kit from the pilot's tools/verify/docs-scope.ts. The fields file and the root pages come from docs-kit.config.json
// (StandardSettings), the guides' steps from the Docs Standard with the repository's plugin; the command that runs it
// stays the repository's.
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { CONFIG_FILE, fieldPagesOf, INTERPRETER_FLAGS, parseJson, parseKitConfig, pathMatches,
  rulingsPath, standardFilePath, standardSettingsOf, type StandardSettings } from './config.ts'
import { appendOnlyProblems, logSafe } from './decisions-ledger.ts'
import { LOG } from './decisions.ts'
import { CheckInventory } from './inventory.ts'
import type { DocsPlugin } from './plugin.ts'
import { rulingAppendProblems } from './rulings.ts'
import { frontMatter, normalizeFields, sidecarFields, type Field } from './schema.ts'
import { guideSteps, packageScripts, readGuide, scopedDocs, scriptOf, type DocsViolation, type ScopedDoc } from './standard.ts'

const CONFIRMED = /^[ \t]*docs-confirmed:[ \t]*(\S+)[ \t]*$/
const CONFIRMATION_LINE = /^[ \t]*docs-confirmed:/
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

/** How many lines of the body start like a confirmation (`docs-confirmed:`), a bare one naming no doc included. */
export function confirmationLines(body: string): number {
  return body.split(/\r?\n/).filter(line => CONFIRMATION_LINE.test(line)).length
}

// #352 M4: fix --to v0.2 replaces both keys and can add an ADR status. None updates the page's content.
const vocabulary = new Set(['kind', 'type', 'status', 'lifecycle'])

/** Ignore vocabulary changes in front matter only, and spacing, comments and invisible characters throughout. */
export function contentOf(text: string): string {
  const lines = text.replace(/\p{Cf}/gu, '').split(/\r?\n/)
  if (lines[0]?.trimEnd() === '---') {
    const end = lines.findIndex((line, i) => i > 0 && line.trimEnd() === '---')
    for (let index = 1; index < end; index++) {
      const key = /^([a-z]+):/.exec(lines[index] ?? '')?.[1]
      if (key && vocabulary.has(key)) lines[index] = ''
    }
  }
  return lines.join('\n').replace(/<!--[\s\S]*?(?:-->|$)/g, '').replace(/\s+/g, '')
}

/** What a doc changed only cosmetically is told, in the problem message and the log. */
const COSMETIC = 'no change in the text beyond spacing, status or invisible characters'

/** Whether `described` (a file, or a directory meaning everything under it) covers the changed path. */
function covers(described: string, changed: string): boolean {
  return changed === described || changed.startsWith(described + '/')
}

/** The merge base distinguishes substantive edits from changes to the type and status vocabulary. For changed
 * pages, previous also supplies the normalized fields used to detect lost checks and described paths. */
export type BaseView = {
  edited: readonly string[]
  statusOnly: readonly string[]
  status: (doc: string) => string | undefined
  changedContent: (doc: string) => boolean
  previous?: (doc: string) => Map<string, Field> | undefined
}

/** The `status:` value in a page's front matter, or undefined. */
export function statusIn(text: string): string | undefined {
  const fields = frontMatter(text)
  return fields && normalizeFields(fields).get('status')?.value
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

/** Ignore the same vocabulary in a fields-file entry as in front matter. */
function entryContent(entry: unknown): string {
  if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) return JSON.stringify(entry ?? null)
  return JSON.stringify(Object.fromEntries(Object.entries(entry).filter(([key]) => !vocabulary.has(key))))
}

/** The view from the merge base: `before` reads a file there, `now` is the fields file (StandardSettings.fields) at
 * the head and `head` reads a file at the head; `settings` names the fields file and the root pages. */
export function baseView(changed: readonly string[], before: (file: string) => string, now: string,
  head: (file: string) => string, settings: Pick<StandardSettings, 'fields' | 'rootPages'>): BaseView {
  const { fields, rootPages } = settings
  const old = rootEntries(before(fields))
  const current = rootEntries(now)
  const configChanged = changed.includes(fields)
  const edited = !configChanged ? [] : rootPages.filter(page =>
    entryContent(old[page]) !== entryContent(current[page]))
  const statusOnly = !configChanged ? [] : rootPages.filter(page => !edited.includes(page) &&
    JSON.stringify(old[page] ?? null) !== JSON.stringify(current[page] ?? null))
  const priorEntry = (doc: string) => {
    const entry = old[doc]
    return isObject(entry) ? normalizeFields(sidecarFields(entry, () => {})) : undefined
  }
  // Only a changed page or fields entry can lose coverage. Avoid a git lookup for every page on every PR.
  const touched = new Set([...changed, ...edited, ...statusOnly])
  const previous = (doc: string) => {
    if (!touched.has(doc)) return undefined
    if (rootPages.includes(doc)) return priorEntry(doc)
    const raw = frontMatter(before(doc))
    return raw && normalizeFields(raw)
  }
  return { edited, statusOnly, changedContent: doc => contentOf(before(doc)) !== contentOf(head(doc)),
    previous, status: doc => rootPages.includes(doc) ? priorEntry(doc)?.get('status')?.value : statusIn(before(doc)) }
}

/** Each doc current at the head or at the merge base (the stricter of the two) whose described paths the change
 * touches, when the change neither changes the doc's content (for a root page, its config entry beyond the status)
 * nor the body confirms it by name. `confirmed` lists what the body re-confirmed, `drafts` the draft docs the change
 * touches but does not require, `cosmetic` the required docs the change touches only in spacing, status, comments or
 * invisible characters (for a root page, also an entry changed only in its status), and `unused` counts the body's
 * `docs-confirmed:` lines that confirmed nothing (no doc, or a doc not required), all for the log. */
export function scopeProblems(changed: readonly string[], docs: readonly ScopedDoc[], body: string,
  base: BaseView = { edited: [], statusOnly: [], status: () => undefined, changedContent: () => true }):
  { problems: DocsViolation[]; confirmed: string[]; drafts: string[]; cosmetic: string[]; unused: number } {
  const confirmations = confirmedDocs(body)
  const problems: DocsViolation[] = []
  const confirmed: string[] = []
  const drafts: string[] = []
  const cosmetic: string[] = []
  for (const { doc, line, describes, status, loss } of docs) {
    // A real edit cannot confirm the removal of its own check or of a path from scope.
    if (loss) {
      if (confirmations.has(doc)) confirmed.push(doc)
      else problems.push({ rule: 'DOCS-scope', file: doc, line,
        message: `${loss}: add the line "docs-confirmed: ${doc}" to the pull request body` })
      continue
    }
    if (base.edited.includes(doc)) continue
    const edited = changed.includes(doc) || base.statusOnly.includes(doc)
    if (changed.includes(doc) && base.changedContent(doc)) continue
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
    const shown = touched.slice(0, 3).map(logSafe).join(', ') +(touched.length > 3 ? ` and ${touched.length - 3} more` : '')
    if (edited) cosmetic.push(doc)
    const not = edited ? `the doc has ${COSMETIC}, which does not count` : 'not the doc'
    problems.push({ rule: 'DOCS-scope', file: doc, line,
      message: `this pull request changes what the doc describes (${shown}) but ${not}: update it, or add the line "docs-confirmed: ${doc}" to the pull request body and push a commit (editing the body does not re-run CI, and a re-run reads the old body)` })
  }
  // Every confirmation-shaped line that confirmed no doc the change required: a bare line, a doc not in scope, a doc
  // the change does not touch, or a repeat. Only the count is logged, never the body's text.
  const unused = confirmationLines(body) - confirmed.length
  return { problems, confirmed, drafts, cosmetic, unused }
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

/** The text of `file` at commit `at`, or '' when the file does not exist there (an added page). Any other git failure
 * (an unknown commit, a broken repository) throws: it must not read as a missing file. */
export function fileAt(repo: string, at: string, file: string): string {
  if (!COMMIT.test(at)) throw new Error('expected a 40-digit commit id')
  const git = (args: string[]) => {
    const run = spawnSync('git', [...GIT, ...args], { cwd: repo, encoding: 'utf8', env: gitEnv() })
    if (run.error) throw run.error
    if (run.status !== 0) throw new Error(`git ${args[0] ?? ''} at ${at} failed: ${run.stderr.trim()}`)
    return run.stdout
  }
  // ls-tree lists nothing for a path the commit does not hold, and fails only on a bad commit or repository.
  if (!git(['ls-tree', '-z', '--full-tree', at, '--', file])) return ''
  return git(['show', '--no-textconv', `${at}:${file}`])
}

/** A run line the pull request adds or changes, and for `npm run` the package script it expands to. */
export type RunLine = { doc: string; line: number; text: string; script?: string }

/** The `doc:run` lines of the checkout's guides that the pull request adds or changes: in each changed guide, the
 * lines its merge-base version (`before`) does not hold as often; when package.json changes, also every `npm run`
 * line, since its script may have changed under it. */
export function guideRunLines(repo: string, plugin: DocsPlugin, changed: readonly string[], before: (file: string) => string): RunLine[] {
  const scripts = packageScripts(repo)
  const packageChanged = changed.includes('package.json')
  const lines: RunLine[] = []
  const byDoc = new Map<string, ReturnType<typeof guideSteps>>()
  for (const step of guideSteps(repo, plugin).filter(step => step.role === 'run')) byDoc.set(step.doc, [...byDoc.get(step.doc) ?? [], step])
  for (const [doc, steps] of byDoc) {
    const old = new Map<string, number>()
    if (changed.includes(doc)) {
      for (const step of readGuide(repo, plugin, doc, before(doc), 'draft').steps) {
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
        const script = npm === undefined ? undefined : scriptOf(scripts, npm)
        lines.push(script === undefined ? { doc, line, text } : { doc, line, text, script })
      }
    }
  }
  return lines
}

/** The log lines for `guideRunLines`: a heading, then one line per run line, with control characters shown as `?`
 * so a command written in Markdown cannot start a new log line (and with it a workflow command). */
export function runLinesReport(lines: readonly RunLine[]): string[] {
  const safe = logSafe
  const heading = 'DOCS guide steps this pull request runs (added or changed doc:run lines; the Tests step runs each as written):'
  if (!lines.length) return [heading + ' none']
  return [heading, ...lines.map(({ doc, line, text, script }) =>
    `DOCS run ${safe(doc)}:${line}: ${safe(text)}` + (script === undefined ? '' : ` (package script: ${safe(script)})`))]
}

/** Kit 0.1.1 part 2 (issue #315; security review S1, section 3, item 5): the interpreter the Tests step may start and
 * the commands it runs for generated blocks, as the config gives them, so the review of every pull request sees them.
 * Nothing when the config has neither (the lines a config without them prints do not change). */
export function programsReport(settings: StandardSettings): string[] {
  const lines: string[] = []
  const python3 = settings.interpreters?.python3
  if (python3) {
    lines.push(`DOCS interpreter python3: ${logSafe(python3.path)}, real path ${logSafe(python3.realPath)}, ${logSafe(python3.version)}, ` +
      `started with ${INTERPRETER_FLAGS.join(' ')}, scripts under ${python3.runRoots.map(logSafe).join(', ')}; checked before every run`)
  }
  for (const [name, { command, timeout }] of Object.entries(settings.generatedCommands ?? {})) {
    lines.push(`DOCS generated-block command ${logSafe(name)}: ${logSafe(command)} (timeout ${timeout} s; the Tests step runs it for each block)`)
  }
  return lines
}

/** Only regular files at the PR head can retain a claim. Do not pass names from the inventory as git pathspecs. */
function regularFilesAt(repo: string, at: string): Set<string> {
  if (!COMMIT.test(at)) throw new Error('expected a 40-digit commit id')
  // The full listing can exceed spawnSync's default 1 MiB even for a small inventory.
  const options = { cwd: repo, encoding: 'utf8' as const, env: gitEnv(), maxBuffer: 64 * 1024 * 1024 }
  const run = spawnSync('git', [...GIT, 'ls-tree', '-rz', '--full-tree', at], options)
  if (run.error) throw run.error
  if (run.status !== 0) throw new Error(`git ls-tree at ${at} failed: ${run.stderr.trim()}`)
  const files = new Set<string>()
  for (const entry of run.stdout.split('\0')) {
    if (entry.startsWith('100')) files.add(entry.slice(entry.indexOf('\t') + 1))
  }
  return files
}

/** #352 M3: compare declarations, independent of edits to the page or its markers. A retained claim
 * outside the head's standard page set no longer holds the page either. */
function claimRemovals(repo: string, at: string, before: (file: string) => string,
  previous: string, body: string, lines: string[]): DocsViolation[] {
  const text = fileAt(repo, at, CONFIG_FILE)
  const config = text ? parseKitConfig(repo, text) : undefined
  const file = config?.standard?.inventory
  const old = new CheckInventory(repo, previous, undefined, before(previous))
  const current = file ? new CheckInventory(repo, file, undefined, fileAt(repo, at, file)) : undefined
  const problems: DocsViolation[] = []
  const fail = (file: string, message: string) =>
    problems.push({ rule: 'DOCS-scope', file: logSafe(file), line: 1, message: '[DOCS-scope] ' + logSafe(message) })
  if (!file) fail(CONFIG_FILE, 'this pull request removes standard.inventory')
  for (const issue of [...old.violations, ...(current?.violations ?? [])]) {
    fail(issue.file, 'cannot compare inventory claims: ' + issue.message)
  }
  const files = current && regularFilesAt(repo, at)
  const sidecar = new Set(config?.standard ? fieldPagesOf(config.standard) : [])
  const covered = (page: string) => files?.has(page) && (sidecar.has(page) ||
    (config?.pages.include.some(pattern => pathMatches(pattern, page)) &&
      !config.pages.exclude.some(pattern => pathMatches(pattern, page))))
  const confirmations = new Map<string, number>()
  for (const line of body.split(/\r?\n/)) confirmations.set(line, (confirmations.get(line) ?? 0) + 1)
  for (const { page, check, target } of old.declarations()) {
    if (current?.declares(page, check, target) && covered(page)) continue
    const line = `docs-claim-removed: ${page} ${check} ${target}`
    const count = confirmations.get(line) ?? 0
    if (count) {
      confirmations.set(line, count - 1)
      lines.push(`DOCS scope: removed claim confirmed in the pull request body: ${logSafe(line)}`)
    } else fail(page, `removed claim: add the exact line "${line}" to the pull request body`)
  }
  return problems
}

/** Everything this step checks on one pull request in `repo` (a checkout with both commits), with the repository's
 * plugin: the log lines and the exit code. Issue #286: it also holds docs/decisions-log.md append-only from the merge
 * base to the head (decisions-ledger.ts, rule DOCS-append-only). */
export function pullRequestReport(repo: string, plugin: DocsPlugin, pr: { base: string; head: string; body: string }): { lines: string[]; exitCode: number } {
  const lines: string[] = []
  const settings = standardSettingsOf(repo)
  const changed = changedFiles(repo, pr.base, pr.head)
  const start = mergeBase(repo, pr.base, pr.head)
  // The guide, coverage and cosmetic-edit checks can all request the same merge-base page.
  const originals = new Map<string, string>()
  const before = (file: string) => {
    const text = originals.get(file) ?? fileAt(repo, start, file)
    originals.set(file, text)
    return text
  }
  lines.push(...runLinesReport(guideRunLines(repo, plugin, changed, before)))
  lines.push(...programsReport(settings))
  // Kit 0.1.1 part 1 (issue #312): a nested page whose fields live in the fields file is read as a root page is.
  const head = (file: string) => fileAt(repo, pr.head, file)
  const base = baseView(changed, before, readFileSync(path.join(repo, settings.fields), 'utf8'),
    head, { fields: settings.fields, rootPages: fieldPagesOf(settings) })
  const docs = scopedDocs(repo, base.previous)
  const { problems, confirmed, drafts, cosmetic, unused } = scopeProblems(changed, docs, pr.body, base)
  // Read the old paths before a config change can redirect or disable either comparison.
  const config = parseJson(before(CONFIG_FILE) || '{}')
  const prior = isObject(config) && isObject(config.standard) ? config.standard : {}
  if ('inventory' in prior) {
    const file = standardFilePath('inventory', prior.inventory)
    problems.push(...claimRemovals(repo, pr.head, before, file, pr.body, lines))
  }
  for (const doc of confirmed) {
    const loss = docs.find(page => page.doc === doc)?.loss
    lines.push(`DOCS scope: ${logSafe(doc)} re-confirmed in the pull request body` + (loss ? `: ${loss}` : ''))
  }
  for (const doc of drafts) lines.push(`DOCS scope: ${doc} describes a changed path; draft, not required`)
  for (const doc of cosmetic) lines.push(`DOCS scope: ${doc} has ${COSMETIC}; that does not count as updating it`)
  if (unused > 0) lines.push(`DOCS scope: ${unused} docs-confirmed: line(s) in the body confirmed nothing (no doc named, or not a doc this pull request requires)`)
  for (const { file, line, message } of problems) lines.push(`DOCS ${file}:${line}: ${message}`)
  lines.push(`DOCS scope: ${problems.length} problem(s), ${confirmed.length} re-confirmed, ${drafts.length} draft(s) not required, ${changed.length} changed path(s), ${docs.length} scoped doc(s)`)
  const compare = (oldFile: string, file: string, check: (before: string, after: string) => DocsViolation[]) =>
    check(before(oldFile), head(file))
  const ledger = compare(LOG, LOG, appendOnlyProblems)
  for (const { file, line, message } of ledger) lines.push(`DOCS ${file}:${line}: ${message}`)
  lines.push(`DOCS decisions log: ${ledger.length} problem(s); rows are only appended, and an existing row only gains a supersession marker`)
  // A PR can move the log or remove its config in the same commit that changes its rows.
  const previous = 'rulings' in prior ? rulingsPath(prior.rulings) : undefined
  const file = settings.rulings ?? previous
  const rulings = file ? compare(previous ?? file, file, (before, after) => rulingAppendProblems(file, before, after)) : []
  for (const finding of rulings) lines.push(`DOCS ${file}:${finding.line}: [${finding.rule}] ${finding.message}`)
  return { lines, exitCode: problems.length || ledger.length || rulings.length ? 1 : 0 }
}

/** The report for the GitHub event in `eventFile` (in CI, `$GITHUB_EVENT_PATH`): a pull request's report, or a note for
 * an event that is not one (a push to main), which checks nothing. */
export function eventReport(repo: string, plugin: DocsPlugin, eventFile: string): { lines: string[]; exitCode: number } {
  const pr = pullRequestOf(JSON.parse(readFileSync(eventFile, 'utf8')))
  return pr ? pullRequestReport(repo, plugin, pr) : { lines: ['DOCS scope: not a pull request, nothing to check'], exitCode: 0 }
}
