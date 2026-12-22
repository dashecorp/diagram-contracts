// G5: a recorded flow against its diagram. Each app's recorder writes one log per flow in one
// neutral format (D21), and the shared comparison holds every language to
// the same rules (docs/verification/notes.md, "G5: how a flow is compared"; D10, D12, D45).
//
//   node tools/verify/flows.ts --logs <dir> --app node=full --app dotnet=from-use-case [--report]
//
// reads <dir>/<app>/<flow-name>.jsonl for each app named, after all of that app's tests have run. With --report, it
// also prints one result line per app and designed flow, and one verdict per app with its mode (reportLines), after its usual lines,
// for the site's flow pages. It only reads files: app tests import this module (production-dependencies.test.ts).
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'

import { group } from './checked.ts'
import { loadReviewedLibraryConfig } from './repository-build-target.ts'
import { MAX_LOG_BYTES, configuredFlows, isFlowLogName, printable, type FlowMode, type FlowResult, type LogEntry } from './engine/flows.ts'

export { FlowLogError, loadFlows, readFlowLog } from './engine/flows.ts'
export type { DesignedFlow, FlowDifference, FlowMode, FlowOutcome, FlowRecord, FlowResult, LogEntry } from './engine/flows.ts'

type RepositoryFlows = ReturnType<typeof configuredFlows>

// Bound together on import from the same authenticated policy used by the standalone command.
export let WEB_PARTICIPANTS: ReadonlySet<string>
export let compareFlow: RepositoryFlows['compareFlow']
export let checkAppFlows: RepositoryFlows['checkAppFlows']

const APP_MODE = /^([a-z]+)=(full|from-use-case)$/
const USAGE = 'usage: node tools/verify/flows.ts --logs <dir> --app <app>=full|from-use-case [--app ...] [--report]'

export type FlowOptions = { logs: string; apps: Array<{ app: string; mode: FlowMode }>; report?: true }

/** The command line: --logs once, --app <app>=<mode> once per app, and the --report switch at most once. */
export function parseFlowArgs(args: string[]): FlowOptions {
  let logs: string | null = null
  let report = false
  const apps: FlowOptions['apps'] = []
  for (let index = 0; index < args.length; index += 2) {
    const flag = args[index]
    if (flag === '--report' && !report) {
      report = true
      index -= 1
      continue
    }
    const value = args[index + 1]
    const app = flag === '--app' && value !== undefined ? APP_MODE.exec(value) : null
    if (flag === '--logs' && value !== undefined && logs === null) {
      logs = value
    } else if (app !== null && !apps.some((named) => named.app === group(app, 1))) {
      apps.push({ app: group(app, 1), mode: group(app, 2) === 'full' ? 'full' : 'from-use-case' })
    } else {
      throw new Error(USAGE)
    }
  }
  if (logs === null || apps.length === 0) throw new Error(USAGE)
  return report ? { logs, apps, report } : { logs, apps }
}

/**
 * The --report lines of one app: `G5 <app> <flow>: <outcome>` for each designed flow, in the diagrams' order, then
 * `G5 <app> (<mode>): passed` or `G5 <app> (<mode>): failed`, the same verdict as the exit code, with the comparison
 * mode it was reached in. A failure that names no designed flow (a stray file, a missing log directory) shows only in
 * the verdict.
 */
export function reportLines(app: string, mode: FlowMode, result: { failed: boolean; results: FlowResult[] }): string[] {
  return [
    ...result.results.map(({ flow, outcome }) => `G5 ${app} ${flow}: ${outcome}`),
    `G5 ${app} (${mode}): ${result.failed ? 'failed' : 'passed'}`,
  ]
}

/**
 * One log, read with a bound: app code wrote it, so a link is not followed (readdir and lstat do not follow one) and a
 * file over MAX_LOG_BYTES is marked, not read. Opening a descriptor is reserved to the config snapshot reader
 * (production-dependencies.test.ts), so the size is checked by lstat before the read: CI runs this only after the
 * app's tests have ended, and for Java on copies in a root-owned directory nobody else can change.
 *
 * App code chose every name in the directory, so only a name of the log form is opened: a system error for any other
 * name would carry that name raw into the output. A log that cannot be read, or is gone since the directory was
 * listed, is marked and reported for its flow, never as the system's message.
 */
export function readLogEntry(dir: string, name: string): LogEntry {
  if (!isFlowLogName(name)) return { name, text: null }
  const file = path.join(dir, name)
  try {
    // Node's Stats has size; the reviewed declarations (types/node.d.ts) name it only for fstatSync.
    const stat = lstatSync(file) as ReturnType<typeof lstatSync> & { size: number }
    if (!stat.isFile()) return { name, text: null }
    if (stat.size > MAX_LOG_BYTES) return { name, text: null, tooLarge: true }
    return { name, text: readFileSync(file, 'utf8') }
  } catch {
    return { name, text: null, unreadable: true }
  }
}

function readLogEntries(dir: string): LogEntry[] | null {
  if (!existsSync(dir)) return null
  return readdirSync(dir, { withFileTypes: true }).map((entry) =>
    entry.isFile() ? readLogEntry(dir, entry.name) : { name: entry.name, text: null })
}

function checkRecordings(repo: string, flows: RepositoryFlows, options: FlowOptions): number {
  const designed = flows.loadRepositoryFlows(repo)
  let failed = false
  const report: string[] = []
  for (const { app, mode } of options.apps) {
    const dir = path.resolve(options.logs, app)
    const entries = readLogEntries(dir)
    const result = flows.checkAppFlows(designed, app, mode, dir, entries)
    for (const line of result.lines) console.log(line)
    report.push(...reportLines(app, mode, result))
    if (result.failed) failed = true
  }
  if (options.report) for (const line of report) console.log(line)
  return failed ? 1 : 0
}

try {
  // Usage errors precede configuration errors, which in turn precede diagram or log errors.
  const options = import.meta.main ? parseFlowArgs(process.argv.slice(2)) : null
  const repo = path.resolve(import.meta.dirname, '../..')
  const config = loadReviewedLibraryConfig(repo)
  const flows = configuredFlows(config)
  WEB_PARTICIPANTS = new Set(config.flows.webParticipants)
  compareFlow = flows.compareFlow
  checkAppFlows = flows.checkAppFlows
  if (options !== null) process.exitCode = checkRecordings(repo, flows, options)
} catch (error) {
  if (!import.meta.main) throw error
  // A message of the system can quote a path: printed escaped, so no text in it starts a line of the CI log.
  console.log(`flows: ${printable(error instanceof Error ? error.message : String(error))}`)
  process.exitCode = 1
}
