// Docs Standard, slice 1 (issue #239; owner decisions M168 and M169): a doc may say it is current only when CI has
// a mechanism that keeps it from drifting. The rules run in all.ts and fail it, unlike the report-only DOCS scripts.
// Plain Node, no package (ADR 0002).
import { readFileSync } from 'node:fs'
import path, { posix } from 'node:path'

import { ContractError, extractContracts } from './contracts.ts'
import { docsPages, entryAt, markdownBody } from './docs-check.ts'
import { readConfigFile } from './engine/config-data.ts'
import type { LibraryConfig } from './engine/config.ts'
import { ruleIds } from './engine/rule-register.ts'
import { scanGeneratedBlocks } from './generated-blocks.ts'
import { linkProblems } from './links.ts'
import { repositoryPolicy } from './repository-config.ts'

export const DOC_KINDS = ['contract', 'reference', 'guide', 'decision', 'illustration', 'working-paper'] as const
export const DOC_STATUSES = ['draft', 'current', 'superseded', 'historical'] as const
/** The workflow whose `run:` steps make a generated reference current. Read only, never written. */
export const CI_WORKFLOW = '.github/workflows/ci.yml'
/** The root pages' keys and the generators whose `--check` keeps a page current. */
export const DOCS_CONFIG = 'tools/verify/config/docs-standard.json'
/** Root pages GitHub shows to every visitor: front matter there renders as a table, so their keys live in config. */
export const ROOT_PAGES = ['README.md', 'PRINCIPLES.md']
const NEEDS_DESCRIBES = new Set(['reference', 'guide', 'illustration'])
/** A path a doc names in backticks: under one of these roots, letters, digits, `.`, `_`, `-` and `/` only. */
const REPO_PATH = /^(?:apps|tools|docs|scripts)\/[A-Za-z0-9._/-]*$/
const DECISION_ID = /^(?:D\d+|\d{4})$/
/** Rules CI runs report-only (ci.yml, issues #195-#200): they cannot be what keeps a current decision true. */
export const REPORT_ONLY_RULES = ['DOCS-frontmatter', 'DOCS-links', 'DOCS-decisions', 'DOCS-generated', 'DOCS-line-numbers',
  'DOCS-freshness', 'DOCS-diagrams']
/** A named test: `<test file> > <title>`, where the file calls test() or it() with exactly that title. */
const TEST_REFERENCE = /^((?:apps|scripts|tools|demo)\/(?:[A-Za-z0-9._-]+\/)*[A-Za-z0-9._-]+\.test\.(?:ts|mjs)) > (\S.*)$/
/** What may enforce a decision besides a registered rule: a checker, a test or a workflow file, never a fixture. */
const CHECKER = [
  /^tools\/verify\/(?:engine\/)?[A-Za-z0-9_-]+\.ts$/,
  /^(?:apps|scripts|tools|demo)\/(?:[A-Za-z0-9._-]+\/)*[A-Za-z0-9._-]+\.test\.(?:ts|mjs)$/,
  /^apps\/(?:[A-Za-z0-9._-]+\/)*tests?\/(?:[A-Za-z0-9._-]+\/)*[A-Za-z0-9._-]+\.(?:ts|cs)$/,
  /^\.github\/workflows\/[A-Za-z0-9._-]+\.ya?ml$/,
]

export type DocsViolation = { rule: string; file: string; line: number; message: string }
/** Where the contracts live and the contract names a gate reads (all.ts passes them from the library policy). */
export type GatedContracts = { root: string; names: readonly string[] }

/** The flowchart contracts the gates consume: G1-G4's configured ones, each nested module's component chart, and
 * the container chart (engine/containers.ts). Flows are read by G5, which fails a run only for pilot flows. */
export function gatedContracts(library: LibraryConfig): GatedContracts {
  const components = library.modules.domains.flatMap(module => 'components' in module.layout ? [module.layout.contract] : [])
  return { root: library.roots.contracts, names: [...Object.values(library.contracts), ...components, 'containers'] }
}

type Field = { value: string; line: number }
type Page = { file: string; text: string; fields: Map<string, Field> | undefined }
type Generator = { pages: string[]; check: string }
type Report = (rule: string, line: number, message: string) => void

