// Docs Standard slice 3b (issue #252, an owner decision; the owner's slice 3 plan):
// the runner for guide steps. Only the Tests step reaches it, through the repository's guide runner test file
// (StandardSettings.guideRunner): the judging check and the site workflow load standard.ts, which reads the roles and
// never runs a block. No shell: each run line is planned by runPlan() (node on a script the run allowlist names, or
// npm run of a package script that is one) and started as this Node (process.execPath) with PATH as its only
// environment variable, a timeout, and capped output. A step that writes into the checkout is caught after the Tests
// step by the repository's proof that the checkout is unchanged (the pilot's ci.yml, before G5). The test's abort
// signal (node:test's own timeout or a cancelled run) kills the process group too (review L3). A grandchild that
// leaves the group (setsid) is out of reach of these kills and can outlive its step until the CI job ends; that is no
// wider than what any test file may already start.
// Docs kit build step C3 (issue #300; the owner's milestone C plan, sections 2 and 4): moved
// into the kit from the pilot's tools/verify/docs-guides.ts. The named checkers come from the plugin the runner file
// hands in, and whatever the repository's checkers need from its own code (`code`) is handed through untouched; the
// kit never reads it. Plain Node, no package (ADR 0002).
// Kit 0.1.1 part 2 (issue #315; security review S1, section 3): a run line may also start `python3`, only through the
// config's interpreter entry. Before every run the runner resolves the entry's absolute path and requires the real
// path the entry names, a regular file owned by root that no group or other user may write, outside the repository and
// the temporary folders, which prints the entry's exact version; it then starts that real path (never a name looked up
// on PATH) with `-I -B` before the script, the script's real path under a run root, a cleaned environment (PATH, and
// HOME and TMPDIR set to a new empty folder; no PYTHON* variable), and the same timeout, process-group kill and output
// cap as this Node. A generated block that names a command of `standard.generatedCommands` is a step too (role
// `generated`): the runner runs the command the same way and compares its output with the block.
import { spawn } from 'node:child_process'
import { mkdtempSync, realpathSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { TextDecoder } from 'node:util'

import { INTERPRETER_FLAGS, type Interpreter } from './config.ts'
import type { DocsPlugin } from './plugin.ts'
import { guideCheckers, MAX_PAGE_SECONDS, packageScripts, runPlan, standardOf, type GuideStep, type RunPlan } from './standard.ts'

/** Output beyond this, on stdout and stderr together, stops the step. */
export const OUTPUT_CAP = 1024 * 1024

/** The chunks a stream delivered, as text. */
function text(chunks: Uint8Array[]): string {
  const all = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0))
  let at = 0
  for (const chunk of chunks) {
    all.set(chunk, at)
    at += chunk.length
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(all)
}

type Ran = { code: number | null; signal: string | null; stdout: string; stderr: string; timedOut: boolean; overflow: boolean; aborted: boolean }

/** Runs `file` (an absolute path) with `args` in `cwd` and exactly the environment `env`; on timeout, overflow or
 * `signal`'s abort kills its process group. */
