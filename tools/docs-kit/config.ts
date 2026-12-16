// Docs kit (milestone C, build step C1, issue #296): what a repository owns comes in through one config file at its
// root, docs-kit.config.json. In this step it holds the page set the always-on checks read. Without the file the kit
// uses DEFAULT_PAGES, the set the checks read before the kit existed. The repository root is always handed in by the
// command that runs the kit (its entry), never derived from where the kit's own files lie, so a kit vendored at any
// depth reads the right repository. An empty page set fails every command unless the config sets `allowEmpty: true`,
// so a missing or mistyped config cannot quietly check nothing. Plain Node, no package (ADR 0002).
import { lstatSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { RECORD_TYPES } from './schema.ts'

/** The config file's path in a repository. */
export const CONFIG_FILE = 'docs-kit.config.json'

/** Which Markdown pages the checks read: every repository path one `include` pattern matches and no `exclude`
 * pattern matches. A pattern is a path relative to the repository root, `/`-separated, where `*` stands for any
 * characters of one path segment and a `**` segment for any number of folders (never `.git` or `node_modules`).
 * `allowEmpty` lets the set match no page; otherwise an empty set fails. */
export type PageSet = { include: string[]; exclude: string[]; allowEmpty?: boolean }

/** Build step C2 (issue #298): what the Docs Standard reads besides the page set. Build step C3 (issue #300): a config
 * file the Docs Standard reads gives every key. Only a module that calls the kit's functions directly on a repository
 * without a config file (the pilot's own test fixtures) gets the values the pilot used before the kit existed
 * (DEFAULT_STANDARD). Build step C4 (issue #302, review L7 of PR #301): the kit's command, docs-kit.ts, refuses to run
 * without a config file, so a vendored kit run as a command never reads the pilot's paths. Paths are relative to the
 * repository root, `/`-separated, with no wildcard, and none passes through node_modules, .git or .github (the workflow
 * excepted, which lives under .github). */
export type StandardSettings = {
  types?: string[]
  inventory?: string
  rulings?: string
  /** Issue #359: the name of the generated block that holds the coverage figure, `<!-- generated:<name> -->`. Optional;
   * without it no block holds the figure and the `coverage` command only prints it. */
  coverage?: string
  /** The JSON file that holds the root pages' fields (`pages`) and the generators map (`generators`). */
  fields: string
  /** Pages at the root that GitHub shows every visitor: their fields live in `fields`, not in front matter. Each one
   * that exists is read with the page set. */
  rootPages: string[]
  /** The workflow whose live steps hold a generated page's check and a guide's doc:ci lines. Read, never run. Security
   * review S1 (issue #304, finding H1): a file directly under .github/workflows/ with a .yml or .yaml name (the only
   * place GitHub runs a workflow from), and a regular file reached through real folders when it exists. */
  workflow: string
  /** The first folders a backticked path is always read under, besides every top-level folder of the repository. */
  pathRoots: string[]
  /** The first folders of a test file a page names (`<file> > <title>`). */
  testRoots: string[]
  /** Build step C3 (issue #300, the plan): the run allowlist, the (program, script) pairs a guide's run line may
   * start; a script, not a folder. */
  run: RunEntry[]
  /** The test file whose tests run the guide steps; the evidence step finds each step there by its title. */
  guideRunner: string
  /** Kit 0.1.1 part 1 (issue #312, #306): pages below the root whose fields live in `fields`, as a root page's do, for a
   * page that cannot carry front matter (one exported as it is). Optional; none when absent. */
  nestedPages?: string[]
  /** Kit 0.1.1 part 1 (issue #312): where a verified-by marker may name a Python test, `<file> > <Class>.<method>`: the
   * first folders of the test file (`roots`) and the patterns its file name matches (`files`, such as `test_*.py`).
   * Optional; without it no marker names a Python test. The kit reads such a file as text and never runs Python. */
  pythonTests?: PythonTests
  /** Kit 0.1.1 part 2 (issue #315; security review S1, section 3): the interpreters a run entry may name besides this
   * Node, by program. Optional; without it no run entry and no run line names `python3`. */
  interpreters?: Interpreters
  /** Kit 0.1.1 part 2 (issue #315): generated blocks whose expected text is a command's standard output, by name: a
   * `<!-- generated:<name> -->` block names one. The command is a run line the run allowlist allows from the
   * repository root. Optional; none when absent. */
  generatedCommands?: Record<string, GeneratedCommand>
}

/** StandardSettings.pythonTests. */
export type PythonTests = { roots: string[]; files: string[] }

/** Kit 0.1.1 part 2 (issue #315; security review S1, section 3): one interpreter the kit may start. `path` is the
 * absolute path the config names (never a name looked up on PATH); `realPath` the absolute path it must resolve to
 * (realpath) before every run, which is the file the kit starts; `version` what it must print for `--version` before
 * every run (`Python 3.12.3`); `runRoots` the folders of the repository its scripts must lie under, by real path. The
 * kit always starts it with `-I -B` before the script (INTERPRETER_FLAGS); the config cannot change them. */
export type Interpreter = { path: string; realPath: string; version: string; runRoots: string[] }

/** StandardSettings.interpreters: `python3` is the only program an interpreter entry may name in this kit version. */
export type Interpreters = { python3?: Interpreter }

/** StandardSettings.generatedCommands: one run line, run from the repository root, and its timeout in seconds. */
export type GeneratedCommand = { command: string; timeout: number }

/** The flags the kit puts before the script whenever it starts an interpreter: isolated mode (no PYTHON* variable, no
 * user site folder, the script's folder and the working directory not on sys.path) and no bytecode written. */
export const INTERPRETER_FLAGS: readonly string[] = ['-I', '-B']

/** The keys of `standard` a config may leave out (kit 0.1.1 part 1, issue #312; part 2, issue #315): every other key is
 * required. */
export const OPTIONAL_STANDARD_KEYS: readonly string[] = ['nestedPages', 'pythonTests', 'interpreters', 'generatedCommands', 'types', 'inventory', 'rulings', 'coverage']

/** The pages whose fields live in the fields file, not in front matter: the root pages, then the nested pages. */
export const fieldPagesOf = (settings: Pick<StandardSettings, 'rootPages' | 'nestedPages'>): string[] =>
  [...settings.rootPages, ...settings.nestedPages ?? []]

/** One entry of the run allowlist: a guide's line `node <script> [arguments]` (or `npm run` of a package script that
 * is one) runs only when `script`, its path from the repository root, is listed with `program` `node`. `node` is this
 * Node (process.execPath), never a program looked up on PATH. Security review S1 (issue #304, finding M4): `args`,
 * when given, is the exact list of arguments a line must pass after the script (`[]` for none), and `cwd`, when given,
 * the one directory a block may run it from (`.` for the repository root); a line with other arguments, or a block in
 * another directory, is refused. Kit 0.1.1 part 2 (issue #315): `program` may be `python3` only when
 * `standard.interpreters.python3` exists; such an entry pins both `args` and `cwd`, and its script is a `.py` file
 * under one of the interpreter's `runRoots`. */
export type RunEntry = { program: 'node' | 'python3'; script: string; args?: string[]; cwd?: string }

/** The programs a run entry may name (security review S1, section 3: a table, not a PATH lookup). `node` is this Node,
 * with `--disallow-code-generation-from-strings`; `python3` is the absolute interpreter of
 * `standard.interpreters.python3`, with INTERPRETER_FLAGS, and only when that entry exists. Any other program is
 * refused, and so is `python3` without its interpreter entry. */
export const RUN_PROGRAMS: readonly string[] = ['node', 'python3']

/** Folders no settings list, path or run script may pass through: installed packages, git's own folder and the
 * workflows, which a run step must never reach (review L1 of PR #299). */
export const NEVER_ENTERED: readonly string[] = ['node_modules', '.git', '.github']

/** Security review S1 (issue #304, finding H1): where `standard.workflow` may point, the folder GitHub runs workflows
 * from and nothing under it. */
export const WORKFLOW_PATH = /^\.github\/workflows\/[A-Za-z0-9._-]+\.ya?ml$/

/** Whether a relative `/`-separated path passes through a folder of NEVER_ENTERED. Build step C4 (review L2 of PR
 * #301): a segment is compared in lower case and without trailing dots and spaces, the forms a case-insensitive file
 * system (macOS, Windows) or Windows' name rules read as the same folder (`Node_Modules`, `.GIT`, `.git.`). */
export const entersNever = (file: string): boolean =>
  file.split('/').some(segment => NEVER_ENTERED.includes(segment.toLowerCase().replace(/[. ]+$/, '')))

/** The page set, and where it came from: the repository's config file, or the default when there is none; the Docs
 * Standard's settings, undefined when the config file has no `standard` section (the always-on checks need none; the
 * Docs Standard then refuses to run, see standardSettingsOf); and build step C4 (issue #302), the repository's plugin
 * module, the one file outside the kit that the kit's command (docs-kit.ts) loads, undefined when it names none. */
export type KitConfig = { pages: PageSet; source: 'config' | 'default'; standard: StandardSettings | undefined; plugin?: string }

/** The extensions a plugin module may have: TypeScript Node runs by stripping types, or a JavaScript module. */
export const PLUGIN_EXTENSIONS: readonly string[] = ['.ts', '.mjs']

/** Folders a walk never enters. */
const SKIPPED = new Set(['.git', 'node_modules'])

/** The pages under docs/ and the root README. */
export const DEFAULT_PAGES: PageSet = { include: ['docs/**/*.md', 'README.md'], exclude: [] }

/** The settings the pilot (dashecorp/diagram-contracts) used before the kit existed. */
export const DEFAULT_STANDARD: StandardSettings = {
  fields: 'tools/verify/config/docs-standard.json',
  rootPages: ['README.md', 'PRINCIPLES.md'],
  workflow: '.github/workflows/ci.yml',
  pathRoots: ['apps', 'tools', 'docs', 'scripts'],
  testRoots: ['apps', 'scripts', 'tools', 'demo'],
  run: [{ program: 'node', script: 'tools/verify/dotnet-build-files.ts' }],
  guideRunner: 'tools/verify/docs-guides.test.ts',
}

function stringList(value: unknown, name: string): string[] {
  if (!Array.isArray(value) || !value.every(item => typeof item === 'string' && validPattern(item))) {
    throw new Error(`${CONFIG_FILE}: ${name} must be a list of relative path patterns`)
  }
  return value
}

/** A name of one path segment: letters, digits, `.`, `_` and `-`, not ending in `.` (so neither `.` nor `..`, and not
 * a name Windows reads without its trailing dot, review L2 of PR #301). */
const SEGMENT = /^[A-Za-z0-9._-]*[A-Za-z0-9_-]$/
const isSegment = (value: unknown): value is string => typeof value === 'string' && SEGMENT.test(value)
/** A relative file path of such segments. */
const isFile = (value: unknown): value is string => typeof value === 'string' && value.split('/').every(isSegment)

/** What a relative path of the repository is, read with lstat and never followed: a regular file reached through real
 * folders, nothing at all, or something else (a folder, a symbolic link on the way or at the end, a device). */
export function entryKind(repo: string, file: string): 'file' | 'missing' | 'other' {
  const parts = file.split('/')
  let at = repo
  for (const [index, part] of parts.entries()) {
    at = path.join(at, part)
    let entry
    try {
      entry = lstatSync(at)
    } catch (error) {
      if (error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) return 'missing'
      throw error
    }
    if (index === parts.length - 1) return entry.isFile() ? 'file' : 'other'
    if (!entry.isDirectory()) return 'other'
  }
  return 'other'
}

/** Build step C4 (issue #302): the plugin module the config names, a relative file path outside node_modules, .git
 * and .github, with an extension of PLUGIN_EXTENSIONS, which is a regular file under real folders when it exists. */
function pluginFile(repo: string, value: unknown): string {
  if (!isFile(value) || !PLUGIN_EXTENSIONS.some(extension => value.endsWith(extension))) {
    throw new Error(`${CONFIG_FILE}: plugin must be a relative path of a ${PLUGIN_EXTENSIONS.join(' or ')} file`)
  }
  if (entersNever(value)) throw new Error(`${CONFIG_FILE}: plugin may not be under ${NEVER_ENTERED.join(', ')}`)
  if (entryKind(repo, value) === 'other') throw new Error(`${CONFIG_FILE}: plugin ${value} is not a regular file under real folders`)
  return value
}

export function rulingsPath(value: unknown): string {
  if (!isFile(value) || entersNever(value) || !value.endsWith('.md')) {
    throw new Error(`${CONFIG_FILE}: standard.rulings must be a relative Markdown path outside ${NEVER_ENTERED.join(', ')}`)
  }
  return value
}

/** Also used before looking up the inventory named by a committed config in git. */
export function standardFilePath(key: 'fields' | 'workflow' | 'guideRunner' | 'inventory', entry: unknown): string {
  if (!isFile(entry)) throw new Error(`${CONFIG_FILE}: standard.${key} must be a relative file path`)
  if (key !== 'workflow' && entersNever(entry)) throw new Error(`${CONFIG_FILE}: standard.${key} may not be under ${NEVER_ENTERED.join(', ')}`)
  return entry
}

function standardSettings(repo: string, value: unknown): StandardSettings {
  const keys = Object.keys(DEFAULT_STANDARD)
  const given = record(value, 'standard', [...keys, ...OPTIONAL_STANDARD_KEYS])
  const missing = keys.filter(key => !(key in given))
  if (missing.length) {
    throw new Error(`${CONFIG_FILE}: standard lacks ${missing.join(', ')}; a config gives every key, so no default of the pilot applies`)
  }
  const file = (key: 'fields' | 'workflow' | 'guideRunner' | 'inventory'): string => {
    const entry = standardFilePath(key, given[key])
    // Security review S1 (finding H1): a YAML file elsewhere is one GitHub never runs, so it cannot stand for CI.
    if (key === 'workflow' && !WORKFLOW_PATH.test(entry)) {
      throw new Error(`${CONFIG_FILE}: standard.workflow must be a .yml or .yaml file directly under .github/workflows/, where GitHub runs it: ${entry}`)
    }
    if (key === 'workflow' && entryKind(repo, entry) === 'other') {
      throw new Error(`${CONFIG_FILE}: standard.workflow must be a regular file, not a folder or a link: ${entry}`)
    }
    return entry
  }
  const folders = (key: 'rootPages' | 'pathRoots' | 'testRoots'): string[] => {
    const entry = given[key]
    if (!Array.isArray(entry) || !entry.every(isSegment)) throw new Error(`${CONFIG_FILE}: standard.${key} must be a list of names at the root`)
    if (entry.some(entersNever)) throw new Error(`${CONFIG_FILE}: standard.${key} may not name ${NEVER_ENTERED.join(', ')}`)
    return entry
  }
  // Kit 0.1.1 part 2 (issue #315): the interpreters first, since a run entry naming python3 needs its entry.
  const interpreters = 'interpreters' in given ? interpreterEntries(given.interpreters) : undefined
  const settings: StandardSettings = {
    fields: file('fields'), rootPages: folders('rootPages'), workflow: file('workflow'), pathRoots: folders('pathRoots'),
    testRoots: folders('testRoots'), run: runEntries(repo, given.run, interpreters), guideRunner: file('guideRunner'),
  }
  if ('rulings' in given) settings.rulings = rulingsPath(given.rulings)
  if ('inventory' in given) settings.inventory = file('inventory')
  if ('types' in given) {
    const types = given.types
    if (!Array.isArray(types) || !types.every((name: unknown): name is string =>
      typeof name === 'string' && /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(name)) ||
      new Set([...RECORD_TYPES, ...types]).size !== RECORD_TYPES.length + types.length) {
      throw new Error(`${CONFIG_FILE}: standard.types must list distinct extra record types in lowercase kebab-case`)
    }
    settings.types = types
  }
  if ('nestedPages' in given) settings.nestedPages = nestedPages(repo, given.nestedPages, settings.rootPages)
  if ('pythonTests' in given) settings.pythonTests = pythonTests(given.pythonTests)
  if (interpreters) settings.interpreters = interpreters
  if ('generatedCommands' in given) settings.generatedCommands = generatedCommands(given.generatedCommands)
  if ('coverage' in given) {
    const name = given.coverage
    if (typeof name !== 'string' || !COMMAND_NAME.test(name)) {
      throw new Error(`${CONFIG_FILE}: standard.coverage must be a block name of letters, digits, ., _ and -`)
    }
    if (settings.generatedCommands && Object.hasOwn(settings.generatedCommands, name)) {
      throw new Error(`${CONFIG_FILE}: standard.coverage and standard.generatedCommands both name ${name}; one name runs one generator`)
    }
    settings.coverage = name
  }
  return settings
}

/** An absolute POSIX path in normal form: starts with `/`, no `.` or `..` segment, no `//`, no trailing `/`, and only
 * letters, digits, `.`, `_`, `-` and `+` in its segments. */
const ABSOLUTE_PATH = /^(?:\/[A-Za-z0-9._+-]+)+$/
const isAbsolutePath = (value: unknown): value is string => typeof value === 'string' && ABSOLUTE_PATH.test(value) &&
  value.split('/').slice(1).every(segment => segment !== '.' && segment !== '..')

/** What `--version` of a Python interpreter prints: `Python <major>.<minor>.<micro>`, nothing more. */
const PYTHON_VERSION = /^Python \d+\.\d+\.\d+$/

/** Kit 0.1.1 part 2 (issue #315; security review S1, section 3): `standard.interpreters`, `{ "python3": { "path",
 * "realPath", "version", "runRoots" } }`. Read here as data only; whether the path resolves to `realPath`, the file is
 * owned by root and not writable by others, lies outside the repository and the temporary folders, and prints `version`
 * is checked by the runner before every run (guides.ts), on the machine that runs it. */
function interpreterEntries(value: unknown): Interpreters {
  const given = record(value, 'standard.interpreters', ['python3'])
  const entries: Interpreters = {}
  if ('python3' in given) {
    const name = 'standard.interpreters.python3'
    const entry = record(given.python3, name, ['path', 'realPath', 'version', 'runRoots'])
    const missing = ['path', 'realPath', 'version', 'runRoots'].filter(key => !(key in entry))
    if (missing.length) throw new Error(`${CONFIG_FILE}: ${name} lacks ${missing.join(', ')}`)
    const { path: at, realPath, version, runRoots } = entry
    if (!isAbsolutePath(at)) throw new Error(`${CONFIG_FILE}: ${name}.path must be an absolute path in normal form, such as /usr/bin/python3`)
    if (!isAbsolutePath(realPath)) throw new Error(`${CONFIG_FILE}: ${name}.realPath must be an absolute path in normal form, such as /usr/bin/python3.12`)
    if (typeof version !== 'string' || !PYTHON_VERSION.test(version)) {
      throw new Error(`${CONFIG_FILE}: ${name}.version must be what --version prints, such as "Python 3.12.3"`)
    }
    if (!Array.isArray(runRoots) || !runRoots.length || !runRoots.every(isFile)) {
      throw new Error(`${CONFIG_FILE}: ${name}.runRoots must be a list of one or more relative folder paths`)
    }
    if (runRoots.some(entersNever)) throw new Error(`${CONFIG_FILE}: ${name}.runRoots may not be under ${NEVER_ENTERED.join(', ')}`)
    entries.python3 = { path: at, realPath, version, runRoots: [...runRoots] }
  }
  return entries
}

/** A name of `standard.generatedCommands`, as a generated block's marker writes it. */
const COMMAND_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/
/** The seconds a generated block's command may take: the guide runner's default and most. */
export const COMMAND_TIMEOUT = { default: 60, max: 120 } as const

/** Kit 0.1.1 part 2 (issue #315): `standard.generatedCommands`, `{ "<name>": { "command": "<run line>", "timeout": <s> }
 * }`, `timeout` optional (COMMAND_TIMEOUT). Whether the run allowlist allows the command is the judging check's finding
 * (standard.ts) and the runner's refusal (guides.ts), from the same plan as a guide's run line. */
function generatedCommands(value: unknown): Record<string, GeneratedCommand> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error(`${CONFIG_FILE}: standard.generatedCommands must be an object`)
  const commands: Record<string, GeneratedCommand> = {}
  for (const [name, item] of Object.entries(value)) {
    if (!COMMAND_NAME.test(name)) throw new Error(`${CONFIG_FILE}: a standard.generatedCommands name is letters, digits, ., _ and -: ${JSON.stringify(name)}`)
    const entry = record(item, `standard.generatedCommands.${name}`, ['command', 'timeout'])
    const { command, timeout = COMMAND_TIMEOUT.default } = entry
    if (typeof command !== 'string' || !command.trim() || /[\r\n]/.test(command)) {
      throw new Error(`${CONFIG_FILE}: standard.generatedCommands.${name}.command must be one run line`)
    }
    if (typeof timeout !== 'number' || !Number.isInteger(timeout) || timeout < 1 || timeout > COMMAND_TIMEOUT.max) {
      throw new Error(`${CONFIG_FILE}: standard.generatedCommands.${name}.timeout must be a whole number of seconds from 1 to ${COMMAND_TIMEOUT.max}`)
    }
    commands[name] = { command: command.trim(), timeout }
  }
  return commands
}

