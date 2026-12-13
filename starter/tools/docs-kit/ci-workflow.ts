// The CI workflow, read and never run or written (Docs Standard slices 2a and 3d, issues #244 and #258; moved here from
// docs-standard.ts for issue #282): its steps by job with their names and whether each is live, the `run:` of each
// live step, and the simple commands those scripts run. standard.ts matches a guide's doc:ci lines and a generated
// reference's --check against these; the pilot's docs-generators.ts lists the steps on the verification README.
// Build step C2 (issue #298): moved into the docs kit from tools/verify; it imports nothing.
// Build step C3 (issue #300): it also reads the workflow's `on:` block (triggerGap), so a workflow that does not run on
// every pull request, such as one with a `paths:` filter, keeps no doc true.
// Plain Node, no package (ADR 0002).

/** Rules CI runs report-only (ci.yml, issues #195-#200): they cannot be what keeps a current decision true. Issue #286:
 * DOCS-decisions is not one any more; its step still reports only, but the Tests step fails on its findings (the
 * decisions log's decision-ledger check runs decisions.ts's check). */
export const REPORT_ONLY_RULES = ['DOCS-frontmatter', 'DOCS-links', 'DOCS-generated', 'DOCS-line-numbers',
  'DOCS-freshness', 'DOCS-diagrams']

/** A step or job that may not run, or may fail without failing the run: any `if:` or `continue-on-error:` at all.
 * Expressions are not evaluated (`${{ false && true }}`, `github.event_name == 'never'`), so none is trusted. */
function inactive(keys: Map<string, string>): boolean {
  return keys.has('if') || keys.has('continue-on-error')
}

/** The keys of one block level, and whether a line at that level is not a plain `key:` the reader reads (security
 * review S1, issue #304, finding M1(a)): a quoted key (`"if": false`), a complex key (`? if`), a flow mapping, an alias,
 * a `key:value` scalar or a line less deep than the level. Such a level is not read, so what it holds counts as not
 * running: a step or job with one is not live. */
type Keys = { keys: Map<string, string>; unread: boolean }

/** A plain key and its value, as the reader reads a key. */
const PLAIN_KEY = /^([A-Za-z_][A-Za-z0-9_-]*):(?:\s+(.*))?$/

const indentOf = (line: string) => line.length - line.trimStart().length
const meaningfulLine = (line: string) => line.trim() !== '' && !line.trimStart().startsWith('#')

/** The end of the block that starts at `start`: the next meaningful line at `depth` or less. Read from `start` on, so
 * the reader stays linear in the workflow's length (security review S1, finding L3). */
function blockEndIn(lines: readonly string[], start: number, depth: number): number {
  for (let index = start + 1; index < lines.length; index++) {
    const line = lines[index] ?? ''
    if (meaningfulLine(line) && indentOf(line) <= depth) return index
  }
  return lines.length
}

/** The first line in [from, to) that `test` accepts, or -1. */
function lineIn(lines: readonly string[], from: number, to: number, test: (line: string) => boolean): number {
  for (let index = Math.max(from, 0); index < Math.min(to, lines.length); index++) if (test(lines[index] ?? '')) return index
  return -1
}

/** The indentation of the first meaningful line in [from, to), or 0. */
function firstDepthIn(lines: readonly string[], from: number, to: number): number {
  const at = lineIn(lines, from, to, meaningfulLine)
  return at < 0 ? 0 : indentOf(lines[at] ?? '')
}

/** The shell GitHub runs a step's `run:` with is read only when it is absent or exactly `bash` (security review S1,
 * finding M1(b)): both run the script with `-e`, so a failing command fails the step. Any other `shell:` is not read
 * (`cat {0}` prints the script, `bash {0}` ignores a failure, `python` runs another language, `true` runs nothing). */
const READ_SHELL = 'bash'

/** A live step's `run:`: its job, its script (a one-line value, or the body of a `run: |` block with the block's
 * indentation removed), the line the script starts on, the working directory it starts in (`.` for the repository
 * root) and the environment the workflow, the job and the step set. */
export type LiveStep = { job: string; script: string; block: boolean; line: number; cwd: string; env: Map<string, string> }

