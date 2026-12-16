// Docs Standard, slice 1 (issue #239; two owner decisions): a doc may say it is current only when CI has
// a mechanism that keeps it from drifting. The rules run in the repository's gates and fail them, unlike the
// report-only DOCS checks.
// Docs kit (milestone C, build step C2, issue #298): the core of the pilot's tools/verify/docs-standard.ts, moved into
// the kit. What a repository owns comes in two ways: data (its pages, root pages, fields file, workflow, folders) from
// docs-kit.config.json (config.ts), and code (rule ids, named checkers, generators, a contract reader, other test
// forms) from the plugin its own command hands in (plugin.ts). This module loads nothing outside the kit folder.
// Plain Node, no package (ADR 0002).
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path, { posix } from 'node:path'
import { TextDecoder } from 'node:util'

import { liveCiCommands, liveRunSteps, REPORT_ONLY_RULES, shellCommands, splitAssignments, triggerGap, type CiCommand } from './ci-workflow.ts'
import { CONFIG_FILE, entersNever, fieldPagesOf, INTERPRETER_FLAGS, kitConfig, NEVER_ENTERED, pagesOf, readJsonFile, standardSettingsOf, type Interpreters,
  type RunEntry, type StandardSettings } from './config.ts'
import { DECISION_LEDGER, logSafe } from './decisions-ledger.ts'
import { pageDiagrams } from './diagrams.ts'
import { docsPages, entryAt, markdownBody, maskCodeSpans, scanMarkdown } from './docs-check.ts'
import type { Outcome } from './evidence.ts'
import { scanGeneratedBlocks, type GeneratedTarget } from './generated-blocks.ts'
import { readRulings, rulingReferences } from './rulings.ts'
import { CheckInventory } from './inventory.ts'
import { linkProblems } from './links.ts'
import { NO_PLUGIN, type DocsPlugin, type GuideChecker } from './plugin.ts'
import { pythonTarget, pythonTestProblem } from './python-tests.ts'
import { frontMatter, normalizeFields, sidecarFields, type Field } from './schema.ts'

export { liveCiCommands, liveRunSteps, liveSteps, REPORT_ONLY_RULES, shellCommands, triggerGap, workflowSteps, type CiCommand,
  type LiveStep, type WorkflowStep } from './ci-workflow.ts'

export const DOC_KINDS = ['contract', 'reference', 'guide', 'decision', 'illustration', 'working-paper'] as const
export const DOC_STATUSES = ['draft', 'current', 'superseded', 'historical'] as const
/** The rule ids the kit's checks report under. A repository's plugin adds its own gates' ids (DocsPlugin.ruleIds). */
export const KIT_RULE_IDS: readonly string[] = ['DOCS-frontmatter', 'DOCS-links', 'DOCS-decisions', 'DOCS-generated', 'DOCS-line-numbers',
  'DOCS-freshness', 'DOCS-diagrams', 'DOCS-fields', 'DOCS-scope', 'DOCS-current', 'DOCS-exists', 'DOCS-blocks', 'DOCS-guide',
  'DOCS-verified', 'DOCS-append-only', 'DOCS-inventory']
/** The kit's own named checkers. */
const KIT_CHECKERS: Readonly<Record<string, GuideChecker>> = { 'decision-ledger': DECISION_LEDGER }
const NEEDS_DESCRIBES = new Set(['reference', 'guide', 'illustration'])
/** A span that may be a path a doc names in backticks: letters, digits, `.`, `_`, `-` and `/` only, so a command, a
 * glob with `*`, a URL or a span with a space never is. */
const PATH_SPAN = /^[A-Za-z0-9._/-]+$/
/** Top-level folders that are not the repository's content: git's own and the installed packages. */
const NOT_CONTENT = new Set(['.git', 'node_modules'])
const DECISION_ID = /^(?:D\d+|\d{4})$/
/** A workflow file, which may be named as what enforces a decision. */
const WORKFLOW_FILE = /^\.github\/workflows\/[A-Za-z0-9._-]+\.ya?ml$/

export type DocsViolation = { rule: string; file: string; line: number; message: string }

type Page = { file: string; text: string; fields: Map<string, Field> | undefined }
type Generator = { pages: string[]; check: string }
type Report = (rule: string, line: number, message: string) => void

/** One run of the Docs Standard: the repository, its settings (config.ts) and its plugin (plugin.ts), with what
 * follows from them: every rule id, every named checker, and the forms of a named test and of a checker file. */
export type Standard = {
  repo: string
  settings: StandardSettings
  plugin: DocsPlugin
  ruleIds: readonly string[]
  checkers: Readonly<Record<string, GuideChecker>>
  /** A named test: `<test file> > <title>`, where the file (under a test root) calls test() or it() with that title. */
  testReference: RegExp
  /** What may enforce a decision besides a registered rule: a checker, a test or a workflow file, never a fixture. */
  checkerFiles: readonly RegExp[]
}

/** A pattern's alternatives for a list of folder names (each `[A-Za-z0-9._-]+`, so only `.` needs escaping). */
const folderAlternatives = (folders: readonly string[]) => folders.map(folder => folder.replaceAll('.', '\\.')).join('|')

/** Every named checker: the kit's own and the plugin's, by name. A plugin checker under the name of one of the kit's
 * own throws: one name runs one checker. Build step C3 (review L3 of PR #299): so does a plugin checker that claims to
 * hold a record (`record`), which would exempt its lines from DOCS-exists and the inline-command rule; only the kit's
 * own `decision-ledger` holds one. */
export function guideCheckers(plugin: DocsPlugin): Readonly<Record<string, GuideChecker>> {
  const clash = Object.keys(plugin.checkers).filter(name => Object.hasOwn(KIT_CHECKERS, name))
  if (clash.length) throw new Error(`the plugin's checker(s) ${clash.join(', ')} have the name of a kit checker`)
  const records = Object.entries(plugin.checkers).filter(([, checker]) => checker.record !== undefined).map(([name]) => name)
  if (records.length) throw new Error(`the plugin's checker(s) ${records.join(', ')} claim a record; only the kit's own checkers hold one`)
  return Object.fromEntries(Object.entries({ ...KIT_CHECKERS, ...plugin.checkers }).sort(([left], [right]) => left < right ? -1 : 1))
}

/** The Docs Standard for `repo` with `plugin`. The settings come from the repository's docs-kit.config.json (a config
 * without its `standard` section throws, config.ts). */
export function standardOf(repo: string, plugin: DocsPlugin = NO_PLUGIN): Standard {
  const settings = standardSettingsOf(repo)
  const checkers = guideCheckers(plugin)
  const testFile = `(?:${folderAlternatives(settings.testRoots)})\\/(?:[A-Za-z0-9._-]+\\/)*[A-Za-z0-9._-]+\\.test\\.(?:ts|mjs)`
  return {
    repo, settings, plugin, checkers,
    // DOCS-inventory names an enforcement only where an inventory is configured; elsewhere nothing would run it.
    ruleIds: [...new Set([...KIT_RULE_IDS.filter(id => id !== 'DOCS-inventory' || settings.inventory), ...plugin.ruleIds])],
    testReference: new RegExp(`^(${testFile}) > (\\S.*)$`),
    checkerFiles: [new RegExp(`^${testFile}$`), WORKFLOW_FILE, ...plugin.checkerFiles ?? []],
  }
}

/** Items as prose: `a, b or c`. */
function orList(items: readonly string[]): string {
  return items.length > 1 ? `${items.slice(0, -1).join(', ')} or ${items.at(-1)}` : items[0] ?? ''
}

/** The pages the standard covers: the config's page set, every root page (StandardSettings.rootPages) that is a file,
 * and (kit 0.1.1 part 1, issue #312) every nested page (StandardSettings.nestedPages) that is a regular file under real
 * folders, even where the page set leaves it out: its fields are in the fields file, so the standard reads it. */
export function standardPages(repo: string, settings: StandardSettings = standardSettingsOf(repo)): string[] {
  const pages = new Set(docsPages(repo))
  for (const page of settings.rootPages) if (entryAt(path.join(repo, page))?.isFile()) pages.add(page)
  for (const page of settings.nestedPages ?? []) if (entryInside(repo, page)?.isFile()) pages.add(page)
  return [...pages].sort()
}