/** Kit 0.1.1 part 1 (issue #312, #306): `standard.nestedPages`, held as `rootPages` is (names of real segments, never
 * through node_modules, .git or .github, compared without case and trailing dots), but each a relative file path below
 * the root: a page at the root belongs in `rootPages`. A Markdown page (`.md`, in any case), listed once (compared in
 * lower case, as a case-insensitive file system reads it), and a regular file under real folders when it exists. */
function nestedPages(repo: string, value: unknown, rootPages: readonly string[]): string[] {
  if (!Array.isArray(value) || !value.every(isFile)) throw new Error(`${CONFIG_FILE}: standard.nestedPages must be a list of relative file paths`)
  const pages: string[] = []
  for (const page of value) {
    if (!page.includes('/')) {
      throw new Error(`${CONFIG_FILE}: standard.nestedPages holds pages below the root; ${page} is at the root, so list it in rootPages`)
    }
    if (!page.toLowerCase().endsWith('.md')) throw new Error(`${CONFIG_FILE}: standard.nestedPages holds Markdown pages (.md): ${page}`)
    if (entersNever(page)) throw new Error(`${CONFIG_FILE}: standard.nestedPages may not name a page under ${NEVER_ENTERED.join(', ')}: ${page}`)
    const lower = page.toLowerCase()
    if ([...pages, ...rootPages].some(other => other.toLowerCase() === lower)) throw new Error(`${CONFIG_FILE}: standard.nestedPages lists ${page} twice`)
    if (entryKind(repo, page) === 'other') throw new Error(`${CONFIG_FILE}: a standard.nestedPages page must be a regular file, not a folder or a link: ${page}`)
    pages.push(page)
  }
  return pages
}