const unquote = (value: string) => value.trim().replace(/^(['"])(.*)\1$/, '$2')
/** A `key: value` value as YAML reads it, quotes and a trailing ` # comment` removed: a quoted value is the text inside
 * its quotes (`"Gate #1"` is `Gate #1`), a plain one ends before ` #` (`x@sha # v6` is `x@sha`), and a value that is
 * only a comment (`on:  # triggers`) is empty (build step C4, review L4 of PR #301). Read with one search, so it cannot
 * backtrack. */
function withoutComment(value: string): string {
  const text = value.trim()
  if (text.startsWith('#')) return ''
  const quote = text[0] === '"' || text[0] === "'" ? text[0] : ''
  const close = quote ? text.indexOf(quote, 1) : -1
  if (close > 0) return text.slice(1, close)
  const comment = text.search(/\s#/)
  return comment < 0 ? text : text.slice(0, comment).trimEnd()
}

/** A working directory as the guide's `cwd=` writes it: relative, no `./`, no trailing `/`, `.` for the root. */
function normalCwd(value: string): string {
  const trimmed = unquote(value).replace(/^(?:\.\/)+/, '').replace(/\/+$/, '')
  return trimmed === '' ? '.' : trimmed
}

/** One step of a workflow, in file order: its job and the job's `name:`, its own `name:` and `uses:` (as written,
 * without the comment after them), whether it is live (neither it nor its job has an `if:` or a
 * `continue-on-error:`, and every job its job `needs:` is live and in the workflow), and its `run:` when it has one that is not folded (`run: >`). */
export type WorkflowStep = { job: string; jobName: string | undefined; name: string | undefined; uses: string | undefined
  live: boolean; run: LiveStep | undefined }

/** The keys a `pull_request` trigger may hold, and a `push` trigger. */
const PULL_REQUEST_KEYS = ['types', 'branches', 'branches-ignore', 'paths', 'paths-ignore']
const PUSH_KEYS = ['branches', 'branches-ignore', 'tags', 'tags-ignore', 'paths', 'paths-ignore']
/** The activity types GitHub runs a `pull_request` workflow for when it names none: a pull request opened, pushed to
 * and reopened. A `types:` list must keep all three. */
const DEFAULT_TYPES = ['opened', 'synchronize', 'reopened']
const TOP_KEY = /^([A-Za-z_][A-Za-z0-9_-]*):(.*)$/
const ON_KEY = /^(?:on|"on"|'on'):(?:[ \t].*)?$/

/** A flow list `[a, 'b']` as its items, or undefined for any other value. */
function flowList(value: string): string[] | undefined {
  const inner = /^\[(.*)\]$/.exec(value)?.[1]
  return inner === undefined ? undefined : inner.split(',').map(unquote).filter(Boolean)
}

/** Build step C3 (issue #300; claude-3 docs/plans/2026-12-12-docs-standard-kit.md, section 9, "path-filtered
 * workflows"): why the workflow's live steps do not run on every pull request, read from its `on:` block, or undefined
 * when they do. They do when the workflow has a `pull_request` trigger with no `paths:`, `paths-ignore:`, `branches:`
 * or `branches-ignore:` filter and, if it names `types:`, at least opened, synchronize and reopened; and its `push`
 * trigger, if any, has no `paths:` or `paths-ignore:` filter. Only the pull request is required: a workflow without
 * `push`, or whose `push` names only tags or other branches, keeps a page current all the same, because every change
 * reaches main through a pull request that ran the steps (build step C4, review L3 of PR #301: a push trigger's
 * `branches:` and `tags:` are not read). An event named twice in the block is refused, since YAML would keep only
 * one of them (review L3). Any other form, an unknown key or a flow mapping, is not read, so it counts as not running:
 * the reader fails closed. Read only, never evaluated. */
export function triggerGap(text: string): string | undefined {
  const lines = text.split(/\r?\n/)
  const indent = indentOf
  const meaningful = meaningfulLine
  const blockEnd = (start: number, depth: number) => blockEndIn(lines, start, depth)
  const firstDepth = (from: number, to: number) => firstDepthIn(lines, from, to)
  const found = lines.flatMap((line, index) => ON_KEY.test(line) ? [index] : [])
  if (found.length !== 1) return found.length ? 'it has more than one on: key' : 'it has no on: block'
  const at = found[0] ?? 0
  const head = lines[at] ?? ''
  const value = withoutComment(head.slice(head.indexOf(':') + 1))
  /** Each event, with its filter keys and their values. */
  const events = new Map<string, Map<string, string[]>>()
  if (value) {
    const names = flowList(value) ?? (/^[a-z_]+$/.test(value) ? [value] : undefined)
    if (!names) return `its on: value is not read: ${value}`
    for (const name of names) {
      if (events.has(name)) return `its on: block names ${name} twice`
      events.set(name, new Map())
    }
  } else {
    const end = blockEnd(at, 0)
    const depth = firstDepth(at + 1, end)
    for (let index = at + 1; index < end; index++) {
      const line = lines[index] ?? ''
      if (!meaningful(line) || indent(line) !== depth) continue
      const item = line.trim()
      if (item.startsWith('- ')) {
        const listed = unquote(withoutComment(item.slice(2)))
        if (events.has(listed)) return `its on: block names ${listed} twice`
        events.set(listed, new Map())
        continue
      }
      const [, event, rest = ''] = TOP_KEY.exec(item) ?? []
      if (!event) return `its on: block holds a line that is not read: ${item}`
      if (events.has(event)) return `its on: block names ${event} twice`
      const own = withoutComment(rest)
      const filters = new Map<string, string[]>()
      events.set(event, filters)
      // Only the two triggers that decide are read further; another event (schedule, workflow_dispatch) adds none.
      if (own === '{}' || own === 'null' || own === '~' || (event !== 'pull_request' && event !== 'push')) continue
      if (own) return `its ${event} trigger is not read: ${own}`
      const eventEnd = blockEnd(index, depth)
      const inner = firstDepth(index + 1, eventEnd)
      for (let key = index + 1; key < eventEnd; key++) {
        const entry = lines[key] ?? ''
        if (!meaningful(entry) || indent(entry) !== inner) continue
        const [, name, after = ''] = TOP_KEY.exec(entry.trim()) ?? []
        if (!name) return `its ${event} trigger holds a line that is not read: ${entry.trim()}`
        const shown = withoutComment(after)
        const list = shown ? flowList(shown) ?? [unquote(shown)] : lines.slice(key + 1, blockEnd(key, inner)).filter(meaningful)
          .map(item => unquote(withoutComment(item.trim().replace(/^-\s*/, ''))))
        filters.set(name, list)
      }
    }
  }
  const pullRequest = events.get('pull_request')
  if (!pullRequest) return 'it has no pull_request trigger'
  for (const key of pullRequest.keys()) {
    if (!PULL_REQUEST_KEYS.includes(key)) return `its pull_request trigger holds ${key}:, which is not read`
    if (key !== 'types') return `its pull_request trigger has a ${key}: filter`
  }
  const types = pullRequest.get('types')
  const leftOut = types ? DEFAULT_TYPES.filter(type => !types.includes(type)) : []
  if (leftOut.length) return `its pull_request types leave out ${leftOut.join(', ')}`
  for (const key of events.get('push')?.keys() ?? []) {
    if (!PUSH_KEYS.includes(key)) return `its push trigger holds ${key}:, which is not read`
    if (key === 'paths' || key === 'paths-ignore') return `its push trigger has a ${key}: filter`
  }
  return undefined
}

/** The `run:` of every live step of the workflow: steps that, like their job, carry no `if:` and no
 * `continue-on-error:` of any value. Read only, never written. */
export function liveSteps(text: string): LiveStep[] {
  return workflowSteps(text).flatMap(step => step.live && step.run ? [step.run] : [])
}

/** Every step of the workflow, live or not. Reads the block structure by indentation. Read only, never written. */
export function workflowSteps(text: string): WorkflowStep[] {
  const lines = text.split(/\r?\n/)
  const indent = indentOf
  const meaningful = meaningfulLine
  /** The `key: value` pairs at exactly `depth` in lines [from, to), skipping deeper (nested or block) lines; unread
   * when a line at `depth` is not a plain key, or a meaningful line is less deep than `depth` (finding M1(a)). */
  function keysAt(from: number, to: number, depth: number, first?: string): Keys {
    const keys = new Map<string, string>()
    let unread = false
    const add = (entry: string) => {
      const [, key, value = ''] = PLAIN_KEY.exec(entry) ?? []
      if (!key) unread = true
      else if (!keys.has(key)) keys.set(key, value.trim())
    }
    if (first) add(first)
    for (let index = from; index < to; index++) {
      const line = lines[index] ?? ''
      if (!meaningful(line)) continue
      if (indent(line) === depth) add(line.trim())
      else if (indent(line) < depth) unread = true
    }
    return { keys, unread }
  }
  const blockEnd = (start: number, depth: number) => blockEndIn(lines, start, depth)
  const firstDepth = (from: number, to: number) => firstDepthIn(lines, from, to)
  /** The pairs nested under `key:` at `depth` in lines [from, to) (`env:`, `defaults:`), or none. */
  function nested(from: number, to: number, depth: number, key: string): { pairs: Keys; from: number; to: number; depth: number } {
    const pattern = new RegExp(`^\\s*${key}:\\s*(?:#.*)?$`)
    const at = lineIn(lines, from, to, line => meaningful(line) && indent(line) === depth && pattern.test(line))
    if (at < 0) return { pairs: { keys: new Map(), unread: false }, from: 0, to: 0, depth: 0 }
    const end = blockEnd(at, depth)
    const inner = firstDepth(at + 1, end)
    return { pairs: keysAt(at + 1, end, inner), from: at + 1, to: end, depth: inner }
  }
  /** What `defaults: run:` sets at one level whose keys are `level` (lines [from, to) at `depth`): its shell and working
   * directory, or unread when it is written in a form the reader does not read, such as a flow mapping or a quoted key
   * (finding M1(b)). */
  function runDefaults(level: Keys, from: number, to: number, depth: number): { shell: string | undefined; cwd: string | undefined; unread: boolean } {
    const none = { shell: undefined, cwd: undefined, unread: false }
    if (!level.keys.has('defaults')) return none
    if (withoutComment(level.keys.get('defaults') ?? '')) return { ...none, unread: true }
    const defaults = nested(from, to, depth, 'defaults')
    if (defaults.pairs.unread) return { ...none, unread: true }
    if (!defaults.pairs.keys.has('run')) return none
    if (withoutComment(defaults.pairs.keys.get('run') ?? '')) return { ...none, unread: true }
    const run = nested(defaults.from, defaults.to, defaults.depth, 'run').pairs
    const shell = run.keys.get('shell')
    return { shell: shell === undefined ? undefined : withoutComment(shell), cwd: run.keys.get('working-directory'), unread: run.unread }
  }
  /** The jobs `needs:` names at `depth` in lines [from, to): one name, a flow list `[a, b]` or a block list. */
  function needsOf(from: number, to: number, depth: number): string[] {
    const at = lineIn(lines, from, to, line => meaningful(line) && indent(line) === depth && line.trimStart().startsWith('needs:'))
    if (at < 0) return []
    const value = withoutComment((lines[at] ?? '').trimStart().slice('needs:'.length))
    if (value) return value.replace(/^\[/, '').replace(/\]$/, '').split(',').map(unquote).filter(Boolean)
    return lines.slice(at + 1, blockEnd(at, depth)).filter(meaningful)
      .map(line => withoutComment(line.trimStart().replace(/^-\s*/, ''))).filter(Boolean)
  }
  /** Each job's own liveness (no `if:` or `continue-on-error:`) and the jobs it needs. */
  const jobs = new Map<string, { live: boolean; needs: string[] }>()
  const steps: WorkflowStep[] = []
  const jobsAt = lineIn(lines, 0, lines.length, line => /^jobs:\s*(?:#.*)?$/.test(line))
  if (jobsAt < 0) return steps
  // Finding M1(a): a top-level line that is not a plain key (the `on:` key may be quoted, as triggerGap reads it) is not
  // read, so no step of the workflow is live.
  const topUnread = lines.some(line => meaningful(line) && indent(line) === 0 && !PLAIN_KEY.test(line.trim()) && !ON_KEY.test(line))
  const top = keysAt(0, lines.length, 0)
  const workflowEnv = nested(0, lines.length, 0, 'env').pairs.keys
  const workflowRun = runDefaults(top, 0, lines.length, 0)
  const jobsEnd = blockEnd(jobsAt, 0)
  const jobDepth = firstDepth(jobsAt + 1, jobsEnd)
  for (let job = jobsAt + 1; job < jobsEnd; job++) {
    const header = lines[job] ?? ''
    if (!meaningful(header) || indent(header) !== jobDepth) continue
    const jobId = header.trim().replace(/:.*$/, '')
    const jobEnd = blockEnd(job, jobDepth)
    const bodyDepth = firstDepth(job + 1, jobEnd)
    const jobKeys = keysAt(job + 1, jobEnd, bodyDepth)
    const jobRun = runDefaults(jobKeys, job + 1, jobEnd, bodyDepth)
    // A job header that is not a plain `id:` alone (a quoted id, a flow mapping) is not read either.
    const headerRead = /^[A-Za-z_][A-Za-z0-9_-]*:\s*(?:#.*)?$/.test(header.trim())
    const jobLive = headerRead && !topUnread && !jobKeys.unread && !inactive(jobKeys.keys) && !workflowRun.unread && !jobRun.unread
    jobs.set(jobId, { live: jobLive, needs: needsOf(job + 1, jobEnd, bodyDepth) })
    const jobName = jobKeys.keys.has('name') ? withoutComment(jobKeys.keys.get('name') ?? '') : undefined
    const jobEnv = nested(job + 1, jobEnd, bodyDepth, 'env').pairs.keys
    const jobCwd = jobRun.cwd ?? workflowRun.cwd
    const stepsAt = lineIn(lines, job + 1, jobEnd, line => indent(line) === bodyDepth && /^\s*steps:\s*$/.test(line))
    if (stepsAt < 0) continue
    const stepsEnd = blockEnd(stepsAt, bodyDepth)
    const itemDepth = firstDepth(stepsAt + 1, stepsEnd)
    for (let step = stepsAt + 1; step < stepsEnd; step++) {
      const item = lines[step] ?? ''
      if (!meaningful(item) || indent(item) !== itemDepth || !/^\s*-(?:\s|$)/.test(item)) continue
      const stepEnd = blockEnd(step, itemDepth)
      // The step's keys start where the text after `- ` starts (`-   run:` puts them deeper), or on the next line.
      const after = item.trimStart().replace(/^-\s*/, '')
      const first = after.startsWith('#') ? '' : after.trimEnd()
      const keyDepth = first ? item.length - after.length : firstDepth(step + 1, stepEnd)
      const keys = keysAt(step + 1, stepEnd, keyDepth, first)
      const run = keys.keys.get('run')
      // Finding M1(b): a run step is live only when every shell: that applies to it, the step's, the job's and the
      // workflow's defaults, is absent or exactly bash.
      const stepShell = keys.keys.has('shell') ? withoutComment(keys.keys.get('shell') ?? '') : undefined
      const shellRead = [stepShell, jobRun.shell, workflowRun.shell].every(shell => shell === undefined || shell === READ_SHELL)
      const entry: WorkflowStep = { job: jobId, jobName, live: jobLive && !keys.unread && !inactive(keys.keys) && (run === undefined || shellRead),
        run: undefined, name: keys.keys.has('name') ? withoutComment(keys.keys.get('name') ?? '') : undefined,
        uses: keys.keys.has('uses') ? withoutComment(keys.keys.get('uses') ?? '') : undefined }
      steps.push(entry)
      if (!run || run.startsWith('>')) continue
      const env = new Map([...workflowEnv, ...jobEnv, ...nested(step + 1, stepEnd, keyDepth, 'env').pairs.keys]
        .map(([key, value]) => [key, unquote(value)]))
      const cwd = normalCwd(keys.keys.get('working-directory') ?? jobCwd ?? '.')
      if (!/^\|[-+]?\s*(?:#.*)?$/.test(run)) {
        entry.run = { job: jobId, script: unquote(run), block: false, line: step + 1, cwd, env }
        continue
      }
      // A literal block: the lines after `run: |` that are deeper than its key, blank lines included.
      const runAt = /^\s*-\s+run:/.test(item) ? step
        : lineIn(lines, step + 1, stepEnd, line => indent(line) === keyDepth && /^\s*run:/.test(line))
      let end = runAt + 1
      while (end < lines.length && ((lines[end] ?? '').trim() === '' || indent(lines[end] ?? '') > keyDepth)) end++
      const body = lines.slice(runAt + 1, end)
      const margin = indent(body.find(line => line.trim()) ?? '')
      entry.run = { job: jobId, script: body.map(line => line.slice(margin)).join('\n'), block: true, line: runAt + 2, cwd, env }
    }
  }
  // Review L1 (issue #282): a job that needs a job that is not live, or one the workflow lacks, may be skipped too.
  const resolvedLive = (id: string, path: readonly string[] = []): boolean => {
    const job = jobs.get(id)
    return job !== undefined && job.live && !path.includes(id) && job.needs.every(need => resolvedLive(need, [...path, id]))
  }
  for (const step of steps) step.live &&= resolvedLive(step.job)
  return steps
}

/** The one-line `run:` commands of the workflow's live steps. A generated reference's `--check` must be a step of its
 * own, so a command inside a multi-line `run: |` does not count here; liveCiCommands() reads those. */
export function liveRunSteps(text: string): string[] {
  return liveSteps(text).filter(step => !step.block).map(step => step.script)
}

/** One simple command of a shell script: its words with quotes removed (a `$VAR`, `${{ expression }}` or `$(...)`
 * kept as written) and the line it starts on (1-based, in the script). */
type ShellCommand = { words: string[]; line: number; guarded: boolean }

/** The simple commands of a bash script, read only as far as matching needs: quotes, backslash escapes and line
 * continuations, comments, `$(...)` and `${{ }}` kept whole, commands split at a newline, `;`, `&`, `&&`, `|` and
 * `||`, and here-document bodies skipped. It never evaluates anything. */
export function shellCommands(script: string): ShellCommand[] {
  const commands: ShellCommand[] = []
  let words: string[] = []
  let word: string | undefined
  let start = 1
  let line = 1
  const heredocs: string[] = []
  const endWord = () => {
    if (word !== undefined) {
      if (!words.length) start = line
      words.push(word)
    }
    word = undefined
  }
  /** The separator before the next command, and the one after each command read so far. */
  let before = ''
  const after: string[] = []
  const befores: string[] = []
  const endCommand = (separator = '\n') => {
    endWord()
    if (words.length) {
      commands.push({ words, line: start, guarded: false })
      befores.push(before)
      after.push(separator)
      before = separator
    } else if (separator !== '\n') before = separator
    words = []
  }
  /** The index after the `)` that closes a `$(` whose body starts at `at`. */
  const substitutionEnd = (at: number): number => {
    let depth = 1
    let index = at
    while (index < script.length) {
      const char = script[index]
      if (char === "'") index = script.indexOf("'", index + 1) < 0 ? script.length : script.indexOf("'", index + 1) + 1
      else if (char === '"') index = doubleQuoteEnd(index + 1)
      else if (char === '\\') index += 2
      else if (script.startsWith('$(', index)) index = substitutionEnd(index + 2)
      else {
        if (char === '(') depth++
        else if (char === ')' && --depth === 0) return index + 1
        index++
      }
    }
    return script.length
  }
  /** The index after the `"` that closes a double-quoted string whose body starts at `at`. */
  const doubleQuoteEnd = (at: number): number => {
    let index = at
    while (index < script.length && script[index] !== '"') {
      if (script[index] === '\\') index += 2
      else if (script.startsWith('$(', index)) index = substitutionEnd(index + 2)
      else if (script.startsWith('${{', index)) index = script.indexOf('}}', index) < 0 ? script.length : script.indexOf('}}', index) + 2
      else index++
    }
    return index + 1
  }
  let index = 0
  while (index < script.length) {
    const char = script[index] ?? ''
    if (char === '\n') {
      endCommand()
      line++
      index++
      // Here-document bodies: the lines up to each delimiter, in order.
      while (heredocs.length) {
        const delimiter = heredocs.shift()
        while (index < script.length) {
          const next = script.indexOf('\n', index)
          const text = script.slice(index, next < 0 ? script.length : next)
          index = next < 0 ? script.length : next + 1
          line++
          if (text.trim() === delimiter) break
        }
      }
    } else if (char === '\\') {
      if (script[index + 1] === '\n') line++
      else word = (word ?? '') + (script[index + 1] ?? '')
      index += 2
    } else if (char === "'") {
      const close = script.indexOf("'", index + 1)
      const body = script.slice(index + 1, close < 0 ? script.length : close)
      line += body.split('\n').length - 1
      word = (word ?? '') + body
      index = close < 0 ? script.length : close + 1
    } else if (char === '"') {
      const end = doubleQuoteEnd(index + 1)
      const body = script.slice(index + 1, end - 1).replace(/\\([$`"\\])/g, '$1').replace(/\\\n/g, '')
      line += script.slice(index, end).split('\n').length - 1
      word = (word ?? '') + body
      index = end
    } else if (script.startsWith('$(', index) || script.startsWith('${{', index)) {
      const end = char === '$' && script[index + 1] === '(' ? substitutionEnd(index + 2)
        : script.indexOf('}}', index) < 0 ? script.length : script.indexOf('}}', index) + 2
      line += script.slice(index, end).split('\n').length - 1
      word = (word ?? '') + script.slice(index, end)
      index = end
    } else if (char === '#' && word === undefined) {
      const next = script.indexOf('\n', index)
      index = next < 0 ? script.length : next
    } else if (char === '&' && (word?.endsWith('>') || word?.endsWith('<') || script[index + 1] === '>')) {
      // A redirection (`2>&1`, `>&2`, `&>file`), not a command separator.
      word = (word ?? '') + char
      index++
    } else if (char === ';' || char === '&' || char === '|') {
      const separator = script[index + 1] === char ? char + char : char
      endCommand(separator)
      index += separator.length
    } else if (/\s/.test(char)) {
      endWord()
      index++
    } else if (script.startsWith('<<', index) && word === undefined) {
      const heredoc = /^<<-?\s*(?:'([^']*)'|"([^"]*)"|([A-Za-z_][A-Za-z0-9_]*))/.exec(script.slice(index))
      if (heredoc) heredocs.push(heredoc[1] ?? heredoc[2] ?? heredoc[3] ?? '')
      else word = '<<'
      index += heredoc ? heredoc[0].length : 2
    } else {
      word = (word ?? '') + char
      index++
    }
  }
  endCommand()
  // Review L1 and L2: a command that may not run, or whose failure does not fail the step, is guarded: one after `&&`
  // or `||` (and the rest of its pipeline), one sent to the background with `&`, and one inside or opening a compound
  // command (`if`/`while`/`until`/`for`/`case` to `fi`/`done`/`esac`, `{ ...; }`, a subshell `( ... )` or a function
  // body). Guarded commands never stand for a guide's line.
  let keywords = 0
  let braces = 0
  let subshells = 0
  let stopped = false
  const functions = new Set<string>()
  /** The runner's variables (RUNNER_VARIABLES) this step's script has assigned or named so far. */
  const touched = new Set<string>()
  for (const [at, command] of commands.entries()) {
    const [first = '', ...rest] = command.words
    const last = command.words.at(-1) ?? ''
    const previous = commands[at - 1]
    const joined = befores[at] ?? ''
    const conditional = joined === '&&' || joined === '||' || (joined === '|' && previous?.guarded === true)
    const inside = keywords > 0 || braces > 0 || subshells > 0
    const opens = /^\(+/.exec(first)?.[0].length ?? 0
    const closes = subshells + opens > 0 && last.endsWith(')') && !last.includes('$(') ? /\)+$/.exec(last)?.[0].length ?? 0 : 0
    const compound = inside || opens > 0 || closes > 0 || COMPOUND_WORDS.has(first) || command.words.some(word =>
      word === '{' || word === '}' || word.endsWith('()'))
    if (COMPOUND_OPEN.has(first)) keywords++
    if (COMPOUND_CLOSE.has(first)) keywords = Math.max(0, keywords - 1)
    for (const word of [first, ...rest]) {
      if (word === '{') braces++
      else if (word === '}') braces = Math.max(0, braces - 1)
    }
    subshells = Math.max(0, subshells + opens - closes)
    command.guarded = conditional || compound || after[at] === '&' || stopped
    // Security review S1 (issue #304, finding M1(c)): after a command that may end the script, stop it failing on
    // error, or run code the reader does not see (`exit` but with a literal non-zero status, `exec`, `return`, `trap`,
    // `eval`, `source`, `.`, and `set` with anything but -e, -u, -x, -v or -o errexit/nounset/pipefail/xtrace/verbose),
    // every later command of the step is guarded. So is a command that calls a shell function the step defined (`node() { :; }`).
    // The program: the first word that is no assignment and no keyword or prefix before one (`then exit 0`, `(exit`,
    // and the condition of `if`, `elif`, `while` or `until`).
    const at0 = command.words.findIndex(word => !ASSIGNMENT.test(word) && !PREFIX_WORDS.has(word))
    const program = (command.words[at0] ?? '').replace(/^\(+/, '')
    if (functions.has(program)) command.guarded = true
    const args = command.words.slice(at0 + 1)
    if ((STOPPING.has(program) && !failingExit(program, args)) || (program === 'set' && !harmlessSet(args))) stopped = true
    // Re-review of PR #305 (the M1(c) remainder): what may change which program a later word runs, or run one the reader
    // cannot name, stops the reader too: a program word that is an expansion (`$CMD 0`, a backtick), alias, unalias,
    // shopt, hash and enable (STOPPING), and a change to PATH, IFS, BASH_ENV or ENV, standalone (`PATH=$PWD/bin`,
    // `PATH+=:x`) or through export, declare, typeset, local, readonly or unset. A command run with such a variable set
    // before it (`PATH=x node ...`) is guarded itself. One expansion is read: a path under a variable the runner sets
    // that the step has not touched (`"$RUNNER_TEMP/sdk/dotnet" build`), since a word with a `/` runs a file, never a
    // builtin, a function or an alias. Final re-review (probe P11): a program the reader cannot name is guarded itself
    // as well as what follows; a variable this command assigns in front of its program counts as touched already; the
    // path has no `.` or `..` segment; and a nameref (`declare -n`) or a builtin that writes a variable named by an
    // expansion or a runner variable (`printf -v "$x"`, `read`, `mapfile`, `readarray`, `getopts`) stops the reader.
    const prefix = command.words.slice(0, at0 < 0 ? command.words.length : at0)
    for (const word of prefix) if (RUNNER_VARIABLES.has(assignedName(word))) touched.add(assignedName(word))
    if (/[$`]/.test(program) && !runnerPath(program, touched)) {
      command.guarded = true
      stopped = true
    }
    if (writesVariable(program, args)) stopped = true
    for (const word of command.words) {
      const name = assignedName(word) || word
      if (RUNNER_VARIABLES.has(name)) touched.add(name)
    }
    const rebinds = prefix.some(word => SHELL_VARIABLES.has(assignedName(word)))
    if (rebinds && at0 < 0) stopped = true
    else if (rebinds) command.guarded = true
    if (SHELL_VARIABLES.has(assignedName(program))) stopped = true
    if (DECLARING.has(program) && args.some(arg => SHELL_VARIABLES.has(assignedName(arg) || arg))) stopped = true
    for (const [index, word] of command.words.entries()) {
      const name = word === '()' ? command.words[index - 1] : word.endsWith('()') ? word.slice(0, -2) : undefined
      if (name) functions.add(name.replace(/^\(+/, ''))
    }
    if (first === 'function' && rest[0]) functions.add(rest[0].replace(/\(\)$/, ''))
  }
  return commands
}

/** First words after which the reader does not trust the rest of a step (finding M1(c)). */
const STOPPING = new Set(['exit', 'exec', 'return', 'trap', 'eval', 'source', '.', 'alias', 'unalias', 'shopt', 'hash', 'enable'])
/** Words that may stand before a command's program: compound keywords (an `if`, `elif`, `while` or `until` condition
 * is a command too), negation and the builtins that run one. */
const PREFIX_WORDS = new Set(['if', 'elif', 'while', 'until', 'then', 'do', 'else', '!', '{', 'command', 'builtin', 'time'])
/** Variables that decide which program a word runs or how the shell reads the script. */
const SHELL_VARIABLES = new Set(['PATH', 'IFS', 'BASH_ENV', 'ENV'])
/** Variables the runner sets to its own folders, read as the start of a program's path. */
const RUNNER_VARIABLES = new Set(['RUNNER_TEMP', 'RUNNER_TOOL_CACHE', 'GITHUB_WORKSPACE'])
/** Whether a program word is `$NAME/<literal path>` or `${NAME}/<literal path>` for a runner variable the step has not
 * assigned or named (`touched`). */
function runnerPath(program: string, touched: ReadonlySet<string>): boolean {
  const [, plain, braced] = /^(?:\$([A-Za-z_][A-Za-z0-9_]*)|\$\{([A-Za-z_][A-Za-z0-9_]*)\})(?:\/[A-Za-z0-9._+-]+)+$/.exec(program) ?? []
  const name = plain ?? braced ?? ''
  const segments = program.split('/').slice(1)
  return RUNNER_VARIABLES.has(name) && !touched.has(name) && segments.every(segment => segment !== '.' && segment !== '..')
}

/** Builtins that write a variable they are given by name. */
const NAME_WRITERS = new Set(['read', 'mapfile', 'readarray', 'getopts'])
/** Whether a command may write a variable the reader cannot follow: a nameref (`declare`, `typeset` or `local` with
 * `-n`), or `printf -v`, `read`, `mapfile`, `readarray` or `getopts` whose target is an expansion or a runner
 * variable. Words from a redirection on are not targets. */
function writesVariable(program: string, args: readonly string[]): boolean {
  const end = args.findIndex(arg => /^[0-9]*[<>]/.test(arg))
  const words = end < 0 ? args : args.slice(0, end)
  const target = (word: string) => /[$`]/.test(word) || RUNNER_VARIABLES.has(word)
  if (['declare', 'typeset', 'local'].includes(program)) return words.some(word => /^-[A-Za-z]*n/.test(word))
  if (program === 'printf') {
    return words.some((word, index) => (word === '-v' && target(words[index + 1] ?? '')) || (/^-v./.test(word) && target(word.slice(2))))
  }
  return NAME_WRITERS.has(program) && words.some(word => !word.startsWith('-') && target(word))
}
/** Builtins that set, export or remove a variable. */
const DECLARING = new Set(['export', 'declare', 'typeset', 'local', 'readonly', 'unset'])
/** The variable a word `NAME=value` or `NAME+=value` assigns, or ''. */
const assignedName = (word: string): string => /^([A-Za-z_][A-Za-z0-9_]*)\+?=/.exec(word)?.[1] ?? ''
/** The `set -o` options that leave a step failing on error and running every command as written. */
const SAFE_SET_OPTIONS = new Set(['errexit', 'nounset', 'pipefail', 'xtrace', 'verbose'])

/** Whether a command is `exit` with one literal status that is not 0 (mod 256): it fails the step, so the commands
 * after it not running cannot let the step pass (`[[ ... ]] || { echo "..."; exit 2; }`). `exit 0`, a bare `exit` (the
 * last command's status) or `exit "$status"` may end the step as passed. */
function failingExit(program: string, args: readonly string[]): boolean {
  return program === 'exit' && args.length === 1 && /^[1-9][0-9]{0,2}$/.test(args[0] ?? '') && Number(args[0]) % 256 !== 0
}

/** Whether `set` with these arguments only turns on -e, -u, -x, -v or a safe -o option (`set -euo pipefail`). */
function harmlessSet(args: readonly string[]): boolean {
  if (!args.length) return false
  for (let index = 0; index < args.length; index++) {
    const [, letters = '', option = ''] = /^-([euxv]*)(o?)$/.exec(args[index] ?? '') ?? []
    if (!/^-[euxv]*o?$/.test(args[index] ?? '') || (!letters && !option)) return false
    if (option) {
      index += 1
      if (!SAFE_SET_OPTIONS.has(args[index] ?? '')) return false
    }
  }
  return true
}

const COMPOUND_OPEN = new Set(['if', 'while', 'until', 'for', 'select', 'case'])
const COMPOUND_CLOSE = new Set(['fi', 'done', 'esac'])
/** First words that only appear inside or around a compound command, or negate a command's status. */
const COMPOUND_WORDS = new Set([...COMPOUND_OPEN, ...COMPOUND_CLOSE, 'then', 'do', 'else', 'elif', '!', 'function'])

/** A command a live ci.yml step runs: its job and step line, the working directory it runs in (undefined after the
 * step changes directory with `cd`), the environment it sees from the workflow, job, step and its own leading
 * assignments, and its words, the program first. */
export type CiCommand = { job: string; line: number; cwd: string | undefined; env: Map<string, string>; words: string[] }

export const ASSIGNMENT = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s

/** Leading `NAME=value` words: the environment a command sets for itself, and the command after them. */
export function splitAssignments(words: string[]): { env: Map<string, string>; words: string[] } {
  const env = new Map<string, string>()
  let at = 0
  for (; at < words.length; at++) {
    const [, name, value] = ASSIGNMENT.exec(words[at] ?? '') ?? []
    if (name === undefined || value === undefined) break
    env.set(name, value)
  }
  return { env, words: words.slice(at) }
}

/** Every simple command the live steps of the workflow run, one-line and multi-line `run:` alike. Read only. */
export function liveCiCommands(text: string): CiCommand[] {
  const commands: CiCommand[] = []
  for (const step of liveSteps(text)) {
    let cwd: string | undefined = step.cwd
    for (const command of shellCommands(step.script)) {
      const { env, words } = splitAssignments(command.words)
      if (!words.length) continue
      if (!command.guarded) {
        commands.push({ job: step.job, line: step.line + command.line - 1, cwd, env: new Map([...step.env, ...env]), words })
      }
      // After `cd` or `pushd` (in a subshell too) the directory is no longer the step's: nothing after it matches.
      if (words.some(word => /^\(*(?:cd|pushd|popd)$/.test(word))) cwd = undefined
    }
  }
  return commands
}
