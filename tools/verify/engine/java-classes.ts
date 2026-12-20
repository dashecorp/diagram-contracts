// ADR 0009, "Gates on compiled classes" (class checks 1/2): read each compiled class's constant pool through
// `javap -v -p` and refuse, by owner and name, the members and types the ADR lists. javap only reads class files; it
// runs in CI and the worker VM, never on the Mac (D24). Fails closed: a javap error, an unknown constant kind or a
// line it cannot parse is a JAVA-javap violation. Grants (tools/verify/config/java-classes.json) name a class file
// and the exact findings it may have; the list is empty until the HTTP host's grant (ADR 0009, "Threads").
import { lstatSync, readdirSync, realpathSync } from 'node:fs'
import path from 'node:path'
import { TextDecoder } from 'node:util'
import { listOf, record, relativePath, schemaVersion, spelling, stringsOf } from './config-data.ts'
import { runCommand } from './java-extraction.ts'

export type ClassViolation = { rule: string; file: string; name: string }
type Entry = { kind: string; refs: number[]; text: string }
export type ClassFacts = { path: string; classes: string[]; members: string[]; indy: string[]; types: string[]; utf8: string[] }

const readGrants = record({ schemaVersion, grants: listOf(record({ file: relativePath, names: stringsOf(spelling(/^[A-Za-z0-9_/$.<>]+$/)) })) })
export type JavaClassesPolicy = ReturnType<typeof readGrants>
export const validateJavaClassesPolicy = (input: unknown) => readGrants(input, 'java-classes')

// ADR 0009, "Names": the JDK types each layer may name (class checks 2/2). An entry ending in `/` grants the types
// directly in that package; any other entry grants one type (its nested types included).
const GRANT = /^[a-z][a-z0-9_]*(?:\/[A-Za-z0-9_$]+)*\/?$/
const grantList = stringsOf(spelling(GRANT))
const readLayers = record({ schemaVersion, base: grantList,
  // D50: one named class of the composition root, the flow-log writer, may name the file types; no other class.
  writer: record({ type: spelling(/^[a-z][a-z0-9_]*(?:\/[A-Za-z0-9_]+)+$/), grants: grantList }),
  layers: record({ domain: grantList, application: grantList, infrastructure: grantList, web: grantList, face: grantList, commons: grantList, main: grantList }) })
export type JavaLayersPolicy = ReturnType<typeof readLayers>
export const validateJavaLayersPolicy = (input: unknown) => readLayers(input, 'java-layers')
const LAYERS = ['domain', 'application', 'infrastructure', 'web'] as const

/** What the app checks need: the package root (`library`), the module ids and the layer grants. */
export type AppClasses = { root: string; modules: readonly string[]; kernel: string; composition: string; layers: JavaLayersPolicy
  /** The components of each nested module (lending), whose layers sit one package deeper. */
  components: Readonly<Record<string, readonly string[]>> }

/** A class file's type name: its path without `.class`, and without the module directory javac's module mode adds. */
export function typeName(file: string): string {
  const parts = file.replace(/\.class$/, '').split('/')
  return (parts[0]?.includes('.') ? parts.slice(1) : parts).join('/')
}

/** The layer key of an app type (`library/<module>/...`), or null for a type outside the app's module packages. */
export function layerOf(type: string, app: AppClasses): keyof JavaLayersPolicy['layers'] | null {
  const [root, module, ...rest] = type.split('/')
  if (root !== app.root || module === undefined || !app.modules.includes(module) || rest.length === 0) return null
  if (module === app.composition) return 'main'
  if (module === app.kernel) return 'commons'
  // Review of dc#376, P2-2: the layer is at a fixed depth, library/<module>/<layer> or, in a nested module,
  // library/<module>/<component>/<layer>; an unknown component or a layer word at any other depth is no layer.
  const packages = rest.slice(0, -1)
  const nested = app.components[module]
  if (nested !== undefined && packages.length > 0 && !nested.includes(packages[0] ?? '')) return null
  const at = nested === undefined ? 0 : 1
  const layer = LAYERS.find(word => word === packages[at])
  if (packages.some((word, index) => index !== at && LAYERS.some(each => each === word))) return null
  if (layer !== undefined) return layer
  return packages.length <= at ? 'face' : null
}