/** A file name pattern of `standard.pythonTests.files`: one segment of letters, digits, `.`, `_`, `-` and at most one
 * `*`, ending in `.py`. `*.py` alone is refused only so that a config states which names it means; it is not a guard,
 * since a pattern such as `*y.py` matches the same files. */
const PYTHON_FILE_PATTERN = /^[A-Za-z0-9._-]*\*?[A-Za-z0-9._-]*\.py$/

/** Kit 0.1.1 part 1 (issue #312): `standard.pythonTests`, `{ "roots": [...], "files": [...] }`, both lists given and
 * not empty. `roots` are held as `testRoots` are (names at the root, never node_modules, .git or .github); each of
 * `files` is a PYTHON_FILE_PATTERN. The kit adds no default, so a marker names only files the config's own roots and
 * patterns allow; how narrow those are is the config's choice (and its review's). */
function pythonTests(value: unknown): PythonTests {
  const given = record(value, 'standard.pythonTests', ['roots', 'files'])
  const { roots, files } = given
  if (!Array.isArray(roots) || !roots.length || !roots.every(isSegment)) {
    throw new Error(`${CONFIG_FILE}: standard.pythonTests.roots must be a list of one or more names at the root`)
  }
  if (roots.some(entersNever)) throw new Error(`${CONFIG_FILE}: standard.pythonTests.roots may not name ${NEVER_ENTERED.join(', ')}`)
  if (!Array.isArray(files) || !files.length ||
    !files.every(file => typeof file === 'string' && PYTHON_FILE_PATTERN.test(file) && file !== '*.py')) {
    throw new Error(`${CONFIG_FILE}: standard.pythonTests.files must be a list of one or more file name patterns ending in .py, ` +
      'with at most one * and more than *.py, such as test_*.py')
  }
  return { roots: [...roots], files: [...files] }
}