function runProcess(file: string, cwd: string, args: string[], env: Record<string, string>, timeoutMs: number,
  signal: AbortSignal | undefined): Promise<Ran> {
  return new Promise((resolve, reject) => {
    // Detached on POSIX: the child leads its own process group, so a kill reaches anything it started.
    const child = spawn(file, args, {
      cwd, env, shell: false, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
      detached: process.platform !== 'win32',
    })
    const stdout: Uint8Array[] = []
    const stderr: Uint8Array[] = []
    let size = 0
    let timedOut = false
    let overflow = false
    let aborted = false
    let settled = false
    let exited: { code: number | null; signal: string | null } = { code: null, signal: null }
    let grace: ReturnType<typeof setTimeout> | undefined
    const settle = (code: number | null, killedBy: string | null) => {
      if (settled) return
      settled = true
      done()
      resolve({ code, signal: killedBy, stdout: text(stdout), stderr: text(stderr), timedOut, overflow, aborted })
    }
    const kill = () => {
      try {
        if (child.pid !== undefined && process.platform !== 'win32') process.kill(-child.pid, 'SIGKILL')
        else child.kill('SIGKILL')
      } catch {
        child.kill('SIGKILL')
      }
      // Security re-review of kit 0.1.1 (finding L2): a process that left the group (setsid) may hold the pipes open
      // after the kill, so `close` would wait for it. After a short grace the runner stops reading and settles.
      grace ??= setTimeout(() => {
        child.stdout.destroy()
        child.stderr.destroy()
        settle(exited.code, exited.signal ?? 'SIGKILL')
      }, KILL_GRACE_MS)
    }
    const timer = setTimeout(() => {
      timedOut = true
      kill()
    }, timeoutMs)
    const abort = () => {
      aborted = true
      kill()
    }
    if (signal?.aborted) abort()
    else signal?.addEventListener('abort', abort, { once: true })
    const collect = (into: Uint8Array[]) => (chunk: Uint8Array) => {
      size += chunk.length
      if (size > OUTPUT_CAP) {
        if (!overflow) kill()
        overflow = true
        return
      }
      into.push(chunk)
    }
    child.stdout.on('data', collect(stdout))
    child.stderr.on('data', collect(stderr))
    function done() {
      clearTimeout(timer)
      if (grace !== undefined) clearTimeout(grace)
      signal?.removeEventListener('abort', abort)
    }
    child.on('error', error => {
      if (settled) return
      settled = true
      done()
      reject(error)
    })
    child.on('exit', (code, killedBy) => {
      exited = { code, signal: killedBy }
    })
    child.on('close', (code, killedBy) => settle(code, killedBy))
  })
}

/** How long the runner waits for a killed step's pipes to close before it stops reading them. */
export const KILL_GRACE_MS = 500

const normalize = (text: string) => text.replace(/\r\n/g, '\n').replace(/\n+$/, '')
const excerpt = (text: string) => {
  const trimmed = normalize(text)
  return trimmed.length > 2000 ? '...' + trimmed.slice(-2000) : trimmed
}

/** Why the output a run step printed is not what its doc:output block shows, or undefined. Exact: the same text, line
 * endings and trailing newlines aside. match=lines: each shown line is a printed line, in order. */
function outputProblem(printed: string, output: NonNullable<GuideStep['output']>): string | undefined {
  const want = output.lines.join('\n').replace(/\n+$/, '')
  if (output.match === 'exact') {
    return normalize(printed) === want ? undefined : `printed\n${excerpt(printed)}\nbut its doc:output block shows\n${want}`
  }
  const got = normalize(printed).split('\n')
  let at = 0
  for (const line of output.lines) {
    const found = got.indexOf(line, at)
    if (found < 0) return `printed no line "${line}" (in order after the lines before it); it printed\n${excerpt(printed)}`
    at = found + 1
  }
  return undefined
}

/** Runs one guide step; returns why it failed, or undefined when every line exited 0 and the output matched. The
 * plan is made again here, from the repository's own run allowlist, so a line the judging check refuses is refused
 * at run time too. `code` is what the repository's checkers need from its code, handed in by its runner file. */