/** The pages the standard covers: everything under docs/, the root README and PRINCIPLES. */
export function standardPages(repo: string): string[] {
  const pages = docsPages(repo)
  if (entryAt(path.join(repo, 'PRINCIPLES.md'))?.isFile()) pages.push('PRINCIPLES.md')
  return pages.sort()
}

/** Top-level `key: value` lines of the front matter, with their line numbers; undefined without front matter. */
function frontMatter(text: string, report: Report): Map<string, Field> | undefined {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/)
  if (lines[0]?.trimEnd() !== '---') return undefined
  const close = lines.findIndex((line, index) => index > 0 && line.trimEnd() === '---')
  if (close < 0) return undefined
  const fields = new Map<string, Field>()
  for (let index = 1; index < close; index++) {
    const [, key, raw = ''] = /^([a-z][a-z0-9_-]*):(?:[ \t]+(.*))?$/.exec(lines[index] ?? '') ?? []
    if (!key) continue
    if (fields.has(key)) {
      report('DOCS-fields', index + 1, `duplicate key "${key}" (first on line ${fields.get(key)?.line})`)
      continue
    }
    const value = raw.trim().replace(/^(['"])(.*)\1$/, '$2').trim()
    if (!value && /^[ \t]+-(?:[ \t]|$)/.test(lines[index + 1] ?? '')) {
      report('DOCS-fields', index + 1, `"${key}" is a block list; write it on one line as [a, b]`)
    }
    fields.set(key, { value, line: index + 1 })
  }
  return fields
}

/** A one-line list (`[a, b, "c, d"]`) or a single value, as its entries. A comma inside quotes is not a separator. */
function entries(value: string): string[] {
  const list = /^\[(.*)\]$/.exec(value)?.[1]
  const parts = list === undefined ? [value] : [...list.matchAll(/\s*("[^"]*"|'[^']*'|[^,]*)\s*(?:,|$)/g)].map(match => match[1] ?? '')
  return parts.map(entry => entry.trim().replace(/^(['"])(.*)\1$/, '$2')).filter(Boolean)
}

/** The entry at `relative`, reached without following a link, or undefined. */
function entryInside(repo: string, relative: string) {
  const target = path.resolve(repo, relative)
  const inside = path.relative(repo, target)
  if (!inside || inside.startsWith('..') || path.isAbsolute(inside)) return undefined
  let current = repo
  let entry
  for (const part of inside.split(path.sep)) {
    current = path.join(current, part)
    entry = entryAt(current)
    if (!entry || entry.isSymbolicLink()) return undefined
  }
  return entry
}

const NORMAL_FORM = 'relative, no `.` or `..` segment, no `//`, no trailing `/`'

/** Whether a path a doc names is written one way only, so declared scope compares it as a plain string prefix:
 * `posix.normalize` leaves it unchanged, it is relative, and it has no `.` or `..` segment and no trailing slash
 * (the repository writes directories without one). */
function normalPath(value: string): boolean {
  const segments = value.split('/')
  return posix.normalize(value) === value && !value.startsWith('/') &&
    segments.every(segment => segment !== '' && segment !== '.' && segment !== '..')
}

function exists(repo: string, relative: string): boolean {
  return entryInside(repo, relative) !== undefined
}

/** What an `enforced_by` entry names: a registered rule, a test by its title, an existing checker, test or workflow
 * file outside the fixtures, or nothing that enforces anything. */
function enforcement(repo: string, target: string): 'rule' | 'test' | 'file' | undefined {
  if (ruleIds.includes(target)) return 'rule'
  const isFile = (relative: string) => !relative.split('/').includes('fixtures') && entryInside(repo, relative)?.isFile() === true
  const [, file, title] = TEST_REFERENCE.exec(target) ?? []
  if (file && title) return isFile(file) && definesTest(readFileSync(path.join(repo, file), 'utf8'), title) ? 'test' : undefined
  return CHECKER.some(pattern => pattern.test(target)) && isFile(target) ? 'file' : undefined
}

/** Whether a `/` after `before` (code, trailing space removed) opens a regular expression literal rather than
 * dividing: at the start, after an operator or opening bracket, or after a keyword that takes an operand. */
function regexMayStart(before: string): boolean {
  return before === '' ||
    /(?:[(,=:[!&|?{};+\-*%<>~^]|\b(?:return|typeof|case|do|else|in|of|void|yield|await))$/.test(before.slice(-8))
}

/** Two same-length views of a test file, line breaks kept: `code` blanks comments and the inside of template
 * literals (a call written in a template is text, not a test); `skeleton` also blanks the inside of quoted strings,
 * so its brackets are only the code's. A regular expression literal's body is blanked like a string's. */
function testFileViews(source: string): { code: string; skeleton: string } {
  const blank = (text: string) => text.replace(/[^\n]/g, ' ')
  let code = ''
  let skeleton = ''
  let index = 0
  while (index < source.length) {
    const char = source[index] ?? ''
    const pair = source.slice(index, index + 2)
    if (pair === '//' || pair === '/*') {
      const close = pair === '//' ? source.indexOf('\n', index) : source.indexOf('*/', index + 2)
      const stop = close < 0 ? source.length : pair === '//' ? close : close + 2
      code += blank(source.slice(index, stop))
      skeleton += blank(source.slice(index, stop))
      index = stop
    } else if (char === '/' && regexMayStart(code.trimEnd())) {
      // A regular expression literal: where an operand may start, `/` opens one. Its body is text, like a string's.
      let end = index + 1
      let inClass = false
      while (end < source.length && source[end] !== '\n' && (inClass || source[end] !== '/')) {
        if (source[end] === '[') inClass = true
        else if (source[end] === ']') inClass = false
        end += source[end] === '\\' ? 2 : 1
      }
      const inside = source.slice(index + 1, Math.min(end, source.length))
      const close = source[end] === '/' ? '/' : ''
      code += '/' + blank(inside) + close
      skeleton += '/' + blank(inside) + close
      index = end + close.length
    } else if (char === "'" || char === '"' || char === '`') {
      let end = index + 1
      while (end < source.length && source[end] !== char) end += source[end] === '\\' ? 2 : 1
      const inside = source.slice(index + 1, Math.min(end, source.length))
      const close = end < source.length ? char : ''
      code += char + (char === '`' ? blank(inside) : inside) + close
      skeleton += char + blank(inside) + close
      index = end + 1
    } else {
      code += char
      skeleton += char
      index++
    }
  }
  return { code, skeleton }
}

/** The brackets open at `position` in `skeleton`, each with where it opened. */
function openBrackets(skeleton: string, position: number): { char: string; at: number }[] {
  const stack: { char: string; at: number }[] = []
  for (let index = 0; index < position; index++) {
    const char = skeleton[index] ?? ''
    if ('({['.includes(char)) stack.push({ char, at: index })
    else if (')}]'.includes(char)) stack.pop()
  }
  return stack
}

/** The `{ ... }` that starts `text` (after a comma and spaces), with nested braces, or undefined. */
function leadingObject(text: string): string | undefined {
  const start = /^\s*,\s*\{/.exec(text)?.[0].length
  if (start === undefined) return undefined
  let depth = 1
  for (let index = start; index < text.length; index++) {
    if (text[index] === '{') depth++
    else if (text[index] === '}' && --depth === 0) return text.slice(start - 1, index + 1)
  }
  return text.slice(start - 1)
}

/** Whether `source` registers a test titled `title` that node:test runs, as far as reading the file can tell:
 * - a call `test(` or `it(` with that exact string literal as its first argument, outside comments and templates;
 * - at the top level, or directly in the callback of a `describe(` that starts a line at the top level, inside no
 *   other block (an `if`, a loop or a function hides it);
 * - with no options, or an options object without `skip` or `todo` (an options variable cannot be read, so it fails),
 *   and the same for the enclosing `describe(`;
 * - in a file with no `.skip(` or `.todo(` call at all (`describe.skip`, `test.todo`, `t.skip()`).
 * A fast pre-check that also runs locally: in CI, docs-evidence.ts further requires each named test to have passed
 * in the Tests step's own JUnit report (slice 2b). */
function definesTest(source: string, title: string): boolean {
  const { code, skeleton } = testFileViews(source)
  if (/\.(?:skip|todo)\s*\(/.test(skeleton)) return false
  return ["'", '"'].some(quote => {
    const literal = quote + title.replace(/\\/g, '\\\\').replaceAll(quote, '\\' + quote) + quote
    const escaped = literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const call = new RegExp('^[ \\t]*(?:test|it)\\(' + escaped, 'gm')
    return [...code.matchAll(call)].some(match => {
      const stack = openBrackets(skeleton, match.index)
      const [paren, body] = stack
      const lineStart = (at: number) => skeleton.lastIndexOf('\n', at) + 1
      const inDescribe = stack.length === 2 && paren?.char === '(' && body?.char === '{' &&
        /^describe\($/.test(skeleton.slice(lineStart(paren.at), paren.at + 1)) && openBrackets(skeleton, paren.at).length === 0
      if (stack.length && !inDescribe) return false
      // The enclosing describe( is held to the same options rule as the test: its first argument must be a string
      // literal, followed by no options or readable options without skip or todo.
      if (inDescribe && paren) {
        const title = /^\s*(['"])(?:\\.|(?!\1)[^\\\n])*\1/.exec(code.slice(paren.at + 1))
        if (!title || !runnableOptions(code.slice(paren.at + 1 + title[0].length))) return false
      }
      return runnableOptions(code.slice(match.index + match[0].length))
    })
  })
}

/** Whether the arguments after a test( or describe( title (`rest` starts after the title literal) leave it to run:
 * no options, or an options object without `skip` or `todo`. Options in a variable cannot be read, so they fail. */
function runnableOptions(rest: string): boolean {
  if (/^\s*,\s*(?!async\b|function\b)[A-Za-z_$][\w$]*\s*,/.test(rest)) return false
  const options = leadingObject(rest)
  // expectFailure: node:test reports a throwing test as passed, so neither the file nor the run's report shows it.
  return !options || !/\b(?:skip|todo|expectFailure)\b/.test(options)
}

/** Why a current decision's `enforced_by` does not pin what keeps it true, or undefined. A file says where a check
 * lives, not that it covers the decision: only a rule CI fails on, or a named test, does. */
function weakEnforcement(repo: string, value: string): string | undefined {
  const targets = entries(value)
  if (!targets.length) return 'a current decision names the gate, test or rule that enforces it in `enforced_by`'
  const files = targets.filter(target => enforcement(repo, target) === 'file')
  if (files.length) return `a current decision names rule ids or tests (\`<file> > <title>\`), not a file: ${files.join(', ')}`
  const reportOnly = targets.filter(target => REPORT_ONLY_RULES.includes(target))
  if (reportOnly.length) return `CI runs ${reportOnly.join(', ')} report-only, so it cannot keep a current decision true`
  return undefined
}

/** The first two non-blank lines after the front matter: the page title, then the generator's own stamp. */
function stampAfterTitle(text: string): string | undefined {
  const lines = text.split(/\r?\n/)
  const close = lines[0] === '---' ? lines.findIndex((line, index) => index > 0 && line === '---') : -1
  const [title, stamp] = lines.slice(close + 1).filter(line => line.trim())
  return title?.startsWith('# ') ? stamp : undefined
}

/** Why `status: current` is not allowed for this page today, or undefined when its kind's mechanism is in place. */
function notCurrent(repo: string, page: Page, kind: string, gated: GatedContracts,
  generators: Map<string, Generator>, workflow: string[]): string | undefined {
  const fields = page.fields ?? new Map<string, Field>()
  switch (kind) {
    case 'contract': {
      if (!page.file.startsWith(gated.root + '/')) return `a contract is current only under ${gated.root}/, where the gates read it`
      let names: string[]
      try {
        names = extractContracts(page.text, page.file).map(contract => contract.name)
      } catch (error) {
        if (!(error instanceof ContractError)) throw error
        return 'the contract reader refuses this page: ' + error.message
      }
      if (names.length === 0) return 'a current contract holds at least one `%% contract:` diagram the gates read'
      const unread = names.filter(name => name !== 'flow' && !gated.names.includes(name))
      if (unread.length) return `no gate reads the contract(s) ${unread.join(', ')}; a gate reads ${gated.names.join(', ')} and pilot flows`
      if (names.includes('flow') && fields.get('pilot')?.value !== 'yes') {
        return 'G5 fails a run only for a pilot flow (`pilot: yes`); a flow that is not a pilot stays draft'
      }
      return undefined
    }
    case 'decision':
      return weakEnforcement(repo, fields.get('enforced_by')?.value ?? '')
    case 'reference': {
      const name = fields.get('generated_by')?.value
      if (!name) return 'a hand-written reference has no drift mechanism yet (slice 1): it stays draft; a generated one names `generated_by`'
      const generator = generators.get(name)
      if (!generator) return `${name} is not a generator in ${DOCS_CONFIG}`
      if (!generator.pages.includes(page.file)) return `${name} --check covers ${generator.pages.join(', ')}, not this page`
      const stamp = stampAfterTitle(page.text)
      if (!stamp?.startsWith(`Generated by ${name} (`) || !stamp.endsWith('Do not edit; regenerate it.')) {
        return `the line under the title is not the "Generated by ${name} (...) Do not edit; regenerate it." stamp its generator writes`
      }
      if (!workflow.includes(generator.check)) {
        return `${CI_WORKFLOW} has no live step \`run: ${generator.check}\` (a step or job with any \`if:\` or \`continue-on-error:\` does not count)`
      }
      return undefined
    }
    case 'guide':
      return 'a guide is current only when CI runs its steps; that mechanism is not built yet (slice 1)'
    case 'illustration':
      return 'an illustration is never current: make it a contract or generate it from the code'
    default:
      return 'a working paper is never current: it is dated and kept as a record'
  }
}

function fieldProblems(repo: string, page: Page, report: Report): void {
  const fields = page.fields
  if (!fields) {
    report('DOCS-fields', 1, 'no front matter: add title, kind, status and owner')
    return
  }
  const missing = ['title', 'kind', 'status', 'owner'].filter(key => !fields.get(key)?.value)
  if (missing.length) report('DOCS-fields', 1, `missing key(s): ${missing.join(', ')}`)
  const kind = fields.get('kind')
  const status = fields.get('status')
  if (kind?.value && !(DOC_KINDS as readonly string[]).includes(kind.value)) {
    report('DOCS-fields', kind.line, `unknown kind "${kind.value}"; use one of ${DOC_KINDS.join(', ')}`)
  }
  if (status?.value && !(DOC_STATUSES as readonly string[]).includes(status.value)) {
    report('DOCS-fields', status.line, `unknown status "${status.value}"; use one of ${DOC_STATUSES.join(', ')}`)
  }
  const supersededBy = fields.get('superseded_by')
  if (status?.value === 'superseded' && !supersededBy?.value) report('DOCS-fields', status.line, 'a superseded doc names its successor in `superseded_by`')
  if (supersededBy?.value && status?.value !== 'superseded') report('DOCS-fields', supersededBy.line, '`superseded_by` is set, so the status is superseded')
  for (const target of entries(supersededBy?.value ?? '')) {
    if (!DECISION_ID.test(target) && !exists(repo, target)) report('DOCS-scope', supersededBy?.line ?? 1, `superseded_by names a missing path: ${target}`)
  }

  const describes = fields.get('describes')
  if (kind && NEEDS_DESCRIBES.has(kind.value) && !describes?.value) {
    report('DOCS-scope', kind.line, `a ${kind.value} names the paths it describes in \`describes\``)
  }
  for (const target of entries(describes?.value ?? '')) {
    if (!normalPath(target)) report('DOCS-scope', describes?.line ?? 1, `describes a path not in normal form (${NORMAL_FORM}): ${target}`)
    else if (!exists(repo, target)) report('DOCS-scope', describes?.line ?? 1, `describes a missing path: ${target}`)
  }
  const enforcedBy = fields.get('enforced_by')
  for (const target of entries(enforcedBy?.value ?? '')) {
    const file = ruleIds.includes(target) ? undefined : TEST_REFERENCE.exec(target)?.[1] ?? target
    if (file !== undefined && !normalPath(file)) {
      report('DOCS-scope', enforcedBy?.line ?? 1, `enforced_by names a path not in normal form (${NORMAL_FORM}): ${target}`)
    } else if (!enforcement(repo, target)) {
      report('DOCS-scope', enforcedBy?.line ?? 1,
        `enforced_by names no registered rule, no test that runs (\`<file> > <title>\`) and no checker, test or workflow file: ${target}`)
    }
  }
  const generatedBy = fields.get('generated_by')
  if (generatedBy?.value && !exists(repo, generatedBy.value)) {
    report('DOCS-scope', generatedBy.line, `generated_by names a missing generator: ${generatedBy.value}`)
  }
}

/** Backticked repository paths in the prose of `text` that do not exist, with their lines. */
function missingPaths(repo: string, text: string): { line: number; target: string }[] {
  const missing: { line: number; target: string }[] = []
  for (const [index, line] of markdownBody(text).entries()) {
    for (const span of line.matchAll(/(?<!`)`([^`]+)`(?!`)/g)) {
      const target = (span[1] ?? '').trim().replace(/\/$/, '')
      if (REPO_PATH.test(target) && !exists(repo, target)) missing.push({ line: index + 1, target })
    }
  }
  return missing
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

/** DOCS_CONFIG: `{ "pages": { "README.md": { "kind": ... } }, "generators": { "<path>": { "pages": [...], "check": "..." } } }`. */
function readDocsConfig(repo: string, report: (message: string) => void) {
  const roots = new Map<string, Map<string, Field>>()
  const generators = new Map<string, Generator>()
  if (!entryAt(path.join(repo, DOCS_CONFIG))) return { roots, generators }
  let config: unknown
  try {
    config = readConfigFile(repo, DOCS_CONFIG)
  } catch (error) {
    report(error instanceof Error ? error.message : String(error))
    return { roots, generators }
  }
  const pages = isObject(config) ? config.pages ?? {} : undefined
  const generated = isObject(config) ? config.generators ?? {} : undefined
  if (!isObject(pages) || !isObject(generated)) {
    report('expected an object whose "pages" and "generators" are objects')
    return { roots, generators }
  }
  for (const [page, keys] of Object.entries(pages)) {
    if (!ROOT_PAGES.includes(page)) {
      report(`only ${ROOT_PAGES.join(' and ')} take their keys from here, not ${page}`)
      continue
    }
    if (!isObject(keys)) {
      report(`${page}: expected an object of front matter keys`)
      continue
    }
    const map = new Map<string, Field>()
    for (const [key, value] of Object.entries(keys)) {
      const text = Array.isArray(value) ? `[${value.map(String).join(', ')}]` : typeof value === 'string' ? value : ''
      if (!text) report(`${page}: ${key} must be a string or a list of strings`)
      map.set(key, { value: text, line: 1 })
    }
    roots.set(page, map)
  }
  for (const [name, entry] of Object.entries(generated)) {
    const covered = isObject(entry) && Array.isArray(entry.pages)
      ? entry.pages.filter((page: unknown): page is string => typeof page === 'string') : []
    const check = isObject(entry) && typeof entry.check === 'string' ? entry.check : ''
    if (!covered.length || !check.endsWith(` ${name} --check`)) {
      report(`generator ${name}: expected "pages" (the pages its --check compares) and a "check" command ending in "${name} --check"`)
      continue
    }
    generators.set(name, { pages: covered, check })
  }
  return { roots, generators }
}

/** A step or job that may not run, or may fail without failing the run: any `if:` or `continue-on-error:` at all.
 * Expressions are not evaluated (`${{ false && true }}`, `github.event_name == 'never'`), so none is trusted. */
function inactive(keys: Map<string, string>): boolean {
  return keys.has('if') || keys.has('continue-on-error')
}

/** The one-line `run:` commands of the workflow's live steps: steps that, like their job, carry no `if:` and no
 * `continue-on-error:` of any value. Reads the block structure by indentation; a multi-line `run: |` is not a
 * one-line command and is skipped. Read only, never written. */
export function liveRunSteps(text: string): string[] {
  const lines = text.split(/\r?\n/)
  const indent = (line: string) => line.length - line.trimStart().length
  const meaningful = (line: string) => line.trim() !== '' && !line.trimStart().startsWith('#')
  /** The `key: value` pairs at exactly `depth` in lines [from, to), skipping deeper (nested or block) lines. */
  function keysAt(from: number, to: number, depth: number, first?: string): Map<string, string> {
    const keys = new Map<string, string>()
    const add = (entry: string) => {
      const [, key, value = ''] = /^([A-Za-z_-]+):(?:\s+(.*))?$/.exec(entry) ?? []
      if (key && !keys.has(key)) keys.set(key, value.trim())
    }
    if (first !== undefined) add(first)
    for (let index = from; index < to; index++) {
      const line = lines[index] ?? ''
      if (meaningful(line) && indent(line) === depth) add(line.trim())
    }
    return keys
  }
  /** The end of the block that starts at `start`: the next meaningful line at `depth` or less. */
  function blockEnd(start: number, depth: number): number {
    const next = lines.findIndex((line, index) => index > start && meaningful(line) && indent(line) <= depth)
    return next < 0 ? lines.length : next
  }
  const firstDepth = (from: number, to: number) => indent(lines.slice(from, to).find(meaningful) ?? '')
  const runs: string[] = []
  const jobsAt = lines.findIndex(line => /^jobs:\s*(?:#.*)?$/.test(line))
  if (jobsAt < 0) return runs
  const jobsEnd = blockEnd(jobsAt, 0)
  const jobDepth = firstDepth(jobsAt + 1, jobsEnd)
  for (let job = jobsAt + 1; job < jobsEnd; job++) {
    const header = lines[job] ?? ''
    if (!meaningful(header) || indent(header) !== jobDepth) continue
    const jobEnd = blockEnd(job, jobDepth)
    const bodyDepth = firstDepth(job + 1, jobEnd)
    if (inactive(keysAt(job + 1, jobEnd, bodyDepth))) continue
    const stepsAt = lines.findIndex((line, index) =>
      index > job && index < jobEnd && indent(line) === bodyDepth && /^\s*steps:\s*$/.test(line))
    if (stepsAt < 0) continue
    const stepsEnd = blockEnd(stepsAt, bodyDepth)
    const itemDepth = firstDepth(stepsAt + 1, stepsEnd)
    for (let step = stepsAt + 1; step < stepsEnd; step++) {
      const item = lines[step] ?? ''
      if (!meaningful(item) || indent(item) !== itemDepth || !/^\s*-(?:\s|$)/.test(item)) continue
      const stepEnd = blockEnd(step, itemDepth)
      const keys = keysAt(step + 1, stepEnd, itemDepth + 2, item.trim().replace(/^-\s*/, ''))
      const run = keys.get('run')
      if (run && !/^[|>]/.test(run) && !inactive(keys)) runs.push(run.replace(/^(['"])(.*)\1$/, '$2'))
    }
  }
  return runs
}

/** The front matter of every covered page (a root page's from DOCS_CONFIG), problems ignored: checkDocsStandard reports
 * those. A page without front matter or a config entry is left out. */
function coveredFields(repo: string): { file: string; fields: Map<string, Field> }[] {
  const { roots } = readDocsConfig(repo, () => {})
  const pages: { file: string; fields: Map<string, Field> }[] = []
  for (const file of standardPages(repo)) {
    const fields = ROOT_PAGES.includes(file) ? roots.get(file) : frontMatter(readFileSync(path.join(repo, file), 'utf8'), () => {})
    if (fields) pages.push({ file, fields })
  }
  return pages
}

/** A test a current decision names in `enforced_by`: the decision, its `enforced_by` line, the test file and title. */
export type DecisionTest = { doc: string; line: number; file: string; title: string }

/** The tests current decisions name, in page order. docs-evidence.ts holds each to the CI run's own test report. */
export function decisionTests(repo: string): DecisionTest[] {
  const named: DecisionTest[] = []
  for (const { file, fields } of coveredFields(repo)) {
    const enforced = fields.get('enforced_by')
    if (fields.get('kind')?.value !== 'decision' || fields.get('status')?.value !== 'current' || !enforced) continue
    for (const target of entries(enforced.value)) {
      const [, test, title] = TEST_REFERENCE.exec(target) ?? []
      if (test && title) named.push({ doc: file, line: enforced.line, file: test, title })
    }
  }
  return named
}

/** A draft or current page and the paths its `describes` names. docs-scope.ts holds a pull request to them. */
export type ScopedDoc = { doc: string; line: number; describes: string[] }

/** The covered pages with `describes` whose status is draft or current: superseded and historical pages are records,
 * kept as they were, so a change to what they once described does not ask for them. */
export function scopedDocs(repo: string): ScopedDoc[] {
  const scoped: ScopedDoc[] = []
  for (const { file, fields } of coveredFields(repo)) {
    const describes = fields.get('describes')
    if (!describes || !['draft', 'current'].includes(fields.get('status')?.value ?? '')) continue
    // A path not in normal form fails DOCS-scope in all.ts; it is compared here as written.
    const paths = entries(describes.value)
    if (paths.length) scoped.push({ doc: file, line: describes.line, describes: paths })
  }
  return scoped
}

/** For docs-evidence.ts and docs-scope.ts: the value of the one `<flag> <value>` pair the command takes; on anything
 * else, prints `usage`, sets exit code 2 (misuse, not findings) and returns undefined. */
export function singleOption(flag: string, usage: string): string | undefined {
  const args = process.argv.slice(2)
  if (args.length === 2 && args[0] === flag && args[1]) return args[1]
  console.log(usage)
  process.exitCode = 2
  return undefined
}

/** Every finding of the Docs Standard rules on the covered pages, in path and line order. */
export function checkDocsStandard(repo: string, gated: GatedContracts): { pages: number; violations: DocsViolation[] } {
  const files = standardPages(repo)
  const workflowFile = path.join(repo, CI_WORKFLOW)
  const workflow = entryAt(workflowFile)?.isFile() ? liveRunSteps(readFileSync(workflowFile, 'utf8')) : []
  const blocks = new Map<string, string>()
  const violations: DocsViolation[] = []
  const current: string[] = []
  const { roots, generators } = readDocsConfig(repo, message =>
    violations.push({ rule: 'DOCS-fields', file: DOCS_CONFIG, line: 1, message }))
  for (const file of files) {
    const text = readFileSync(path.join(repo, file), 'utf8')
    const report: Report = (rule, line, message) => violations.push({ rule, file, line, message })
    const page: Page = { file, text, fields: frontMatter(text, report) }
    // Generated blocks (numbers and tables) on every covered page, drafts and the root README included: a stale one
    // fails here, in all.ts, where the separate generated-blocks.ts step only reports it.
    const scan = scanGeneratedBlocks(repo, text, blocks)
    for (const { index, message } of scan.problems) report('DOCS-blocks', index + 1, message)
    for (const { name, start } of scan.stale) {
      report('DOCS-blocks', start, `stale generated block "${name}"; run node tools/verify/generated-blocks.ts --write`)
    }
    if (ROOT_PAGES.includes(file)) {
      if (page.fields) report('DOCS-fields', 1, `GitHub renders front matter here as a table: move its keys to ${DOCS_CONFIG}`)
      page.fields = roots.get(file)
      if (!page.fields) {
        report('DOCS-fields', 1, `no entry in ${DOCS_CONFIG}: add title, kind, status and owner there`)
        continue
      }
    }
    fieldProblems(repo, page, report)
    const status = page.fields?.get('status')
    const kind = page.fields?.get('kind')?.value ?? ''
    if (status?.value !== 'current') continue
    current.push(file)
    const reason = (DOC_KINDS as readonly string[]).includes(kind)
      ? notCurrent(repo, page, kind, gated, generators, workflow) : 'a current doc has a known kind'
    if (reason) report('DOCS-current', status.line, reason)
    for (const { line, target } of missingPaths(repo, text)) report('DOCS-exists', line, `names a missing path: ${target}`)
  }
  for (const { page, line, target, problem } of linkProblems(repo, current)) {
    violations.push({ rule: 'DOCS-exists', file: page, line, message: `links to ${target}: ${problem}` })
  }
  violations.sort((left, right) => left.file < right.file ? -1 : left.file > right.file ? 1 : left.line - right.line)
  return { pages: files.length, violations }
}

/** The lines all.ts prints: one per finding and a count, or nothing for a tree without docs. */
export function docsReport(repo: string, gated: GatedContracts): { lines: string[]; exitCode: number } {
  const { pages, violations } = checkDocsStandard(repo, gated)
  if (pages === 0) return { lines: [], exitCode: 0 }
  const lines = violations.map(({ file, line, message }) => `DOCS ${file}:${line}: ${message}`)
  lines.push(`DOCS: ${violations.length} violation(s) in ${pages} page(s)`)
  return { lines, exitCode: violations.length ? 1 : 0 }
}

/** `--check`: the Docs Standard on this checkout, as all.ts runs it; the generators map names this command for the
 * pages whose generated blocks it compares. Exit 1 on any finding, 2 on misuse. */
if (import.meta.main) {
  if (process.argv.slice(2).join(' ') !== '--check') {
    console.log('Usage: node tools/verify/docs-standard.ts --check')
    process.exitCode = 2
  } else {
    const report = docsReport(path.resolve(import.meta.dirname, '../..'), gatedContracts(repositoryPolicy().library))
    for (const line of report.lines) console.log(line)
    process.exitCode = report.exitCode
  }
}