/** The run allowlist (StandardSettings.run): a list of `{ "program": "node", "script": "<path>" }`, each script a
 * relative file path outside node_modules, .git and .github, listed once unless every entry of it pins `args` (kit
 * 0.1.1 part 1, issue #312), and (build step C4, review L8 of PR #301)
 * never a folder or a symbolic link: a script that exists is a regular file under real folders. Security review S1
 * (finding M4): an entry may also pin `args`, a list of strings, and `cwd`, `.` or a relative folder path outside
 * node_modules, .git and .github. */
function runEntries(repo: string, value: unknown, interpreters: Interpreters | undefined): RunEntry[] {
  if (!Array.isArray(value)) throw new Error(`${CONFIG_FILE}: standard.run must be a list of { "program", "script" } entries`)
  const entries: RunEntry[] = []
  for (const item of value) {
    const { program, script, ...pins } = record(item, 'a standard.run entry', ['program', 'script', 'args', 'cwd'])
    if (program !== 'node' && program !== 'python3') {
      throw new Error(`${CONFIG_FILE}: standard.run allows the programs ${RUN_PROGRAMS.join(', ')} only, not ${JSON.stringify(program)}`)
    }
    if (!isFile(script)) throw new Error(`${CONFIG_FILE}: a standard.run script must be a relative file path`)
    if (entersNever(script)) throw new Error(`${CONFIG_FILE}: a standard.run script may not be under ${NEVER_ENTERED.join(', ')}: ${script}`)
    // Kit 0.1.1 part 2 (issue #315; security review S1, section 3): python3 only through its interpreter entry, an
    // allowlisted (interpreter, script, args, cwd) entry with every part pinned, and a .py script under a run root.
    const interpreter = program === 'python3' ? interpreters?.python3 : undefined
    if (program === 'python3') {
      if (!interpreter) {
        throw new Error(`${CONFIG_FILE}: standard.run names python3, which runs only through an interpreter entry (standard.interpreters.python3); this config has none`)
      }
      if (!('args' in pins) || !('cwd' in pins)) throw new Error(`${CONFIG_FILE}: a python3 entry of standard.run pins args and cwd: ${script}`)
      if (!script.endsWith('.py')) throw new Error(`${CONFIG_FILE}: a python3 entry of standard.run runs a .py script: ${script}`)
      if (!interpreter.runRoots.some(root => script.startsWith(`${root}/`))) {
        throw new Error(`${CONFIG_FILE}: a python3 script lies under a run root of standard.interpreters.python3 (${interpreter.runRoots.join(', ')}): ${script}`)
      }
    }
    const entry: RunEntry = { program, script }
    if ('args' in pins) {
      const { args } = pins
      if (!Array.isArray(args) || !args.every(arg => typeof arg === 'string' && arg !== '')) {
        throw new Error(`${CONFIG_FILE}: the args of standard.run ${script} must be a list of non-empty strings`)
      }
      entry.args = [...args]
    }
    if ('cwd' in pins) {
      const { cwd } = pins
      if (cwd !== '.' && !isFile(cwd)) throw new Error(`${CONFIG_FILE}: the cwd of standard.run ${script} must be . or a relative folder path`)
      if (entersNever(cwd)) throw new Error(`${CONFIG_FILE}: the cwd of standard.run ${script} may not be under ${NEVER_ENTERED.join(', ')}`)
      entry.cwd = cwd
    }
    // Kit 0.1.1 part 1 (issue #312): a script may be listed more than once, each entry one exact argument set, so that
    // every entry of it pins `args`; and no two entries may allow the same line from the same directory.
    const same = entries.filter(other => other.script === script)
    if (same.length && (!entry.args || same.some(other => !other.args))) {
      throw new Error(`${CONFIG_FILE}: standard.run lists ${script} twice; a script listed more than once pins args on every entry`)
    }
    const overlap = same.find(other => JSON.stringify(other.args) === JSON.stringify(entry.args) &&
      (other.cwd === undefined || entry.cwd === undefined || other.cwd === entry.cwd))
    if (overlap) throw new Error(`${CONFIG_FILE}: standard.run lists ${script} twice with the arguments ${JSON.stringify(entry.args)}`)
    if (entryKind(repo, script) === 'other') throw new Error(`${CONFIG_FILE}: a standard.run script must be a regular file, not a folder or a link: ${script}`)
    entries.push(entry)
  }
  return entries
}