export async function runGuideStep(repo: string, plugin: DocsPlugin, step: GuideStep, signal?: AbortSignal, code?: unknown): Promise<string | undefined> {
  if (step.role === 'check') {
    // Slice 3c: the named checker reads the step's snippet and holds it to this repository's code.
    const checkers = guideCheckers(plugin)
    const name = step.check?.name ?? ''
    const checker = Object.hasOwn(checkers, name) ? checkers[name] : undefined
    if (!checker || !step.check) return `refused: no checker named "${name}" is registered`
    return checker.check({ repo, doc: step.doc, line: step.line, lines: step.check.lines, code, options: step.check.options })
  }
  if (step.role !== 'run' && step.role !== 'generated') return `no ${step.role} runner is built yet (slice 3e)`
  if (!step.commands.length) return 'the block holds no command'
  const scripts = packageScripts(repo)
  const { settings } = standardOf(repo, plugin)
  let commands = step.commands
  if (step.role === 'generated') {
    // Kit 0.1.1 part 2 (issue #315): the command comes from the config at run time, as a run line's plan does.
    const name = step.generated?.name ?? ''
    const entry = settings.generatedCommands && Object.hasOwn(settings.generatedCommands, name) ? settings.generatedCommands[name] : undefined
    if (!entry || !step.generated) return `refused: standard.generatedCommands has no command "${name}"`
    if (plugin.generated.source.generators.has(name)) return `refused: "${name}" is also a plugin generator`
    commands = [{ line: step.line, text: entry.command }]
  }
  let printed = ''
  for (const { line, text } of commands) {
    const plan = runPlan(repo, step.cwd, text, scripts, settings.run, settings.interpreters ?? {})
    if ('problem' in plan) return `line ${line}, "${text}": refused: ${plan.problem}`
    if (signal?.aborted) return `line ${line}, "${text}": not started, the test was stopped`
    const ran = step.role === 'generated' ? await blockCommand(repo, plan, step.cwd, step.timeout, signal)
      : await runCommand(repo, plan, step.cwd, step.timeout, signal)
    if ('problem' in ran) return `line ${line}, "${text}": ${ran.problem}`
    printed += ran.stdout
  }
  if (step.role === 'generated') {
    const want = step.generated?.text ?? ''
    return normalize(printed) === want.replace(/\n+$/, '') ? undefined
      : `generated block "${step.generated?.name ?? ''}" is stale: its command printed\n${excerpt(printed)}\nbut the block holds\n${excerpt(want)}`
  }
  return step.output ? outputProblem(printed, step.output) : undefined
}

/** What the runner started for one plan: its standard output when it exited 0, or why it was refused or failed. */
export type CommandResult = { stdout: string } | { problem: string }

/** Security re-review of kit 0.1.1 (finding L1): the most commands the guide runner starts for generated blocks in one
 * repository in one test run. Each distinct command (its program, arguments, directory and timeout) runs once and its
 * result serves every block that names it, so the cap counts distinct commands, which the config's gated
 * generatedCommands entries bound. */
export const MAX_COMMAND_RUNS = 20
const blockRuns = new Map<string, Promise<CommandResult>>()
const blockRunCounts = new Map<string, number>()

/** A generated block's command: run once per test run with runCommand, and the same result for every later block that
 * names the same plan. A run stopped with its test is not kept, so the next block runs it again. */
function blockCommand(repo: string, plan: RunPlan, cwd: string, timeout: number, signal: AbortSignal | undefined): Promise<CommandResult> {
  const key = JSON.stringify([repo, cwd, plan.program ?? 'node', plan.args, timeout])
  const known = blockRuns.get(key)
  if (known) return known
  const count = blockRunCounts.get(repo) ?? 0
  if (count >= MAX_COMMAND_RUNS) {
    return Promise.resolve({ problem: `refused: the guide runner starts at most ${MAX_COMMAND_RUNS} commands for generated blocks in one run` })
  }
  blockRunCounts.set(repo, count + 1)
  const result = runCommand(repo, plan, cwd, timeout, signal).then(ran => {
    if ('problem' in ran && ran.problem.startsWith('stopped with the test')) blockRuns.delete(key)
    return ran
  })
  blockRuns.set(key, result)
  return result
}

/** Why a finished run failed (stopped, too slow, too much output, a non-zero exit), or undefined. */
function ranProblem(ran: Ran, timeout: number, label = ''): string | undefined {
  if (ran.aborted) return `stopped with the test (its process group was killed)${label}`
  if (ran.timedOut) return `did not finish within ${timeout} s${label}`
  if (ran.overflow) return `printed more than ${OUTPUT_CAP} bytes${label}`
  if (ran.code !== 0) return `exited with ${ran.code ?? ran.signal}${label}\n${excerpt(ran.stderr || ran.stdout)}`
  return undefined
}

