// Docs Standard, slice 1 (issue #239; owner decisions M168 and M169): a doc may say it is current only when CI has
// a mechanism that keeps it from drifting. The rules run in all.ts and fail it, unlike the report-only DOCS scripts.
// Plain Node, no package (ADR 0002).
import { readFileSync, writeFileSync } from 'node:fs'
import path, { posix } from 'node:path'

import { ContractError, extractContracts } from './contracts.ts'
import { docsPages, entryAt, markdownBody, maskCodeSpans, scanMarkdown } from './docs-check.ts'
import { CODE_STANDARDS, codeStandardsPage } from './docs-generators.ts'
import { GUIDE_CHECKS } from './docs-guide-checks.ts'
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
/** This checker as a generator, and the gates' step that runs it (configured-verification.ts calls docsReport). */
const SELF = 'tools/verify/docs-standard.ts'
const ALL_TS = 'node --disallow-code-generation-from-strings tools/verify/all.ts'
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
      // Slice 4a: the DOCS-verified findings hold each block; here only whether anything is verified at all.
      if (!name) {
        return readReference(repo, page.file, page.text, true).attempted ? undefined
          : 'a current hand-written reference ends its prose blocks with verified-by markers (or names its generator in `generated_by`); this one has none'
      }
      const generator = generators.get(name)
      if (!generator) return `${name} is not a generator in ${DOCS_CONFIG}`
      if (!generator.pages.includes(page.file)) return `${name} --check covers ${generator.pages.join(', ')}, not this page`
      const stamp = stampAfterTitle(page.text)
      if (!stamp?.startsWith(`Generated by ${name} (`) || !stamp.endsWith('Do not edit; regenerate it.')) {
        return `the line under the title is not the "Generated by ${name} (...) Do not edit; regenerate it." stamp its generator writes`
      }
      // Issue #275: all.ts compares every line of a page the Docs Standard writes whole, so for such a page all.ts's
      // live step runs its check too. Any other page this generator lists has only its blocks compared there.
      const whole = name === SELF && WHOLE_PAGES.has(page.file)
      if (!workflow.includes(generator.check) && !(whole && workflow.includes(ALL_TS))) {
        return `${CI_WORKFLOW} has no live step \`run: ${generator.check}\`${whole ? ` or \`run: ${ALL_TS}\`` : ''} ` +
          '(a step or job with any `if:` or `continue-on-error:` does not count)'
      }
      return undefined
    }
    case 'guide':
      // Slice 3a rule 5: the DOCS-guide findings hold the other rules; here only whether CI runs anything at all.
      return readGuide(repo, page.file, page.text, 'current').steps.length ? undefined
        : 'a current guide has at least one step CI runs (a doc:run, doc:server or doc:check= block); this one has none'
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

/** The single-backtick code spans in the prose of `text`, trimmed, with their lines. */
function codeSpans(text: string): { line: number; target: string }[] {
  return markdownBody(text).flatMap((line, index) =>
    [...line.matchAll(/(?<!`)`([^`]+)`(?!`)/g)].map(span => ({ line: index + 1, target: (span[1] ?? '').trim() })))
}

/** Backticked repository paths in the prose of `text` that do not exist, with their lines. */
function missingPaths(repo: string, text: string): { line: number; target: string }[] {
  return codeSpans(text).map(({ line, target }) => ({ line, target: target.replace(/\/$/, '') }))
    .filter(({ target }) => REPO_PATH.test(target) && !exists(repo, target))
}

/** Slice 4f (issue #283): the gate prefixes the register spells its ids with (`G1`, `CS`, `DOCS` ...). */
const RULE_PREFIXES = new Set(ruleIds.map(id => id.slice(0, id.indexOf('-'))))

/** Whether a code span claims to be a rule id: it starts with a prefix the register uses (case as the register writes
 * it), or G and a digit, then `-` and at least one more character. Whatever follows counts, so a wrong case
 * (`G1-Scan`) or trailing punctuation inside the span (`G1-scan.`) is refused as an unknown id, not passed over. A
 * span whose prefix is in another case (`g1-scan`) does not claim to be one. */
function ruleLike(span: string): boolean {
  const dash = span.indexOf('-')
  const prefix = span.slice(0, dash)
  return dash > 0 && dash < span.length - 1 && (RULE_PREFIXES.has(prefix) || /^G\d$/.test(prefix))
}

