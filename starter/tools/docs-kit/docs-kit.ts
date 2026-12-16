// Docs kit build step C4 (issue #302; the owner's milestone C plan, sections 2 and 5): the
// kit's one command. Run it from the repository root, which holds docs-kit.config.json:
//
//   node --disallow-code-generation-from-strings <kit>/docs-kit.ts <command> [options]
//
//   --version                    prints the kit's name and version
//   check                        the Docs Standard rules; exit 1 on any finding
//   report                       the six always-on checks, report-only
//   scope --event <file>         a pull request's declared scope and the decisions log's append-only check
//   evidence --junit <file>...   every test the docs name passed in node:test JUnit reports; --junit-python <file> gives
//                                the Python runner's report, which vouches only for Python tests (and --junit only for Node's)
//   write                        pages the plugin writes whole, then stale generated blocks, written again (a block of
//                                standard.generatedCommands from its command, run by the guide runner's runCommand)
//   coverage [--check]           pages held by CI, decisions enforced and active pages no check holds (coverage.ts);
//                                with standard.coverage, writes the figure's generated block, or with --check compares it
//   lock print|check|write       the kit's lock and manifest (lock.ts); reads no config and loads no plugin
//   lock check --vendored        the same check for a vendored copy, which also fails a lock without a commit
//
// Every command first prints the kit's name, version and the command. Exit 2 means misuse: unknown arguments, no
// config file, or a config or plugin the kit refuses. What a repository owns comes from its config file (config.ts)
// and, for code, from one plugin module the config's `plugin` key names (plugin.ts): a regular file under real folders
// inside the repository, outside node_modules, .git and .github, which exports `docsPlugin()`. That module is the one
// file outside the kit this command loads, and it loads it only for the commands that read the docs (not for `lock`
// or `--version`). The import guard (import-guard.ts) allows exactly this one import(): every other import of every
// kit file names a file in the kit or a node: built-in. Plain Node, no package (ADR 0002).
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { CONFIG_FILE, entryKind, kitConfig, standardSettingsOf } from './config.ts'
import { coverageReport } from './coverage.ts'
import { decisionsCheck } from './decisions.ts'
import { diagramsCheck, UNRECOGNIZED_CONTRACT, type ContractReader } from './diagrams.ts'
import { runDocsCheck, type DocsCheck } from './docs-check.ts'
import { boundOutcomes, evidenceReport, reportOptions } from './evidence.ts'
import { fixPages } from './fix.ts'
import { freshnessCheck } from './freshness.ts'
import { frontmatterCheck } from './frontmatter.ts'
import { generatedBlocksCheck } from './generated-blocks.ts'
import { runCommand } from './guides.ts'
import { linksCheck } from './links.ts'
import { KIT_NAME, KIT_VERSION, lockPrint, lockReport, lockWrite } from './lock.ts'
import { NO_PLUGIN, type DocsPlugin } from './plugin.ts'
import { eventReport } from './scope.ts'
import { docsReport, packageScripts, runPlan, singleOption, writeWholePages } from './standard.ts'

const KIT = import.meta.dirname
const USAGE = [
  'Usage: node <kit>/docs-kit.ts <command>, from the repository root',
  '  --version | check | report | write | coverage [--check] | fix --to v0.2 [--write] | scope --event <file> | evidence --junit <file> [--junit <file> | --junit-python <file> ...] | lock print|check [--vendored]|write',
  '  with standard.inventory: check [--junit <file> | --junit-python <file> ...]',
].join('\n')

/** What a command prints and its exit code. */
type Result = { lines: string[]; exitCode: number }

/** A config or plugin the kit refuses: the command stops with exit 2 and this message. */
class Refused extends Error {}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** The repository's plugin: none when its config names no module; otherwise the module's `docsPlugin()`, over the
 * empty plugin, so a plugin gives only the hooks it has. The module must be a regular file under real folders. */
export async function loadPlugin(repo: string): Promise<DocsPlugin> {
  const file = kitConfig(repo).plugin
  if (file === undefined) return NO_PLUGIN
  if (entryKind(repo, file) !== 'file') throw new Refused(`${CONFIG_FILE}: plugin ${file} is not a regular file under real folders`)
  const pluginUrl = pathToFileURL(path.join(repo, file)).href
  // The one import() of the kit whose specifier is not a literal (import-guard.ts, PLUGIN_IMPORT).
  const module: unknown = await import(pluginUrl)
  const factory = isObject(module) ? module.docsPlugin : undefined
  if (typeof factory !== 'function') throw new Refused(`${file} must export a function docsPlugin()`)
  const given: unknown = await factory()
  const problem = pluginProblem(given)
  if (problem) throw new Refused(`${file}: docsPlugin() ${problem}`)
  return { ...NO_PLUGIN, ...given as Partial<DocsPlugin> }
}

/** Why a value is not a plugin the kit can use, or undefined. Only the shape is read; the hooks are the repository's
 * own code and run as such. */