/** Runs one plan of runPlan in `cwd` (relative to the repository) with a timeout in seconds: this Node with PATH alone,
 * or (kit 0.1.1 part 2, issue #315) the python3 interpreter entry's real path, once interpreterCheck and the script's
 * real path hold, with INTERPRETER_FLAGS first and the cleaned environment of interpreterEnvironment. The config is
 * read again here, so the interpreter entry in force is the one the run uses. */
export async function runCommand(repo: string, plan: RunPlan, cwd: string, timeout: number, signal?: AbortSignal): Promise<CommandResult> {
  if (plan.program !== 'python3') {
    const ran = await runProcess(process.execPath, path.join(repo, cwd), plan.args, { PATH: process.env.PATH ?? '' }, timeout * 1000, signal)
    const problem = ranProblem(ran, timeout)
    return problem === undefined ? { stdout: ran.stdout } : { problem }
  }
  const interpreter = standardOf(repo).settings.interpreters?.python3
  if (!interpreter) return { problem: 'refused: python3 runs only through an interpreter entry (standard.interpreters.python3), which this config does not have' }
  // The flags are the kit's, not the line's: a plan without them first is never started.
  if (INTERPRETER_FLAGS.some((flag, index) => plan.args[index] !== flag)) {
    return { problem: `refused: the interpreter runs only with ${INTERPRETER_FLAGS.join(' ')} before its script, not ${JSON.stringify(plan.args)}` }
  }
  const scriptProblem = interpreterScriptProblem(repo, cwd, plan.args[INTERPRETER_FLAGS.length] ?? '', interpreter)
  if (scriptProblem !== undefined) return { problem: `refused: ${scriptProblem}` }
  const checked = await interpreterCheck(repo, interpreter, signal)
  if ('problem' in checked) return { problem: `refused: ${checked.problem}` }
  const label = ` (python3: ${checked.real}, ${interpreter.version})`
  const home = mkdtempSync(path.join(tmpdir(), 'docs-kit-python-'))
  try {
    const ran = await runProcess(checked.real, path.join(repo, cwd), plan.args, interpreterEnvironment(home), timeout * 1000, signal)
    const problem = ranProblem(ran, timeout, label)
    return problem === undefined ? { stdout: ran.stdout } : { problem }
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
}

/** The whole environment an interpreter is started with: PATH as this Node has it, and HOME and TMPDIR set to `home`, a
 * new empty folder the runner makes for the run and removes after it. Nothing else of this process's environment
 * passes, so no PYTHON* variable (PYTHONPATH, PYTHONSTARTUP, PYTHONHOME ...) reaches the interpreter even before `-I`
 * makes it ignore them. Node's spawn itself adds NODE_V8_COVERAGE while the test run collects coverage, as it does for
 * every child. */
export function interpreterEnvironment(home: string): Record<string, string> {
  return { PATH: process.env.PATH ?? '', HOME: home, TMPDIR: home }
}

/** Whether `child` is `parent` or lies under it (both absolute). */
function within(parent: string, child: string): boolean {
  const relative = path.relative(parent, child)
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))
}

/** The real path of an absolute path, or undefined when it does not resolve. */
function realOrNone(file: string): string | undefined {
  try {
    return realpathSync(file)
  } catch {
    return undefined
  }
}

/** Why the script of an interpreter plan may not run, or undefined: its real path must be the path the plan names from
 * the repository's real path (no link anywhere on the way), a regular file under one of the entry's run roots. */
export function interpreterScriptProblem(repo: string, cwd: string, script: string, interpreter: Interpreter): string | undefined {
  const realRepo = realpathSync(repo)
  const expected = path.join(realRepo, ...path.posix.join(cwd, script).split('/'))
  const real = realOrNone(path.join(repo, cwd, script))
  if (real === undefined) return `the script ${script} does not resolve`
  if (real !== expected) return `the script ${script} resolves to ${real}, not ${expected}: a link on its way is not followed`
  if (!statSync(real).isFile()) return `the script ${script} is not a regular file`
  const roots = interpreter.runRoots.map(root => path.join(realRepo, ...root.split('/')))
  if (!roots.some(root => within(root, real) && real !== root)) {
    return `the script ${real} lies under no run root of standard.interpreters.python3 (${interpreter.runRoots.join(', ')})`
  }
  return undefined
}