function granted(type: string, grants: readonly string[]): boolean {
  const outer = type.split('$')[0] ?? type
  const pkg = type.slice(0, type.lastIndexOf('/') + 1)
  return grants.includes(outer) || grants.includes(pkg)
}

/** JAVA-class-root and JAVA-layer-jdk for one main class: an app module package, and only its layer's JDK types. */
export function appRefusals(file: string, facts: ClassFacts, app: AppClasses): Array<{ rule: string; name: string }> {
  const type = typeName(file)
  if (type === 'module-info') return []
  const layer = layerOf(type, app)
  if (layer === null) return [{ rule: 'JAVA-class-root', name: type }]
  const grants = [...app.layers.base, ...app.layers.layers[layer], ...type === app.layers.writer.type ? app.layers.writer.grants : []]
  const found = facts.types.filter(name => !name.startsWith(app.root + '/') && !BOOTSTRAP_TYPES.has(name) && !granted(name, grants))
  // The twin of CS-builtin's clock rule: java.time's now() reads the wall clock; only commons and the composition
  // root hold the Clock.
  if (layer !== 'commons' && layer !== 'main') {
    found.push(...facts.members.filter(member => /^java\/time\/[A-Za-z]+\.now:/.test(member)).map(member => member.slice(0, member.indexOf(':'))))
  }
  return found.map(name => ({ rule: 'JAVA-layer-jdk', name: `${name} (${layer})` }))
}

/** JAVA-class-name: a type name in both the main and the test output (ADR 0009, "Classes"). */
export function sharedNames(main: readonly string[], test: readonly string[]): ClassViolation[] {
  const tests = new Set(test.map(typeName))
  return main.filter(file => typeName(file) !== 'module-info' && tests.has(typeName(file)))
    .map(file => ({ rule: 'JAVA-class-name', file, name: typeName(file) }))
}

// The bootstraps javac emits for lambdas, string concatenation, records and pattern switches; every other member of
// java.lang.invoke and java.lang.runtime is refused, as are their types but these and MethodHandles(.Lookup).
const BOOTSTRAPS = new Set(['java/lang/invoke/LambdaMetafactory.metafactory', 'java/lang/invoke/LambdaMetafactory.altMetafactory',
  'java/lang/invoke/StringConcatFactory.makeConcatWithConstants', 'java/lang/runtime/ObjectMethods.bootstrap',
  'java/lang/runtime/SwitchBootstraps.typeSwitch', 'java/lang/runtime/SwitchBootstraps.enumSwitch'])
const BOOTSTRAP_TYPES = new Set([...BOOTSTRAPS].map(member => member.split('.')[0] ?? '')
  .concat(['java/lang/invoke/MethodHandles', 'java/lang/invoke/MethodHandles$Lookup']))