export function pluginProblem(value: unknown): string | undefined {
  if (!isObject(value)) return 'must return an object'
  const known = ['ruleIds', 'checkers', 'generated', 'wholePages', 'contract', 'extraTests', 'checkerFiles', 'provenTests', 'contractReader']
  const unknown = Object.keys(value).filter(key => !known.includes(key))
  if (unknown.length) return `returns unknown hook(s): ${unknown.join(', ')}`
  const { ruleIds, checkers, generated, contract, contractReader } = value
  if (ruleIds !== undefined && (!Array.isArray(ruleIds) || !ruleIds.every(id => typeof id === 'string'))) return 'ruleIds must be a list of strings'
  if (checkers !== undefined && !isObject(checkers)) return 'checkers must be an object'
  if (generated !== undefined) {
    const source = isObject(generated) ? generated.source : undefined
    if (!isObject(generated) || typeof generated.write !== 'string' || !isObject(source) || !(source.generators instanceof Map) ||
      !(source.projectSourceLink instanceof RegExp)) return 'generated must be { source: { generators: Map, projectSourceLink: RegExp }, write: string }'
  }
  for (const [name, hook] of [['contract', contract], ['contractReader', contractReader]] as const) {
    if (hook !== undefined && typeof hook !== 'function') return `${name} must be a function`
  }
  // Security review S1 (finding L8): the two pattern hooks are regular expressions, checked here rather than thrown on.
  const { checkerFiles, extraTests } = value
  if (checkerFiles !== undefined && (!Array.isArray(checkerFiles) || !checkerFiles.every(pattern => pattern instanceof RegExp))) {
    return 'checkerFiles must be a list of RegExp'
  }
  if (extraTests !== undefined && (!isObject(extraTests) || !(extraTests.reference instanceof RegExp) || typeof extraTests.runs !== 'function')) {
    return 'extraTests must be { reference: RegExp, runs: function }'
  }
  return undefined
}

/** The repository the command runs in: the working directory, which must hold the config file. A vendored kit never
 * falls back to the pilot's defaults (review L7 of PR #301). */
function repository(): string {
  const repo = process.cwd()
  if (kitConfig(repo).source !== 'config') throw new Refused(`no ${CONFIG_FILE} in ${repo}; run the kit from the repository root`)
  return repo
}

/** The contract reader the plugin gives, or one that recognizes no contract. */
const readerOf = (plugin: DocsPlugin): ContractReader => plugin.contractReader ?? (() => ({ line: 1, message: UNRECOGNIZED_CONTRACT }))

/** `report`: the six always-on checks in the order ci.yml ran them as separate steps, each with its own lines. Each is
 * report-only; the command fails (exit 1) only when a check's page set matches no page. */
function report(repo: string, plugin: DocsPlugin): number {
  const standard = kitConfig(repo).standard
  // A coverage block is known here as a command's block is: the judging check and `coverage --check` compare it.
  const commands = new Set([...Object.keys(standard?.generatedCommands ?? {}), ...(standard?.coverage === undefined ? [] : [standard.coverage])])
  const checks: DocsCheck[] = [frontmatterCheck, linksCheck, decisionsCheck, generatedBlocksCheck(plugin.generated.source, commands),
    freshnessCheck(readerOf(plugin)), diagramsCheck(readerOf(plugin))]
  let failed = 0
  for (const check of checks) {
    process.exitCode = 0
    runDocsCheck({ repo, entry: path.join(KIT, 'docs-kit.ts') }, check, [])
    if (process.exitCode !== 0) failed = 1
  }
  return failed
}

/** `write`: the pages the plugin writes whole, then every stale generated block, written again; exit 1 when a block
 * problem is left. Kit 0.1.1 part 2 (issue #315): a block of `standard.generatedCommands` is written from its command's
 * output, run first by the guide runner's runCommand with the same plan, limits and environment; a command that is
 * refused or fails leaves its blocks as they are and the command exits 1. */
async function write(repo: string, plugin: DocsPlugin): Promise<number> {
  const settings = standardSettingsOf(repo)
  for (const file of writeWholePages(repo, plugin)) console.log(`Wrote ${file}.`)
  const generators = new Map(plugin.generated.source.generators)
  const failed = new Set<string>()
  for (const [name, { command, timeout }] of Object.entries(settings.generatedCommands ?? {})) {
    const plan = runPlan(repo, '.', command, packageScripts(repo), settings.run, settings.interpreters ?? {})
    const ran = 'problem' in plan ? { problem: `refused: ${plan.problem}` } : await runCommand(repo, plan, '.', timeout)
    if ('problem' in ran) {
      console.log(`[DOCS-generated] generatedCommands ${name}, "${command}": ${ran.problem}`)
      failed.add(name)
    } else if (!generators.has(name)) {
      const output = ran.stdout.replace(/\r\n/g, '\n').replace(/\n+$/, '')
      generators.set(name, () => output)
    }
  }
  // Issue #359: the pass over the page set knows the coverage block and leaves it; the coverage command then writes it
  // on every covered page, root and nested pages included, from the counts the judging check gives after the others.
  const coverage = settings.coverage
  const left = coverage === undefined ? failed : new Set([...failed, coverage])
  process.exitCode = 0
  runDocsCheck({ repo, entry: path.join(KIT, 'docs-kit.ts') }, generatedBlocksCheck({ ...plugin.generated.source, generators }, left), ['--write'])
  const blocks = Number(process.exitCode ?? 0)
  const covered = coverage === undefined ? 0 : print(coverageReport(repo, plugin, false))
  return failed.size || blocks || covered ? 1 : 0
}