/** Kit 0.1.1 part 2 (issue #315; security review S1, section 3, items 1, 2 and 5): before every run, the interpreter
 * entry's real path, or why it may not run: `path` is absolute and resolves (realpath) to exactly `realPath`, a regular
 * file outside the repository, the temporary folder and RUNNER_TEMP (each by real path); on POSIX owned by root with no
 * group or other write bit, a file the job cannot have written; and started with INTERPRETER_FLAGS and `--version` in
 * the cleaned environment, it exits 0 and prints exactly `version`. */
export async function interpreterCheck(repo: string, interpreter: Interpreter, signal?: AbortSignal): Promise<{ real: string } | { problem: string }> {
  const { path: named, realPath, version } = interpreter
  if (!path.isAbsolute(named)) return { problem: `the interpreter ${named} is not an absolute path` }
  const real = realOrNone(named)
  if (real === undefined) return { problem: `the interpreter ${named} does not resolve` }
  if (real !== realPath) return { problem: `the interpreter ${named} resolves to ${real}, not to ${realPath}, the real path its entry names` }
  const stats = statSync(real)
  if (!stats.isFile()) return { problem: `the interpreter ${real} is not a regular file` }
  for (const folder of [repo, tmpdir(), process.env.RUNNER_TEMP]) {
    const realFolder = folder ? realOrNone(folder) : undefined
    if (realFolder !== undefined && within(realFolder, real)) return { problem: `the interpreter ${real} lies inside ${realFolder}, which the job can write` }
  }
  if (process.platform !== 'win32') {
    if (stats.uid !== 0) return { problem: `the interpreter ${real} is owned by user ${stats.uid}, not by root` }
    if ((stats.mode & 0o022) !== 0) return { problem: `the interpreter ${real} may be written by its group or other users (mode ${(stats.mode & 0o777).toString(8)})` }
  }
  const home = mkdtempSync(path.join(tmpdir(), 'docs-kit-python-'))
  try {
    const ran = await runProcess(real, home, [...INTERPRETER_FLAGS, '--version'], interpreterEnvironment(home), VERSION_TIMEOUT * 1000, signal)
    const problem = ranProblem(ran, VERSION_TIMEOUT)
    if (problem !== undefined) return { problem: `the interpreter ${real} --version: ${problem}` }
    const printed = normalize(ran.stdout || ran.stderr)
    if (printed !== version) return { problem: `the interpreter ${real} prints ${JSON.stringify(excerpt(printed))} for --version, not ${JSON.stringify(version)}` }
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
  return { real }
}

/** The seconds an interpreter's `--version` may take. */
const VERSION_TIMEOUT = 10

/** The test of one guide step, as `test(...)` takes it: its title (what the evidence step looks for), a timeout above
 * the step's own, and a body that fails with the guide's path, line and reason. The caller makes the `test()` call:
 * node:test records the file of that call in the report, and the evidence step expects the configured guide runner
 * (StandardSettings.guideRunner) there. */
export function guideTest(repo: string, plugin: DocsPlugin, step: GuideStep, code?: unknown):
  [string, { timeout: number }, (t: { readonly signal: AbortSignal }) => Promise<void>] {
  // Security review S1 (finding L3): never more than a page's whole budget, whatever the block holds.
  const seconds = Math.min(step.timeout * Math.max(step.commands.length, 1), MAX_PAGE_SECONDS) + 30
  return [step.title, { timeout: seconds * 1000 }, async t => {
    const problem = await runGuideStep(repo, plugin, step, t.signal, code)
    if (problem !== undefined) throw new Error(`${step.doc}:${step.line}: ${problem}`)
  }]
}

/** Whether `file` (an absolute path, a runner file's import.meta.filename) is the guide runner the repository's config
 * names: the evidence step looks for every guide step under that file (review L2 of PR #299). */
export function isGuideRunner(repo: string, file: string): boolean {
  return path.relative(repo, file).split(path.sep).join('/') === standardOf(repo).settings.guideRunner
}