const REFUSED_TYPES = [/^java\/lang\/Thread($|\$)/, /ClassLoader$/, /^java\/lang\/ProcessBuilder($|\$)/, /^java\/util\/ServiceLoader($|\$)/,
  /^java\/util\/Timer$/, /^java\/lang\/ref\/Cleaner($|\$)/, /^java\/util\/concurrent\/(Executors|ExecutorService|ScheduledExecutorService|ForkJoinPool|ThreadPoolExecutor|ScheduledThreadPoolExecutor)($|\$)/,
  // Review of dc#374, P2-1: other common-pool entry points, refused as whole types (stricter than their members).
  /^java\/util\/concurrent\/(ForkJoinTask|RecursiveTask|RecursiveAction|CountedCompleter|SubmissionPublisher|ConcurrentHashMap)($|\$)/,
  /^java\/util\/stream\/StreamSupport$/,
  // Re-review of dc#374, P2-A: asynchronous channels run their handlers on JDK pool threads.
  // Asynchronous channels start threads; AsynchronousCloseException, which ordinary channel I/O throws, is left to the
  // layer allow-lists (no layer grants java/nio/channels).
  /^java\/nio\/channels\/Asynchronous(?!CloseException$)/,
  /^java\/lang\/(ThreadGroup|ProcessHandle)($|\$)/, /^java\/util\/stream\/Gatherers($|\$)/, /^java\/io\/Object(Input|Output)Stream($|\$)/,
  /^java\/lang\/reflect\//, /^java\/lang\/foreign\//, /^sun\/misc\//, /^jdk\/internal\//, /^java\/lang\/(invoke|runtime)\//]
const REFUSED_MEMBERS: Array<[RegExp, RegExp]> = [
  [/^java\/lang\/System$/, /^(exit|getenv|getProperty|getProperties|setProperties|setProperty|clearProperty|setIn|setOut|setErr|load|loadLibrary)$/],
  [/^java\/lang\/Runtime$/, /^(exit|halt|addShutdownHook|removeShutdownHook|exec|load|loadLibrary)$/],
  [/^java\/lang\/Class$/, /^(forName|newInstance|get(Declared)?(Method|Field|Constructor)s?)$/],
  [/^java\/lang\/reflect\//, /^(set\w*|invoke|newInstance)$/],
  [/^java\/lang\/(invoke|runtime)\//, /./],
  [/^java\/util\/Arrays$/, /^parallel/],
  // Review of dc#376, P3-1: randomness and the console without naming a Random or System type (CS-builtin's twin).
  [/^java\/lang\/(Strict)?Math$/, /^random$/], [/^java\/util\/Collections$/, /^shuffle$/], [/./, /^printStackTrace$/],
  // dc#374's leftovers: system properties through the boxed types, and resources read through a class or module.
  [/^java\/lang\/(Integer|Long|Boolean)$/, /^get(Integer|Long|Boolean)$/],
  [/./, /^(getResource|getResourceAsStream|getResources)$/],
  // Review of dc#374, P1-1: async work on any owner (CompletionStage, a CompletableFuture subclass, ...).
  [/./, /Async$|^(delayedExecutor|defaultExecutor|orTimeout|completeOnTimeout)$/],
  [/./, /^(setAccessible|invokeExact|invokeWithArguments|defineClass|parallel|parallelStream|setExecutor)$/],
]

// ADR 0009, "Test runs" (D27, review condition 7.1.5): a test names only these of JUnit's types, so no @Disabled or
// condition, no assumption or abort, no extension, timeout or launcher API can skip, drop or change a test.
const JUNIT = /^org\/(junit|opentest4j|apiguardian)\//
const JUNIT_ALLOWED = /^org\/junit\/jupiter\/api\/(Test|Assertions|DisplayName|function\/[A-Za-z]+)$/
// Review of dc#380, P3-3: assertTimeoutPreemptively runs the test's code on another thread.
const JUNIT_REFUSED_MEMBER = /^org\/junit\/jupiter\/api\/Assertions\.assertTimeoutPreemptively$/

// junit-sqlite-jdbc-review.md 7.2.4 and 7.2.5 (review of dc#380, P2-2): no constant names extension loading, a
// resource URL or sqlite-jdbc's own types and properties, and the only JDBC URLs are the reviewed forms: exactly
// jdbc:sqlite::memory:, or jdbc:sqlite: followed by one path value at run time (the bare prefix, or javac's string
// concatenation recipe with one argument, which javap prints as \u0001). A URL built from fragments is left to the
// SQL gates (7.2.6, a later slice).
const SQLITE_REFUSED = /load_?extension|:resource:|org[./]sqlite/i
const JDBC_ALLOWED = new Set(['jdbc:sqlite::memory:', 'jdbc:sqlite:', 'jdbc:sqlite:\\u0001'])

const ARGS: Record<string, RegExp> = {
  Class: /^#(\d+)$/, String: /^#(\d+)$/, MethodType: /^#(\d+)$/, Module: /^#(\d+)$/, Package: /^#(\d+)$/,
  Fieldref: /^#(\d+)\.#(\d+)$/, Methodref: /^#(\d+)\.#(\d+)$/, InterfaceMethodref: /^#(\d+)\.#(\d+)$/,
  NameAndType: /^#(\d+):#(\d+)$/, InvokeDynamic: /^#\d+:#(\d+)$/, Dynamic: /^#\d+:#(\d+)$/, MethodHandle: /^[1-9]:#(\d+)$/,
  Integer: /^-?\d+$/, Long: /^-?\d+l$/, Float: /^\S+f$/, Double: /^\S+d$/,
}
const ENUM_VALUEOF = 'java/lang/Enum.valueOf:(Ljava/lang/Class;Ljava/lang/String;)Ljava/lang/Enum;'
const MEMBER_KINDS = new Set(['Fieldref', 'Methodref', 'InterfaceMethodref'])

/** Split javap -v -p output into one section per class file and read each one's constant pool. Throws on anything it
 * does not know. */
export function parseJavap(output: string): ClassFacts[] {
  return splitJavap(output).map(section => readSection(section))
}

/** javap's output cut into one section per class file, each starting with its `Classfile <path>` line. */
export function splitJavap(output: string): string[][] {
  const lines = output.split('\n')
  if (lines.at(-1) === '') lines.pop()
  const sections: string[][] = []
  for (const line of lines) {
    if (line.startsWith('Classfile ')) sections.push([line])
    else if (sections.length === 0 || /^(Error|Warning):/.test(line)) throw new Error('javap: unexpected line: ' + line.slice(0, 200))
    else sections.at(-1)?.push(line)
  }
  return sections
}

function readSection(section: string[]): ClassFacts {
  const file = (section[0] ?? '').slice('Classfile '.length)
  const fail = (message: string): never => { throw new Error(`javap ${file}: ${message}`) }
  const start = section.indexOf('Constant pool:')
  if (start < 0) fail('no constant pool')
  const pool = new Map<number, Entry>()
  let next = 1
  let at = start + 1
  for (; at < section.length && /^\s+#\d+ = /.test(section[at] ?? ''); at++) {
    const match = /^\s+#(\d+) = (\w+)(?:\s+(.*))?$/.exec(section[at] ?? '') ?? fail('bad entry: ' + section[at])
    const [, index = '', found = '', rest = ''] = match
    // javap 25 may print a module-info's Module and Package constants with the label Unknown (dc#374's first run).
    // Only there, and only as a reference to a name, is that label read as Module; anywhere else it fails.
    const kind = found === 'Unknown' && file.endsWith('/module-info.class') && /^#\d+(\s|$)/.test(rest) ? 'Module' : found
    if (Number(index) !== next) fail(`entry #${index} out of order`)
    next += kind === 'Long' || kind === 'Double' ? 2 : 1
    if (kind === 'Utf8') { pool.set(Number(index), { kind, refs: [], text: rest }); continue }
    const grammar = ARGS[kind] ?? fail('unknown constant kind ' + kind)
    const args = (rest.split(/\s+\/\//)[0] ?? '').trim()
    const parts = grammar.exec(args) ?? fail(`bad ${kind} entry: ${args}`)
    pool.set(Number(index), { kind, refs: parts.slice(1).map(Number), text: found === kind ? '' : found })
  }
  if (pool.size === 0) fail('an empty constant pool')
  // The pool ends at javap's `{` line: a pool that stops early, or an entry printed later, is not read silently.
  if (section[at] !== '{') fail('the constant pool does not end at the { line: ' + (section[at] ?? 'the end of the output').slice(0, 200))
  if (section.slice(at).some(line => /^\s+#\d+ = /.test(line))) fail('a constant pool entry after the pool')
  const get = (index: number | undefined, kinds: string[]): Entry => {
    const entry = pool.get(index ?? -1)
    return entry !== undefined && kinds.includes(entry.kind) ? entry : fail(`#${index} is not ${kinds.join(' or ')}`)
  }
  const utf8 = (index: number | undefined) => get(index, ['Utf8']).text
  const nameAndType = (index: number | undefined) => { const nt = get(index, ['NameAndType']); return { name: utf8(nt.refs[0]), desc: utf8(nt.refs[1]) } }
  const facts: ClassFacts = { path: file, classes: [], members: [], indy: [], types: [], utf8: [] }
  const descriptors: string[] = []
  let enumValueOf = false
  for (const entry of pool.values()) {
    if (entry.kind === 'Utf8') facts.utf8.push(entry.text)
    else if (entry.kind === 'Class') facts.classes.push(utf8(entry.refs[0]))
    else if (MEMBER_KINDS.has(entry.kind)) {
      const owner = utf8(get(entry.refs[0], ['Class']).refs[0])
      const { name, desc } = nameAndType(entry.refs[1])
      facts.members.push(`${owner}.${name}:${desc}`)
      // javac's enum valueOf(String) calls Enum.valueOf(Class, String): that one descriptor names no type of the
      // enum's own (review of dc#376, P2-5); it is set aside below for an enum class only.
      if (`${owner}.${name}:${desc}` === ENUM_VALUEOF) enumValueOf = true
      else if (!BOOTSTRAPS.has(`${owner}.${name}`)) descriptors.push(desc)
    } else if (entry.kind === 'InvokeDynamic' || entry.kind === 'Dynamic') {
      const { name, desc } = nameAndType(entry.refs[0])
      facts.indy.push(`${name}:${desc}`)
      descriptors.push(desc)
    } else if (entry.kind === 'MethodType') descriptors.push(utf8(entry.refs[0]))
    else if (entry.kind === 'MethodHandle') get(entry.refs[0], [...MEMBER_KINDS])
    else if (entry.kind === 'String' || entry.kind === 'Module' || entry.kind === 'Package') {
      const name = utf8(entry.refs[0])
      // An Unknown-labelled entry read as Module must name a module or package: lower-case parts, dots or slashes.
      if (entry.text === 'Unknown' && !/^[a-z][a-z0-9_]*(?:[./][a-z][a-z0-9_]*)*$/.test(name)) fail('an Unknown constant that does not name a module: ' + name.slice(0, 200))
    }
  }
  const enumClass = section.slice(0, start).some(line => /^\s+super_class: #\d+\s+\/\/ java\/lang\/Enum$/.test(line))
  if (enumValueOf && !enumClass) descriptors.push(ENUM_VALUEOF.slice(ENUM_VALUEOF.indexOf(':') + 1))
  // The members' own descriptors and generic signatures, from the rest of the javap output.
  for (const line of section.slice(at)) {
    const descriptor = /^\s+descriptor: (\S+)$/.exec(line)
    if (descriptor?.[1] !== undefined) descriptors.push(descriptor[1])
    const signature = /^\s*Signature: #(\d+)(?:\s|$)/.exec(line)
    if (signature?.[1] !== undefined) descriptors.push(utf8(Number(signature[1])))
  }
  const types = new Set<string>()
  for (const name of facts.classes) types.add(name.startsWith('[') ? '' : name)
  // A Utf8 constant that is a lone field descriptor names a type too: a field's type or an annotation's (ADR 0009,
  // the annotation-only types an earlier slice did not see).
  for (const text of facts.utf8) if (/^\[*L[^;<]+;$/.test(text)) descriptors.push(text)
  for (const text of [...descriptors, ...facts.classes.filter(name => name.startsWith('['))]) {
    for (const match of text.matchAll(/L([^;<]+)[;<]/g)) types.add(match[1] ?? '')
  }
  types.delete('')
  facts.types = [...types].sort()
  for (const list of [facts.classes, facts.members, facts.indy]) list.sort()
  return facts
}

/** The refused names in one class's facts: members by owner and name, types by name, finalize anywhere, JUnit's
 * types beyond the test API's allow-list, and SQLite strings beyond the reviewed ones. */
export function refusals(facts: ClassFacts): Array<{ rule: string; name: string }> {
  const found = new Map<string, string>()
  for (const member of facts.members) {
    const owner = member.slice(0, member.indexOf('.'))
    const name = member.slice(owner.length + 1, member.indexOf(':'))
    if (BOOTSTRAPS.has(`${owner}.${name}`) || name === 'finalize') continue
    if (REFUSED_MEMBERS.some(([o, n]) => o.test(owner) && n.test(name))) found.set(`${owner}.${name}`, 'JAVA-member')
    if (JUNIT_REFUSED_MEMBER.test(`${owner}.${name}`)) found.set(`${owner}.${name}`, 'JAVA-test-api')
  }
  for (const text of facts.utf8) {
    if (SQLITE_REFUSED.test(text) || /jdbc:/i.test(text) && !JDBC_ALLOWED.has(text)) found.set(JSON.stringify(text.slice(0, 100)), 'JAVA-sqlite')
  }
  if (facts.utf8.includes('finalize')) found.set('finalize', 'JAVA-member')
  for (const type of facts.types) {
    if (!BOOTSTRAP_TYPES.has(type) && REFUSED_TYPES.some(pattern => pattern.test(type))) found.set(type, 'JAVA-type')
    else if (JUNIT.test(type) && !JUNIT_ALLOWED.test(type)) found.set(type, 'JAVA-test-api')
  }
  return [...found].map(([name, rule]) => ({ rule, name }))
}

/** Every .class file under `dir` (sorted, relative), refusing a link, a non-regular file and any other file. */
export function classFiles(dir: string, relative = ''): string[] {
  const files: string[] = []
  for (const entry of readdirSync(path.join(dir, relative), { withFileTypes: true }).map(each => each.name).sort()) {
    const rel = relative === '' ? entry : relative + '/' + entry
    const stats = lstatSync(path.join(dir, rel))
    if (stats.isDirectory()) files.push(...classFiles(dir, rel))
    else if (stats.isFile() && rel.endsWith('.class')) files.push(rel)
    else throw new Error(`not a regular .class file or a directory: ${rel}`)
  }
  return files
}

/** Judge the javap output of `files` (relative to `dir`, in order). */
export function judgeClasses(output: string, dir: string, files: readonly string[], policy: JavaClassesPolicy, app: AppClasses | null = null): ClassViolation[] {
  const sections = splitJavap(output)
  const root = realpathSync(dir)
  if (sections.length !== files.length) throw new Error(`javap printed ${sections.length} class file(s) for ${files.length}`)
  const violations: ClassViolation[] = []
  for (const [index, section] of sections.entries()) {
    const file = files[index] ?? ''
    const printed = (section[0] ?? '').slice('Classfile '.length)
    if (printed !== path.join(root, file)) throw new Error(`javap printed ${printed} where ${file} was expected`)
    let facts: ClassFacts
    try {
      facts = readSection(section)
    } catch (error) {
      // A class javap's output cannot be read for is its own finding; the other classes are still judged.
      const message = error instanceof Error ? error.message : String(error)
      violations.push({ rule: 'JAVA-javap', file, name: message.replace(`javap ${printed}: `, '') })
      continue
    }
    const grantedNames = new Set(policy.grants.filter(grant => grant.file === file).flatMap(grant => grant.names))
    const found = [...refusals(facts), ...app === null ? [] : appRefusals(file, facts, app)]
    for (const refusal of found) if (!grantedNames.has(refusal.name)) violations.push({ ...refusal, file })
  }
  return violations
}

export const JAVAP_TIMEOUT_MS = 120_000
export const JAVAP_OUTPUT_LIMIT = 32 * 1024 * 1024

/** Run javap on every class under `dir`; the violations, or the reason the classes could not be read. */
export function checkClasses(javap: string, dir: string, work: string, policy: JavaClassesPolicy, app: AppClasses | null = null,
  testDir: string | null = null): { files: number; violations: ClassViolation[] } {
  let files: string[] = []
  try {
    files = classFiles(dir)
    if (files.length === 0) throw new Error('no class file to check')
    const root = realpathSync(dir)
    const run = runCommand(javap, ['-J-XX:+DisableAttachMechanism', '-J-XX:-UsePerfData', '-v', '-p', ...files.map(file => path.join(root, file))],
      work, JAVAP_TIMEOUT_MS, JAVAP_OUTPUT_LIMIT)
    if (run.error !== null || run.status !== 0 || run.stderr.trim() !== '') {
      throw new Error(`javap failed (${run.error ?? 'status ' + String(run.status)}): ${run.stderr.trim().slice(0, 500)}`)
    }
    const shared = testDir === null ? [] : sharedNames(files, classFiles(testDir))
    return { files: files.length, violations: [...shared, ...judgeClasses(new TextDecoder('utf-8', { fatal: true }).decode(run.stdout), dir, files, policy, app)] }
  } catch (error) {
    return { files: files.length, violations: [{ rule: 'JAVA-javap', file: '.', name: error instanceof Error ? error.message : String(error) }] }
  }
}

export function classLines(result: { files: number; violations: ClassViolation[] }): string[] {
  const lines = result.violations.map(v => `JAVA ${v.file}: ${v.rule} ${v.name}`).sort()
  lines.push(`java classes: ${result.violations.length} violation(s) in ${result.files} class file(s)`)
  return lines
}
