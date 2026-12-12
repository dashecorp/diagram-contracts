// Docs Standard slice 3b (issue #252, owner decision M168; claude-3 docs/plans/2026-12-11-docs-standard-slice3.md):
// the runner for guide steps. Only the Tests step reaches it, through the repository's guide runner test file
// (StandardSettings.guideRunner): the judging check and the site workflow load standard.ts, which reads the roles and
// never runs a block. No shell: each run line is planned by runPlan() (node on a script the run allowlist names, or
// npm run of a package script that is one) and started as this Node (process.execPath) with PATH as its only
// environment variable, a timeout, and capped output. A step that writes into the checkout is caught after the Tests
// step by the repository's proof that the checkout is unchanged (the pilot's ci.yml, before G5). The test's abort
// signal (node:test's own timeout or a cancelled run) kills the process group too (review L3). A grandchild that
// leaves the group (setsid) is out of reach of these kills and can outlive its step until the CI job ends; that is no
// wider than what any test file may already start.
// Docs kit build step C3 (issue #300; claude-3 docs/plans/2026-12-12-docs-standard-kit.md, sections 2 and 4): moved
// into the kit from the pilot's tools/verify/docs-guides.ts. The named checkers come from the plugin the runner file
// hands in, and whatever the repository's checkers need from its own code (`code`) is handed through untouched; the
// kit never reads it. Plain Node, no package (ADR 0002).
import { spawn } from 'node:child_process'
import path from 'node:path'
import { TextDecoder } from 'node:util'

import type { DocsPlugin } from './plugin.ts'
import { guideCheckers, MAX_PAGE_SECONDS, packageScripts, runPlan, standardOf, type GuideStep } from './standard.ts'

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

/** Runs this Node with `args` in `cwd`, PATH alone in its environment; on timeout, overflow or `signal`'s abort kills
 * its process group. */
function runNode(cwd: string, args: string[], timeoutMs: number, signal: AbortSignal | undefined): Promise<Ran> {
  return new Promise((resolve, reject) => {
    // Detached on POSIX: the child leads its own process group, so a kill reaches anything it started.
    const child = spawn(process.execPath, args, {
      cwd, env: { PATH: process.env.PATH ?? '' }, shell: false, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
      detached: process.platform !== 'win32',
    })
    const stdout: Uint8Array[] = []
    const stderr: Uint8Array[] = []
    let size = 0
    let timedOut = false
    let overflow = false
    let aborted = false
    const kill = () => {
      try {
        if (child.pid !== undefined && process.platform !== 'win32') process.kill(-child.pid, 'SIGKILL')
        else child.kill('SIGKILL')
      } catch {
        child.kill('SIGKILL')
      }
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
    const done = () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
    }
    child.on('error', error => {
      done()
      reject(error)
    })
    child.on('close', (code, killedBy) => {
      done()
      resolve({ code, signal: killedBy, stdout: text(stdout), stderr: text(stderr), timedOut, overflow, aborted })
    })
  })
}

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
  if (step.role !== 'run') return `no ${step.role} runner is built yet (slice 3e)`
  if (!step.commands.length) return 'the block holds no command'
  const scripts = packageScripts(repo)
  const { run } = standardOf(repo, plugin).settings
  let printed = ''
  for (const { line, text } of step.commands) {
    const plan = runPlan(repo, step.cwd, text, scripts, run)
    if ('problem' in plan) return `line ${line}, "${text}": refused: ${plan.problem}`
    if (signal?.aborted) return `line ${line}, "${text}": not started, the test was stopped`
    const ran = await runNode(path.join(repo, step.cwd), plan.args, step.timeout * 1000, signal)
    if (ran.aborted) return `line ${line}, "${text}": stopped with the test (its process group was killed)`
    if (ran.timedOut) return `line ${line}, "${text}": did not finish within ${step.timeout} s`
    if (ran.overflow) return `line ${line}, "${text}": printed more than ${OUTPUT_CAP} bytes`
    if (ran.code !== 0) return `line ${line}, "${text}": exited with ${ran.code ?? ran.signal}\n${excerpt(ran.stderr || ran.stdout)}`
    printed += ran.stdout
  }
  return step.output ? outputProblem(printed, step.output) : undefined
}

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