function validPattern(pattern: string): boolean {
  const segments = pattern.split('/')
  return pattern.length > 0 && !pattern.includes('\\') &&
    segments.every(segment => segment !== '' && segment !== '.' && segment !== '..' && (segment === '**' || !segment.includes('**')))
}

function record(value: unknown, name: string, keys: readonly string[]): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error(`${CONFIG_FILE}: ${name} must be an object`)
  const unknownKeys = Object.keys(value).filter(key => !keys.includes(key))
  if (unknownKeys.length) throw new Error(`${CONFIG_FILE}: unknown key(s) in ${name}: ${unknownKeys.join(', ')}`)
  return Object.fromEntries(Object.entries(value))
}

/** The repository's kit config; the defaults when it has no config file. A malformed file throws: a check never runs
 * on a page set the repository did not write. */
export function kitConfig(repo: string): KitConfig {
  const file = path.join(repo, CONFIG_FILE)
  let text: string
  try {
    if (!lstatSync(file).isFile()) throw new Error(`${CONFIG_FILE} is not a regular file`)
    text = readFileSync(file, 'utf8')
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return { pages: DEFAULT_PAGES, source: 'default', standard: DEFAULT_STANDARD }
    throw error
  }
  return parseKitConfig(repo, text)
}

/** Scope also needs the page selection from the PR head, even in a checkout of a merge commit. */
export function parseKitConfig(repo: string, text: string): KitConfig {
  let parsed: unknown
  try {
    parsed = parseJson(text)
  } catch (error) {
    throw new Error(`${CONFIG_FILE}: ${error instanceof Error ? error.message : String(error)}`)
  }
  const config = record(parsed, 'the config', ['version', 'pages', 'standard', 'plugin'])
  if (config.version !== 1) throw new Error(`${CONFIG_FILE}: version must be 1`)
  const pages = record(config.pages, 'pages', ['include', 'exclude', 'allowEmpty'])
  const exclude = 'exclude' in pages ? stringList(pages.exclude, 'pages.exclude') : []
  if ('allowEmpty' in pages && typeof pages.allowEmpty !== 'boolean') throw new Error(`${CONFIG_FILE}: pages.allowEmpty must be true or false`)
  const set: PageSet = { include: stringList(pages.include, 'pages.include'), exclude }
  if (pages.allowEmpty === true) set.allowEmpty = true
  const standard = 'standard' in config ? standardSettings(repo, config.standard) : undefined
  return { pages: set, source: 'config', standard, ...'plugin' in config ? { plugin: pluginFile(repo, config.plugin) } : {} }
}

