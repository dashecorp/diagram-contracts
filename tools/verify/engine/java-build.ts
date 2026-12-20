// The Java gates that run before any JDK command (ADR 0009, "Gates before any JDK command"). They read text only:
// nothing in apps/java runs, and no JDK runs on the Mac (D24). JAVA-tree is NET-tree's twin, JAVA-pin NET-pin's
// (ADR 0005); JAVA-test-tree keeps every Java test the lead's; JAVA-module holds each module-info.java to an
// allow-list and its requires to the modules diagram; JAVA-files compares the committed javac file list with the
// one this file generates.
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { loadContracts } from '../contracts.ts'
import { SAFE_NAME, dotfileAdvice, walkTree } from './build-tree.ts'
import type { LibraryConfig } from './config.ts'
import { listOf, record, relativePath, schemaVersion, spelling, stringsOf, unique } from './config-data.ts'
import { flowchart } from './node-domain.ts'
import type { RuleKind } from './rule-register.ts'
import type { RunResult, Without } from './report.ts'

/** `rule` is the id in tools/verify/rules.ts (D52). `file` is relative to the Java root. */
export type JavaViolation = { rule: string; file: string; line: number; message: string }

// A package directory below a module's own package: a lower-case Java identifier.
const PACKAGE_PART = /^[a-z][a-z0-9_]*$/
const MODULE_ID = /^[a-z][a-z0-9]*$/
const MODULE_INFO = 'module-info.java'

const readFilePin = record({ path: relativePath, sha256: spelling(/^[0-9a-f]{64}$/) })
const readJava = record({
  schemaVersion,
  root: relativePath,
  mainSource: relativePath,
  testSource: relativePath,
  modulePrefix: spelling(/^[a-z][a-z0-9]*(?:\.[a-z][a-z0-9]*)*\.$/),
  fileList: spelling(SAFE_NAME),
  pins: listOf(readFilePin),
  tests: listOf(readFilePin),
  // The JDK and library modules each app module may require besides its diagram edges (D32, ADR 0009).
  jdkModules: listOf(record({ module: spelling(MODULE_ID), requires: stringsOf(spelling(/^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+$/)) })),
})

export type JavaPolicy = ReturnType<typeof readJava>

function within(file: string, directory: string): boolean {
  return file === directory || file.startsWith(directory + '/')
}

/** The Java modules: one per module of the library configuration, named prefix + id (ADR 0009). */
function javaModules(library: LibraryConfig, prefix: string): { id: string; name: string }[] {
  const { composition, kernel, domains } = library.modules
  return [composition, kernel, ...domains].map(module => {
    if (!MODULE_ID.test(module.id)) throw new Error('java-build: module id is not a lower-case Java name: ' + module.id)
    return { id: module.id, name: prefix + module.id }
  })
}

/** Validate the Java build policy against the library configuration it serves. */
export function validateJavaPolicy(input: unknown, library: LibraryConfig): JavaPolicy {
  const policy = readJava(input, 'java-build')
  const { mainSource, testSource } = policy
  if (within(mainSource, testSource) || within(testSource, mainSource)) throw new Error('java-build: the main and test trees overlap')
  unique([...policy.pins, ...policy.tests].map(pin => pin.path), 'java-build pin paths')
  for (const pin of policy.pins) {
    if (within(pin.path, testSource)) throw new Error('java-build: a build pin lies in the test tree: ' + pin.path)
  }
  for (const pin of policy.tests) {
    if (!within(pin.path, testSource) || pin.path === testSource) throw new Error('java-build: a test pin lies outside the test tree: ' + pin.path)
  }
  const ids = new Set(javaModules(library, policy.modulePrefix).map(module => module.id))
  unique(policy.jdkModules.map(grant => grant.module), 'java-build jdkModules')
  for (const grant of policy.jdkModules) {
    if (!ids.has(grant.module)) throw new Error('java-build: a JDK module grant names no configured module: ' + grant.module)
    const own = grant.requires.find(name => name.startsWith(policy.modulePrefix))
    if (own !== undefined) throw new Error('java-build: an app module is granted as a JDK module: ' + own)
  }
  const pinned = new Set(policy.pins.map(pin => pin.path))
  if (!pinned.has(policy.fileList)) throw new Error('java-build: the javac file list must have a protected file pin')
  for (const module of javaModules(library, policy.modulePrefix)) {
    const info = mainSource + '/' + module.name + '/' + MODULE_INFO
    if (!pinned.has(info)) throw new Error('java-build: configured module is missing a build pin: ' + info)
  }
  return policy
}