function print(result: Result): number {
  for (const line of result.lines) console.log(line)
  return result.exitCode
}

/** Runs one command with its arguments; returns its exit code. */
export async function main(args: readonly string[]): Promise<number> {
  const [command = '', ...rest] = args
  if (command === '--version' && !rest.length) {
    console.log(`${KIT_NAME} ${KIT_VERSION}`)
    return 0
  }
  const known = ['check', 'report', 'write', 'scope', 'evidence', 'lock', 'fix', 'coverage']
  if (!known.includes(command)) {
    console.log(USAGE)
    return 2
  }
  console.log(`${KIT_NAME} ${KIT_VERSION} ${[command, ...rest.slice(0, command === 'lock' ? 1 : 0)].join(' ')}`)
  if (command === 'lock') {
    const [mode, ...extra] = rest
    // Security review S1 (finding M3): `lock check --vendored` also fails a copy whose lock records no commit.
    const vendored = mode === 'check' && extra.length === 1 && extra[0] === '--vendored'
    if ((extra.length && !vendored) || !['print', 'check', 'write'].includes(mode ?? '')) {
      console.log(USAGE)
      return 2
    }
    if (mode === 'print') {
      process.stdout.write(lockPrint(KIT))
      return 0
    }
    if (mode === 'write') {
      for (const file of lockWrite(KIT)) console.log(`Wrote ${file}.`)
      return 0
    }
    return print(lockReport(KIT, vendored))
  }
  if ((command === 'report' || command === 'write') && rest.length) {
    console.log(USAGE)
    return 2
  }
  if (command === 'coverage' && rest.length && (rest.length > 1 || rest[0] !== '--check')) {
    console.log(USAGE)
    return 2
  }
  // Misuse is found before the config is read or the plugin loaded.
  const option = command === 'scope' ? singleOption('--event', USAGE, rest) : undefined
  const takesReports = command === 'evidence' || (command === 'check' && rest.length > 0)
  const reports = takesReports ? reportOptions(USAGE, rest) : undefined
  if ((command === 'scope' && option === undefined) || (takesReports && reports === undefined)) return 2
  if (command === 'fix') {
    if (rest[0] !== '--to' || rest[1] !== 'v0.2' || (rest.length !== 2 && !(rest.length === 3 && rest[2] === '--write'))) {
      console.log(USAGE)
      return 2
    }
    for (const line of fixPages(repository(), rest.length === 3)) console.log(line)
    return 0
  }
  const repo = repository()
  const read = (files: readonly string[]) => files.map(file => readFileSync(file, 'utf8'))
  if (command === 'check' && reports && !kitConfig(repo).standard?.inventory) {
    console.log(USAGE)
    return 2
  }
  const plugin = await loadPlugin(repo)
  if (command === 'check') {
    const settings = standardSettingsOf(repo)
    if (!reports) return print(docsReport(repo, plugin))
    const { outcomes, problems } = boundOutcomes([
      ...read(reports.node).map(xml => ({ xml, kind: 'node' as const })),
      ...read(reports.python).map(xml => ({ xml, kind: 'python' as const })),
    ], repo, settings.pythonTests)
    for (const problem of problems) console.log(problem)
    const result = print(docsReport(repo, plugin, outcomes))
    return problems.length ? 1 : result
  }
  if (command === 'coverage') {
    if (rest.length && standardSettingsOf(repo).coverage === undefined) {
      console.log(`${CONFIG_FILE}: coverage --check compares the block that standard.coverage names; this config names none`)
      return 2
    }
    return print(coverageReport(repo, plugin, rest.length > 0))
  }
  if (command === 'report') return report(repo, plugin)
  if (command === 'write') return await write(repo, plugin)
  if (command === 'scope' && option !== undefined) return print(eventReport(repo, plugin, option))
  return print(evidenceReport(repo, plugin, read(reports?.node ?? []), read(reports?.python ?? [])))
}

if (import.meta.main) {
  try {
    process.exitCode = await main(process.argv.slice(2))
  } catch (error) {
    // A refused config or plugin, or a config file that does not parse, is misuse; anything else is a fault.
    const message = error instanceof Error ? error.message : String(error)
    console.error(`${KIT_NAME} ${KIT_VERSION}: ${message}`)
    process.exitCode = error instanceof Refused || message.startsWith(`${CONFIG_FILE}:`) ? 2 : 1
  }
}