/** The Docs Standard's settings for a repository: its config's `standard` section, or DEFAULT_STANDARD when the
 * repository has no config file. A config file without the section throws: the kit applies no default of the pilot to
 * a repository that has written its own config (build step C3, the stance of the C2 review). */
export function standardSettingsOf(repo: string): StandardSettings {
  const config = kitConfig(repo)
  if (config.standard) return config.standard
  throw new Error(`${CONFIG_FILE}: the Docs Standard reads its "standard" section, which this file lacks; give every key there`)
}

/** JSON text as JSON.parse reads it, except that a key given twice in one object throws: JSON.parse would keep the
 * last silently, so a reviewer could read one value and the check use another. A second pass reads the text token by
 * token (strings whole, so a brace or colon inside a value counts for nothing) and tracks each object's keys. */
export function parseJson(text: string): unknown {
  const value: unknown = JSON.parse(text)
  const scopes: Set<string>[] = []
  let index = 0
  while (index < text.length) {
    const char = text[index]
    if (char === '{') scopes.push(new Set())
    else if (char === '}') scopes.pop()
    if (char !== '"') {
      index += 1
      continue
    }
    let end = index + 1
    while (end < text.length && text[end] !== '"') end += text[end] === '\\' ? 2 : 1
    const literal = text.slice(index, end + 1)
    index = end + 1
    while (index < text.length && ' \t\r\n'.includes(text[index] ?? '')) index += 1
    if (text[index] !== ':') continue
    const key = String(JSON.parse(literal))
    const scope = scopes.at(-1)
    if (!scope || scope.has(key)) throw new Error(`duplicate key: ${key}`)
    scope.add(key)
  }
  return value
}