function sha256(file: string): string {
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}

function lineAt(text: string, index: number): number {
  let line = 1
  for (let at = 0; at < index; at++) if (text.charCodeAt(at) === 10) line++
  return line
}

type Token = { text: string; line: number }

/** Bind the pre-JDK checks to a validated policy. These readers require only Node built-ins. */
export function configuredJava(library: LibraryConfig, policy: JavaPolicy) {
  const { root, mainSource, testSource, fileList } = policy
  const modules = javaModules(library, policy.modulePrefix)
  const byName = new Map(modules.map(module => [module.name, module]))
  const jdkGrants = new Map(policy.jdkModules.map(grant => [grant.module, grant.requires]))
  const names = modules.map(module => module.name).sort()
  const diagram = library.contracts.modules
  const pins: Readonly<Record<string, string>> = Object.freeze(Object.fromEntries(policy.pins.map(pin => [pin.path, pin.sha256])))
  const tests: Readonly<Record<string, string>> = Object.freeze(Object.fromEntries(policy.tests.map(pin => [pin.path, pin.sha256])))
  const advice = dotfileAdvice(root, policy.pins.map(pin => pin.path))
  const regenerate = `regenerate it with node ${library.roots.verifier}/java-build-files.ts --files and pin it (ADR 0009)`
  const entry = root + '/' + mainSource + '/' + policy.modulePrefix + library.modules.composition.id + '/' + MODULE_INFO

  /** For a path under the main tree: its module and the directories between the module root and the file. */
  function placeInMain(file: string): { module: string; dirs: string[]; name: string } | null {
    if (!file.startsWith(mainSource + '/')) return null
    const parts = file.slice(mainSource.length + 1).split('/')
    if (parts.length < 2) return null
    const module = parts[0] ?? ''
    return { module, dirs: parts.slice(1, -1), name: parts.at(-1) ?? '' }
  }

  /** Why a directory is not on the allow-list, or null. */
  function directoryProblem(dir: string): string | null {
    if (within(dir, testSource)) return null
    if (within(mainSource, dir) || within(testSource, dir)) return null
    if (!dir.startsWith(mainSource + '/')) {
      return `directory not allowed: ${root} holds only ${mainSource} and ${testSource} and the pinned build files (ADR 0009)`
    }
    const [module = '', ...packages] = dir.slice(mainSource.length + 1).split('/')
    if (!byName.has(module)) {
      return `${module} is not a module of the ${diagram} diagram: ${root}/${mainSource} holds only ${new Intl.ListFormat('en').format(names)} (ADR 0009)`
    }
    const own = module.split('.')
    for (const [index, part] of packages.entries()) {
      if (index < own.length ? part !== own[index] : !PACKAGE_PART.test(part)) {
        return `a package directory outside ${module}: a module holds only its own packages, ${module} and below, in lower-case names (ADR 0009)`
      }
    }
    return null
  }

  /** JAVA-tree's file rule for a file outside the test tree that no pin covers. */
  function fileProblem(file: string): string | null {
    if (/\.(class|jar)$/i.test(file)) return `no class file or jar in ${root}: build output and libraries stay out of the tree (ADR 0009)`
    if (file.endsWith('.md')) return null
    if (!file.endsWith('.java')) {
      return `only the pinned build files, Java sources (.java) and Markdown (.md) may be in ${root}; a resource or a new build file is refused, a build file is the lead's, with its pin (ADR 0009)`
    }
    const place = placeInMain(file)
    if (place === null || place.dirs.length === 0 && place.name !== MODULE_INFO) {
      return `a Java source belongs in a package of a module under ${root}/${mainSource} (ADR 0009)`
    }
    if (place.name === MODULE_INFO) {
      return place.dirs.length === 0 ? null : `${MODULE_INFO} only at a module's root (ADR 0009)`
    }
    if (place.dirs.length < place.module.split('.').length) {
      return `a Java source outside ${place.module}'s own packages, ${place.module} and below (ADR 0009)`
    }
    return null
  }

  /** JAVA-tree, JAVA-pin and JAVA-test-tree on the Java tree at `base`. */
  function checkJavaTree(base: string): JavaViolation[] {
    const { files, findings: violations } = walkTree(base, {
      rule: 'JAVA-tree',
      pinned: file => Object.hasOwn(pins, file),
      dotfileAdvice: advice,
      directoryProblem: (file, name) => name.toUpperCase() === 'META-INF'
        ? `no META-INF in ${root}: resources, services and manifests are refused (ADR 0009)`
        : directoryProblem(file),
    })
    const present = new Set(files)
    for (const pinned of Object.keys(pins)) {
      if (!present.has(pinned)) violations.push({ rule: 'JAVA-pin', file: pinned, line: 1, message: 'a pinned build file is missing' })
    }
    for (const pinned of Object.keys(tests)) {
      if (!present.has(pinned)) violations.push({ rule: 'JAVA-test-tree', file: pinned, line: 1, message: 'a pinned test file is missing: every Java test is the lead\'s (ADR 0009)' })
    }
    for (const file of files) {
      const full = path.join(base, file)
      if (within(file, testSource)) {
        if (!Object.hasOwn(tests, file)) {
          violations.push({ rule: 'JAVA-test-tree', file, line: 1, message: `${root}/${testSource} holds exactly the pinned test files: every Java test is the lead's, given with its pin (ADR 0009)` })
        } else if (sha256(full) !== tests[file]) {
          violations.push({ rule: 'JAVA-test-tree', file, line: 1, message: 'a pinned test differs from its SHA-256: every Java test is the lead\'s (ADR 0009)' })
        }
        continue
      }
      if (Object.hasOwn(pins, file)) {
        if (sha256(full) !== pins[file]) {
          violations.push({
            rule: 'JAVA-pin', file, line: 1,
            message: `a protected build file (ADR 0005) differs from its pinned SHA-256: only the lead changes it, with ${library.roots.verifier}/config/java-build.json and the VM pins`,
          })
        }
        continue
      }
      const problem = fileProblem(file)
      if (problem !== null) violations.push({ rule: 'JAVA-tree', file, line: 1, message: problem })
    }
    return violations
  }

  // ---------------------------------------------------------------- module-info.java

  const FORM = 'the allowed form is module <name> { requires <module>; exports <package> [to <module>, ...]; }'

  /** JAVA-module on one module-info.java: the allow-list and the modules diagram's edges. */
  function checkModuleInfo(text: string, module: string, edges: ReadonlySet<string>): Array<{ line: number; message: string }> {
    const findings: Array<{ line: number; message: string }> = []
    // javac reads unicode escapes before it lexes, so a backslash, a comment or a non-ASCII character is refused.
    const stray = /[^A-Za-z0-9_.;,{} \n]/.exec(text)
    if (stray !== null) {
      return [{ line: lineAt(text, stray.index), message: `${MODULE_INFO} holds only ASCII names, ; , { }, spaces and newlines: no comment, annotation, tab, carriage return or unicode escape (ADR 0009)` }]
    }
    const tokens: Token[] = [...text.matchAll(/[A-Za-z0-9_.]+|[{};,]/g)].map(match => ({ text: match[0], line: lineAt(text, match.index) }))
    let at = 0
    const next = (): Token | undefined => tokens[at++]
    const NAME = /^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)*$/
    const own = byName.get(module)
    const fail = (token: Token | undefined, message: string) => {
      findings.push({ line: token?.line ?? lineAt(text, text.length), message })
      return findings
    }
    const head = next()
    if (head?.text === 'open') return fail(head, 'no open module: a module opens nothing (ADR 0009)')
    if (head?.text !== 'module') return fail(head, FORM)
    const name = next()
    if (name === undefined || !NAME.test(name.text)) return fail(name, FORM)
    if (name.text !== module) findings.push({ line: name.line, message: `module ${name.text} is declared in ${module}'s directory` })
    if (next()?.text !== '{') return fail(tokens[at - 1], FORM)
    const required = new Set<string>()
    const exported = new Set<string>()
    let close: Token | undefined
    while (close === undefined) {
      const directive = next()
      if (directive === undefined) return fail(directive, FORM)
      if (directive.text === '}') { close = directive; break }
      if (directive.text === 'opens' || directive.text === 'uses' || directive.text === 'provides') {
        findings.push({ line: directive.line, message: `no ${directive.text}: a module-info.java holds only requires and exports (ADR 0009)` })
        while (at < tokens.length && tokens[at]?.text !== ';') at++
        at++
        continue
      }
      if (directive.text === 'requires') {
        const target = next()
        if (target?.text === 'transitive' || target?.text === 'static') {
          findings.push({ line: target.line, message: 'no requires transitive or requires static: a plain requires for each edge of the diagram (ADR 0009)' })
          while (at < tokens.length && tokens[at]?.text !== ';') at++
          at++
          continue
        }
        if (target === undefined || !NAME.test(target.text)) return fail(target, FORM)
        const end = next()
        if (end?.text !== ';') return fail(end, FORM)
        const peer = byName.get(target.text)
        const jdk = own !== undefined && peer === undefined && jdkGrants.get(own.id)?.includes(target.text) === true
        if (required.has(target.text)) findings.push({ line: target.line, message: `requires ${target.text} twice` })
        else if (peer === undefined) {
          if (!jdk) findings.push({ line: target.line, message: `requires ${target.text} is neither an edge of the ${diagram} diagram nor a JDK module granted to ${module} in ${library.roots.verifier}/config/java-build.json (ADR 0009, D32)` })
        } else if (own === undefined || peer === undefined || !edges.has(own.id + ' -> ' + peer.id)) {
          const edge = own !== undefined && peer !== undefined ? `${own.id} --> ${peer.id}` : `${module} --> ${target.text}`
          findings.push({ line: target.line, message: `requires ${target.text} is not an edge of the ${diagram} diagram (${edge}): requires are the diagram's edges (ADR 0009)` })
        }
        required.add(target.text)
        continue
      }
      if (directive.text === 'exports') {
        const pkg = next()
        if (pkg === undefined || !NAME.test(pkg.text) || pkg.text === 'to') return fail(pkg, FORM)
        if (!within(pkg.text.replaceAll('.', '/'), module.replaceAll('.', '/'))) {
          findings.push({ line: pkg.line, message: `exports ${pkg.text}: a module exports only its own packages, ${module} and below (ADR 0009)` })
        }
        if (exported.has(pkg.text)) findings.push({ line: pkg.line, message: `exports ${pkg.text} twice` })
        exported.add(pkg.text)
        let after = next()
        if (after?.text === 'to') {
          const targets = new Set<string>()
          do {
            const target = next()
            if (target === undefined || !NAME.test(target.text)) return fail(target, FORM)
            const reader = byName.get(target.text)
            if (targets.has(target.text)) findings.push({ line: target.line, message: `exports ${pkg.text} to ${target.text} twice` })
            else if (own === undefined || reader === undefined || !edges.has(reader.id + ' -> ' + own.id)) {
              findings.push({ line: target.line, message: `exports ${pkg.text} to ${target.text}: only to a module with an edge to ${module} in the ${diagram} diagram (ADR 0009)` })
            }
            targets.add(target.text)
            after = next()
          } while (after?.text === ',')
        }
        if (after?.text !== ';') return fail(after, FORM)
        continue
      }
      return fail(directive, FORM)
    }
    if (at < tokens.length) return fail(tokens[at], FORM)
    if (own !== undefined) {
      for (const peer of modules) {
        if (edges.has(own.id + ' -> ' + peer.id) && !required.has(peer.name)) {
          findings.push({ line: close.line, message: `missing requires ${peer.name}: the ${diagram} diagram has ${own.id} --> ${peer.id}, and requires are its edges (ADR 0009)` })
        }
      }
    }
    return findings
  }

  /** JAVA-module on each module root's module-info.java present in the tree at `base`. */
  function checkModules(base: string, contractsDir: string): JavaViolation[] {
    let edges: Set<string>
    try {
      edges = new Set(flowchart(loadContracts(contractsDir), diagram).edges.map(edge => `${edge.from} -> ${edge.to}`))
    } catch (error) {
      return [{ rule: 'JAVA-module', file: mainSource, line: 1, message: 'cannot read the modules contract: ' + (error instanceof Error ? error.message : String(error)) }]
    }
    const violations: JavaViolation[] = []
    for (const module of modules) {
      const file = mainSource + '/' + module.name + '/' + MODULE_INFO
      const full = path.join(base, file)
      if (!existsSync(full) || !lstatSync(full).isFile()) continue
      for (const finding of checkModuleInfo(readFileSync(full, 'utf8'), module.name, edges)) {
        violations.push({ rule: 'JAVA-module', file, ...finding })
      }
    }
    return violations
  }

  // ---------------------------------------------------------------- the javac file list

  /** Every .java file under each module root, relative to the Java root, sorted: what javac compiles. */
  function javacFiles(base: string): string[] {
    const found: string[] = []
    function collect(relative: string): void {
      for (const entry of readdirSync(path.join(base, relative), { withFileTypes: true })) {
        const rel = relative + '/' + entry.name
        const stats = lstatSync(path.join(base, rel))
        // JAVA-tree refuses a link or an unsafe name; the list never carries one into javac's argument file.
        if (stats.isSymbolicLink() || !SAFE_NAME.test(entry.name)) continue
        if (stats.isDirectory()) collect(rel)
        else if (stats.isFile() && entry.name.endsWith('.java')) found.push(rel)
      }
    }
    for (const module of modules) {
      const dir = mainSource + '/' + module.name
      const full = path.join(base, dir)
      if (existsSync(full) && lstatSync(full).isDirectory()) collect(dir)
    }
    return found.sort()
  }

  /** JAVA-files: the committed list equals the generated one, line for line. A missing list is JAVA-pin's. */
  function checkFileList(base: string): JavaViolation[] {
    const full = path.join(base, fileList)
    if (!existsSync(full) || !lstatSync(full).isFile()) return []
    const committed = readFileSync(full, 'utf8')
    const expected = javacFiles(base).map(file => file + '\n').join('')
    if (committed === expected) return []
    if (committed + '\n' === expected) {
      return [{ rule: 'JAVA-files', file: fileList, line: lineAt(committed, committed.length), message: `the javac file list must end with a newline; ${regenerate}` }]
    }
    const have = committed.split('\n')
    const want = expected.split('\n')
    let index = 0
    while (have[index] === want[index]) index++
    // A file ends with a newline, so the empty last piece of the split is the end of the file.
    const shown = (lines: string[]) => index >= lines.length - 1 ? 'the end of the file' : `"${lines[index]}"`
    const found = shown(have)
    const wanted = shown(want)
    return [{ rule: 'JAVA-files', file: fileList, line: index + 1, message: `the javac file list differs from the generated list of every .java file under each module root: expected ${wanted}, found ${found}; ${regenerate}` }]
  }

  /** Every pre-JDK violation of the Java tree at `base`, sorted by file and line. */
  function checkJava(base: string, contractsDir: string): JavaViolation[] {
    return [...checkJavaTree(base), ...checkModules(base, contractsDir), ...checkFileList(base)]
      .sort((left, right) => (left.file === right.file ? left.line - right.line : left.file < right.file ? -1 : 1))
  }

  /** The Java root must be a real directory: a missing root is JAVA-pin (every pin is missing), a link or a file is
   * JAVA-tree (the gates, and later javac, would read a tree outside apps/). Otherwise every finding of checkJava.
   * File names are relative to `repo`. */
  function checkJavaRepository(repo: string, contractsDir: string): JavaViolation[] {
    const base = path.join(repo, root)
    let stats
    try { stats = lstatSync(base) } catch {
      return [{ rule: 'JAVA-pin', file: root, line: 1, message: `the configured Java root is missing: ${root} holds the pinned build files (ADR 0005, ADR 0009)` }]
    }
    if (!stats.isDirectory()) {
      return [{ rule: 'JAVA-tree', file: root, line: 1, message: `${root} must be a real directory, not a link or a file (ADR 0009)` }]
    }
    return checkJava(base, contractsDir).map(violation => ({ ...violation, file: root + '/' + violation.file }))
  }

  /** all.ts's JAVA lines. A detached tree with no apps directory adds none; in a repository with apps/, a missing,
   * linked or broken Java tree fails. */
  function javaReport(repo: string, contractsDir: string, without: Without, classify: (id: string) => RuleKind): RunResult {
    try { lstatSync(path.join(repo, library.roots.apps)) } catch { return { lines: [], exitCode: 0, dropped: 0 } }
    const all = checkJavaRepository(repo, contractsDir)
    const kept = without === null ? all : all.filter(violation => classify(violation.rule) !== without)
    const lines = kept.map(violation => `JAVA ${violation.file}:${violation.line}: ${violation.message}`)
    lines.push(`JAVA: ${kept.length} violation(s)`)
    return { lines, exitCode: kept.length > 0 ? 1 : 0, dropped: all.length - kept.length }
  }

  return { root, entry, PINNED_JAVA_FILES: pins, PINNED_JAVA_TESTS: tests, checkJavaTree, checkModuleInfo, checkModules, javacFiles, checkFileList, checkJava, checkJavaRepository, javaReport }
}