/** A one-line list (`[a, b, "c, d"]`) or a single value, as its entries. A comma inside quotes is not a separator. */
function entries(value: string): string[] {
  const list = /^\[(.*)\]$/.exec(value)?.[1]
  const parts = list === undefined ? [value] : [...list.matchAll(/\s*("[^"]*"|'[^']*'|[^,]*)\s*(?:,|$)/g)].map(match => match[1] ?? '')
  return parts.map(entry => entry.trim().replace(/^(['"])(.*)\1$/, '$2')).filter(Boolean)
}

/** The entry at `relative`, reached without following a link, or undefined. */
export function entryInside(repo: string, relative: string) {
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
function enforcement(std: Standard, target: string): 'rule' | 'test' | 'file' | undefined {
  const { repo } = std
  if (std.ruleIds.includes(target)) return 'rule'
  const isFile = (relative: string) => !relative.split('/').includes('fixtures') && entryInside(repo, relative)?.isFile() === true
  const [, file, title] = std.testReference.exec(target) ?? []
  if (file && title) return isFile(file) && definesTest(readFileSync(path.join(repo, file), 'utf8'), title) ? 'test' : undefined
  return std.checkerFiles.some(pattern => pattern.test(target)) && isFile(target) ? 'file' : undefined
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
export function testFileViews(source: string): { code: string; skeleton: string } {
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
export function openBrackets(skeleton: string, position: number): { char: string; at: number }[] {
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
export function runnableOptions(rest: string): boolean {
  if (/^\s*,\s*(?!async\b|function\b)[A-Za-z_$][\w$]*\s*,/.test(rest)) return false
  const options = leadingObject(rest)
  // expectFailure: node:test reports a throwing test as passed, so neither the file nor the run's report shows it.
  return !options || !/\b(?:skip|todo|expectFailure)\b/.test(options)
}

/** Why a current decision's `enforced_by` does not pin what keeps it true, or undefined. A file says where a check
 * lives, not that it covers the decision: only a rule CI fails on, or a named test, does. */
function weakEnforcement(std: Standard, value: string): string | undefined {
  const targets = entries(value)
  if (!targets.length) return 'a current decision names the gate, test or rule that enforces it in `enforced_by`'
  const files = targets.filter(target => enforcement(std, target) === 'file')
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
function notCurrent(std: Standard, page: Page, kind: string, generators: Map<string, Generator>,
  workflow: { steps: string[]; gap: string | undefined }): string | undefined {
  const fields = page.fields ?? new Map<string, Field>()
  switch (kind) {
    case 'record':
      return undefined
    case 'contract':
      // The kit reads no contract: the repository's plugin says whether its gates read this one.
      return std.plugin.contract ? std.plugin.contract(std.repo, { file: page.file, text: page.text, fields })
        : 'no contract is current here: the repository plugs in no contract reader that its gates use'
    case 'decision':
      return weakEnforcement(std, fields.get('enforced_by')?.value ?? '')
    case 'reference': {
      const name = fields.get('generated_by')?.value
      // Slice 4a: the DOCS-verified findings hold each block; here only whether anything is verified at all.
      if (!name) {
        return readReferenceWith(std, page.file, page.text, true).attempted ? undefined
          : 'a current hand-written reference ends its prose blocks with verified-by markers (or names its generator in `generated_by`); this one has none'
      }
      const generator = generators.get(name)
      if (!generator) return `${name} is not a generator in ${std.settings.fields}`
      if (!generator.pages.includes(page.file)) return `${name} --check covers ${generator.pages.join(', ')}, not this page`
      const stamp = stampAfterTitle(page.text)
      if (!stamp?.startsWith(`Generated by ${name} (`) || !stamp.endsWith('Do not edit; regenerate it.')) {
        return `the line under the title is not the "Generated by ${name} (...) Do not edit; regenerate it." stamp its generator writes`
      }
      // Issue #275: the pilot's all.ts compares every line of a page its Docs Standard writes whole, so for such a
      // page all.ts's live step runs its check too (WholePages.alsoRunBy). Any other page this generator lists has
      // only its blocks compared there.
      const wholePages = std.plugin.wholePages
      const also = wholePages && name === wholePages.generator && wholePages.pages.has(page.file) ? wholePages.alsoRunBy : undefined
      if (workflow.gap) return `${std.settings.workflow} does not run on every pull request (${workflow.gap}), so no step of it keeps this page current`
      if (!workflow.steps.includes(generator.check) && !(also !== undefined && workflow.steps.includes(also))) {
        return `${std.settings.workflow} has no live step \`run: ${generator.check}\`${also !== undefined ? ` or \`run: ${also}\`` : ''} ` +
          '(a step or job with any `if:` or `continue-on-error:` does not count)'
      }
      return undefined
    }
    case 'guide':
      // Slice 3a rule 5: the DOCS-guide findings hold the other rules; here only whether CI runs anything at all.
      return readGuideWith(std, page.file, page.text, 'current').steps.length ? undefined
        : 'a current guide has at least one step CI runs (a doc:run, doc:server or doc:check= block); this one has none'
    case 'illustration':
      return 'an illustration is never current: make it a contract or generate it from the code'
    default:
      return 'a working paper is never current: it is dated and kept as a record'
  }
}

function fieldProblems(std: Standard, page: Page, report: Report, inventory?: CheckInventory): void {
  const { repo } = std
  const fields = page.fields
  if (!fields) {
    report('DOCS-fields', 1, 'no front matter: add title, kind, status and owner')
    return
  }
  page.fields = normalizeFields(fields, std.settings.types, (line, message) => report('DOCS-fields', line, message))
  const legacy = page.fields === fields
  const missing = (legacy ? ['title', 'kind', 'status', 'owner'] : ['title', 'owner']).filter(key => !fields.get(key)?.value)
  if (missing.length) report('DOCS-fields', 1, `missing key(s): ${missing.join(', ')}`)
  const kind = page.fields.get('kind')
  const status = page.fields.get('status')
  if (legacy && kind?.value && !(DOC_KINDS as readonly string[]).includes(kind.value)) {
    report('DOCS-fields', kind.line, `unknown kind "${kind.value}"; use one of ${DOC_KINDS.join(', ')}`)
  }
  if (legacy && status?.value && !(DOC_STATUSES as readonly string[]).includes(status.value)) {
    report('DOCS-fields', status.line, `unknown status "${status.value}"; use one of ${DOC_STATUSES.join(', ')}`)
  }
  const supersededBy = fields.get('superseded_by')
  if (legacy && status?.value === 'superseded' && !supersededBy?.value) report('DOCS-fields', status.line, 'a superseded doc names its successor in `superseded_by`')
  if (legacy && supersededBy?.value && status?.value !== 'superseded') report('DOCS-fields', supersededBy.line, '`superseded_by` is set, so the status is superseded')
  for (const target of entries(supersededBy?.value ?? '')) {
    if (!DECISION_ID.test(target) && !exists(repo, target)) report('DOCS-scope', supersededBy?.line ?? 1, `superseded_by names a missing path: ${target}`)
  }

  const describes = fields.get('describes')
  if (kind && NEEDS_DESCRIBES.has(kind.value) && !describes?.value) {
    report('DOCS-scope', kind.line, `a ${kind.value} names the paths it describes in \`describes\``)
  }
  for (const target of entries(describes?.value ?? '')) {
    const problem = !normalPath(target) ? `describes a path not in normal form (${NORMAL_FORM}): ${target}`
      : !exists(repo, target) ? `describes a missing path: ${target}` : undefined
    const line = describes?.line ?? 1
    if (problem) report('DOCS-scope', line, problem)
    inventory?.observe(page.file, 'describes', target, line, problem)
  }
  const enforcedBy = fields.get('enforced_by')
  for (const target of entries(enforcedBy?.value ?? '')) {
    const file = std.ruleIds.includes(target) ? undefined : std.testReference.exec(target)?.[1] ?? target
    const line = enforcedBy?.line ?? 1
    let problem: string | undefined
    if (file !== undefined && !normalPath(file)) {
      problem = `enforced_by names a path not in normal form (${NORMAL_FORM}): ${target}`
    }
    const binding = problem ? undefined : enforcement(std, target)
    if (!problem && !binding) {
      problem = `enforced_by names no registered rule, no test that runs (\`<file> > <title>\`) and no checker, test or workflow file: ${target}`
    }
    if (problem) report('DOCS-scope', line, problem)
    if (inventory && (inventory.declares(page.file, 'enforced', target) || (kind?.value === 'decision' && status?.value === 'current'))) {
      const weak = binding === 'file' ? 'enforcement needs a rule id or a named test'
        : REPORT_ONLY_RULES.includes(target) ? 'rule runs report-only' : undefined
      inventory.observe(page.file, 'enforced', target, line, problem ?? weak, binding === 'test' ? target : undefined)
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

/** The top-level folders of the entries of a version 2 or 3 git index whose object ids are `hash` bytes long, or
 * undefined when the bytes are not one (a name length that disagrees with its flags, a short file, an extension that
 * runs past the checksum) or the index is split: its `link` extension means most entries live in a shared index. */
function indexEntries(bytes: Uint8Array, hash: number): string[] | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (bytes.length < 12 || view.getUint32(0) !== 0x44495243) return undefined
  const version = view.getUint32(4)
  if (version !== 2 && version !== 3) return undefined
  const decoder = new TextDecoder('utf8', { fatal: false })
  const folders = new Set<string>()
  let offset = 12
  for (let left = view.getUint32(8); left > 0; left--) {
    // 40 bytes of stat data, the object id, then 16 bits of flags (and 16 more when the extended bit is set).
    const flagsAt = offset + 40 + hash
    if (flagsAt + 2 > bytes.length) return undefined
    const flags = view.getUint16(flagsAt)
    const start = flagsAt + 2 + (flags & 0x4000 ? 2 : 0)
    const end = bytes.indexOf(0, start)
    const length = flags & 0xfff
    if (end < 0 || (length !== 0xfff && end - start !== length)) return undefined
    const name = decoder.decode(bytes.subarray(start, end))
    if (name.includes('/')) folders.add(name.slice(0, name.indexOf('/')))
    // Each entry is padded with NULs to a multiple of eight bytes.
    offset += Math.ceil((end + 1 - offset) / 8) * 8
  }
  // Extensions follow the entries, each a 4-byte signature and a 4-byte size, then the trailing checksum.
  while (offset < bytes.length - hash) {
    if (offset + 8 > bytes.length - hash) return undefined
    if (view.getUint32(offset) === 0x6c696e6b) return undefined
    offset += 8 + view.getUint32(offset + 4)
  }
  return offset === bytes.length - hash ? [...folders] : undefined
}

/** The top-level folders git tracks in `repo`, read from its index (`.git/index`, or the index of the git directory
 * a `.git` file names) as bytes, since this module starts no process. Undefined when `repo` has no `.git` (a fixture
 * inside this repository, a temporary directory), when either cannot be read, or when its index is not one this
 * reader understands (version 4, a split index, a corrupt file). */
function gitFolders(repo: string): string[] | undefined {
  try {
    return indexFolders(repo)
  } catch {
    return undefined
  }
}

function indexFolders(repo: string): string[] | undefined {
  const dotGit = path.join(repo, '.git')
  const entry = entryAt(dotGit)
  let gitDir = dotGit
  if (entry?.isFile()) {
    const named = /^gitdir: (.+)$/m.exec(readFileSync(dotGit, 'utf8'))?.[1]?.trim()
    if (!named) return undefined
    gitDir = path.resolve(repo, named)
  } else if (!entry?.isDirectory()) {
    return undefined
  }
  const index = path.join(gitDir, 'index')
  if (!entryAt(index)?.isFile()) return undefined
  const bytes = readFileSync(index)
  return indexEntries(bytes, 20) ?? indexEntries(bytes, 32)
}

/** Issue #294: the first folders a backticked path is read under: the fixed roots and every top-level folder of the
 * repository at check time (`demo`, `starter`, `.github` ...); spanPath never reads `.git` or `node_modules`. They come from
 * git's index, so a local run sees what CI sees; only where there is no index this reader understands is the
 * directory listed instead. */
function pathRoots({ repo, settings }: Standard): ReadonlySet<string> {
  const folders = gitFolders(repo) ?? readdirSync(repo, { withFileTypes: true })
    .filter(entry => entry.isDirectory()).map(entry => entry.name)
  return new Set([...settings.pathRoots, ...folders])
}

/** The repository path a backticked span names, without a trailing `/`, or undefined when it names none. The span is
 * made only of path characters and has at least two segments: either it starts with `./` and is read from the
 * repository root (`./tools/x.ts`), or its first folder is a root (`demo/x.ts`). Not read: a single segment after `./`
 * (`./gradlew`, `./b.js`: a command or a relative import), `./.`, `./..` and `./../x`, a first folder `.git` or
 * `node_modules`, and a span under a folder the repository does not have (`src/x.ts`), by design: it may name a path
 * in another repository or a pattern. */
function spanPath(span: string, roots: ReadonlySet<string>): string | undefined {
  const target = span.replace(/\/$/, '')
  if (!PATH_SPAN.test(target)) return undefined
  const fromRoot = target.startsWith('./')
  const relative = fromRoot ? target.slice(2) : target
  const slash = relative.indexOf('/')
  const first = relative.slice(0, slash)
  if (slash <= 0 || first === '.' || first === '..' || NOT_CONTENT.has(first)) return undefined
  return fromRoot || roots.has(first) ? relative : undefined
}

/** Backticked repository paths in the prose of `text` that do not exist, with their lines and spans as written. */
function missingPaths(repo: string, text: string, roots: ReadonlySet<string>): { line: number; target: string }[] {
  return codeSpans(text).flatMap(({ line, target }) => {
    const relative = spanPath(target, roots)
    return relative !== undefined && !exists(repo, relative) ? [{ line, target: target.replace(/\/$/, '') }] : []
  })
}

/** Whether a code span claims to be a rule id: it starts with a prefix the register uses (case as the register writes
 * it), or G and a digit, then `-` and at least one more character. Whatever follows counts, so a wrong case
 * (`G1-Scan`) or trailing punctuation inside the span (`G1-scan.`) is refused as an unknown id, not passed over. A
 * span whose prefix is in another case (`g1-scan`) does not claim to be one. Nor does a span with a space or `*` (a
 * finding's template, `G1-container <file>:<line>`, or a glob, `PARITY-*`), or one whose tail after the dash starts
 * with another rule prefix (a range, `G1-G4`). */
function ruleLike(span: string, prefixes: ReadonlySet<string>): boolean {
  const dash = span.indexOf('-')
  const isPrefix = (word: string) => prefixes.has(word) || /^G\d$/.test(word)
  const tail = span.slice(dash + 1)
  if (dash <= 0 || !tail || span.includes(' ') || span.includes('*') || isPrefix(tail.split('-')[0] ?? '')) return false
  return isPrefix(span.slice(0, dash))
}

/** The code spans of a page written as a rule id (`G1-scan`) that `ruleIds` (the kit's and the plugin's) does not
 * hold, with their lines. Slice 4f (issue #283): a span claims to be one when it starts with a prefix the ids use
 * (`G1`, `CS`, `DOCS` ...). */
export function unknownRuleIds(text: string, ruleIds: readonly string[]): { line: number; target: string }[] {
  const prefixes = new Set(ruleIds.map(id => id.slice(0, id.indexOf('-'))))
  return codeSpans(text).filter(({ target }) => ruleLike(target, prefixes) && !ruleIds.includes(target))
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

/** The fields file (StandardSettings.fields): `{ "pages": { "README.md": { "kind": ... } }, "generators": { "<path>":
 * { "pages": [...], "check": "..." } } }`. */
function readDocsConfig({ repo, settings }: Standard, report: (message: string) => void) {
  const roots = new Map<string, Map<string, Field>>()
  const generators = new Map<string, Generator>()
  if (!entryAt(path.join(repo, settings.fields))) return { roots, generators }
  let config: unknown
  try {
    config = readJsonFile(repo, settings.fields)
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
  // Kit 0.1.1 part 1 (issue #312): the nested pages take their keys from here too.
  const fieldPages = fieldPagesOf(settings)
  for (const [page, keys] of Object.entries(pages)) {
    if (!fieldPages.includes(page)) {
      report(`only ${fieldPages.length > 1 ? `${fieldPages.slice(0, -1).join(', ')} and ${fieldPages.at(-1)}`
        : fieldPages[0] ?? 'the root pages'} take their keys from here, not ${page}`)
      continue
    }
    if (!isObject(keys)) {
      report(`${page}: expected an object of front matter keys`)
      continue
    }
    roots.set(page, sidecarFields(keys, message => report(`${page}: ${message}`)))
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


/** The front matter of every covered page (a root page's from the fields file), problems ignored: checkDocsStandard
 * reports those. A page without front matter or a config entry is left out. */
function coveredFields(std: Standard) {
  const { repo, settings } = std
  const { roots } = readDocsConfig(std, () => {})
  const pages: { file: string; fields: Map<string, Field>; raw: Map<string, Field>; problems: string[] }[] = []
  for (const file of standardPages(repo, settings)) {
    const fields = fieldPagesOf(settings).includes(file) ? roots.get(file) : frontMatter(readFileSync(path.join(repo, file), 'utf8'), () => {})
    if (fields) {
      const problems: string[] = []
      const normalized = normalizeFields(fields, settings.types, (line, message) => problems.push(`${file}:${line}: ${message}`))
      pages.push({ file, fields: normalized, raw: fields, problems })
    }
  }
  return pages
}

/** A covered page as this checker reads its front matter (a root page's from the fields file): the keys the site's
 * Docs section shows, with `describes`, `enforced_by` and `superseded_by` read as lists. */
export type DocsEntry = {
  type?: string; lifecycle?: string; decisionStatus?: string
  file: string; title: string; kind: string; status: string; owner: string
  describes: string[]; enforcedBy: string[]; supersededBy: string[]; generatedBy: string
}

/** Every covered page with front matter, in path order, read as checkDocsStandard reads it, for the site's Docs
 * section (scripts/brain-site-pages.mjs, issue #292), so a page's badge is the status this checker holds. */
export function docsInventory(repo: string): DocsEntry[] {
  return coveredFields(standardOf(repo)).map(({ file, fields, raw, problems }) => {
    if (raw !== fields && problems.length) throw new Error(problems.join('\n'))
    const value = (key: string) => fields.get(key)?.value ?? ''
    return {
      ...(raw !== fields ? { type: value('type'), lifecycle: value('lifecycle'), decisionStatus: raw.get('status')?.value ?? '' } : {}),
      file, title: value('title'), kind: value('kind'), status: value('status'), owner: value('owner'),
      describes: entries(value('describes')), enforcedBy: entries(value('enforced_by')),
      supersededBy: entries(value('superseded_by')), generatedBy: value('generated_by'),
    }
  })
}

/** A test a current decision names in `enforced_by`: the decision, its `enforced_by` line, the test file and title. */
export type DecisionTest = { doc: string; line: number; file: string; title: string }

/** The tests current decisions name, in page order. docs-evidence.ts holds each to the CI run's own test report. */
export function decisionTests(repo: string): DecisionTest[] {
  const std = standardOf(repo)
  const named: DecisionTest[] = []
  for (const { file, fields } of coveredFields(std)) {
    const enforced = fields.get('enforced_by')
    if (fields.get('kind')?.value !== 'decision' || fields.get('status')?.value !== 'current' || !enforced) continue
    for (const target of entries(enforced.value)) {
      const [, test, title] = std.testReference.exec(target) ?? []
      if (test && title) named.push({ doc: file, line: enforced.line, file: test, title })
    }
  }
  return named
}

/** A draft or current page and the paths its `describes` names. docs-scope.ts holds a pull request to the current
 * ones and lists the drafts. */
export type ScopedDoc = { doc: string; line: number; describes: string[]; status: 'draft' | 'current'; loss?: string }

/** Include a current base page that lost coverage before filtering out pages without live described paths. */
export function scopedDocs(repo: string, previous?: (doc: string) => Map<string, Field> | undefined): ScopedDoc[] {
  const scoped: ScopedDoc[] = []
  for (const { file, fields } of coveredFields(standardOf(repo))) {
    const describes = fields.get('describes')
    const status = fields.get('status')?.value
    // A path not in normal form fails DOCS-scope in all.ts; it is compared here as written.
    const paths = entries(describes?.value ?? '')
    const old = previous?.(file)
    if (old?.get('status')?.value === 'current') {
      const lost = entries(old.get('describes')?.value ?? '').filter(target => !paths.includes(target))
      const record = fields.get('kind')?.value === 'record' && old.get('kind')?.value !== 'record'
      if (record || lost.length) {
        const loss = [record ? 'the page now maps to record (no check)' : '',
          lost.length ? 'lost describes: ' + lost.map(logSafe).join(', ') : ''].filter(Boolean).join(', ')
        scoped.push({ doc: file, line: describes?.line ?? fields.get('kind')?.line ?? 1, describes: paths, status: 'current', loss })
        continue
      }
    }
    if (!describes || (status !== 'draft' && status !== 'current')) continue
    if (paths.length) scoped.push({ doc: file, line: describes.line, describes: paths, status })
  }
  return scoped
}

/** For docs-evidence.ts and docs-scope.ts: the value of the one `<flag> <value>` pair the command takes; on anything
 * else, prints `usage`, sets exit code 2 (misuse, not findings) and returns undefined. */
export function singleOption(flag: string, usage: string, args: readonly string[] = process.argv.slice(2)): string | undefined {
  if (args.length === 2 && args[0] === flag && args[1]) return args[1]
  console.log(usage)
  process.exitCode = 2
  return undefined
}

// Slice 3a (issue #252; the owner's slice 3 plan, the owner's answers as recommended):
// a guide's fences say what CI does with them through the second word of the info string, `<lang> doc:<role>
// [key=value ...]`. GitHub reads only the first word as the language, so the page renders unchanged. This file
// only reads the roles; it never runs a block (the judging check and the site workflow stay static). The runner is
// the pilot's docs-guides.ts, called from the Tests step through the guide runner test file (slice 3b).

const ROLE_OPTIONS: Record<string, readonly string[]> = {
  run: ['cwd', 'timeout'], output: ['match'], ci: ['subset', 'job', 'cwd'], server: ['probe', 'requires', 'cwd', 'timeout'],
  check: [], illustrative: [],
}
/** Named checkers (`doc:check=<name>`) are the kit's own and the plugin's (Standard.checkers, slice 3c); server
 * probes (`doc:server probe=<name>`, slice 3e): none yet. */
const GUIDE_PROBES: readonly string[] = []
/** Fence languages that state commands: such a block is run, matched against CI or started, never illustrative. */
const COMMAND_LANGUAGES = new Set(['sh', 'bash', 'console', 'shell', 'shell-session', 'zsh', 'powershell', 'pwsh', 'ps1',
  'cmd', 'bat'])
/** An inline code span that is a command: in a current guide a step is a block, so CI can run or match it (rule 2). */
const INLINE_COMMAND = /^(?:node|npm|npx|dotnet|git|bash|sh) /
/** Characters a shell would read (pipes, redirection, expansion, globbing, quoting by backslash, continuation): a run
 * line holding any of them is refused, so what CI runs is exactly the words the reader sees, with no shell. */
const SHELL_CHARACTERS = /[|&;<>$\\`(){}*?~]/
const DEFAULT_TIMEOUT = 60
const MAX_TIMEOUT = 120
/** Security review S1 (issue #304, finding L3): the most lines a doc:run block holds, and the most seconds the doc:run
 * blocks of one page may take together (each block's timeout times its lines). */
export const MAX_BLOCK_COMMANDS = 20
export const MAX_PAGE_SECONDS = 600
const NODE_FLAG = '--disallow-code-generation-from-strings'

/** One step CI runs from a guide: a `doc:run` block (its lines, in order, each must exit 0), a `doc:server` block or a
 * `doc:check=` block or marker (`check`: the checker's name and the snippet it reads, the block's body or the
 * paragraph after the marker). `title` is the name of its test in the guide runner (StandardSettings.guideRunner). */
export type GuideStep = {
  doc: string; line: number; title: string; role: 'run' | 'server' | 'check' | 'generated'; commands: { line: number; text: string }[]
  cwd: string; timeout: number; output?: { lines: string[]; match: 'exact' | 'lines' }
  check?: { name: string; lines: { line: number; text: string }[]; options: Record<string, string> }
  /** Kit 0.1.1 part 2 (issue #315): a generated block whose expected text is a command's output (role `generated`): the
   * name of its `standard.generatedCommands` entry and the block's text between its markers. */
  generated?: { name: string; text: string }
}
type GuideFinding = { line: number; message: string }

/** The second word of an info string: `doc:<role>` or `doc:check=<name>`, then `key=value` options. Undefined when
 * the info string holds no `doc:` word at all. */
function readTag(info: string, checkers: Readonly<Record<string, GuideChecker>>):
  { role: string; name: string; options: Map<string, string>; problems: string[] } | undefined {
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
  // Issue #282: a checker names the options its block takes (gate-finding's fixture=); other roles take ROLE_OPTIONS.
  const checker = role === 'check' && name !== undefined && Object.hasOwn(checkers, name) ? checkers[name] : undefined
  const allowed = role === 'check' ? checker?.options ?? [] : ROLE_OPTIONS[role] ?? []
  const label = role === 'check' ? `doc:check=${name ?? ''}` : `doc:${role}`
  for (const word of words.slice(at + 1).filter(word => !word.startsWith('doc:'))) {
    const [, key = word, value = ''] = /^([a-z]+)=(.*)$/.exec(word) ?? []
    if (!allowed.includes(key) || (!value && key !== 'subset')) {
      problems.push(`${label} does not take "${word}"` + (allowed.length ? ` (it takes ${allowed.join(', ')})` : ''))
    } else if (options.has(key)) {
      problems.push(`${label} takes ${key} once`)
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

/** A package script by name, or undefined: only the object's own keys count, so `constructor`, `toString` or
 * `__proto__` is no script (build step C4, review L1 of PR #301). */
export function scriptOf(scripts: Readonly<Record<string, string>>, name: string): string | undefined {
  return Object.hasOwn(scripts, name) ? scripts[name] : undefined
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
 * may not run. The allowlist (the slice 3 plan and the design's section 4; build step C3, the milestone C plan): `node
 * <script> [args]`, the script a file inside the repository that the run allowlist names exactly (StandardSettings.run,
 * a script, never a folder; never under node_modules, .git or .github), and `npm run <script>` expanded from
 * package.json to such a line (run from the repository root; no npm binary).
 * Everything else (`dotnet`, `git`, `npm ci`, `npm test`, an environment assignment) may appear only in a doc:ci block,
 * which CI matches and never runs. */
export function runPlan(repo: string, cwd: string, line: string, scripts: Record<string, string> | undefined,
  run: readonly RunEntry[] = standardSettingsOf(repo).run, interpreters?: Interpreters): RunPlan | { problem: string } {
  const words = commandWords(line)
  if (typeof words === 'string') return { problem: words }
  const [program = '', ...rest] = words
  if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(program)) return { problem: `"${program}" sets an environment variable; the runner passes PATH only` }
  if (program === 'python3') return pythonPlan(repo, cwd, rest, run, interpreters ?? standardSettingsOf(repo).interpreters ?? {})
  if (program === 'node') {
    const [script, ...args] = rest[0] === NODE_FLAG ? rest.slice(1) : rest
    if (script === undefined) return { problem: 'node runs a script: node <path> [arguments]' }
    if (script.startsWith('-')) return { problem: `node takes no option before its script (${script}); the runner adds ${NODE_FLAG}` }
    const spelling = oneSpelling('node', script)
    if (spelling) return { problem: spelling }
    const target = posix.join(cwd, script)
    if (posix.isAbsolute(script) || !normalPath(target) || script.split('/').includes('..')) {
      return { problem: `node runs a script inside the repository, named relative to the block's directory, not ${script}` }
    }
    if (entersNever(target)) return { problem: `node never runs a script under ${NEVER_ENTERED.join(', ')}: ${target}` }
    const entries = run.filter(allowed => allowed.program === 'node' && allowed.script === target)
    const [entry] = entries
    if (!entry) {
      return { problem: `node runs only a script the run allowlist names (standard.run in docs-kit.config.json), not ${target}` }
    }
    // Security review S1 (issue #304, finding M4): an entry that pins its arguments or its directory allows only those.
    const argsHold = (allowed: RunEntry) => !allowed.args ||
      (allowed.args.length === args.length && allowed.args.every((arg, index) => arg === args[index]))
    const where = (directory: string) => directory === '.' ? 'the repository root' : directory
    if (entries.length > 1) {
      // Kit 0.1.1 part 1 (issue #312): a script listed more than once runs when one entry allows the line exactly.
      if (!entries.some(allowed => argsHold(allowed) && (allowed.cwd === undefined || allowed.cwd === cwd))) {
        const sets = entries.map(allowed => JSON.stringify(allowed.args) + (allowed.cwd === undefined ? '' : ` from ${where(allowed.cwd)}`))
        return { problem: `standard.run allows ${target} only with the arguments ${sets.join(' or ')}, not ${JSON.stringify(args)} from ${where(cwd)}` }
      }
    } else if (!argsHold(entry)) {
      return { problem: `standard.run allows ${target} only with the arguments ${JSON.stringify(entry.args)}, not ${JSON.stringify(args)}` }
    } else if (entry.cwd !== undefined && entry.cwd !== cwd) {
      return { problem: `standard.run allows ${target} only from ${where(entry.cwd)}, not from ${cwd}` }
    }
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
    const script = scriptOf(scripts, name)
    if (script === undefined) return { problem: `package.json has no script "${name}"` }
    // Review L2: npm itself would also run pre<name> and post<name>; the runner runs only the one script, so it
    // refuses rather than run something other than what `npm run` does.
    const hooks = [`pre${name}`, `post${name}`].filter(hook => scriptOf(scripts, hook) !== undefined)
    if (hooks.length) return { problem: `npm run ${name} would also run ${hooks.join(' and ')}, which the runner does not; call the script with node` }
    const expanded = runPlan(repo, '.', script, undefined, run, interpreters)
    return 'problem' in expanded ? { problem: `npm run ${name} is "${script}", which the runner cannot run: ${expanded.problem}` } : expanded
  }
  return { problem: `${program} may appear only in a doc:ci block, which CI matches and never runs; a run line is node <script> or npm run <script>` }
}

/** Security re-review of kit 0.1.1 (finding L5): why a script is not written in its one spelling (no `./`, no `//`, no
 * `.` segment), or undefined, so every log line names the script as the allowlist does. */
function oneSpelling(program: string, script: string): string | undefined {
  // An absolute path is refused by the inside-the-repository rule, which names it so.
  return !script.startsWith('/') && script.split('/').some(segment => segment === '' || segment === '.')
    ? `${program} names its script in one spelling, with no ./, // or . segment: ${script}` : undefined
}

/** What the runner starts for one run line: this Node with `args`, or (kit 0.1.1 part 2, issue #315) with `program`
 * `python3`, the interpreter of `standard.interpreters.python3` with `args`, which start with INTERPRETER_FLAGS. */
export type RunPlan = { args: string[]; program?: 'python3' }

/** Kit 0.1.1 part 2 (issue #315; security review S1, section 3): the plan for `python3 [-I] [-B] <script> [args]`.
 * Refused without an interpreter entry; the line may write `-I` and `-B` (each once) or leave them out, since the
 * kit adds both, and any other option before the script is refused. The script is named relative to the block's
 * directory, inside the repository and under no folder of NEVER_ENTERED, and an entry of the run allowlist names
 * python3, that script, exactly the line's arguments and the block's directory. Every python3 entry pins both. */
function pythonPlan(repo: string, cwd: string, rest: readonly string[], run: readonly RunEntry[], interpreters: Interpreters):
  RunPlan | { problem: string } {
  if (!interpreters.python3) {
    return { problem: 'python3 runs only through an interpreter entry (standard.interpreters.python3 in docs-kit.config.json), which this config does not have' }
  }
  let at = 0
  const seen = new Set<string>()
  while (at < rest.length && INTERPRETER_FLAGS.includes(rest[at] ?? '') && !seen.has(rest[at] ?? '')) seen.add(rest[at++] ?? '')
  const [script, ...args] = rest.slice(at)
  if (script === undefined) return { problem: 'python3 runs a script: python3 <path> [arguments]' }
  if (script.startsWith('-')) return { problem: `python3 takes no option before its script but ${INTERPRETER_FLAGS.join(' and ')} (${script}); the runner adds ${INTERPRETER_FLAGS.join(' ')}` }
  const spelling = oneSpelling('python3', script)
  if (spelling) return { problem: spelling }
  const target = posix.join(cwd, script)
  if (posix.isAbsolute(script) || !normalPath(target) || script.split('/').includes('..')) {
    return { problem: `python3 runs a script inside the repository, named relative to the block's directory, not ${script}` }
  }
  if (entersNever(target)) return { problem: `python3 never runs a script under ${NEVER_ENTERED.join(', ')}: ${target}` }
  const entries = run.filter(allowed => allowed.program === 'python3' && allowed.script === target)
  if (!entries.length) return { problem: `python3 runs only a script the run allowlist names (standard.run in docs-kit.config.json), not ${target}` }
  const exact = (allowed: RunEntry) => allowed.args !== undefined && allowed.args.length === args.length &&
    allowed.args.every((arg, index) => arg === args[index]) && allowed.cwd === cwd
  if (!entries.some(exact)) {
    const where = (directory: string | undefined) => directory === '.' ? 'the repository root' : directory ?? 'anywhere'
    const sets = entries.map(allowed => `${JSON.stringify(allowed.args)} from ${where(allowed.cwd)}`)
    return { problem: `standard.run allows python3 ${target} only with ${sets.join(' or ')}, not ${JSON.stringify(args)} from ${where(cwd)}` }
  }
  if (entryInside(repo, target)?.isFile() !== true) return { problem: `no such script: ${target}` }
  return { program: 'python3', args: [...INTERPRETER_FLAGS, script, ...args] }
}

// Slice 3d (issue #258; the owner's answers as recommended): a doc:ci line says "CI runs this command". all.ts matches it
// against the commands of ci.yml's live steps and never runs it.

/** What a `<name>` placeholder in a doc:ci word matches: a CI variable or expression (`$RUNNER_TEMP`, `${HOME}`,
 * `${{ runner.temp }}`) and any path segments after it, a directory CI picks at run time. Never literal text. */
const VARIABLE_PATH = String.raw`\$(?:\{\{[^}]*\}\}|\{[A-Za-z_][A-Za-z0-9_]*\}|[A-Za-z_][A-Za-z0-9_]*)(?:/[^/]+)*?`
const PLACEHOLDER = /<[a-z][a-z0-9-]*>/
/** CI words that change what a command does (it only reports, checks, prints help or a version, or does nothing):
 * a `subset` line must show each one CI passes, so a shortened line never hides them. */
const MEANING_WORDS = new Set(['--dry-run', '--help', '--version', '-n', '--check', '--write'])

/** The repository's workflow (StandardSettings.workflow): its text ('' without one) and, build step C3 (issue #300),
 * why it does not run on every pull request (triggerGap), or undefined when it does. */
function workflowOf({ repo, settings }: Standard): { text: string; gap: string | undefined } {
  const file = path.join(repo, settings.workflow)
  const text = entryAt(file)?.isFile() ? readFileSync(file, 'utf8') : ''
  return { text, gap: text ? triggerGap(text) : undefined }
}

/** The live commands of the repository's workflow, none when it has none or does not run on every pull request, and
 * why not (the gap). */
function workflowCommands(std: Standard): { commands: CiCommand[]; gap: string | undefined } {
  const { text, gap } = workflowOf(std)
  return { commands: gap ? [] : liveCiCommands(text), gap }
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

/** Exact: the same words. Subset: the same program, then every other word of the guide's line in CI's, in order. */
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
  const body = scriptOf(scripts, script)
  if (body === undefined) return `package.json has no script "${script}"`
  const hooks = [`pre${script}`, `post${script}`].filter(hook => scriptOf(scripts, hook) !== undefined)
  if (hooks.length) return `npm would also run ${hooks.join(' and ')}, which no CI step is matched for; show the commands CI runs`
  const expanded = shellCommands(body)
  if (expanded.length !== 1) return `the package script "${script}" is not one command: ${body}`
  return [literal, splitAssignments(expanded[0]?.words ?? [])]
}

/** Why no live CI command matches a doc:ci line, or undefined when one does: the same job (if `job=` names one), the
 * same working directory, the variables the line sets set alike in CI, and the words exact or, with `subset`, in order. */
function ciMismatch(text: string, { commands: ci, gap }: { commands: CiCommand[]; gap: string | undefined }, scripts: Record<string, string>,
  { subset, job, cwd, workflow }: { subset: boolean; job: string | undefined; cwd: string; workflow: string }): string | undefined {
  const readings = ciReadings(text, scripts)
  if (typeof readings === 'string') return readings
  if (gap) return `${workflow} does not run on every pull request (${gap}), so no step of it keeps this line true`
  const matched = ci.filter(command => (!job || command.job === job) && readings.some(reading =>
    wordsMatch(reading.words, command.words, subset) && [...reading.env].every(([name, value]) => command.env.get(name) === value)))
  if (matched.some(command => command.cwd === cwd)) return undefined
  const where = (directory: string) => directory === '.' ? 'the repository root' : directory
  const shown = readings[0] ? [...[...readings[0].env].map(([name, value]) => `${name}=${value}`), ...readings[0].words].join(' ') : text
  const what = subset ? `a command with every word of "${shown}" in order` : `"${shown}"`
  const elsewhere = [...new Set(matched.flatMap(command => command.cwd === undefined ? [] : [command.cwd]))]
  return `no live step of ${workflow}${job ? ` in job ${job}` : ''} runs ${what} from ${where(cwd)}` +
    (elsewhere.length ? `; CI runs it from ${elsewhere.map(where).join(', ')} (cwd=)` : '')
}

/** The roles a reference's blocks may take (slice 4a): it shows CI's commands and checked snippets, and runs nothing. */
const REFERENCE_ROLES = ['ci', 'check']

/** A guide's steps and the DOCS-guide findings on its tagged blocks (rules 1-4 of the design). A draft guide's tagged
 * blocks are read and run as a current guide's are, but only a current guide must tag every fence and keep
 * commands out of inline code. A reference (slice 4a) is read the same way, but takes only doc:ci and doc:check=. */
export function readGuide(repo: string, plugin: DocsPlugin, file: string, text: string, status: string,
  kind: 'guide' | 'reference' = 'guide'): { steps: GuideStep[]; findings: GuideFinding[] } {
  return readGuideWith(standardOf(repo, plugin), file, text, status, kind)
}

function readGuideWith(std: Standard, file: string, text: string, status: string,
  kind: 'guide' | 'reference' = 'guide'): { steps: GuideStep[]; findings: GuideFinding[] } {
  const { repo, checkers } = std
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
  let ci: { commands: CiCommand[]; gap: string | undefined } | undefined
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
  let budget = 0
  let overBudget = false
  const add =(line: number, role: GuideStep['role'], fields: Partial<GuideStep> = {}) => {
    const step: GuideStep = { doc: file, line, title: `${file} step ${steps.length + 1} (${role})`, role, commands: [], cwd: '.',
      timeout: DEFAULT_TIMEOUT, ...fields }
    steps.push(step)
    return step
  }
  // A checker reads a json block's body, or the paragraph or table right after its comment marker.
  const checkStep = (line: number, name: string, fence?: (typeof fences)[number], options = new Map<string, string>()) => {
    const checker = Object.hasOwn(checkers, name) ? checkers[name] : undefined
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
    const optionProblem = checker?.optionProblem?.(options)
    if (!checker) {
      findings.push({ line, message: `no checker named "${name}" is registered (the kit and the plugin have ${Object.keys(checkers).join(', ')})` })
    } else if (checker.record && checker.record.onlyOn !== file) {
      findings.push({ line, message: `doc:check=${name} holds a record and only on ${checker.record.onlyOn}` })
    } else if (checker.takes !== 'prose' && (fence?.info.split(/\s+/)[0] ?? '') !== checker.takes) {
      findings.push({ line, message: `doc:check=${name} checks a ${checker.takes} block: \`\`\`${checker.takes} doc:check=${name}` })
    } else if (checker.options?.some(option => !options.has(option))) {
      findings.push({ line, message: `doc:check=${name} names its ${checker.options.filter(option => !options.has(option)).join(', ')}: ` +
        checker.options.map(option => `${option}=<value>`).join(' ') })
    } else if (optionProblem !== undefined) {
      findings.push({ line, message: optionProblem })
    } else if (checker.takes === 'prose' && fence) {
      findings.push({ line, message: `doc:check=${name} checks the paragraph after a <!-- doc:check=${name} --> marker, not a block` })
    } else if (!snippet.some(({ text }) => text.trim())) {
      findings.push({ line, message: fence ? `the doc:check=${name} block is empty` : `the <!-- doc:check=${name} --> marker has no paragraph or table after it` })
    }
    add(line, 'check', { check: { name, lines: snippet, options: Object.fromEntries(options) } })
  }
  for (const { line, fence, marker } of items) {
    if (marker !== undefined) {
      checkStep(line, marker)
      continue
    }
    if (!fence) continue
    const language = fence.info.split(/\s+/)[0] ?? ''
    const tag = readTag(fence.info, checkers)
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
      ci ??= workflowCommands(std)
      for (const command of blockCommands(fence, line, role)) {
        const problem = ciMismatch(command.text, ci, scripts, { subset: options.has('subset'), job: options.get('job'), cwd,
          workflow: std.settings.workflow })
        if (problem) findings.push({ line: command.line, message: problem })
      }
    } else if (role === 'server') {
      const probe = options.get('probe') ?? ''
      findings.push({ line, message: probe && GUIDE_PROBES.includes(probe) ? 'the server runner is not built yet (slice 3e)'
        : `no probe named "${probe}" is registered (probes come in slice 3e)` })
      previous.step = add(line, 'server')
    } else if (role === 'check') {
      checkStep(line, tag.name, fence, options)
    } else {
      const cwd = options.get('cwd') ?? '.'
      cwdHolds(line, cwd)
      let timeout = Number(options.get('timeout') ?? DEFAULT_TIMEOUT)
      if (!Number.isInteger(timeout) || timeout < 1 || timeout > MAX_TIMEOUT) {
        findings.push({ line, message: `timeout=${options.get('timeout')} is not a whole number of seconds from 1 to ${MAX_TIMEOUT}` })
        timeout = DEFAULT_TIMEOUT
      }
      const commands = blockCommands(fence, line, role)
      // Security review S1 (finding L3): a block's lines and a page's run time are bounded, so a page cannot buy an
      // unbounded test timeout.
      if (commands.length > MAX_BLOCK_COMMANDS) {
        findings.push({ line, message: `a doc:run block holds at most ${MAX_BLOCK_COMMANDS} commands; this one holds ${commands.length}` })
      }
      budget += timeout * commands.length
      if (budget > MAX_PAGE_SECONDS && !overBudget) {
        overBudget = true
        findings.push({ line, message: `the doc:run blocks of a page may take at most ${MAX_PAGE_SECONDS} s together (timeout times commands); up to here they take ${budget} s` })
      }
      for (const command of commands) {
        const plan = runPlan(repo, cwd, command.text, scripts, std.settings.run, std.settings.interpreters ?? {})
        if ('problem' in plan) findings.push({ line: command.line, message: plan.problem })
      }
      previous.step = add(line, 'run', { commands, cwd, timeout })
    }
  }
  if (current) {
    const record = recordLines(file, steps)
    for (const [index, line] of prose.entries()) {
      if (record.has(index + 1)) continue
      for (const span of line.matchAll(/(?<!`)`([^`]+)`(?!`)/g)) {
        if (INLINE_COMMAND.test(span[1] ?? '')) {
          findings.push({ line: index + 1, message: `a command in inline code is a step CI never runs: put \`${span[1]}\` in a ${kind === 'guide' ? 'doc:run or ' : ''}doc:ci block` })
        }
      }
    }
  }
  return { steps, findings: findings.sort((left, right) => left.line - right.line) }
}

/** Issue #286: the lines of `file` a record checker's step holds (the decisions log's table): the owner's words, kept as
 * given, so the inline-command, path and rule-id rules skip them. Only on the page the checker names, and (build step
 * C3, review L3 of PR #299) only for the kit's own checkers: a plugin's checker never exempts a line. */
function recordLines(file: string, steps: readonly GuideStep[]): Set<number> {
  return new Set(steps.flatMap(step => {
    const name = step.check?.name ?? ''
    const checker = step.role === 'check' && Object.hasOwn(KIT_CHECKERS, name) ? KIT_CHECKERS[name] : undefined
    return checker?.record?.onlyOn === file ? step.check?.lines.map(({ line }) => line) ?? [] : []
  }))
}

/** Every step of the draft and current guides, and the doc:check= steps of draft and current references (slice
 * 4a), in page order: the tests the guide runner defines, and the titles the evidence step requires passed in the
 * run's report. */
export function guideSteps(repo: string, plugin: DocsPlugin): GuideStep[] {
  const std = standardOf(repo, plugin)
  if (std.settings.inventory) {
    const inventory = new CheckInventory(repo, std.settings.inventory)
    const steps = standardPages(repo, std.settings).filter(file => inventory.declares(file, 'guide-steps', 'steps'))
      .flatMap(file => readGuideWith(std, file, readFileSync(path.join(repo, file), 'utf8'), 'draft').steps)
    return [...steps, ...commandBlockSteps(std, inventory)]
  }
  return [...livePages(std, ['guide', 'reference']).flatMap(page =>
    readGuideWith(std, page.file, page.text, page.status, page.kind === 'guide' ? 'guide' : 'reference').steps),
  ...commandBlockSteps(std)]
}

/** Kit 0.1.1 part 2 (issue #315): one step per generated block that names a `standard.generatedCommands` entry, on
 * every page the standard covers, in path and line order. The guide runner runs the command (guides.ts) and compares
 * its output with the block; the judging check never runs it (checkDocsStandard only plans it), so a command cannot
 * change the working tree before the check reads it. None without `generatedCommands`. */
export function commandBlockSteps(std: Standard, inventory?: CheckInventory): GuideStep[] {
  const commands = std.settings.generatedCommands
  if (!commands || !Object.keys(commands).length) return []
  const names = new Set(Object.keys(commands))
  return standardPages(std.repo, std.settings).flatMap(file => {
    const text = readFileSync(path.join(std.repo, file), 'utf8')
    const blocks = scanGeneratedBlocks(std.repo, text, std.plugin.generated.source, new Map(), names).commands
    return blocks.map(({ name, start, text: block }, index): GuideStep => ({
      doc: file, line: start, title: generatedStepTitle(file, index, name), role: 'generated',
      commands: [{ line: start, text: commands[name]?.command ?? '' }], cwd: '.', timeout: commands[name]?.timeout ?? DEFAULT_TIMEOUT,
      generated: { name, text: block },
    })).filter(step => !inventory || inventory.declares(file, 'generated', step.generated?.name ?? ''))
  })
}

const generatedStepTitle = (file: string, index: number, name: string) => `${file} generated block ${index + 1} (${name})`

/** The draft and current covered pages, optionally restricted to the given kinds, in page order. */
function livePages(std: Standard, kinds?: readonly string[]) {
  const { repo } = std
  return coveredFields(std).flatMap(({ file, fields }) => {
    const status = fields.get('status')?.value ?? ''
    const kind = fields.get('kind')?.value ?? ''
    if ((kinds && !kinds.includes(kind)) || !['draft', 'current'].includes(status)) return []
    return [{ file, fields, status, kind, text: readFileSync(path.join(repo, file), 'utf8') }]
  })
}

// Issues #271, #312 and #352: markers on all draft and current pages name tests that assert
// their blocks. Only current hand-written references require a marker on every non-exempt prose block. The kit
// checks the definition and requires a passing case in the runner's report (--junit for Node, --junit-python for Python).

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


/** The markers in a guide or hand-written reference, including findings for malformed or misplaced markers and
 * targets that name no runnable test. A current hand-written reference (`current`) also gets a finding for each
 * unmarked, non-exempt prose block. `attempted` counts every marker, including malformed ones. */
export function readReference(repo: string, plugin: DocsPlugin, file: string, text: string, current: boolean):
  { markers: VerifiedTest[]; attempted: number; findings: GuideFinding[] } {
  return readReferenceWith(standardOf(repo, plugin), file, text, current)
}

/** Why a Python test a marker names is not one the kit can read as defined (python-tests.ts), or undefined: the file a
 * regular file reached without a link, defining the class and method. */
function pythonFileProblem({ repo }: Standard, test: { file: string; className: string; method: string }): string | undefined {
  const name = `${test.file} > ${test.className}.${test.method}`
  if (entryInside(repo, test.file)?.isFile() !== true) return `a verified-by marker names a Python test file that is not a regular file of the repository: ${name}`
  const problem = pythonTestProblem(readFileSync(path.join(repo, test.file), 'utf8'), test.className, test.method)
  return problem === undefined ? undefined : `a verified-by marker names a Python test the file does not define (${test.file} ${problem}): ${name}`
}

function readReferenceWith(std: Standard, file: string, text: string, current: boolean, inventory?: CheckInventory):
  { markers: VerifiedTest[]; attempted: number; findings: GuideFinding[] } {
  const { repo } = std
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
  // Most live pages have no markers and no per-block obligation. Their links need no classification here.
  if (!current && !comments.length) return { markers, attempted: 0, findings }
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
  // Slice 4d (issue #278, review M2): a plugin may name another form of test and say whether it runs
  // (DocsPlugin.extraTests; the pilot's port contract helpers).
  const extra = std.plugin.extraTests
  const python = std.settings.pythonTests
  for (const comment of comments) {
    const target = VERIFIED_BY.exec(comment.text)?.[1]
    const line = comment.line + 1
    let problem: string | undefined
    let test: { file: string; title: string } | undefined
    const misplaced = 'a verified-by marker ends its paragraph, list item or table row'
    const pythonTest = target === undefined ? undefined : pythonTarget(target, python)
    if (pythonTest !== undefined) {
      if ('problem' in pythonTest) problem = pythonTest.problem
      else {
        problem = pythonFileProblem(std, pythonTest)
        test = { file: pythonTest.file, title: `${pythonTest.className}.${pythonTest.method}` }
      }
      if (!problem && !ending.has(comment)) problem = misplaced
    } else {
      const [, testFile, title] = std.testReference.exec(target ?? '') ?? extra?.reference.exec(target ?? '') ?? []
      if (!target || !testFile || !title) {
        problem = 'a verified-by marker is <!-- verified-by: <test file> > <title> --> on one line, ' +
          `the test file a .test.ts or .test.mjs under ${orList(std.settings.testRoots.map(root => `${root}/`))}` +
          (python ? `, or a Python test <file> > <Class>.<method> under ${orList(python.roots.map(root => `${root}/`))}` : '')
      } else if (!ending.has(comment)) {
        problem = misplaced
      } else if (!normalPath(testFile) || (enforcement(std, target) !== 'test' && extra?.runs(repo, testFile, title) !== true)) {
        problem = `a verified-by marker names no test that runs (a test( or it( with this exact title, not skipped, outside fixtures): ${target}`
      } else test = { file: testFile, title }
    }
    if (problem !== undefined) findings.push({ line, message: problem })
    else if (test) markers.push({ doc: file, line, ...test })
    inventory?.observe(file, 'verified-by', target ?? comment.text, line, problem, test && `${test.file} > ${test.title}`)
  }
  return { markers, attempted: comments.length, findings: findings.sort((left, right) => left.line - right.line) }
}

/** The evidence step holds every live page's markers to the CI run's own test report. */
export function referenceTests(repo: string, plugin: DocsPlugin): VerifiedTest[] {
  const std = standardOf(repo, plugin)
  return livePages(std).flatMap(page => readReferenceWith(std, page.file, page.text, false).markers)
}

/** The first line where a page differs from what its generator writes now, or undefined when it is the same (line
 * endings aside). Slice 4c (issue #275): a page a generator writes whole (DocsPlugin.wholePages). */
function wholePageProblem(repo: string, text: string, write: (repo: string) => string, command: string):
  { line: number; message: string } | undefined {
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
      `run ${command}`,
  }
}

/** `--write`: each page the plugin's generator writes whole, written again. */
export function writeWholePages(repo: string, plugin: DocsPlugin): string[] {
  const pages = plugin.wholePages?.pages ?? new Map<string, (repo: string) => string>()
  for (const [file, write] of pages) writeFileSync(path.join(repo, file), write(repo))
  return [...pages.keys()]
}

/** Issue #359: what the `coverage` command counts. The judging loop tallies it while it judges, so the figure and the
 * check have one source: `held` is a current page whose kind has a check and on which DOCS-current finds nothing,
 * `decisions` a decision record that can be in force (D94: its status, as the kit reads it, is draft or current, so a
 * superseded or historical one, v0.2 `archived`, is left out), `enforced` a current decision on which DOCS-current
 * finds nothing, `unheld` the length of the M2 list. */
export type DocsCoverage = { pages: number; held: number; decisions: number; enforced: number; unheld: number }

const counted = (count: number, one: string, many = one + 's') => `${count} ${count === 1 ? one : many}`

/** The text of a coverage block (`standard.coverage`): one line, with no date and no commit, so only a change in
 * what CI holds makes it stale. */
export function coverageText({ pages, held, decisions, enforced, unheld }: DocsCoverage): string {
  return `CI holds ${held} of ${counted(pages, 'page')} and enforces ${enforced} of ${counted(decisions, 'decision record')}; ` +
    `${counted(unheld, 'active page has', 'active pages have')} no check.`
}

type Judged = { pages: number; violations: DocsViolation[]; inventoryLines?: string[]; unheld?: string[]; unproven?: DocsViolation[] }

/** Every finding of the Docs Standard rules on the covered pages, in path and line order. */
export function checkDocsStandard(repo: string, plugin: DocsPlugin, outcomes?: ReadonlyMap<string, Outcome[]>): Judged {
  const { coverage: _, ...judged } = judge(repo, plugin, outcomes)
  return judged
}

/** Issue #359: every coverage block (`standard.coverage`) on a Markdown file of the repository that the standard does
 * not cover, by its opening marker. No check compares such a block, so a figure there could be written by hand: it
 * fails. Without `standard.coverage`, none. */
export function strayCoverageBlocks(repo: string, settings: StandardSettings = standardSettingsOf(repo)): { file: string; line: number }[] {
  const name = settings.coverage
  if (name === undefined) return []
  const covered = new Set(standardPages(repo, settings))
  const stray: { file: string; line: number }[] = []
  const source = { generators: new Map<string, (repo: string) => string>(), projectSourceLink: /(?!)/ }
  for (const file of pagesOf(repo, { include: ['**/*.md'], exclude: [] })) {
    if (covered.has(file)) continue
    const targets = new Map<number, GeneratedTarget>()
    scanGeneratedBlocks(repo, readFileSync(path.join(repo, file), 'utf8'), source, new Map(), new Set([name]), targets)
    for (const [line, target] of targets) if (target.name === name) stray.push({ file, line })
  }
  return stray
}

/** The message for a coverage block outside the covered pages (DOCS-blocks). */
export const strayCoverageMessage = (name: string) =>
  `the generated block "${name}" stands on a page the standard does not cover, where no check compares it: move it to a covered page`

/** The message for a configured coverage block that no covered page holds (DOCS-blocks). */
export const missingCoverageMessage = (name: string) =>
  `no covered page holds a <!-- generated:${name} --> block, which standard.coverage names`

/** The coverage of the pages the standard covers, as `check` judges them now. */
export function docsCoverage(repo: string, plugin: DocsPlugin): DocsCoverage {
  return judge(repo, plugin).coverage
}

function judge(repo: string, plugin: DocsPlugin, outcomes?: ReadonlyMap<string, Outcome[]>): Judged & { coverage: DocsCoverage } {
  const std = standardOf(repo, plugin)
  const { settings } = std
  const files = standardPages(repo, settings)
  const inventory = settings.inventory ? new CheckInventory(repo, settings.inventory, outcomes) : undefined
  const { text: workflowText, gap } = workflowOf(std)
  const workflow = { steps: gap ? [] : liveRunSteps(workflowText), gap }
  const blocks = new Map<string, string>()
  const violations: DocsViolation[] = []
  const rulings = settings.rulings ? readRulings(repo, settings.rulings, violations) : undefined
  const current: string[] = []
  const unheld: string[] = []
  const pathRootSet = pathRoots(std)
  const { roots, generators } = readDocsConfig(std, message =>
    violations.push({ rule: 'DOCS-fields', file: settings.fields, line: 1, message }))
  const commands = settings.generatedCommands ?? {}
  const commandNames = new Set(Object.keys(commands))
  // Issue #359: a coverage block is known to the scan as a command's block is, and compared after the loop, when
  // every page is counted.
  const coverageName = settings.coverage
  const knownNames = coverageName === undefined ? commandNames : new Set([...commandNames, coverageName])
  const coverageBlocks: { file: string; line: number; text: string }[] = []
  // Every opening marker of the coverage block on a covered page, closed or not, as the coverage command counts them.
  let coverageMarkers = 0
  const tally = { held: 0, decisions: 0, enforced: 0 }
  const commandPlans = new Map<string, string | undefined>()
  /** Why the runner would refuse a generatedCommands entry's command, or undefined; planned once per name. */
  const commandProblem = (name: string): string | undefined => {
    if (!commandPlans.has(name)) {
      const plan = runPlan(repo, '.', commands[name]?.command ?? '', packageScripts(repo), settings.run, settings.interpreters ?? {})
      commandPlans.set(name, 'problem' in plan ? plan.problem : undefined)
    }
    return commandPlans.get(name)
  }
  for (const name of knownNames) {
    if (plugin.generated.source.generators.has(name)) {
      violations.push({ rule: 'DOCS-blocks', file: CONFIG_FILE, line: 1,
        message: `"${name}" is both a plugin generator and ${name === coverageName ? 'the standard.coverage block' : 'a standard.generatedCommands entry'}; one name runs one generator` })
    }
  }
  for (const file of files) {
    const text = readFileSync(path.join(repo, file), 'utf8')
    const report: Report = (rule, line, message) => violations.push({ rule, file, line, message })
    const page: Page = { file, text, fields: frontMatter(text, report) }
    // Generated blocks (numbers and tables) on every covered page, drafts and the root README included: a stale one
    // fails here, in the judging check, where the separate generated-blocks step only reports it.
    const generatedTargets = new Map<number, GeneratedTarget>()
    const scan = scanGeneratedBlocks(repo, text, plugin.generated.source, blocks, knownNames, generatedTargets)
    for (const { name } of generatedTargets.values()) if (name === coverageName) coverageMarkers += 1
    for (const { index, message } of scan.problems) report('DOCS-blocks', index + 1, message)
    for (const { name, start } of scan.stale) {
      report('DOCS-blocks', start, `stale generated block "${name}"; run ${plugin.generated.write}`)
    }
    // Kit 0.1.1 part 2 (issue #315): a block of a generatedCommands entry is compared in the Tests step, where the guide
    // runner runs its command; here its command is only planned, and a command the runner would refuse fails.
    const pageCommands = scan.commands.filter(({ name }) => name !== coverageName)
    const pageCoverage = scan.commands.filter(({ name }) => name === coverageName)
    for (const { start, text: block } of pageCoverage) coverageBlocks.push({ file, line: start, text: block })
    for (const { name, start } of pageCommands) {
      const problem = commandProblem(name)
      if (problem !== undefined) report('DOCS-blocks', start, `generated block "${name}" runs "${commands[name]?.command ?? ''}", which the runner refuses: ${problem}`)
    }
    if (pageCommands.length > MAX_BLOCK_COMMANDS) {
      report('DOCS-blocks', pageCommands[MAX_BLOCK_COMMANDS]?.start ?? 1,
        `a page holds at most ${MAX_BLOCK_COMMANDS} generated blocks of standard.generatedCommands; this one holds ${pageCommands.length}`)
    }
    const wholePages = plugin.wholePages
    const whole = wholePages?.pages.get(file)
    const problem = wholePages && whole && wholePageProblem(repo, text, whole, wholePages.write)
    if (problem) report('DOCS-blocks', problem.line, problem.message)
    if (settings.rootPages.includes(file)) {
      if (page.fields) report('DOCS-fields', 1, `GitHub renders front matter here as a table: move its keys to ${settings.fields}`)
      page.fields = roots.get(file)
      if (!page.fields) {
        report('DOCS-fields', 1, `no entry in ${settings.fields}: add title, kind, status and owner there`)
        if (!inventory) continue
      }
    } else if (settings.nestedPages?.includes(file)) {
      // Kit 0.1.1 part 1 (issue #312, #306): a nested page's fields live in one place, the fields file.
      const entry = roots.get(file)
      if (page.fields) {
        report('DOCS-fields', 1, entry ? `this page has front matter and an entry in ${settings.fields}; its fields live in one place: remove the front matter`
          : `standard.nestedPages names this page, so its fields live in ${settings.fields}: move its front matter there`)
      }
      page.fields = entry
      if (!page.fields) {
        report('DOCS-fields', 1, `no entry in ${settings.fields}: add title, kind, status and owner there`)
        if (!inventory) continue
      }
    }
    if (rulings && page.fields) rulingReferences(page.fields, rulings, report)
    fieldProblems(std, page, report, inventory)
    const generated = page.fields?.get('generated_by')
    // Observed whether or not it is claimed: an unclaimed whole-page generator fails as undeclared.
    if (inventory && generated) {
      const reason = whole && wholePages?.generator === generated.value ? problem?.message : 'no whole-page checker for this generator'
      inventory.observe(file, 'generated', generated.value, generated.line, reason)
    }
    const status = page.fields?.get('status')
    const kind = page.fields?.get('kind')?.value ?? ''
    const live = ['draft', 'current'].includes(status?.value ?? '')
    if (inventory) {
      if (kind === 'contract') inventory.contractPage(file)
      const contract = kind === 'contract' && status?.value === 'current' && page.fields && plugin.contract
        ? plugin.contract(repo, { file, text, fields: page.fields }) : undefined
      pageDiagrams(file, text, new Date().toISOString().slice(0, 10), plugin.contractReader,
        (target, line, issue) => inventory.observe(file, 'contract-diagram', target, line, issue ?? contract))
    }
    let record = new Set<number>()
    let runSeconds = 0
    if (inventory || ((kind === 'guide' || kind === 'reference') && live)) {
      // #352 M1: the inventory can add steps on other pages without relaxing current guides or references.
      const reference = kind === 'reference' && (!inventory || status?.value === 'current')
      const held = kind === 'guide' || (reference && !generated?.value)
      const guide = readGuideWith(std, file, text, held ? status?.value ?? '' : 'draft', reference ? 'reference' : 'guide')
      record = recordLines(file, guide.steps)
      runSeconds = guide.steps.filter(step => step.role === 'run').reduce((sum, step) => sum + step.timeout * step.commands.length, 0)
      for (const { line, message } of guide.findings) report('DOCS-guide', line, message)
      if (inventory) {
        for (const step of guide.steps) inventory.observe(file, 'guide-steps', 'steps', step.line, guide.findings[0]?.message,
          `${settings.guideRunner} > ${step.title}`)
        const first = guide.findings[0]
        if (!guide.steps.length && first && scanMarkdown(text).fences.some(f => f.info.split(/\s+/).includes('doc:run'))) {
          inventory.observe(file, 'guide-steps', 'steps', first.line, first.message)
        }
      }
    } else if (kind !== 'guide') {
      // A role elsewhere would promise a check that never runs: only the blocks of draft and current guides and
      // references are read. A superseded or historical reference is a record, so its blocks are not (as before 4a).
      const tagged = scanMarkdown(text).fences.find(fence => readTag(fence.info, std.checkers))
      if (tagged) {
        report('DOCS-guide', tagged.start + 1, kind === 'reference'
          ? `a ${status?.value || 'page without a status'} reference is a record: its blocks take no doc: role`
          : `only a guide's or a reference's blocks take a doc: role; this page is a ${kind || 'page without a kind'}`)
      }
    }
    // #352 A5: a change of type cannot silence a marker. Keep the existing per-block rule for references.
    if (inventory || live) {
      const every = !generated?.value && kind === 'reference' && status?.value === 'current'
      for (const { line, message } of readReferenceWith(std, file, text, every, inventory).findings) report('DOCS-verified', line, message)
    }
    // Security re-review of kit 0.1.1 (finding L1): the command blocks of a page count in its budget, with its doc:run
    // blocks, each block its command's timeout.
    const commandSeconds = pageCommands.reduce((sum, { name }) => sum + (commands[name]?.timeout ?? 0), 0)
    if (commandSeconds && runSeconds + commandSeconds > MAX_PAGE_SECONDS) {
      report('DOCS-blocks', pageCommands[0]?.start ?? 1, `the doc:run blocks and the generated blocks of standard.generatedCommands of a page may take at most ` +
        `${MAX_PAGE_SECONDS} s together (each block its timeout); this page's take ${runSeconds + commandSeconds} s`)
    }
    if (inventory) {
      const failures = new Map(scan.problems.map(({ index, message }) => [index + 1, message]))
      for (const { start } of scan.stale) failures.set(start, 'stale generated block')
      const runs = new Map(pageCommands.map(({ start, name }, index) => [start,
        `${settings.guideRunner} > ${generatedStepTitle(file, index, name)}`]))
      const overBudget = pageCommands.length > MAX_BLOCK_COMMANDS || runSeconds + commandSeconds > MAX_PAGE_SECONDS
      for (const [line, { name, matched }] of generatedTargets) {
        // A closed coverage block is observed after the loop, with its comparison.
        if (pageCoverage.some(({ start }) => start === line)) continue
        const run = runs.get(line)
        const reason = run ? (overBudget ? 'page exceeds the guide runner budget' : commandProblem(name))
          : matched ? undefined : 'no generator compared this block successfully'
        inventory.observe(file, 'generated', name, line, failures.get(line) ?? reason, run)
      }
    }
    // D94: only a decision record that can be in force counts, by the status the kit reads (v0.2 lifecycle mapped).
    if (kind === 'decision' && live) tally.decisions += 1
    if (status?.value !== 'current') continue
    current.push(file)
    const noCheck = kind === 'record' && page.fields?.has('lifecycle') === true
    if (noCheck) unheld.push(file)
    // DOCS-current runs with or without an inventory: the inventory adds obligations, it never removes this one.
    const reason = (DOC_KINDS as readonly string[]).includes(kind) || (kind === 'record' && page.fields?.has('type'))
      ? notCurrent(std, page, kind, generators, workflow) : 'a current doc has a known kind'
    if (reason) report('DOCS-current', status.line, reason)
    else if (!noCheck) {
      tally.held += 1
      if (kind === 'decision') tally.enforced += 1
    }
    for (const { line, target } of missingPaths(repo, text, pathRootSet)) {
      if (!record.has(line)) report('DOCS-exists', line, `names a missing path: ${target}`)
    }
    for (const { line, target } of unknownRuleIds(text, std.ruleIds)) {
      if (!record.has(line)) report('DOCS-exists', line, `names a rule the register does not hold: ${target}`)
    }
  }
  for (const { page, line, target, problem } of linkProblems(repo, current)) {
    violations.push({ rule: 'DOCS-exists', file: page, line, message: `links to ${target}: ${problem}` })
  }
  const coverage: DocsCoverage = { pages: files.length, ...tally, unheld: unheld.length }
  for (const { file, line, text } of coverageBlocks) {
    const stale = text !== coverageText(coverage)
    if (stale) violations.push({ rule: 'DOCS-blocks', file, line, message: `stale generated block "${coverageName}"; run the kit's coverage command` })
    inventory?.observe(file, 'generated', coverageName ?? '', line, stale ? 'stale generated block' : undefined)
  }
  for (const { file, line } of strayCoverageBlocks(repo, settings)) {
    violations.push({ rule: 'DOCS-blocks', file, line, message: strayCoverageMessage(coverageName ?? '') })
  }
  // A configured block that no covered page holds shows no figure, so plain check fails it as `coverage --check` does.
  if (coverageName !== undefined && !coverageMarkers) {
    violations.push({ rule: 'DOCS-blocks', file: CONFIG_FILE, line: 1, message: missingCoverageMessage(coverageName) })
  }
  const inventoryLines = inventory?.finish(files, violations)
  if (inventory) violations.push(...inventory.violations)
  violations.sort((left, right) => left.file < right.file ? -1 : left.file > right.file ? 1 : left.line - right.line)
  return { pages: files.length, violations, ...(inventoryLines && { inventoryLines }), ...(unheld.length && { unheld }),
    ...(inventory?.unproven.length && { unproven: inventory.unproven }), coverage }
}

/** The lines the judging check prints: one per finding, and always the count. Security review S1 (issue #304, finding
 * M2): a page set that matches no page fails, as the report-only checks do (docs-check.ts), unless the config sets
 * `allowEmpty: true`, so a mistyped `include` cannot judge nothing and pass. */
export function docsReport(repo: string, plugin: DocsPlugin, outcomes?: ReadonlyMap<string, Outcome[]>): { lines: string[]; exitCode: number } {
  const { pages, violations, inventoryLines, unheld } = checkDocsStandard(repo, plugin, outcomes)
  const lines = violations.map(({ file, line, message, rule }) => `DOCS ${file}:${line}: ${rule === 'DOCS-inventory' ? '[DOCS-inventory] ' : ''}${message}`)
  for (const file of unheld ?? []) lines.push(`DOCS unheld: ${logSafe(file)}: active, and no check holds it`)
  if (inventoryLines) {
    const sha = process.env.GITHUB_SHA ?? ''
    lines.push(`DOCS inventory checked_on=${new Date().toISOString().slice(0, 10)} commit=${/^[0-9a-f]{40}$/i.test(sha) ? sha : 'unavailable'}`,
      ...inventoryLines)
  }
  const config = kitConfig(repo)
  const empty = !config.pages.allowEmpty && docsPages(repo).length === 0
  if (empty) {
    const source = config.source === 'config' ? CONFIG_FILE : `the default page set (no ${CONFIG_FILE})`
    lines.push(`DOCS: the page set from ${source} matches no page; set "allowEmpty": true in ${CONFIG_FILE} if that is meant`)
  }
  lines.push(`DOCS: ${violations.length} violation(s) in ${pages} page(s)`)
  return { lines, exitCode: violations.length || empty ? 1 : 0 }
}