/** A JSON file of the repository, read as a regular file reached through real folders (no symbolic link on the way),
 * with duplicate keys refused. Errors name the file. */
export function readJsonFile(repo: string, file: string): unknown {
  const parts = file.split('/')
  let at = repo
  for (const [index, part] of parts.entries()) {
    at = path.join(at, part)
    const last = index === parts.length - 1
    if (!(last ? isFileAt(at) : isFolder(repo, path.relative(repo, at)))) throw new Error(`${file}: expected a regular file under real folders`)
  }
  try {
    return parseJson(readFileSync(at, 'utf8'))
  } catch (error) {
    throw new Error(`${file}: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/** Whether one path segment matches one pattern segment, `*` standing for any run of characters. */
function segmentMatches(pattern: string, segment: string): boolean {
  const parts = pattern.split('*')
  const first = parts[0] ?? ''
  const last = parts[parts.length - 1] ?? ''
  if (parts.length === 1) return pattern === segment
  if (segment.length < first.length + last.length || !segment.startsWith(first) || !segment.endsWith(last)) return false
  let offset = first.length
  const end = segment.length - last.length
  for (const part of parts.slice(1, -1)) {
    const found = segment.indexOf(part, offset)
    if (found < 0 || found + part.length > end) return false
    offset = found + part.length
  }
  return true
}

/** Whether a `/`-separated path matches a pattern. */
export function pathMatches(pattern: string, file: string): boolean {
  const patterns = pattern.split('/')
  const segments = file.split('/')
  // The furthest path segments each pattern position can reach, kept as a set of indexes (no backtracking blow-up).
  let reached = new Set([0])
  for (const part of patterns) {
    const next = new Set<number>()
    for (const index of reached) {
      if (part === '**') {
        for (let skip = index; skip <= segments.length; skip++) next.add(skip)
      } else if (index < segments.length && segmentMatches(part, segments[index] ?? '')) {
        next.add(index + 1)
      }
    }
    reached = next
  }
  return reached.has(segments.length)
}

/** The regular files under `dir` (relative), symlinks skipped, at most `depth` folders down. */
function filesUnder(repo: string, dir: string, depth: number): string[] {
  const files: string[] = []
  for (const entry of readdirSync(path.join(repo, dir), { withFileTypes: true })) {
    const relative = dir ? `${dir}/${entry.name}` : entry.name
    if (entry.isDirectory() && depth > 0 && !SKIPPED.has(entry.name)) files.push(...filesUnder(repo, relative, depth - 1))
    else if (entry.isFile()) files.push(relative)
  }
  return files
}

function isFolder(repo: string, dir: string): boolean {
  try {
    return lstatSync(path.join(repo, dir)).isDirectory()
  } catch (error) {
    if (error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) return false
    throw error
  }
}

/** Whether `file` (absolute) is a regular file, not followed if it is a link. */
function isFileAt(file: string): boolean {
  try {
    return lstatSync(file).isFile()
  } catch (error) {
    if (error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) return false
    throw error
  }
}

/** The files one include pattern matches. The walk starts at the pattern's folder before its first wildcard and goes
 * only as deep as the pattern can match, so `*.md` reads the root alone and `docs/**` never leaves docs/. */
function matchesOf(repo: string, pattern: string): string[] {
  const parts = pattern.split('/')
  const wild = parts.findIndex(part => part.includes('*'))
  const fixed = wild < 0 ? parts.length - 1 : wild
  const dir = parts.slice(0, fixed).join('/')
  if (dir && !isFolder(repo, dir)) return []
  const depth = parts.includes('**') ? Number.MAX_SAFE_INTEGER : parts.length - 1 - fixed
  return filesUnder(repo, dir, depth).filter(file => pathMatches(pattern, file))
}

/** The repository's pages for a page set, sorted. */
export function pagesOf(repo: string, pages: PageSet): string[] {
  const found = new Set<string>()
  for (const pattern of pages.include) {
    for (const file of matchesOf(repo, pattern)) {
      if (!pages.exclude.some(excluded => pathMatches(excluded, file))) found.add(file)
    }
  }
  return [...found].sort()
}
