// The Java fact adapter (ADR 0009, "Reader"). The reader (tools/verify/java/FactReader.java) parses exactly the
// committed javac file list with the JDK's tree API and prints JSON facts; this module runs it with a time limit, or
// reads its JSON from a file, validates the JSON strictly, and turns the facts into the neutral model the comparer
// already uses: `design vs code: java modules N/M edges built`. It fails closed: a non-zero exit, a timeout, output
// over the limit or a schema mismatch is a JAVA-reader violation, and so is a configured module with no
// module-info.java. For Java the whole slice is built at once, so a designed edge that is not built fails
// (JAVA-module-edge), as does an edge the diagram lacks. Pure TypeScript on Node built-ins; no JDK runs on the Mac
// (D24): the reader runs only in CI and the worker VM.
import { spawnSync } from 'node:child_process'
import { lstatSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { TextDecoder } from 'node:util'
import { loadContracts } from '../contracts.ts'
import type { LibraryConfig } from './config.ts'
import { listOf, parseConfigJson, record, spelling } from './config-data.ts'
import type { JavaPolicy } from './java-build.ts'
import { compare, contractEdges, summaryLine, type Comparison } from './model-format.ts'

/** The most JSON the adapter accepts, the reader's own limit (FactReader.MAX_OUTPUT). */
export const JAVA_FACTS_LIMIT = 1 << 20
/** How long the reader may run, in milliseconds. */
export const JAVA_READER_TIMEOUT_MS = 60_000
export const JAVA_READER_CLASS = 'FactReader'
export const JAVA_FACTS_SCHEMA = 'java-facts/1'
const MODULE_INFO = 'module-info.java'

/** `rule` is the id in tools/verify/rules.ts (D52); `file` is relative to the Java root. */
export type JavaFactsViolation = { rule: string; file: string; line: number; message: string }

const LOWER_NAME = /^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)*$/
const IMPORT_NAME = /^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)+$/
const TYPE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/
// A javac list entry, as FactReader.ENTRY: plain ASCII segments ending in .java.
const ENTRY = /^[A-Za-z0-9_][A-Za-z0-9_.-]*(?:\/[A-Za-z0-9_][A-Za-z0-9_.-]*)*\.java$/
const TYPE_KINDS: ReadonlySet<string> = new Set(['CLASS', 'INTERFACE', 'ENUM', 'RECORD'])

function line(input: unknown, label: string): number {
  if (typeof input !== 'number' || !Number.isInteger(input) || input < 1 || input > 10_000_000) throw new Error(label + ': expected a line number')
  return input
}

function kind(input: unknown, label: string): string {
  if (typeof input !== 'string' || !TYPE_KINDS.has(input)) throw new Error(label + ': expected CLASS, INTERFACE, ENUM or RECORD')
  return input
}

function schema(input: unknown, label: string): typeof JAVA_FACTS_SCHEMA {
  if (input !== JAVA_FACTS_SCHEMA) throw new Error(label + ': expected ' + JAVA_FACTS_SCHEMA)
  return JAVA_FACTS_SCHEMA
}

const lowerName = spelling(LOWER_NAME)
const named = (pattern: RegExp) => record({ name: spelling(pattern), line })
const readModule = record({
  name: lowerName,
  line,
  requires: listOf(named(LOWER_NAME)),
  exports: listOf(record({ package: lowerName, to: listOf(lowerName), line })),
})
const readModuleFile = record({ path: spelling(ENTRY), module: readModule })
const readSourceFile = record({
  path: spelling(ENTRY),
  package: lowerName,
  imports: listOf(named(IMPORT_NAME)),
  types: listOf(record({ name: spelling(TYPE_NAME), kind, line })),
})

export type JavaModuleFile = ReturnType<typeof readModuleFile>
export type JavaSourceFile = ReturnType<typeof readSourceFile>
export type JavaFacts = { schema: typeof JAVA_FACTS_SCHEMA; files: Array<JavaModuleFile | JavaSourceFile> }

function readFile(input: unknown, label: string): JavaModuleFile | JavaSourceFile {
  const module = input !== null && typeof input === 'object' && Object.hasOwn(input, 'module')
  return module ? readModuleFile(input, label) : readSourceFile(input, label)
}

const readFacts = record({ schema, files: listOf(readFile) })

export function isModuleFile(file: JavaModuleFile | JavaSourceFile): file is JavaModuleFile {
  return 'module' in file
}

