// Docs Standard, slice 1 (issue #239; owner decisions M168 and M169): a doc may say it is current only when CI has
// a mechanism that keeps it from drifting. The rules run in all.ts and fail it, unlike the report-only DOCS scripts.
// Plain Node, no package (ADR 0002).
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { ContractError, extractContracts } from './contracts.ts'
import { docsPages, entryAt, markdownBody } from './docs-check.ts'
import { readConfigFile } from './engine/config-data.ts'
import type { LibraryConfig } from './engine/config.ts'
import { ruleIds } from './engine/rule-register.ts'
import { linkProblems } from './links.ts'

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

/** A one-line list (`[a, b]`) or a single value, as its entries. */
function entries(value: string): string[] {
  const list = /^\[(.*)\]$/.exec(value)?.[1]
  return (list === undefined ? [value] : list.split(','))
    .map(entry => entry.trim().replace(/^(['"])(.*)\1$/, '$2')).filter(Boolean)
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

function exists(repo: string, relative: string): boolean {
  return entryInside(repo, relative) !== undefined
}

/** A registered rule, or an existing checker, test or workflow file outside the fixtures. */
function enforces(repo: string, target: string): boolean {
  if (ruleIds.includes(target)) return true
  if (target.split('/').includes('fixtures') || !CHECKER.some(pattern => pattern.test(target))) return false
  return entryInside(repo, target)?.isFile() === true
}

/** The first two non-blank lines after the front matter: the page title, then the generator's own stamp. */
function stampAfterTitle(text: string): string | undefined {
  const lines = text.split(/\r?\n/)
  const close = lines[0] === '---' ? lines.findIndex((line, index) => index > 0 && line === '---') : -1
  const [title, stamp] = lines.slice(close + 1).filter(line => line.trim())
  return title?.startsWith('# ') ? stamp : undefined
}

/** Why `status: current` is not allowed for this page today, or undefined when its kind's mechanism is in place. */
function notCurrent(page: Page, kind: string, gated: GatedContracts, generators: Map<string, Generator>,
  workflow: string[]): string | undefined {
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
      return fields.get('enforced_by') ? undefined : 'a current decision names the gate, test or rule that enforces it in `enforced_by`'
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
      if (!workflow.includes(`run: ${generator.check}`)) return `${CI_WORKFLOW} has no step \`run: ${generator.check}\``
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
    if (!exists(repo, target)) report('DOCS-scope', describes?.line ?? 1, `describes a missing path: ${target}`)
  }
  const enforcedBy = fields.get('enforced_by')
  for (const target of entries(enforcedBy?.value ?? '')) {
    if (!enforces(repo, target)) {
      report('DOCS-scope', enforcedBy?.line ?? 1,
        `enforced_by names neither a registered rule nor an existing checker, test or workflow file: ${target}`)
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

/** Every finding of the Docs Standard rules on the covered pages, in path and line order. */
export function checkDocsStandard(repo: string, gated: GatedContracts): { pages: number; violations: DocsViolation[] } {
  const files = standardPages(repo)
  const workflowFile = path.join(repo, CI_WORKFLOW)
  const workflow = entryAt(workflowFile)?.isFile()
    ? readFileSync(workflowFile, 'utf8').split(/\r?\n/).map(line => line.trim().replace(/^-[ \t]+/, '')) : []
  const violations: DocsViolation[] = []
  const current: string[] = []
  const { roots, generators } = readDocsConfig(repo, message =>
    violations.push({ rule: 'DOCS-fields', file: DOCS_CONFIG, line: 1, message }))
  for (const file of files) {
    const text = readFileSync(path.join(repo, file), 'utf8')
    const report: Report = (rule, line, message) => violations.push({ rule, file, line, message })
    const page: Page = { file, text, fields: frontMatter(text, report) }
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
      ? notCurrent(page, kind, gated, generators, workflow) : 'a current doc has a known kind'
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
