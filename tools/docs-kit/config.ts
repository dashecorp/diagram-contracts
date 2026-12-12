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

/** The page set, and where it came from: the repository's config file, or the default when there is none. */
export type KitConfig = { pages: PageSet; source: 'config' | 'default' }

/** Folders a walk never enters. */
const SKIPPED = new Set(['.git', 'node_modules'])

/** The pages under docs/ and the root README. */
export const DEFAULT_PAGES: PageSet = { include: ['docs/**/*.md', 'README.md'], exclude: [] }

function stringList(value: unknown, name: string): string[] {
  if (!Array.isArray(value) || !value.every(item => typeof item === 'string' && validPattern(item))) {
    throw new Error(`${CONFIG_FILE}: ${name} must be a list of relative path patterns`)
  }
  return value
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
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return { pages: DEFAULT_PAGES, source: 'default' }
    throw error
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    throw new Error(`${CONFIG_FILE}: ${error instanceof Error ? error.message : String(error)}`)
  }
  const config = record(parsed, 'the config', ['version', 'pages'])
  if (config.version !== 1) throw new Error(`${CONFIG_FILE}: version must be 1`)
  const pages = record(config.pages, 'pages', ['include', 'exclude', 'allowEmpty'])
  const exclude = 'exclude' in pages ? stringList(pages.exclude, 'pages.exclude') : []
  if ('allowEmpty' in pages && typeof pages.allowEmpty !== 'boolean') throw new Error(`${CONFIG_FILE}: pages.allowEmpty must be true or false`)
  const set: PageSet = { include: stringList(pages.include, 'pages.include'), exclude }
  if (pages.allowEmpty === true) set.allowEmpty = true
  return { pages: set, source: 'config' }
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