/** The reader's JSON, strictly: printable ASCII, at most the limit, no duplicate key, exactly the schema's fields. */
export function parseJavaFacts(bytes: Uint8Array): JavaFacts {
  if (bytes.length > JAVA_FACTS_LIMIT) throw new Error(`the facts are ${bytes.length} bytes, over the limit of ${JAVA_FACTS_LIMIT}`)
  for (const byte of bytes) {
    if (byte > 0x7e || (byte < 0x20 && byte !== 0x0a)) throw new Error('the facts hold a byte that is not printable ASCII or a newline')
  }
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  if (!text.endsWith('}\n') || text.indexOf('\n') !== text.length - 1) throw new Error('the facts are not one JSON line')
  let value: unknown
  try {
    value = parseConfigJson(text)
  } catch (error) {
    throw new Error('the facts are not JSON: ' + (error instanceof Error ? error.message : String(error)))
  }
  return readFacts(value, 'facts')
}

export type ReaderRun = { status: number | null; signal: string | null; stdout: Uint8Array; stderr: string; error: string | null }

/** Run a reader command with a clean environment, a working directory outside the tree and a time limit. */
export function runCommand(command: string, args: string[], work: string, timeoutMs: number, maxBuffer = JAVA_FACTS_LIMIT + 1): ReaderRun {
  const result = spawnSync(command, args, {
    cwd: work,
    env: { PATH: '/usr/bin:/bin', HOME: work, TMPDIR: work, LANG: 'C' },
    timeout: timeoutMs,
    killSignal: 'SIGKILL',
    maxBuffer,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const error = result.error === undefined ? null : result.error.message
  return {
    status: result.status,
    signal: result.signal,
    stdout: result.stdout ?? new Uint8Array(),
    stderr: result.stderr === null ? '' : new TextDecoder('utf-8', { fatal: false }).decode(result.stderr),
    error,
  }
}

/** The facts of a run, or why the run's output is refused: an error, a timeout, a non-zero exit or bad JSON. */
export function factsOfRun(run: ReaderRun, timeoutMs: number): JavaFacts | string {
  const stderr = run.stderr.trim().split('\n').filter(Boolean).slice(-5).join(' | ')
  if (run.error !== null && /ETIMEDOUT/.test(run.error)) return `the reader did not finish within ${timeoutMs} ms`
  if (run.error !== null && /ENOBUFS|maxBuffer/i.test(run.error)) return `the reader printed more than ${JAVA_FACTS_LIMIT} bytes`
  if (run.error !== null) return 'the reader did not run: ' + run.error
  if (run.signal !== null) return `the reader was stopped by ${run.signal}`
  if (run.status !== 0) return `the reader exited with status ${String(run.status)}${stderr === '' ? '' : ': ' + stderr}`
  try {
    return parseJavaFacts(run.stdout)
  } catch (error) {
    return 'the reader printed facts that do not match the schema: ' + (error instanceof Error ? error.message : String(error))
  }
}

export type JavaFactsResult = { modules: Comparison | null; violations: JavaFactsViolation[] }

/** Bind the adapter to the reviewed library configuration and Java policy. */
export function configuredJavaExtractor(library: LibraryConfig, policy: JavaPolicy) {
  const { composition, kernel, domains } = library.modules
  const modules = [composition, kernel, ...domains].map(module => ({ id: module.id, name: policy.modulePrefix + module.id }))
  const byName = new Map(modules.map(module => [module.name, module]))
  const diagram = library.contracts.modules
  const mainSource = policy.mainSource

  /** The arguments of a reader run: the JVM flags, the reader's class directory, the root, the list and the modules. */
  function readerArgs(reader: string, root: string, work: string): string[] {
    return ['-XX:+DisableAttachMechanism', '-XX:-UsePerfData', '--limit-modules', 'jdk.compiler',
      '-Djava.io.tmpdir=' + work, '-cp', reader, JAVA_READER_CLASS,
      root, path.join(root, policy.fileList), ...modules.map(module => module.name).sort()]
  }

  /** The committed javac file list's entries, or why it cannot be read. */
  function listEntries(root: string): string[] | string {
    const file = path.join(root, policy.fileList)
    try {
      if (!lstatSync(file).isFile()) return `${policy.fileList} is not a regular file`
      const text = readFileSync(file, 'utf8')
      if (text === '' || !text.endsWith('\n')) return `${policy.fileList} is empty or does not end with a newline`
      return text.slice(0, -1).split('\n')
    } catch (error) {
      return `cannot read ${policy.fileList}: ` + (error instanceof Error ? error.message : String(error))
    }
  }

  /** Judge facts against the file list and the modules diagram. */
  function judgeFacts(facts: JavaFacts, entries: readonly string[], contractsDir: string): JavaFactsResult {
    const violations: JavaFactsViolation[] = []
    const reader = (file: string, at: number, message: string) => violations.push({ rule: 'JAVA-reader', file, line: at, message })
    const paths = facts.files.map(file => file.path)
    if (paths.join('\n') !== entries.join('\n')) {
      const index = paths.findIndex((file, at) => file !== entries[at])
      const at = index === -1 ? paths.length : index
      reader(policy.fileList, at + 1, `the facts' files differ from the javac file list: expected ${entries[at] ?? 'the end of the list'}, found ${paths[at] ?? 'the end of the facts'} (ADR 0009: the reader reads exactly the committed list)`)
    }

    const declared = new Map<string, JavaModuleFile>()
    for (const file of facts.files.filter(isModuleFile)) {
      const name = file.module.name
      if (file.path !== `${mainSource}/${name}/${MODULE_INFO}`) {
        reader(file.path, file.module.line, `module ${name} must be declared in ${mainSource}/${name}/${MODULE_INFO}`)
      }
      if (declared.has(name)) reader(file.path, file.module.line, `module ${name} is declared twice`)
      else declared.set(name, file)
      if (!byName.has(name)) reader(file.path, file.module.line, `module ${name} is not a module of the ${diagram} diagram`)
    }
    for (const module of modules) {
      if (!declared.has(module.name)) {
        reader(`${mainSource}/${module.name}/${MODULE_INFO}`, 1, `configured module ${module.name} has no ${MODULE_INFO} in the facts (ADR 0009: a module with no file fails)`)
      }
    }
    for (const file of facts.files) {
      if (isModuleFile(file)) continue
      const parts = file.path.split('/')
      const owner = parts.slice(0, -1).join('/')
      const module = modules.find(each => owner.startsWith(`${mainSource}/${each.name}/`))
      const expected = module === undefined ? null : owner.slice(`${mainSource}/${module.name}/`.length).replaceAll('/', '.')
      if (module === undefined || expected !== file.package || !(file.package === module.name || file.package.startsWith(module.name + '.'))) {
        reader(file.path, 1, `package ${file.package} does not match its directory: a source sits in its package's directory under its module, ${mainSource}/<module>/<package path> (ADR 0009)`)
      }
    }

    let edges: Set<string>
    try {
      edges = contractEdges(loadContracts(contractsDir), diagram)
    } catch (error) {
      reader(mainSource, 1, 'cannot read the modules contract: ' + (error instanceof Error ? error.message : String(error)))
      return { modules: null, violations }
    }
    const found = new Map<string, { file: string; line: number }>()
    for (const file of declared.values()) {
      const from = byName.get(file.module.name)
      if (from === undefined) continue
      for (const required of file.module.requires) {
        const to = byName.get(required.name)
        // D32: a JDK or library module granted to this module in java-build.json is no diagram edge.
        if (to === undefined && policy.jdkModules.some(grant => grant.module === from.id && grant.requires.includes(required.name))) continue
        if (to === undefined) {
          violations.push({ rule: 'JAVA-module-edge', file: file.path, line: required.line, message: `requires ${required.name}: not a module of the ${diagram} diagram` })
          continue
        }
        const edge = `${from.id} --> ${to.id}`
        if (!found.has(edge)) found.set(edge, { file: file.path, line: required.line })
      }
    }
    const comparison = compare(edges, new Set(found.keys()))
    for (const edge of comparison.notDesigned) {
      const at = found.get(edge)
      if (at !== undefined) violations.push({ rule: 'JAVA-module-edge', ...at, message: `module edge not in ${diagram}: ${edge}` })
    }
    for (const edge of comparison.notBuilt) {
      const from = byName.get(policy.modulePrefix + (edge.split(' --> ')[0] ?? ''))
      const file = from === undefined ? undefined : declared.get(from.name)
      violations.push({ rule: 'JAVA-module-edge', file: file?.path ?? mainSource, line: file?.module.line ?? 1,
        message: `designed edge not built: ${edge} (ADR 0009: the whole slice is built at once)` })
    }
    violations.sort((left, right) => (left.file === right.file ? left.line - right.line : left.file < right.file ? -1 : 1))
    return { modules: comparison, violations }
  }

  /** The report: each violation under the Java root, the design-vs-code line when the facts were read, and a count. */
  function reportLines(root: string, result: JavaFactsResult): string[] {
    const lines = result.violations.map(violation => `JAVA ${root}/${violation.file}:${violation.line}: ${violation.message}`)
    if (result.modules !== null) lines.push(summaryLine('java ' + diagram, result.modules))
    lines.push(`java facts: ${result.violations.length} violation(s)`)
    return lines
  }

  /** Judge facts from a run's output or a file's bytes; a refused output is one JAVA-reader violation. */
  function judgeOutput(facts: JavaFacts | string, root: string, contractsDir: string): JavaFactsResult {
    if (typeof facts === 'string') return { modules: null, violations: [{ rule: 'JAVA-reader', file: policy.fileList, line: 1, message: facts }] }
    const entries = listEntries(root)
    if (typeof entries === 'string') return { modules: null, violations: [{ rule: 'JAVA-reader', file: policy.fileList, line: 1, message: entries }] }
    return judgeFacts(facts, entries, contractsDir)
  }

  return { modules, readerArgs, listEntries, judgeFacts, judgeOutput, reportLines }
}
