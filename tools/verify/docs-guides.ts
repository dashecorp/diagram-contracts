// Docs Standard slice 3b (issue #252, owner decision M168; claude-3 docs/plans/2026-12-11-docs-standard-slice3.md):
// the runner for guide steps. Only the Tests step reaches it, through docs-guides.test.ts: all.ts and the site
// workflow import docs-standard.ts, which reads the roles and never runs a block. No shell: each run line is planned by
// runPlan() (node on a repository script, or npm run of a package script that is one) and started as this Node
// (process.execPath) with PATH as its only environment variable, a timeout, and capped output. A step that writes
// into the checkout is caught after the Tests step by the G5 step's proof that the checkout is unchanged (ci.yml).
// The test's abort signal (node:test's own timeout or a cancelled run) kills the process group too (review L3). A
// grandchild that leaves the group (setsid) is out of reach of these kills and can outlive its step until the CI job
// ends; that is no wider than what any test file may already start.
// Plain Node, no package (ADR 0002).
import { spawn } from 'node:child_process'
import path from 'node:path'
import { TextDecoder } from 'node:util'

import { GUIDE_CHECKS, type AppCode } from './docs-guide-checks.ts'
import { packageScripts, runPlan, type GuideStep } from './docs-standard.ts'

/** Output beyond this, on stdout and stderr together, stops the step. */
const OUTPUT_CAP = 1024 * 1024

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
 * plan is made again here, so a line all.ts refuses is refused at run time too. `code` is the app code a checker runs
 * (docs-guide-checks.ts), handed in by the test file. */
export async function runGuideStep(repo: string, step: GuideStep, signal?: AbortSignal, code?: AppCode): Promise<string | undefined> {
  if (step.role === 'check') {
    // Slice 3c: the named checker reads the step's snippet and holds it to this repository's code.
    const name = step.check?.name ?? ''
    const checker = Object.hasOwn(GUIDE_CHECKS, name) ? GUIDE_CHECKS[name] : undefined
    if (!checker || !step.check) return `refused: no checker named "${name}" is registered`
    return checker.check({ repo, doc: step.doc, line: step.line, lines: step.check.lines, code, options: step.check.options })
  }
  if (step.role !== 'run') return `no ${step.role} runner is built yet (slice 3e)`
  if (!step.commands.length) return 'the block holds no command'
  const scripts = packageScripts(repo)
  let printed = ''
  for (const { line, text } of step.commands) {
    const plan = runPlan(repo, step.cwd, text, scripts)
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

/** The test of one guide step, as `test(...)` takes it: its title (what docs-evidence.ts looks for), a timeout above
 * the step's own, and a body that fails with the guide's path, line and reason. The caller makes the `test()` call:
 * node:test records the file of that call in the report, and docs-evidence.ts expects GUIDE_RUNNER there. */
export function guideTest(repo: string, step: GuideStep, code?: AppCode): [string, { timeout: number }, (t: { readonly signal: AbortSignal }) => Promise<void>] {
  return [step.title, { timeout: (step.timeout * Math.max(step.commands.length, 1) + 30) * 1000 }, async t => {
    const problem = await runGuideStep(repo, step, t.signal, code)
    if (problem !== undefined) throw new Error(`${step.doc}:${step.line}: ${problem}`)
  }]
}
