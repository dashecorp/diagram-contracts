// Docs kit (milestone C, build step C1, issue #296): what a repository owns comes in through one config file at its
// root, docs-kit.config.json. In this step it holds the page set the always-on checks read. Without the file the kit
// uses DEFAULT_PAGES, the set the checks read before the kit existed. The repository root is always handed in by the
// command that runs the kit (its entry), never derived from where the kit's own files lie, so a kit vendored at any
// depth reads the right repository. An empty page set fails every command unless the config sets `allowEmpty: true`,
// so a missing or mistyped config cannot quietly check nothing. Plain Node, no package (ADR 0002).
import { lstatSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

/** The config file's path in a repository. */
export const CONFIG_FILE = 'docs-kit.config.json'

/** Which Markdown pages the checks read: every repository path one `include` pattern matches and no `exclude`
 * pattern matches. A pattern is a path relative to the repository root, `/`-separated, where `*` stands for any
 * characters of one path segment and a `**` segment for any number of folders (never `.git` or `node_modules`).
 * `allowEmpty` lets the set match no page; otherwise an empty set fails. */
export type PageSet = { include: string[]; exclude: string[]; allowEmpty?: boolean }

/** Build step C2 (issue #298): what the Docs Standard reads besides the page set. Each key may be left out of the
 * config file; a key left out takes the value the pilot used before the kit existed (DEFAULT_STANDARD), as the page
 * set does. Paths are relative to the repository root, `/`-separated, with no wildcard. */
export type StandardSettings = {
  /** The JSON file that holds the root pages' fields (`pages`) and the generators map (`generators`). */
  fields: string
  /** Pages at the root that GitHub shows every visitor: their fields live in `fields`, not in front matter. Each one
   * that exists is read with the page set. */
  rootPages: string[]
  /** The workflow whose live steps hold a generated page's check and a guide's doc:ci lines. Read, never run. */
  workflow: string
  /** The first folders a backticked path is always read under, besides every top-level folder of the repository. */
  pathRoots: string[]
  /** The first folders of a test file a page names (`<file> > <title>`). */
  testRoots: string[]
  /** The first folders of a script a guide's `node <script>` run line may start. */
  runRoots: string[]
  /** The test file whose tests run the guide steps; the evidence step finds each step there by its title. */
  guideRunner: string
}

/** The page set, and where it came from: the repository's config file, or the default when there is none; and the
 * Docs Standard's settings. */
export type KitConfig = { pages: PageSet; source: 'config' | 'default'; standard: StandardSettings }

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
  runRoots: ['tools', 'scripts', 'demo', 'apps'],
  guideRunner: 'tools/verify/docs-guides.test.ts',
}

function stringList(value: unknown, name: string): string[] {
  if (!Array.isArray(value) || !value.every(item => typeof item === 'string' && validPattern(item))) {
    throw new Error(`${CONFIG_FILE}: ${name} must be a list of relative path patterns`)
  }
  return value
}

/** A name of one path segment: letters, digits, `.`, `_` and `-`, not `.` or `..`. */
const SEGMENT = /^[A-Za-z0-9._-]+$/
const isSegment = (value: unknown): value is string => typeof value === 'string' && SEGMENT.test(value) && value !== '.' && value !== '..'
/** A relative file path of such segments. */
const isFile = (value: unknown): value is string => typeof value === 'string' && value.split('/').every(isSegment)

function standardSettings(value: unknown): StandardSettings {
  const keys = Object.keys(DEFAULT_STANDARD)
  const given = value === undefined ? {} : record(value, 'standard', keys)
  const settings: StandardSettings = { ...DEFAULT_STANDARD }
  const file = (key: 'fields' | 'workflow' | 'guideRunner') => {
    if (!(key in given)) return
    const entry = given[key]
    if (!isFile(entry)) throw new Error(`${CONFIG_FILE}: standard.${key} must be a relative file path`)
    settings[key] = entry
  }
  const folders = (key: 'rootPages' | 'pathRoots' | 'testRoots' | 'runRoots') => {
    if (!(key in given)) return
    const entry = given[key]
    if (!Array.isArray(entry) || !entry.every(isSegment)) throw new Error(`${CONFIG_FILE}: standard.${key} must be a list of names at the root`)
    settings[key] = entry
  }
  file('fields')
  file('workflow')
  file('guideRunner')
  folders('rootPages')
  folders('pathRoots')
  folders('testRoots')
  folders('runRoots')
  return settings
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
  let parsed: unknown
  try {
    parsed = parseJson(text)
  } catch (error) {
    throw new Error(`${CONFIG_FILE}: ${error instanceof Error ? error.message : String(error)}`)
  }
  const config = record(parsed, 'the config', ['version', 'pages', 'standard'])
  if (config.version !== 1) throw new Error(`${CONFIG_FILE}: version must be 1`)
  const pages = record(config.pages, 'pages', ['include', 'exclude', 'allowEmpty'])
  const exclude = 'exclude' in pages ? stringList(pages.exclude, 'pages.exclude') : []
  if ('allowEmpty' in pages && typeof pages.allowEmpty !== 'boolean') throw new Error(`${CONFIG_FILE}: pages.allowEmpty must be true or false`)
  const set: PageSet = { include: stringList(pages.include, 'pages.include'), exclude }
  if (pages.allowEmpty === true) set.allowEmpty = true
  return { pages: set, source: 'config', standard: standardSettings(config.standard) }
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