/** The code spans of a page written as a rule id (`G1-scan`) that the register does not hold, with their lines. */
export function unknownRuleIds(text: string): { line: number; target: string }[] {
  return codeSpans(text).filter(({ target }) => ruleLike(target) && !ruleIds.includes(target))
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

/** A live step's `run:`: its job, its script (a one-line value, or the body of a `run: |` block with the block's
 * indentation removed), the line the script starts on, the working directory it starts in (`.` for the repository
 * root) and the environment the workflow, the job and the step set. */
export type LiveStep = { job: string; script: string; block: boolean; line: number; cwd: string; env: Map<string, string> }

const unquote = (value: string) => value.trim().replace(/^(['"])(.*)\1$/, '$2')

/** A working directory as the guide's `cwd=` writes it: relative, no `./`, no trailing `/`, `.` for the root. */
function normalCwd(value: string): string {
  const trimmed = unquote(value).replace(/^(?:\.\/)+/, '').replace(/\/+$/, '')
  return trimmed === '' ? '.' : trimmed
}

/** The `run:` of every live step of the workflow: steps that, like their job, carry no `if:` and no
 * `continue-on-error:` of any value. Reads the block structure by indentation; a folded `run: >` is not read. Read
 * only, never written. */
export function liveSteps(text: string): LiveStep[] {
  const lines = text.split(/\r?\n/)
  const indent = (line: string) => line.length - line.trimStart().length
  const meaningful = (line: string) => line.trim() !== '' && !line.trimStart().startsWith('#')
  /** The `key: value` pairs at exactly `depth` in lines [from, to), skipping deeper (nested or block) lines. */
  function keysAt(from: number, to: number, depth: number, first?: string): Map<string, string> {
    const keys = new Map<string, string>()
    const add = (entry: string) => {
      const [, key, value = ''] = /^([A-Za-z_][A-Za-z0-9_-]*):(?:\s+(.*))?$/.exec(entry) ?? []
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
  /** The pairs nested under `key:` at `depth` in lines [from, to) (`env:`, `defaults:`), or an empty map. */
  function nested(from: number, to: number, depth: number, key: string): { pairs: Map<string, string>; from: number; to: number; depth: number } {
    const at = lines.findIndex((line, index) => index >= from && index < to && meaningful(line) && indent(line) === depth &&
      new RegExp(`^\\s*${key}:\\s*(?:#.*)?$`).test(line))
    if (at < 0) return { pairs: new Map(), from: 0, to: 0, depth: 0 }
    const end = blockEnd(at, depth)
    const inner = firstDepth(at + 1, end)
    return { pairs: keysAt(at + 1, end, inner), from: at + 1, to: end, depth: inner }
  }
  /** The working directory `defaults: run: working-directory:` sets in lines [from, to), if any. */
  function defaultCwd(from: number, to: number, depth: number): string | undefined {
    const defaults = nested(from, to, depth, 'defaults')
    return defaults.to ? nested(defaults.from, defaults.to, defaults.depth, 'run').pairs.get('working-directory') : undefined
  }
  const steps: LiveStep[] = []
  const jobsAt = lines.findIndex(line => /^jobs:\s*(?:#.*)?$/.test(line))
  if (jobsAt < 0) return steps
  const workflowEnv = nested(0, lines.length, 0, 'env').pairs
  const workflowCwd = defaultCwd(0, lines.length, 0)
  const jobsEnd = blockEnd(jobsAt, 0)
  const jobDepth = firstDepth(jobsAt + 1, jobsEnd)
  for (let job = jobsAt + 1; job < jobsEnd; job++) {
    const header = lines[job] ?? ''
    if (!meaningful(header) || indent(header) !== jobDepth) continue
    const jobId = header.trim().replace(/:.*$/, '')
    const jobEnd = blockEnd(job, jobDepth)
    const bodyDepth = firstDepth(job + 1, jobEnd)
    if (inactive(keysAt(job + 1, jobEnd, bodyDepth))) continue
    const jobEnv = nested(job + 1, jobEnd, bodyDepth, 'env').pairs
    const jobCwd = defaultCwd(job + 1, jobEnd, bodyDepth) ?? workflowCwd
    const stepsAt = lines.findIndex((line, index) =>
      index > job && index < jobEnd && indent(line) === bodyDepth && /^\s*steps:\s*$/.test(line))
    if (stepsAt < 0) continue
    const stepsEnd = blockEnd(stepsAt, bodyDepth)
    const itemDepth = firstDepth(stepsAt + 1, stepsEnd)
    for (let step = stepsAt + 1; step < stepsEnd; step++) {
      const item = lines[step] ?? ''
      if (!meaningful(item) || indent(item) !== itemDepth || !/^\s*-(?:\s|$)/.test(item)) continue
      const stepEnd = blockEnd(step, itemDepth)
      const keyDepth = itemDepth + 2
      const keys = keysAt(step + 1, stepEnd, keyDepth, item.trim().replace(/^-\s*/, ''))
      const run = keys.get('run')
      if (!run || inactive(keys) || run.startsWith('>')) continue
      const env = new Map([...workflowEnv, ...jobEnv, ...nested(step + 1, stepEnd, keyDepth, 'env').pairs]
        .map(([key, value]) => [key, unquote(value)]))
      const cwd = normalCwd(keys.get('working-directory') ?? jobCwd ?? '.')
      if (!/^\|[-+]?\s*(?:#.*)?$/.test(run)) {
        steps.push({ job: jobId, script: unquote(run), block: false, line: step + 1, cwd, env })
        continue
      }
      // A literal block: the lines after `run: |` that are deeper than its key, blank lines included.
      const runAt = /^\s*-\s+run:/.test(item) ? step
        : lines.findIndex((line, index) => index > step && index < stepEnd && indent(line) === keyDepth && /^\s*run:/.test(line))
      let end = runAt + 1
      while (end < lines.length && ((lines[end] ?? '').trim() === '' || indent(lines[end] ?? '') > keyDepth)) end++
      const body = lines.slice(runAt + 1, end)
      const margin = indent(body.find(line => line.trim()) ?? '')
      steps.push({ job: jobId, script: body.map(line => line.slice(margin)).join('\n'), block: true, line: runAt + 2, cwd, env })
    }
  }
  return steps
}

/** The one-line `run:` commands of the workflow's live steps. A generated reference's `--check` must be a step of its
 * own, so a command inside a multi-line `run: |` does not count here; liveCiCommands() reads those. */
export function liveRunSteps(text: string): string[] {
  return liveSteps(text).filter(step => !step.block).map(step => step.script)
}

/** One simple command of a shell script: its words with quotes removed (a `$VAR`, `${{ expression }}` or `$(...)`
 * kept as written) and the line it starts on (1-based, in the script). */
type ShellCommand = { words: string[]; line: number; guarded: boolean }

/** The simple commands of a bash script, read only as far as matching needs: quotes, backslash escapes and line
 * continuations, comments, `$(...)` and `${{ }}` kept whole, commands split at a newline, `;`, `&`, `&&`, `|` and
 * `||`, and here-document bodies skipped. It never evaluates anything. */
export function shellCommands(script: string): ShellCommand[] {
  const commands: ShellCommand[] = []
  let words: string[] = []
  let word: string | undefined
  let start = 1
  let line = 1
  const heredocs: string[] = []
  const endWord = () => {
    if (word !== undefined) {
      if (!words.length) start = line
      words.push(word)
    }
    word = undefined
  }
  /** The separator before the next command, and the one after each command read so far. */
  let before = ''
  const after: string[] = []
  const befores: string[] = []
  const endCommand = (separator = '\n') => {
    endWord()
    if (words.length) {
      commands.push({ words, line: start, guarded: false })
      befores.push(before)
      after.push(separator)
      before = separator
    } else if (separator !== '\n') before = separator
    words = []
  }
  /** The index after the `)` that closes a `$(` whose body starts at `at`. */
  const substitutionEnd = (at: number): number => {
    let depth = 1
    let index = at
    while (index < script.length) {
      const char = script[index]
      if (char === "'") index = script.indexOf("'", index + 1) < 0 ? script.length : script.indexOf("'", index + 1) + 1
      else if (char === '"') index = doubleQuoteEnd(index + 1)
      else if (char === '\\') index += 2
      else if (script.startsWith('$(', index)) index = substitutionEnd(index + 2)
      else {
        if (char === '(') depth++
        else if (char === ')' && --depth === 0) return index + 1
        index++
      }
    }
    return script.length
  }
  /** The index after the `"` that closes a double-quoted string whose body starts at `at`. */
  const doubleQuoteEnd = (at: number): number => {
    let index = at
    while (index < script.length && script[index] !== '"') {
      if (script[index] === '\\') index += 2
      else if (script.startsWith('$(', index)) index = substitutionEnd(index + 2)
      else if (script.startsWith('${{', index)) index = script.indexOf('}}', index) < 0 ? script.length : script.indexOf('}}', index) + 2
      else index++
    }
    return index + 1
  }
  let index = 0
  while (index < script.length) {
    const char = script[index] ?? ''
    if (char === '\n') {
      endCommand()
      line++
      index++
      // Here-document bodies: the lines up to each delimiter, in order.
      while (heredocs.length) {
        const delimiter = heredocs.shift()
        while (index < script.length) {
          const next = script.indexOf('\n', index)
          const text = script.slice(index, next < 0 ? script.length : next)
          index = next < 0 ? script.length : next + 1
          line++
          if (text.trim() === delimiter) break
        }
      }
    } else if (char === '\\') {
      if (script[index + 1] === '\n') line++
      else word = (word ?? '') + (script[index + 1] ?? '')
      index += 2
    } else if (char === "'") {
      const close = script.indexOf("'", index + 1)
      const body = script.slice(index + 1, close < 0 ? script.length : close)
      line += body.split('\n').length - 1
      word = (word ?? '') + body
      index = close < 0 ? script.length : close + 1
    } else if (char === '"') {
      const end = doubleQuoteEnd(index + 1)
      const body = script.slice(index + 1, end - 1).replace(/\\([$`"\\])/g, '$1').replace(/\\\n/g, '')
      line += script.slice(index, end).split('\n').length - 1
      word = (word ?? '') + body
      index = end
    } else if (script.startsWith('$(', index) || script.startsWith('${{', index)) {
      const end = char === '$' && script[index + 1] === '(' ? substitutionEnd(index + 2)
        : script.indexOf('}}', index) < 0 ? script.length : script.indexOf('}}', index) + 2
      line += script.slice(index, end).split('\n').length - 1
      word = (word ?? '') + script.slice(index, end)
      index = end
    } else if (char === '#' && word === undefined) {
      const next = script.indexOf('\n', index)
      index = next < 0 ? script.length : next
    } else if (char === '&' && (word?.endsWith('>') || word?.endsWith('<') || script[index + 1] === '>')) {
      // A redirection (`2>&1`, `>&2`, `&>file`), not a command separator.
      word = (word ?? '') + char
      index++
    } else if (char === ';' || char === '&' || char === '|') {
      const separator = script[index + 1] === char ? char + char : char
      endCommand(separator)
      index += separator.length
    } else if (/\s/.test(char)) {
      endWord()
      index++
    } else if (script.startsWith('<<', index) && word === undefined) {
      const heredoc = /^<<-?\s*(?:'([^']*)'|"([^"]*)"|([A-Za-z_][A-Za-z0-9_]*))/.exec(script.slice(index))
      if (heredoc) heredocs.push(heredoc[1] ?? heredoc[2] ?? heredoc[3] ?? '')
      else word = '<<'
      index += heredoc ? heredoc[0].length : 2
    } else {
      word = (word ?? '') + char
      index++
    }
  }
  endCommand()
  // Review L1 and L2: a command that may not run, or whose failure does not fail the step, is guarded: one after `&&`
  // or `||` (and the rest of its pipeline), one sent to the background with `&`, and one inside or opening a compound
  // command (`if`/`while`/`until`/`for`/`case` to `fi`/`done`/`esac`, `{ ...; }`, a subshell `( ... )` or a function
  // body). Guarded commands never stand for a guide's line.
  let keywords = 0
  let braces = 0
  let subshells = 0
  for (const [at, command] of commands.entries()) {
    const [first = '', ...rest] = command.words
    const last = command.words.at(-1) ?? ''
    const previous = commands[at - 1]
    const joined = befores[at] ?? ''
    const conditional = joined === '&&' || joined === '||' || (joined === '|' && previous?.guarded === true)
    const inside = keywords > 0 || braces > 0 || subshells > 0
    const opens = /^\(+/.exec(first)?.[0].length ?? 0
    const closes = subshells + opens > 0 && last.endsWith(')') && !last.includes('$(') ? /\)+$/.exec(last)?.[0].length ?? 0 : 0
    const compound = inside || opens > 0 || closes > 0 || COMPOUND_WORDS.has(first) || command.words.some(word =>
      word === '{' || word === '}' || word.endsWith('()'))
    if (COMPOUND_OPEN.has(first)) keywords++
    if (COMPOUND_CLOSE.has(first)) keywords = Math.max(0, keywords - 1)
    for (const word of [first, ...rest]) {
      if (word === '{') braces++
      else if (word === '}') braces = Math.max(0, braces - 1)
    }
    subshells = Math.max(0, subshells + opens - closes)
    command.guarded = conditional || compound || after[at] === '&'
  }
  return commands
}

const COMPOUND_OPEN = new Set(['if', 'while', 'until', 'for', 'select', 'case'])
const COMPOUND_CLOSE = new Set(['fi', 'done', 'esac'])
/** First words that only appear inside or around a compound command, or negate a command's status. */
const COMPOUND_WORDS = new Set([...COMPOUND_OPEN, ...COMPOUND_CLOSE, 'then', 'do', 'else', 'elif', '!', 'function'])

/** A command a live ci.yml step runs: its job and step line, the working directory it runs in (undefined after the
 * step changes directory with `cd`), the environment it sees from the workflow, job, step and its own leading
 * assignments, and its words, the program first. */
export type CiCommand = { job: string; line: number; cwd: string | undefined; env: Map<string, string>; words: string[] }

const ASSIGNMENT = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s

/** Leading `NAME=value` words: the environment a command sets for itself, and the command after them. */
function splitAssignments(words: string[]): { env: Map<string, string>; words: string[] } {
  const env = new Map<string, string>()
  let at = 0
  for (; at < words.length; at++) {
    const [, name, value] = ASSIGNMENT.exec(words[at] ?? '') ?? []
    if (name === undefined || value === undefined) break
    env.set(name, value)
  }
  return { env, words: words.slice(at) }
}

/** Every simple command the live steps of the workflow run, one-line and multi-line `run:` alike. Read only. */
export function liveCiCommands(text: string): CiCommand[] {
  const commands: CiCommand[] = []
  for (const step of liveSteps(text)) {
    let cwd: string | undefined = step.cwd
    for (const command of shellCommands(step.script)) {
      const { env, words } = splitAssignments(command.words)
      if (!words.length) continue
      if (!command.guarded) {
        commands.push({ job: step.job, line: step.line + command.line - 1, cwd, env: new Map([...step.env, ...env]), words })
      }
      // After `cd` or `pushd` (in a subshell too) the directory is no longer the step's: nothing after it matches.
      if (words.some(word => /^\(*(?:cd|pushd|popd)$/.test(word))) cwd = undefined
    }
  }
  return commands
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

/** A draft or current page and the paths its `describes` names. docs-scope.ts holds a pull request to the current
 * ones and lists the drafts. */
export type ScopedDoc = { doc: string; line: number; describes: string[]; status: 'draft' | 'current' }

/** The covered pages with `describes` whose status is draft or current: superseded and historical pages are records,
 * kept as they were, so a change to what they once described does not ask for them. */
export function scopedDocs(repo: string): ScopedDoc[] {
  const scoped: ScopedDoc[] = []
  for (const { file, fields } of coveredFields(repo)) {
    const describes = fields.get('describes')
    const status = fields.get('status')?.value
    if (!describes || (status !== 'draft' && status !== 'current')) continue
    // A path not in normal form fails DOCS-scope in all.ts; it is compared here as written.
    const paths = entries(describes.value)
    if (paths.length) scoped.push({ doc: file, line: describes.line, describes: paths, status })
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

// Slice 3a (issue #252; claude-3 docs/plans/2026-12-11-docs-standard-slice3.md, owner answers Q1-Q12 as recommended):
// a guide's fences say what CI does with them through the second word of the info string, `<lang> doc:<role>
// [key=value ...]` (Q1). GitHub reads only the first word as the language, so the page renders unchanged. This file
// only reads the roles; it never runs a block (all.ts and the site workflow stay static). The runner is
// docs-guides.ts, called from the Tests step through docs-guides.test.ts (slice 3b).

const ROLE_OPTIONS: Record<string, readonly string[]> = {
  run: ['cwd', 'timeout'], output: ['match'], ci: ['subset', 'job', 'cwd'], server: ['probe', 'requires', 'cwd', 'timeout'],
  check: [], illustrative: [],
}
/** Named checkers (`doc:check=<name>`) live in docs-guide-checks.ts (slice 3c); server probes (`doc:server
 * probe=<name>`, slice 3e): none yet. */
const GUIDE_PROBES: readonly string[] = []
/** Fence languages that state commands: such a block is run, matched against CI or started, never illustrative. */
const COMMAND_LANGUAGES = new Set(['sh', 'bash', 'console', 'shell', 'shell-session', 'zsh', 'powershell', 'pwsh', 'ps1',
  'cmd', 'bat'])
/** An inline code span that is a command: in a current guide a step is a block, so CI can run or match it (rule 2). */
const INLINE_COMMAND = /^(?:node|npm|npx|dotnet|git|bash|sh) /
/** Characters a shell would read (pipes, redirection, expansion, globbing, quoting by backslash, continuation): a run
 * line holding any of them is refused, so what CI runs is exactly the words the reader sees, with no shell. */
const SHELL_CHARACTERS = /[|&;<>$\\`(){}*?~]/
/** Where a script a run block starts with `node` may live. */
const RUN_ROOTS = ['tools', 'scripts', 'demo', 'apps']
const DEFAULT_TIMEOUT = 60
const MAX_TIMEOUT = 120
/** The test file whose tests run the guide steps; docs-evidence.ts finds each step there by its title. */
export const GUIDE_RUNNER = 'tools/verify/docs-guides.test.ts'
const NODE_FLAG = '--disallow-code-generation-from-strings'

/** One step CI runs from a guide: a `doc:run` block (its lines, in order, each must exit 0), a `doc:server` block or a
 * `doc:check=` block or marker (`check`: the checker's name and the snippet it reads, the block's body or the
 * paragraph after the marker). `title` is the name of its test in GUIDE_RUNNER. */
export type GuideStep = {
  doc: string; line: number; title: string; role: 'run' | 'server' | 'check'; commands: { line: number; text: string }[]
  cwd: string; timeout: number; output?: { lines: string[]; match: 'exact' | 'lines' }
  check?: { name: string; lines: { line: number; text: string }[] }
}
type GuideFinding = { line: number; message: string }

/** The second word of an info string: `doc:<role>` or `doc:check=<name>`, then `key=value` options. Undefined when
 * the info string holds no `doc:` word at all. */
function readTag(info: string): { role: string; name: string; options: Map<string, string>; problems: string[] } | undefined {
  const words = info.split(/\s+/).filter(Boolean)
  const at = words.findIndex(word => word.startsWith('doc:'))
  if (at < 0) return undefined
  const problems: string[] = []
  if (at > 1) problems.push('the doc: role is the second word of the info string, right after the language')
  if (words.filter(word => word.startsWith('doc:')).length > 1) problems.push('a fence takes one doc: role')
  const [, role = '', name] = /^doc:([a-z]+)(?:=(.*))?$/.exec(words[at] ?? '') ?? []
  if (!(role in ROLE_OPTIONS)) {
    problems.push(`unknown role "${words[at]}"; use doc:run, doc:output, doc:ci, doc:server, doc:check=<name> or doc:illustrative`)
  } else if ((role === 'check') !== (name !== undefined)) {
    problems.push(role === 'check' ? 'doc:check names its checker: doc:check=<name>' : `doc:${role} takes no "=" value`)
  }
  const options = new Map<string, string>()
  for (const word of words.slice(at + 1).filter(word => !word.startsWith('doc:'))) {
    const [, key = word, value = ''] = /^([a-z]+)=(.*)$/.exec(word) ?? []
    if (!(ROLE_OPTIONS[role] ?? []).includes(key) || (!value && key !== 'subset')) {
      problems.push(`doc:${role} does not take "${word}"` + (ROLE_OPTIONS[role]?.length ? ` (it takes ${ROLE_OPTIONS[role]?.join(', ')})` : ''))
    } else options.set(key, value)
  }
  return { role, name: name ?? '', options, problems }
}

/** The words of a command line, split at whitespace with `'` and `"` quoting, or why the line is not a plain command. */
function commandWords(line: string): string[] | string {
  if (line.trimStart().startsWith('#')) return 'a comment is not a command; put prose outside the block'
  const shell = SHELL_CHARACTERS.exec(line)?.[0]
  if (shell) return `"${shell}" is read by a shell; a run line is one program and its arguments, with no shell`
  const words: string[] = []
  let word: string | undefined
  let quote = ''
  for (const char of line.trim()) {
    if (quote) {
      if (char === quote) quote = ''
      else word += char
    } else if (char === "'" || char === '"') {
      quote = char
      word ??= ''
    } else if (/\s/.test(char)) {
      if (word !== undefined) words.push(word)
      word = undefined
    } else word = (word ?? '') + char
  }
  if (quote) return `an unclosed ${quote} quote`
  if (word !== undefined) words.push(word)
  return words
}

/** The scripts of `package.json` at the repository root; an unreadable file has none. */
export function packageScripts(repo: string): Record<string, string> {
  try {
    const scripts: unknown = (JSON.parse(readFileSync(path.join(repo, 'package.json'), 'utf8')) as { scripts?: unknown }).scripts
    return isObject(scripts) ? Object.fromEntries(Object.entries(scripts).filter((entry): entry is [string, string] =>
      typeof entry[1] === 'string')) : {}
  } catch {
    return {}
  }
}

/** The arguments the runner gives this Node (process.execPath, never a PATH lookup) for one run line, or why the line
 * may not run. The allowlist (Q3, Q8 and the design's section 4): `node <script> [args]`, the script a file inside
 * the repository under tools/, scripts/, demo/ or apps/, and `npm run <script>` expanded from package.json to such a
 * line (run from the repository root; no npm binary). Everything else (`dotnet`, `git`, `npm ci`, `npm test`, an
 * environment assignment) may appear only in a doc:ci block, which CI matches and never runs. */
export function runPlan(repo: string, cwd: string, line: string, scripts: Record<string, string> | undefined): { args: string[] } | { problem: string } {
  const words = commandWords(line)
  if (typeof words === 'string') return { problem: words }
  const [program = '', ...rest] = words
  if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(program)) return { problem: `"${program}" sets an environment variable; the runner passes PATH only` }
  if (program === 'node') {
    const [script, ...args] = rest[0] === NODE_FLAG ? rest.slice(1) : rest
    if (script === undefined) return { problem: 'node runs a script: node <path> [arguments]' }
    if (script.startsWith('-')) return { problem: `node takes no option before its script (${script}); the runner adds ${NODE_FLAG}` }
    const target = posix.join(cwd, script)
    if (posix.isAbsolute(script) || !normalPath(target) || script.split('/').includes('..')) {
      return { problem: `node runs a script inside the repository, named relative to the block's directory, not ${script}` }
    }
    if (!RUN_ROOTS.includes(target.split('/')[0] ?? '')) return { problem: `node runs a script under ${RUN_ROOTS.join('/, ')}/, not ${target}` }
    if (entryInside(repo, target)?.isFile() !== true) return { problem: `no such script: ${target}` }
    return { args: [NODE_FLAG, script, ...args] }
  }
  if (program === 'npm') {
    const [command = '', name, ...extra] = rest
    if (['test', 't', 'tst'].includes(command) || (command === 'run' && name === 'test')) {
      return { problem: 'npm test runs every test, this runner included; show it in a doc:ci block' }
    }
    if (command !== 'run') return { problem: `npm ${command} may appear only in a doc:ci block, which CI matches and never runs` }
    if (!name || extra.length) return { problem: 'a run line takes npm run <script> alone, with no arguments' }
    if (!scripts) return { problem: 'a package script may not call npm itself' }
    if (cwd !== '.') return { problem: 'npm run runs from the repository root; drop cwd=' }
    const script = scripts[name]
    if (script === undefined) return { problem: `package.json has no script "${name}"` }
    // Review L2: npm itself would also run pre<name> and post<name>; the runner runs only the one script, so it
    // refuses rather than run something other than what `npm run` does.
    const hooks = [`pre${name}`, `post${name}`].filter(hook => scripts[hook] !== undefined)
    if (hooks.length) return { problem: `npm run ${name} would also run ${hooks.join(' and ')}, which the runner does not; call the script with node` }
    const expanded = runPlan(repo, '.', script, undefined)
    return 'problem' in expanded ? { problem: `npm run ${name} is "${script}", which the runner cannot run: ${expanded.problem}` } : expanded
  }
  return { problem: `${program} may appear only in a doc:ci block, which CI matches and never runs; a run line is node <script> or npm run <script>` }
}

// Slice 3d (issue #258; Q3 and Q11 as recommended): a doc:ci line says "CI runs this command". all.ts matches it
// against the commands of ci.yml's live steps and never runs it.

/** What a `<name>` placeholder in a doc:ci word matches: a CI variable or expression (`$RUNNER_TEMP`, `${HOME}`,
 * `${{ runner.temp }}`) and any path segments after it, a directory CI picks at run time. Never literal text. */
const VARIABLE_PATH = String.raw`\$(?:\{\{[^}]*\}\}|\{[A-Za-z_][A-Za-z0-9_]*\}|[A-Za-z_][A-Za-z0-9_]*)(?:/[^/]+)*?`
const PLACEHOLDER = /<[a-z][a-z0-9-]*>/
/** CI words that change what a command does (it only reports, checks, prints help or a version, or does nothing):
 * a `subset` line must show each one CI passes, so a shortened line never hides them. */
const MEANING_WORDS = new Set(['--dry-run', '--help', '--version', '-n', '--check', '--write'])

/** The live commands of the repository's ci.yml, or none without one. */
function workflowCommands(repo: string): CiCommand[] {
  const file = path.join(repo, CI_WORKFLOW)
  return entryAt(file)?.isFile() ? liveCiCommands(readFileSync(file, 'utf8')) : []
}

/** Whether a guide's word stands for CI's: the same text, or with each `<placeholder>` matching a CI variable path.
 * The program (`first`) also matches a CI program run by path with that name: `dotnet` stands for
 * `$RUNNER_TEMP/dotnet/dotnet`, the reviewed SDK CI installs. */
function wordMatches(guide: string, ci: string, first: boolean): boolean {
  // Review L4: only a program under a CI variable (`$RUNNER_TEMP/dotnet/dotnet`), not any path that ends in the name.
  if (first && !guide.includes('/') && ci.endsWith('/' + guide) && new RegExp(`^${VARIABLE_PATH}$`).test(ci)) return true
  if (!PLACEHOLDER.test(guide)) return guide === ci
  const literal = (part: string) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`^${guide.split(new RegExp(PLACEHOLDER.source)).map(literal).join(VARIABLE_PATH)}$`).test(ci)
}

/** Exact: the same words. Subset (Q3): the same program, then every other word of the guide's line in CI's, in order. */
function wordsMatch(guide: string[], ci: string[], subset: boolean): boolean {
  const [program = '', ...rest] = guide
  if (!ci.length || !wordMatches(program, ci[0] ?? '', true)) return false
  if (!subset) return guide.length === ci.length && rest.every((word, index) => wordMatches(word, ci[index + 1] ?? '', false))
  // Review L3: a word that changes what the command does may not be left out of a shortened line.
  if (ci.some(word => MEANING_WORDS.has(word) && !guide.includes(word))) return false
  let at = 1
  for (const word of rest) {
    while (at < ci.length && !wordMatches(word, ci[at] ?? '', false)) at++
    if (at++ >= ci.length) return false
  }
  return true
}

/** The readings of a doc:ci line: its words and the variables it sets, and for `npm test` or `npm run <script>` also
 * the package script they run, read from package.json (CI may run either). Or why the line cannot be matched. */
function ciReadings(text: string, scripts: Record<string, string>): { env: Map<string, string>; words: string[] }[] | string {
  const commands = shellCommands(text)
  if (!commands.length) return 'a comment is not a command; put prose outside the block'
  if (commands.length > 1) return 'one command per line: CI is matched command by command'
  if (commands[0]?.guarded) return 'a line is one plain command: no subshell, group, function or shell keyword'
  const literal = splitAssignments(commands[0]?.words ?? [])
  if (!literal.words.length) return 'a line that only sets variables is not a command'
  const [program, command = '', name, ...extra] = literal.words
  const script = program !== 'npm' || literal.env.size ? undefined
    : ['test', 't', 'tst'].includes(command) && name === undefined ? 'test' : command === 'run' && name && !extra.length ? name : undefined
  if (script === undefined) return [literal]
  const body = scripts[script]
  if (body === undefined) return `package.json has no script "${script}"`
  const hooks = [`pre${script}`, `post${script}`].filter(hook => scripts[hook] !== undefined)
  if (hooks.length) return `npm would also run ${hooks.join(' and ')}, which no CI step is matched for; show the commands CI runs`
  const expanded = shellCommands(body)
  if (expanded.length !== 1) return `the package script "${script}" is not one command: ${body}`
  return [literal, splitAssignments(expanded[0]?.words ?? [])]
}

/** Why no live CI command matches a doc:ci line, or undefined when one does: the same job (if `job=` names one), the
 * same working directory, the variables the line sets set alike in CI, and the words exact or, with `subset`, in order. */
function ciMismatch(text: string, ci: CiCommand[], scripts: Record<string, string>,
  { subset, job, cwd }: { subset: boolean; job: string | undefined; cwd: string }): string | undefined {
  const readings = ciReadings(text, scripts)
  if (typeof readings === 'string') return readings
  const matched = ci.filter(command => (!job || command.job === job) && readings.some(reading =>
    wordsMatch(reading.words, command.words, subset) && [...reading.env].every(([name, value]) => command.env.get(name) === value)))
  if (matched.some(command => command.cwd === cwd)) return undefined
  const where = (directory: string) => directory === '.' ? 'the repository root' : directory
  const shown = readings[0] ? [...[...readings[0].env].map(([name, value]) => `${name}=${value}`), ...readings[0].words].join(' ') : text
  const what = subset ? `a command with every word of "${shown}" in order` : `"${shown}"`
  const elsewhere = [...new Set(matched.flatMap(command => command.cwd === undefined ? [] : [command.cwd]))]
  return `no live step of ${CI_WORKFLOW}${job ? ` in job ${job}` : ''} runs ${what} from ${where(cwd)}` +
    (elsewhere.length ? `; CI runs it from ${elsewhere.map(where).join(', ')} (cwd=)` : '')
}

/** The roles a reference's blocks may take (slice 4a): it shows CI's commands and checked snippets, and runs nothing. */
const REFERENCE_ROLES = ['ci', 'check']

/** A guide's steps and the DOCS-guide findings on its tagged blocks (rules 1-4 of the design). A draft guide's tagged
 * blocks are read and run as a current guide's are (Q2), but only a current guide must tag every fence and keep
 * commands out of inline code. A reference (slice 4a) is read the same way, but takes only doc:ci and doc:check=. */
export function readGuide(repo: string, file: string, text: string, status: string,
  kind: 'guide' | 'reference' = 'guide'): { steps: GuideStep[]; findings: GuideFinding[] } {
  const current = status === 'current'
  const findings: GuideFinding[] = []
  const steps: GuideStep[] = []
  const { lines, fences } = scanMarkdown(text)
  const prose = markdownBody(text)
  type Item = { line: number; fence?: (typeof fences)[number]; marker?: string }
  const items: Item[] = fences.map(fence => ({ line: fence.start + 1, fence }))
  for (const [index, line] of prose.entries()) {
    if (!/^\s*<!--\s*doc:/.test(line)) continue
    const name = /^\s*<!-- doc:check=([a-z0-9-]+) -->\s*$/.exec(line)?.[1]
    if (name === undefined) findings.push({ line: index + 1, message: 'a doc: comment marker is <!-- doc:check=<name> --> on its own line' })
    else items.push({ line: index + 1, marker: name })
  }
  items.sort((left, right) => left.line - right.line)
  const scripts = packageScripts(repo)
  let ci: CiCommand[] | undefined
  /** Whether a block's `cwd=` names a directory of the repository in normal form; reports it when not. */
  const cwdHolds = (line: number, cwd: string): boolean => {
    if (cwd === '.' || (normalPath(cwd) && entryInside(repo, cwd)?.isDirectory() === true)) return true
    findings.push({ line, message: `cwd=${cwd} is not a directory of the repository in normal form (${NORMAL_FORM})` })
    return false
  }
  /** The non-blank lines of a run or ci block, with their lines; an empty block is reported. */
  const blockCommands = (fence: (typeof fences)[number], line: number, role: string) => {
    const commands = fence.body.flatMap((text, index) => text.trim() ? [{ line: line + 1 + index, text: text.trim() }] : [])
    if (!commands.length) findings.push({ line, message: `a doc:${role} block holds at least one command` })
    return commands
  }
  let previous: { fence: (typeof fences)[number]; step?: GuideStep } | undefined
  const add = (line: number, role: GuideStep['role'], fields: Partial<GuideStep> = {}) => {
    const step: GuideStep = { doc: file, line, title: `${file} step ${steps.length + 1} (${role})`, role, commands: [], cwd: '.',
      timeout: DEFAULT_TIMEOUT, ...fields }
    steps.push(step)
    return step
  }
  // A checker reads a json block's body, or the paragraph or table right after its comment marker (docs-guide-checks.ts).
  const checkStep = (line: number, name: string, fence?: (typeof fences)[number]) => {
    const checker = Object.hasOwn(GUIDE_CHECKS, name) ? GUIDE_CHECKS[name] : undefined
    const snippet: { line: number; text: string }[] = []
    if (fence) snippet.push(...fence.body.map((text, index) => ({ line: line + 1 + index, text })))
    else {
      let at = line
      while (at < prose.length && !prose[at]?.trim()) at += 1
      while (at < prose.length && prose[at]?.trim()) {
        snippet.push({ line: at + 1, text: prose[at] ?? '' })
        at += 1
      }
    }
    if (!checker) {
      findings.push({ line, message: `no checker named "${name}" is registered (docs-guide-checks.ts has ${Object.keys(GUIDE_CHECKS).join(', ')})` })
    } else if (checker.takes !== 'prose' && (fence?.info.split(/\s+/)[0] ?? '') !== checker.takes) {
      findings.push({ line, message: `doc:check=${name} checks a ${checker.takes} block: \`\`\`${checker.takes} doc:check=${name}` })
    } else if (checker.takes === 'prose' && fence) {
      findings.push({ line, message: `doc:check=${name} checks the paragraph after a <!-- doc:check=${name} --> marker, not a block` })
    } else if (!snippet.some(({ text }) => text.trim())) {
      findings.push({ line, message: fence ? `the doc:check=${name} block is empty` : `the <!-- doc:check=${name} --> marker has no paragraph or table after it` })
    }
    add(line, 'check', { check: { name, lines: snippet } })
  }
  for (const { line, fence, marker } of items) {
    if (marker !== undefined) {
      checkStep(line, marker)
      continue
    }
    if (!fence) continue
    const language = fence.info.split(/\s+/)[0] ?? ''
    const tag = readTag(fence.info)
    const follows = previous
    previous = { fence }
    if (!tag) {
      if (current) {
        findings.push({ line, message: kind === 'guide'
          ? 'a fence in a current guide takes a role: doc:run, doc:output, doc:ci, doc:server, doc:check=<name> or doc:illustrative'
          : 'a fence in a current reference takes a role: doc:ci or doc:check=<name>' })
      }
      continue
    }
    for (const problem of tag.problems) findings.push({ line, message: problem })
    if (tag.problems.length) continue
    const { role, options } = tag
    if (kind === 'reference' && !REFERENCE_ROLES.includes(role)) {
      findings.push({ line, message: `a reference's blocks take doc:ci or doc:check=<name>; doc:${role} is for guides` })
      continue
    }
    if (COMMAND_LANGUAGES.has(language) && !['run', 'ci', 'server'].includes(role)) {
      findings.push({ line, message: `a ${language} block states commands: its role is doc:run, doc:ci or doc:server, not doc:${role}` })
      continue
    }
    if (role === 'illustrative') {
      if (language !== 'mermaid' || !fence.body.some(body => /^\s*%% illustrative:/.test(body))) {
        findings.push({ line, message: 'doc:illustrative is only for a mermaid diagram with its %% illustrative: review marker' })
      }
    } else if (role === 'output') {
      const run = follows?.step
      const between = lines.slice(follows?.fence.end ?? 0, fence.start)
      if (!run || run.role !== 'run' || run.output || between.some(text => text.trim())) {
        findings.push({ line, message: 'a doc:output block directly follows the doc:run block whose output it shows' })
      } else if (options.has('match') && options.get('match') !== 'lines') {
        findings.push({ line, message: 'doc:output takes match=lines or nothing (an exact comparison)' })
      } else {
        const body = [...fence.body]
        while (body.length && !body.at(-1)?.trim()) body.pop()
        run.output = { lines: body, match: options.has('match') ? 'lines' : 'exact' }
      }
    } else if (role === 'ci') {
      const cwd = options.get('cwd') ?? '.'
      if (!cwdHolds(line, cwd)) continue
      ci ??= workflowCommands(repo)
      for (const command of blockCommands(fence, line, role)) {
        const problem = ciMismatch(command.text, ci, scripts, { subset: options.has('subset'), job: options.get('job'), cwd })
        if (problem) findings.push({ line: command.line, message: problem })
      }
    } else if (role === 'server') {
      const probe = options.get('probe') ?? ''
      findings.push({ line, message: probe && GUIDE_PROBES.includes(probe) ? 'the server runner is not built yet (slice 3e)'
        : `no probe named "${probe}" is registered (probes come in slice 3e)` })
      previous.step = add(line, 'server')
    } else if (role === 'check') {
      checkStep(line, tag.name, fence)
    } else {
      const cwd = options.get('cwd') ?? '.'
      cwdHolds(line, cwd)
      let timeout = Number(options.get('timeout') ?? DEFAULT_TIMEOUT)
      if (!Number.isInteger(timeout) || timeout < 1 || timeout > MAX_TIMEOUT) {
        findings.push({ line, message: `timeout=${options.get('timeout')} is not a whole number of seconds from 1 to ${MAX_TIMEOUT}` })
        timeout = DEFAULT_TIMEOUT
      }
      const commands = blockCommands(fence, line, role)
      for (const command of commands) {
        const plan = runPlan(repo, cwd, command.text, scripts)
        if ('problem' in plan) findings.push({ line: command.line, message: plan.problem })
      }
      previous.step = add(line, 'run', { commands, cwd, timeout })
    }
  }
  if (current) {
    for (const [index, line] of prose.entries()) {
      for (const span of line.matchAll(/(?<!`)`([^`]+)`(?!`)/g)) {
        if (INLINE_COMMAND.test(span[1] ?? '')) {
          findings.push({ line: index + 1, message: `a command in inline code is a step CI never runs: put \`${span[1]}\` in a ${kind === 'guide' ? 'doc:run or ' : ''}doc:ci block` })
        }
      }
    }
  }
  return { steps, findings: findings.sort((left, right) => left.line - right.line) }
}

/** Every step of the draft and current guides (Q2), and the doc:check= steps of draft and current references (slice
 * 4a), in page order: the tests docs-guides.test.ts defines, and the titles docs-evidence.ts requires passed in the
 * run's report. */
export function guideSteps(repo: string): GuideStep[] {
  return livePages(repo, ['guide', 'reference']).flatMap(page =>
    readGuide(repo, page.file, page.text, page.status, page.kind === 'guide' ? 'guide' : 'reference').steps)
}

/** The draft and current covered pages of the given kinds, in page order, each with its status, kind and text. */
function livePages(repo: string, kinds: readonly string[]) {
  return coveredFields(repo).flatMap(({ file, fields }) => {
    const status = fields.get('status')?.value ?? ''
    const kind = fields.get('kind')?.value ?? ''
    if (!kinds.includes(kind) || !['draft', 'current'].includes(status)) return []
    return [{ file, fields, status, kind, text: readFileSync(path.join(repo, file), 'utf8') }]
  })
}

// Slice 4a (issue #271; claude-3 docs/plans/2026-12-11-docs-standard-slice3.md, section 5): a hand-written reference
// is current when each of its prose blocks is generated or ends with `<!-- verified-by: <test file> > <title> -->`,
// naming a test that asserts the block's statement. all.ts checks the test is defined (definesTest); in CI,
// docs-evidence.ts requires it passed in the Tests step's JUnit report, as for a current decision's enforced_by.

/** Any HTML comment that tries to be a marker (`verified-by`, `verified_by`, `Verified by` ...). */
const MARKER_LIKE = /^<!--\s*verified[-_ ]?by\b/i
/** The marker exactly: one space after `<!--` and after the colon, the test, one space before `-->`. */
const VERIFIED_BY = /^<!-- verified-by: (\S(?:.*\S)?) -->$/
const GENERATED_MARKER = /^ {0,3}<!-- (\/?)generated:([^\s<>]+) -->[ \t]*$/
const HEADING = /^ {0,3}#{1,6}(?:[ \t]|$)/
const LIST_ITEM = /^[ \t]*(?:[-*+]|\d{1,9}[.)])(?:[ \t]+|$)/
const TABLE_ROW = /^ {0,3}\|/

/** A table's delimiter row (`|---|:--:|`, with or without outer pipes), read cell by cell so it cannot backtrack. */
function delimiterRow(line: string): boolean {
  if (!line.includes('|')) return false
  const cells = line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|')
  return cells.length > 0 && cells.every(cell => /^:?-+:?$/.test(cell.trim()))
}

/** A thematic break (`---`, `***`, `___`): a separator, not a statement. */
function thematicBreak(line: string): boolean {
  return /^(?:-{3,}|\*{3,}|_{3,})$/.test(line.replace(/[ \t]/g, ''))
}

/** A link target's last path segment, without its anchor and trailing `/` (split, not a pattern, so it cannot backtrack). */
function lastSegment(target: string): string {
  return target.split('#')[0]?.split('/').filter(Boolean).at(-1) ?? ''
}

/** A line that only links elsewhere (a list of links, a "see also"), so it states nothing to verify: every link has a
 * relative target inside the repository (`local` resolves it, or returns undefined for a URL or a path outside), and
 * its text is the target's file or directory name (with or without its extension) or the linked page's `title`. Read link by link, with no nested repetition, so a long line cannot make it backtrack. */
function linkOnly(line: string, local: LocalTarget): boolean {
  let rest = line.trim().replace(/^[-*+][ \t]+/, '')
  if (!rest) return false
  while (rest) {
    const link = /^\[([^\]]*)\]\(([^)\s]*)\)/.exec(rest)
    if (!link) return false
    const text = (link[1] ?? '').replace(/`/g, '').trim().toLowerCase()
    const target = link[2] ?? ''
    const page = text ? local(target) : undefined
    if (!page) return false
    const segment = lastSegment(target)
    const names = [segment, segment.replace(/\.md$/, ''), page.title ?? '']
    if (!names.some(name => name && name.toLowerCase() === text)) return false
    rest = rest.slice(link[0].length).replace(/^[ \t]*[,;.|\u00b7]?[ \t]*/, '')
  }
  return true
}

/** A link target resolved inside the repository (with the linked page's `title`), or undefined. */
type LocalTarget = (target: string) => { title: string | undefined } | undefined

/** A line of HTML comments and spaces only, each comment closed on the line. */
function onlyComments(line: string): boolean {
  let rest = line.trim()
  if (!rest) return false
  while (rest) {
    if (!rest.startsWith('<!--')) return false
    const close = rest.indexOf('-->', 4)
    if (close < 0) return false
    rest = rest.slice(close + 3).trimStart()
  }
  return true
}

/** Slice 4d (issue #278, review M2): a port contract helper under an app's test directory (not a test file itself)
 * defines its tests as `test(`${name}: <text>`, ...)` inside an exported function, and each test file that calls it
 * runs them under its own name. node:test reports such a test with the helper's file and the expanded title. */
const CONTRACT_REFERENCE = /^(apps\/(?:[A-Za-z0-9._-]+\/)*test\/(?:[A-Za-z0-9._-]+\/)*[A-Za-z0-9_-]+\.ts) > (\S.*)$/
const CONTRACT_TEMPLATE = /^\$\{[A-Za-z_$][\w$]*\}: ([^`$\\]+)$/

/** Whether the contract helper `file` defines a test that some instance runs as `title`: a call `test(` at the start
 * of a line, directly in the body of an `export function` at the top level, whose title is the template
 * `${<name>}: <text>` with `title` ending in `: <text>` after a non-empty instance name; with no options, or options
 * without skip or todo, in a file with no `.skip(` or `.todo(` call. Which instance names exist is not read here: in
 * CI the evidence step requires the expanded title passed in the Tests step's report, under this file. */
function contractTestRuns(repo: string, file: string, title: string): boolean {
  if (!CONTRACT_REFERENCE.test(`${file} > ${title}`) || file.split('/').includes('fixtures') || entryInside(repo, file)?.isFile() !== true) return false
  const source = readFileSync(path.join(repo, file), 'utf8')
  const { code, skeleton } = testFileViews(source)
  if (/\.(?:skip|todo)\s*\(/.test(skeleton)) return false
  return [...code.matchAll(/^[ \t]*test\(`/gm)].some(match => {
    const open = match.index + match[0].length - 1
    const close = source.indexOf('`', open + 1)
    const text = CONTRACT_TEMPLATE.exec(close < 0 ? '' : source.slice(open + 1, close))?.[1]
    if (!text || !title.endsWith(`: ${text}`) || title.length <= text.length + 2) return false
    const stack = openBrackets(skeleton, match.index)
    const body = stack[0]
    // The statement the body belongs to starts on the last line before it that starts with a letter (a signature may
    // run over several lines, which start with spaces or a closing bracket).
    const statement = body ? skeleton.slice(0, body.at).split('\n').reverse().find(line => /^[A-Za-z]/.test(line)) : undefined
    if (stack.length !== 1 || body?.char !== '{' || !/^export function [A-Za-z_$][\w$]*\(/.test(statement ?? '')) return false
    return runnableOptions(code.slice(close + 1))
  })
}

/** A marker a reference holds: the page, the marker's line, the test file and title. */
export type VerifiedTest = DecisionTest

type MarkerComment = { line: number; start: number; end: number; text: string }
type ProseBlock = { kind: 'paragraph' | 'list item' | 'table row'; start: number; end: number; exempt: boolean }

/** The prose blocks of a page: paragraphs, list items (an item runs to the next item or a blank line) and table rows,
 * each with its first and last line (0-based). `raw` is the page with front matter and fences blanked, `masked` the
 * same with code spans blanked too: blankness is read from `raw`, so a line of code spans is content, and structure
 * and comments from `masked`. `fenced` holds the lines of fenced blocks. Headings, a table's delimiter row, its header
 * row when the table has a body, and generated blocks are not blocks. A block of comments only, or of lines that only
 * link (linkOnly), is exempt, and so is exactly the one paragraph or table right after a `<!-- doc:check=... -->`
 * marker, blank lines between them skipped, as readGuide hands the checker: the exemption ends at the first blank
 * line or change of block type after it (a heading, list item, fence or generated block). A table row without a
 * leading `|` is refused (`problems`), so each row is read as a row. */
function proseBlocks(raw: string[], masked: string[], fenced: Set<number>, local: LocalTarget):
  { blocks: ProseBlock[]; problems: GuideFinding[] } {
  const blocks: ProseBlock[] = []
  const problems: GuideFinding[] = []
  let open: ProseBlock | undefined
  let generated = false
  /** After a doc:check= marker: waiting for its block, inside it (a paragraph or a table), or no exemption. */
  let checked: 'none' | 'waiting' | 'paragraph' | 'table' = 'none'
  const close = () => {
    if (open) blocks.push(open)
    open = undefined
  }
  /** Whether a block of `kind` starting here is the checked one; any other block ends the exemption. */
  const enter = (kind: 'paragraph' | 'table'): boolean => {
    checked = checked === 'waiting' || checked === kind ? kind : 'none'
    return checked === kind
  }
  for (const [index, line] of masked.entries()) {
    if (fenced.has(index)) {
      close()
      checked = 'none'
      continue
    }
    const marker = GENERATED_MARKER.exec(line)
    if (marker) {
      close()
      checked = 'none'
      generated = !marker[1]
      continue
    }
    if (generated) continue
    if (!(raw[index] ?? '').trim()) {
      close()
      if (checked !== 'waiting') checked = 'none'
      continue
    }
    if (/^\s*<!--\s*doc:check=/.test(line)) {
      close()
      checked = 'waiting'
      continue
    }
    if (HEADING.test(line)) {
      close()
      checked = 'none'
      continue
    }
    if (thematicBreak(line)) {
      close()
      checked = 'none'
      continue
    }
    if (TABLE_ROW.test(line) || delimiterRow(line)) {
      close()
      if (!TABLE_ROW.test(line)) {
        problems.push({ line: index + 1, message: 'write each table row with a leading |, so each row is read as a row' })
        continue
      }
      const exempt = enter('table')
      if (delimiterRow(line)) continue
      // A header is exempt when the table has a body: then its rows hold the facts. A table of a header alone states one.
      const header = delimiterRow(masked[index + 1] ?? '') && TABLE_ROW.test(masked[index + 2] ?? '') && !fenced.has(index + 2)
      if (!header) blocks.push({ kind: 'table row', start: index, end: index, exempt })
      continue
    }
    if (LIST_ITEM.test(line)) {
      close()
      checked = 'none'
      open = { kind: 'list item', start: index, end: index, exempt: false }
      continue
    }
    if (open) {
      open.end = index
      continue
    }
    open = { kind: 'paragraph', start: index, end: index, exempt: enter('paragraph') }
  }
  close()
  for (const block of blocks) {
    const range = (lines: string[]) => lines.slice(block.start, block.end + 1)
    if (range(raw).every(line => linkOnly(line, local)) || range(masked).every(onlyComments)) block.exempt = true
  }
  return { blocks, problems }
}

/** A reference's verified-by markers and the DOCS-verified findings: a malformed or misplaced marker, a marker naming
 * no test that runs, and, on a current page (`current`), a prose block that is neither generated nor verified.
 * `attempted` counts every marker, well-formed or not. Markers in a draft are checked and proven too (as a draft
 * guide's tagged blocks are, Q2), but a draft need not mark every block. */
export function readReference(repo: string, file: string, text: string, current: boolean):
  { markers: VerifiedTest[]; attempted: number; findings: GuideFinding[] } {
  const findings: GuideFinding[] = []
  const markers: VerifiedTest[] = []
  // Code spans are masked, so a page may show the marker's grammar in backticks; blankness is read from `raw`.
  const raw = markdownBody(text)
  const lines = maskCodeSpans(raw.join('\n')).split('\n')
  const fenced = new Set(scanMarkdown(text).fences.flatMap(fence =>
    Array.from({ length: fence.end - fence.start }, (_, at) => fence.start + at)))
  /** A relative link target of this page that exists inside the repository, with the linked page's `title`, for
   * linkOnly. A URL (any `scheme:`), an absolute path, an anchor alone, or a path outside the repository is not one. */
  const local: LocalTarget = target => {
    const pathPart = target.split('#')[0] ?? ''
    if (!pathPart || pathPart.startsWith('/') || /^[A-Za-z][A-Za-z0-9+.-]*:/.test(pathPart)) return undefined
    const relative = posix.normalize(posix.join(file.slice(0, file.lastIndexOf('/') + 1), pathPart)).replace(/\/$/, '')
    const entry = entryInside(repo, relative)
    if (!entry) return undefined
    const page = relative.endsWith('.md') && entry.isFile() ? readFileSync(path.join(repo, relative), 'utf8') : undefined
    return { title: page === undefined ? undefined : frontMatter(page, () => {})?.get('title')?.value }
  }
  const comments: MarkerComment[] = []
  for (const [index, line] of lines.entries()) {
    for (const match of line.matchAll(/<!--(?:(?!-->).)*(?:-->|$)/g)) {
      if (MARKER_LIKE.test(match[0])) comments.push({ line: index, start: match.index, end: match.index + match[0].length, text: match[0] })
    }
  }
  /** Comments at the end of a block's last line: a table row's closing `|` and spaces are passed over. */
  const ending = new Set<MarkerComment>()
  const { blocks, problems } = proseBlocks(raw, lines, fenced, local)
  // A draft need not mark its rows, so only a current page must write them so each is read.
  if (current) findings.push(...problems)
  for (const block of blocks) {
    let tail = (lines[block.end] ?? '').trimEnd()
    if (block.kind === 'table row') tail = tail.replace(/\|$/, '').trimEnd()
    let found = false
    // A block of comments alone states nothing, so a marker there verifies nothing: it is misplaced.
    const commentsOnly = lines.slice(block.start, block.end + 1).every(onlyComments)
    while (!commentsOnly) {
      const last = comments.find(comment => comment.line === block.end && comment.end === tail.length)
      if (!last) break
      ending.add(last)
      found = true
      tail = tail.slice(0, last.start).trimEnd()
    }
    if (current && !found && !block.exempt) {
      findings.push({ line: block.start + 1, message: `this ${block.kind} is neither in a generated block nor verified: end it with ` +
        '<!-- verified-by: <test file> > <title> --> naming a test that asserts it' })
    }
  }
  for (const comment of comments) {
    const target = VERIFIED_BY.exec(comment.text)?.[1]
    const [, test, title] = TEST_REFERENCE.exec(target ?? '') ?? CONTRACT_REFERENCE.exec(target ?? '') ?? []
    if (!target || !test || !title) {
      findings.push({ line: comment.line + 1, message: 'a verified-by marker is <!-- verified-by: <test file> > <title> --> on one line, ' +
        'the test file a .test.ts or .test.mjs under apps/, scripts/, tools/ or demo/' })
    } else if (!ending.has(comment)) {
      findings.push({ line: comment.line + 1, message: 'a verified-by marker ends its paragraph, list item or table row' })
    } else if (!normalPath(test) || (enforcement(repo, target) !== 'test' && !contractTestRuns(repo, test, title))) {
      findings.push({ line: comment.line + 1, message: `a verified-by marker names no test that runs (a test( or it( with this exact title, not skipped, outside fixtures): ${target}` })
    } else {
      markers.push({ doc: file, line: comment.line + 1, file: test, title })
    }
  }
  return { markers, attempted: comments.length, findings: findings.sort((left, right) => left.line - right.line) }
}

/** The tests the verified-by markers of draft and current hand-written references name, in page order. docs-evidence.ts
 * holds each to the CI run's own test report. */
export function referenceTests(repo: string): VerifiedTest[] {
  return livePages(repo, ['reference']).filter(page => !page.fields.get('generated_by'))
    .flatMap(page => readReference(repo, page.file, page.text, page.status === 'current').markers)
}

/** Slice 4c (issue #275): the pages a generator writes whole. Every line of one must be what it writes now. */
export const WHOLE_PAGES = new Map<string, (repo: string) => string>([[CODE_STANDARDS, codeStandardsPage]])

/** The first line where a page differs from what its generator writes now, or undefined when it is the same (line
 * endings aside). */
function wholePageProblem(repo: string, text: string, write: (repo: string) => string): { line: number; message: string } | undefined {
  let expected: string
  try {
    expected = write(repo)
  } catch (error) {
    return { line: 1, message: `the generator of this page failed: ${error instanceof Error ? error.message : String(error)}` }
  }
  // Line endings do not count, as for generated blocks: a CRLF checkout compares as LF.
  const lf = text.replace(/\r\n/g, '\n')
  if (lf === expected) return undefined
  const actual = lf.split('\n')
  const wanted = expected.split('\n')
  const first = actual.findIndex((line, index) => line !== wanted[index])
  return {
    line: Math.min(first < 0 ? actual.length : first + 1, actual.length),
    message: 'this page is written whole by its generator and differs from what it writes now (first on this line); ' +
      'run node tools/verify/docs-standard.ts --write',
  }
}

/** `--write`: each page a generator writes whole, written again. */
export function writeWholePages(repo: string): string[] {
  for (const [file, write] of WHOLE_PAGES) writeFileSync(path.join(repo, file), write(repo))
  return [...WHOLE_PAGES.keys()]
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
    const whole = WHOLE_PAGES.get(file)
    const problem = whole && wholePageProblem(repo, text, whole)
    if (problem) report('DOCS-blocks', problem.line, problem.message)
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
    const live = ['draft', 'current'].includes(status?.value ?? '')
    if ((kind === 'guide' || kind === 'reference') && live) {
      // A generated reference's page is its generator's output: its blocks are read, but not held to tagging.
      const handWritten = kind === 'guide' || !page.fields?.get('generated_by')?.value
      const held = handWritten ? status?.value ?? '' : 'draft'
      for (const { line, message } of readGuide(repo, file, text, held, kind).findings) report('DOCS-guide', line, message)
      if (kind === 'reference' && handWritten) {
        for (const { line, message } of readReference(repo, file, text, status?.value === 'current').findings) report('DOCS-verified', line, message)
      }
    } else if (kind !== 'guide') {
      // A role elsewhere would promise a check that never runs: only the blocks of draft and current guides and
      // references are read. A superseded or historical reference is a record, so its blocks are not (as before 4a).
      const tagged = scanMarkdown(text).fences.find(fence => readTag(fence.info))
      if (tagged) {
        report('DOCS-guide', tagged.start + 1, kind === 'reference'
          ? `a ${status?.value || 'page without a status'} reference is a record: its blocks take no doc: role`
          : `only a guide's or a reference's blocks take a doc: role; this page is a ${kind || 'page without a kind'}`)
      }
    }
    if (status?.value !== 'current') continue
    current.push(file)
    const reason = (DOC_KINDS as readonly string[]).includes(kind)
      ? notCurrent(repo, page, kind, gated, generators, workflow) : 'a current doc has a known kind'
    if (reason) report('DOCS-current', status.line, reason)
    for (const { line, target } of missingPaths(repo, text)) report('DOCS-exists', line, `names a missing path: ${target}`)
    for (const { line, target } of unknownRuleIds(text)) report('DOCS-exists', line, `names a rule the register does not hold: ${target}`)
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
 * pages whose generated blocks it compares and the pages it writes whole. `--write` first writes those pages again,
 * then checks. Exit 1 on any finding, 2 on misuse. */
if (import.meta.main) {
  const mode = process.argv.slice(2).join(' ')
  if (mode !== '--check' && mode !== '--write') {
    console.log('Usage: node tools/verify/docs-standard.ts --check | --write')
    process.exitCode = 2
  } else {
    const repo = path.resolve(import.meta.dirname, '../..')
    if (mode === '--write') for (const file of writeWholePages(repo)) console.log(`Wrote ${file}.`)
    const report = docsReport(repo, gatedContracts(repositoryPolicy().library))
    for (const line of report.lines) console.log(line)
    process.exitCode = report.exitCode
  }
}
