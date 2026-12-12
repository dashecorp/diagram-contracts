// Docs Standard slice 3c (issue #256, owner decision M168; claude-3 docs/plans/2026-12-11-docs-standard-slice3.md,
// section 1 rows C2 and C3): the named checkers a guide calls with a `doc:check=<name>` block or a
// `<!-- doc:check=<name> -->` marker before a paragraph. Each one holds a snippet of the guide against this
// repository's own code, never a copy of it: the event envelope against newEvent() and the DomainEvent type
// (apps/node/src/commons/event.ts), the module manifests and the C# outbox writer; the Mermaid markers against the
// contract reader the gates use (contracts.ts). docs-standard.ts (all.ts) reads only each checker's name and what it
// takes; the checks run in the Tests step through docs-guides.ts. A verifier module never imports app code
// (production-dependencies.test.ts), so the test file that runs the steps hands newEvent() in as AppCode.
// Slice 4b (issue #273) adds `scenario-table`: the Java reference's scenario table against the test titles that cite
// its scenarios (scenario-coverage.ts).
// Slice 4d (issue #278) adds `delivery-attempts`: the numbers docs/runtime.md states for retries against the constants
// both apps' entry points and dispatchers use.
// Issue #282 adds `gate-finding`: a `text` block of gate findings, held to what the gates print for the fixture its
// `fixture=` option names.
// Slice 4f (issue #283) adds `g3-manifest`: the manifest example of docs/verification/source-rules.md, read by G3's own
// manifest reader and held to the modules' real manifests.
// Issue #286 adds `decision-ledger`: the decisions log's table, its rows and markers, and decisions.ts's own check
// (decisions-ledger.ts). Its rows are a record of the owner's words, so the checker is a `record` one: DOCS-guide's
// inline-command rule and DOCS-exists's path and rule-id rules do not read the table it holds (links still resolve).
// Plain Node, no package (ADR 0002).
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path, { posix } from 'node:path'

import { ContractError, extractContracts, type Contract } from './contracts.ts'
import { LOG } from '../docs-kit/decisions.ts'
import type { Manifest } from './engine/manifest-grammar.ts'

/** The app code a checker runs: newEvent() from apps/node/src/commons/event.ts, passed in by docs-guides.test.ts. */
export type AppCode = {
  newEvent(input: { type: string; aggregateId: string; payload: Readonly<Record<string, unknown>>; eventId: string; occurredAt: number
    correlationId: string; causationId: string | null }): Readonly<Record<string, unknown>>
}
/** The snippet a checker reads: the body of its block, or the paragraph after its marker, with file line numbers, and
 * the block's options (`fixture=...`), each one the checker takes. */
export type CheckInput = { repo: string; doc: string; line: number; lines: { line: number; text: string }[]; code?: AppCode | undefined
  options?: Readonly<Record<string, string>> | undefined }
type Checker = {
  /** `json`, `text` or `ts`: a ```json doc:check=<name>``` (or `text`, `ts`) block; `prose`: the paragraph or table
   * after a comment marker. */
  takes: 'json' | 'text' | 'ts' | 'prose'
  /** The options its block must give (`fixture=<directory>`); a block takes no other option. */
  options?: readonly string[]
  /** The snippet is a record (issue #286): its words are kept as given, so the inline-command, path and rule-id rules
   * of a current page skip its lines. Only the page `onlyOn` names may use such a checker. */
  record?: { onlyOn: string }
  /** Why the snippet is wrong, one problem per line, or undefined when it holds. */
  check(input: CheckInput): Promise<string | undefined>
}

/** This repository: the code a checker holds a guide to, wherever the guide itself lives (a fixture copy too). */
const SOURCE = path.resolve(import.meta.dirname, '../..')
const EVENT_MODULE = 'apps/node/src/commons/event.ts'
const OUTBOX_WRITER = 'apps/dotnet/src/Library.Commons/OutboxJson.cs'
const NODE_SOURCE = 'apps/node/src'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The fields of `export type <name> = { ... }` in a source file with their declared types, in order; empty when the
 * file declares no such type. */
function declaredFields(source: string, name = 'DomainEvent'): Map<string, string> {
  const fields = new Map<string, string>()
  const lines = source.split('\n')
  const start = lines.findIndex(line => line.trim() === `export type ${name} = {`)
  for (const line of start < 0 ? [] : lines.slice(start + 1)) {
    if (line.trim() === '}') break
    const field = /^\s+([A-Za-z_]\w*):\s*(.+?)\s*$/.exec(line)
    if (field?.[1] && field[2]) fields.set(field[1], field[2])
  }
  return fields
}

/** The property names OutboxJson.WriteEvent writes for an event, in order, up to and including `payload`. */
function writtenFields(source: string): string[] {
  const start = source.indexOf('static string WriteEvent(')
  const end = source.indexOf('WriteStartObject("payload")', start)
  if (start < 0 || end < 0) return []
  const names = [...source.slice(start, end + 'WriteStartObject("payload")'.length).matchAll(/\.Write\w*\("(\w+)"/g)]
    .map(match => match[1] ?? '')
  return [...new Set(names)]
}

/** Whether a value has the TypeScript type a DomainEvent field declares, or undefined for a type this checker does not
 * know (so a new field type fails loudly instead of passing unchecked). Numbers are whole: both apps store occurredAt
 * and schemaVersion as integers (the C# port reads them as `long` and `int`). */
function hasType(declared: string, value: unknown): boolean | undefined {
  switch (declared) {
    case 'string': return typeof value === 'string'
    case 'number': return Number.isSafeInteger(value)
    case 'string | null': return value === null || typeof value === 'string'
    case 'Readonly<Record<string, unknown>>': return isRecord(value)
    default: return undefined
  }
}

/** Each Node module's manifest under `root` that exists, with its module id, read by G3's own manifest reader. */
async function moduleManifests(root: string): Promise<{ module: string; file: string; manifest: Manifest }[]> {
  const { readManifest } = await import('./g3-events.ts')
  const { repositoryPolicy } = await import('./repository-config.ts')
  return repositoryPolicy().library.modules.domains.flatMap(domain => {
    const file = posix.join(NODE_SOURCE, domain.nodeDirectory, domain.nodeManifest)
    return existsSync(path.join(root, file)) ? [{ module: domain.id, file, manifest: readManifest(path.join(root, file)) }] : []
  })
}

/** Every event type a Node module's manifest publishes, read by G3's own manifest reader. */
async function publishedTypes(): Promise<Set<string>> {
  const types = new Set<string>()
  for (const { manifest } of await moduleManifests(SOURCE)) {
    for (const { events } of manifest.publishes) for (const { name } of events) types.add(name)
  }
  return types
}

/** The payload type a publisher declares for an event: `export type <event> = { ... }` in a module's
 * `domain/events.ts` under apps/node/src (the type the publishing use case hands to newEvent()), and its file. */
function payloadType(event: string): { file: string; fields: Map<string, string> } | undefined {
  const files = readdirSync(path.join(SOURCE, NODE_SOURCE), { recursive: true, encoding: 'utf8' })
    .map(file => file.split(path.sep).join('/')).filter(file => file.endsWith('/domain/events.ts')).sort()
  for (const file of files) {
    const fields = declaredFields(readFileSync(path.join(SOURCE, NODE_SOURCE, file), 'utf8'), event)
    if (fields.size) return { file: `${NODE_SOURCE}/${file}`, fields }
  }
  return undefined
}

/** C3: the JSON block is one event envelope exactly as newEvent() builds it. Its payload holds a subset of the keys of
 * the event's payload type: the page may abbreviate the payload, never add a key or misspell one. */
async function eventEnvelope({ line, lines, code }: CheckInput): Promise<string | undefined> {
  if (!code) return 'refused: the runner was given no app code; docs-guides.test.ts passes newEvent() from ' + EVENT_MODULE
  let example: unknown
  try {
    example = JSON.parse(lines.map(({ text }) => text).join('\n'))
  } catch (error) {
    return `the example is not JSON: ${error instanceof Error ? error.message : String(error)}`
  }
  if (!isRecord(example)) return 'the example is not a JSON object'
  const declared = declaredFields(readFileSync(path.join(SOURCE, EVENT_MODULE), 'utf8'))
  const made = code.newEvent({ type: 't', aggregateId: 'a', payload: {}, eventId: 'e', occurredAt: 0, correlationId: 'c', causationId: null })
  const fields = Object.keys(made)
  // The three sources of the envelope's shape agree before the example is held to them.
  if (fields.join() !== [...declared.keys()].join()) {
    return `newEvent() returns ${fields.join(', ')} but ${EVENT_MODULE} declares DomainEvent as ${[...declared.keys()].join(', ')}`
  }
  const written = writtenFields(readFileSync(path.join(SOURCE, OUTBOX_WRITER), 'utf8'))
  if (written.join() !== fields.join()) return `${OUTBOX_WRITER} writes ${written.join(', ')}; newEvent() returns ${fields.join(', ')}`
  const at = (key: string) => lines.find(({ text }) => text.includes(`${JSON.stringify(key)}:`))?.line ?? line
  const problems: string[] = []
  const missing = fields.filter(field => !(field in example))
  if (missing.length) problems.push(`line ${line}: the envelope lacks ${missing.map(field => `"${field}"`).join(', ')}; newEvent() always sets ${missing.length > 1 ? 'them' : 'it'}`)
  for (const key of Object.keys(example).filter(key => !fields.includes(key))) {
    problems.push(`line ${at(key)}: "${key}" is not an envelope field; newEvent() returns ${fields.join(', ')}`)
  }
  for (const field of fields.filter(field => field in example)) {
    const type = declared.get(field) ?? ''
    const ok = hasType(type, example[field])
    if (ok === undefined) problems.push(`line ${at(field)}: the checker knows no rule for DomainEvent.${field}'s type ${type}; teach hasType() in docs-guide-checks.ts`)
    else if (!ok) problems.push(`line ${at(field)}: "${field}" is ${JSON.stringify(example[field])}, not a ${type === 'number' ? 'whole number' : type === 'string | null' ? 'string or null' : type === 'string' ? 'string' : 'JSON object'} (DomainEvent.${field}: ${type})`)
  }
  if ('schemaVersion' in example && example.schemaVersion !== made.schemaVersion) {
    problems.push(`line ${at('schemaVersion')}: "schemaVersion" is ${JSON.stringify(example.schemaVersion)}; newEvent() publishes version ${made.schemaVersion}`)
  }
  if (typeof example.type === 'string' && !(await publishedTypes()).has(example.type)) {
    problems.push(`line ${at('type')}: "type" is "${example.type}", which no module manifest in ${NODE_SOURCE} publishes (read by the G3 manifest reader)`)
  } else if (typeof example.type === 'string' && isRecord(example.payload)) {
    const declaredPayload = payloadType(example.type)
    if (!declaredPayload) {
      problems.push(`line ${at('payload')}: no ${NODE_SOURCE}/**/domain/events.ts declares the payload type ${example.type}, so its payload cannot be checked`)
    } else {
      const known = [...declaredPayload.fields.keys()]
      for (const key of Object.keys(example.payload).filter(key => !known.includes(key))) {
        problems.push(`line ${at(key)}: the payload key "${key}" is not a field of ${example.type} (${declaredPayload.file}: ${known.join(', ')})`)
      }
    }
  }
  return problems.length ? problems.join('\n') : undefined
}

const CONTRACT_SPAN = /^%% contract:/
const TEST_SPAN = /^%% test:/

/** C2: each Mermaid marker the paragraph shows in inline code is read by extractContracts() as that marker, in a
 * minimal diagram of the kind it belongs to (a `%% contract:` followed by a `%% test:` is a sequence diagram), and a
 * page the paragraph links to holds a contract with that name (and flow), read by the same reader. */
async function contractMarkers({ repo, doc, line, lines }: CheckInput): Promise<string | undefined> {
  const spans = lines.flatMap(({ line, text }) =>
    [...text.matchAll(/(?<!`)`([^`]+)`(?!`)/g)].map(match => ({ line, text: match[1] ?? '' }))).filter(span => span.text.startsWith('%%'))
  if (!spans.length) return `line ${line}: the paragraph after the marker shows no Mermaid marker (\`%% ...\`) in inline code`
  const problems: string[] = []
  const links = [...new Set(lines.flatMap(({ text }) => [...text.matchAll(/\]\(([^)#\s]+\.md)(?:#[^)\s]*)?\)/g)]
    .map(match => posix.join(path.dirname(doc), match[1] ?? ''))))]
  const linked: Contract[] = []
  for (const link of links) {
    try {
      linked.push(...extractContracts(readFileSync(path.join(repo, link), 'utf8'), link))
    } catch (error) {
      problems.push(`line ${line}: the linked page ${link} cannot be read as contracts: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  for (let index = 0; index < spans.length; index += 1) {
    const span = spans[index]
    if (!span) continue
    if (TEST_SPAN.test(span.text)) {
      problems.push(`line ${span.line}: "${span.text}" follows no "%% contract: ..." example; a sequence diagram carries "%% contract: flow" then "%% test: <flow>"`)
      continue
    }
    const next = spans[index + 1]
    const test = next && CONTRACT_SPAN.test(span.text) && TEST_SPAN.test(next.text) ? next : undefined
    if (test) index += 1
    const flow = test?.text.slice('%% test:'.length).trim()
    const file = test ? `${flow || 'flow'}.md` : 'example.md'
    const diagram = test
      ? ['```mermaid', 'sequenceDiagram', `  ${span.text}`, `  ${test.text}`, '  participant A', '  participant B', '  A->>B: go', '```']
      : ['```mermaid', 'flowchart LR', `  ${span.text}`, '  A --> B', '```']
    const shown = test ? `"${span.text}" with "${test.text}"` : `"${span.text}"`
    let read: Contract[]
    try {
      read = extractContracts(diagram.join('\n'), file)
    } catch (error) {
      if (!(error instanceof ContractError)) throw error
      problems.push(`line ${span.line}: the contract reader refuses ${shown} in a ${test ? 'sequence' : 'flowchart'} diagram: ${error.message.slice(`${error.file}:${error.line}: `.length)}`)
      continue
    }
    const contract = read[0]
    if (read.length !== 1 || !contract) {
      problems.push(`line ${span.line}: the contract reader does not read ${shown} as a contract marker`)
      continue
    }
    const flowOf = (candidate: Contract) => candidate.kind === 'sequence' ? candidate.flow : undefined
    if (!linked.some(candidate => candidate.kind === contract.kind && candidate.name === contract.name && flowOf(candidate) === flowOf(contract))) {
      problems.push(`line ${span.line}: no page the paragraph links to (${links.join(', ') || 'none'}) holds a ${contract.kind} contract "${contract.name}"` +
        (flowOf(contract) ? ` for flow "${flowOf(contract)}"` : ''))
    }
  }
  return problems.length ? problems.join('\n') : undefined
}

/** Slice 4b (issue #273): the hand-written scenario table of the Java reference, which the owner approves. Its rows
 * are S1, S2, ... in order, each with as many cells as its header and none empty or a placeholder (TBD, TODO, -, ?,
 * n/a); their count, last id and SHA-256 match the pin in tools/verify/config/scenario-table.json, so any change to
 * the approved rows (a deleted row, a renumbered table, an edited cell) also changes the pin, which review sees; and
 * every scenario a Node or C# test title cites is a row, read as the scenario-coverage generator reads the titles
 * (scenario-coverage.ts). */
async function scenarioTable({ repo, line, lines }: CheckInput): Promise<string | undefined> {
  const { citingTests, emptyCell, SCENARIO_PIN, scenarioPin, scenarioRowsHash, tableCells, unlistedCitations } = await import('./scenario-coverage.ts')
  const [header, delimiter, ...rows] = lines
  if (!header || !delimiter || !header.text.trimStart().startsWith('|') ||
    !tableCells(delimiter.text).every(cell => /^:?-+:?$/.test(cell))) {
    return `line ${line}: the marker is not followed by a table with a header and a delimiter row`
  }
  const width = tableCells(header.text).length
  const problems: string[] = []
  const ids = rows.map(row => tableCells(row.text)[0] ?? '')
  for (const row of rows) {
    const cells = tableCells(row.text)
    if (cells.length !== width) problems.push(`line ${row.line}: the row has ${cells.length} cells, its header ${width}`)
    const empty = cells.flatMap((cell, column) => emptyCell(cell) ? [column + 1] : [])
    if (empty.length) problems.push(`line ${row.line}: cell ${empty.join(', ')} is empty or a placeholder; each cell of a scenario states it`)
  }
  const expected = ids.map((_, index) => `S${index + 1}`)
  if (!rows.length) problems.push(`line ${header.line}: the scenario table has no row`)
  else if (ids.join() !== expected.join()) {
    problems.push(`line ${header.line}: the rows are ${ids.join(', ')}; the scenarios are numbered in order, ${expected[0]} to ${expected.at(-1)}`)
  }
  const pin = scenarioPin(repo)
  const hash = scenarioRowsHash(rows.map(row => row.text))
  if (typeof pin === 'string') problems.push(`line ${header.line}: ${pin}`)
  else if (pin.rows !== rows.length || pin.last !== ids.at(-1)) {
    problems.push(`line ${header.line}: the table has ${rows.length} rows, the last ${ids.at(-1) ?? 'none'}; the approved table pinned in ` +
      `${SCENARIO_PIN} has ${pin.rows}, the last ${pin.last}`)
  } else if (pin.sha256 !== hash) {
    problems.push(`line ${header.line}: the rows' SHA-256 is ${hash}, not the approved ${pin.sha256} pinned in ${SCENARIO_PIN}; ` +
      'a change to the owner-approved scenarios updates the pin in the same pull request')
  }
  problems.push(...unlistedCitations(ids, citingTests(repo)))
  return problems.length ? problems.join('\n') : undefined
}

/** Slice 4d (issue #278): where each number docs/runtime.md states about retries is set. `attempts`: the attempts a
 * handler gets (both entry points, and the dispatcher tests' own dispatcher, so the tests the page cites run with the
 * same number); `delay`: the first backoff delay, which doubles after each failure (both dispatchers). */
const DELIVERY_NUMBERS: readonly { file: string; name: string; of: 'attempts' | 'delay'; pattern: RegExp }[] = [
  { file: 'apps/node/src/main.ts', name: 'MAXIMUM_DELIVERY_ATTEMPTS', of: 'attempts', pattern: /^const MAXIMUM_DELIVERY_ATTEMPTS = (\d+)$/m },
  { file: 'apps/dotnet/src/Library/Main.cs', name: 'MaximumDeliveryAttempts', of: 'attempts', pattern: /^ +private const int MaximumDeliveryAttempts = (\d+);$/m },
  { file: 'apps/node/test/commons/dispatcher.test.ts', name: 'makeDispatcher', of: 'attempts', pattern: /^ +return createDispatcher\(\{ \.\.\.input, maxAttempts: (\d+) \}\)$/m },
  { file: 'apps/node/src/commons/dispatcher.ts', name: 'the backoff', of: 'delay', pattern: /clock\.now\(\) \+ 2 \*\* \(attempt - 1\) \* (\d+),$/m },
  { file: 'apps/dotnet/src/Library.Commons/Dispatcher.cs', name: 'the backoff', of: 'delay', pattern: /_clock\.Now\(\) \+ (\d+)L \* \(1L << exponent\)\);$/m },
]

/** Review L1: each entry point passes its constant to its dispatcher, and the C# dispatcher caps the exponent of its
 * backoff (C# masks a long shift count), so the page's delays hold only while the last one is below the cap. */
const DELIVERY_WIRING: readonly { file: string; name: string; pattern: RegExp }[] = [
  { file: 'apps/node/src/main.ts', name: 'maxAttempts: MAXIMUM_DELIVERY_ATTEMPTS passed to createDispatcher', pattern: /^ +maxAttempts: MAXIMUM_DELIVERY_ATTEMPTS,$/m },
  { file: 'apps/dotnet/src/Library/Main.cs', name: 'MaximumDeliveryAttempts passed to DispatcherOptions', pattern: /new DispatcherOptions\(bus, dependencies\.Clock, MaximumDeliveryAttempts, recorder\)/ },
]
const CSHARP_CAP = { file: 'apps/dotnet/src/Library.Commons/Dispatcher.cs', pattern: /^ +int exponent = Math\.Min\(attempt - 1, (\d+)\);$/m }

/** The text of a repository file with LF line endings, or '' when it is missing. */
function sourceText(repo: string, file: string): string {
  return existsSync(path.join(repo, file)) ? readFileSync(path.join(repo, file), 'utf8').replace(/\r\n/g, '\n') : ''
}

/** Why the entry points or the C# cap do not back the page's numbers, one problem per line, or undefined. */
function deliveryWiring(repo: string, attempts: number): string | undefined {
  const problems = DELIVERY_WIRING.filter(({ file, pattern }) => !pattern.test(sourceText(repo, file)))
    .map(({ file, name }) => `the checker cannot find ${name} in ${file}; the constant may not be what the dispatcher uses`)
  const cap = CSHARP_CAP.pattern.exec(sourceText(repo, CSHARP_CAP.file))?.[1]
  if (cap === undefined) problems.push(`the checker cannot find the backoff exponent's cap in ${CSHARP_CAP.file}`)
  else if (attempts - 2 > Number(cap)) problems.push(`${CSHARP_CAP.file} caps the backoff exponent at ${cap}, below the ${attempts - 2} the last delay needs`)
  return problems.length ? problems.join('\n') : undefined
}

/** The number each source sets, once all sources of a kind agree; otherwise why not. */
function deliveryNumber(repo: string, of: 'attempts' | 'delay'): { value: number; source: string } | string {
  const found = DELIVERY_NUMBERS.filter(source => source.of === of).map(source => {
    const value = source.pattern.exec(sourceText(repo, source.file))?.[1]
    return { label: `${source.name} in ${source.file}`, value: value === undefined ? undefined : Number(value) }
  })
  const missing = found.find(source => source.value === undefined)
  if (missing) return `the checker cannot find ${missing.label}; teach DELIVERY_NUMBERS in docs-guide-checks.ts where it is set now`
  const [first, ...rest] = found
  const other = rest.find(source => source.value !== first?.value)
  if (!first || first.value === undefined) return 'internal: no source'
  if (other) return `${first.label} is ${first.value} but ${other.label} is ${other.value}`
  return { value: first.value, source: first.label }
}

/** A word without the opening brackets before it and the closing brackets and punctuation after it (read character by
 * character, so a long run of them cannot make a pattern backtrack). */
function bareWord(word: string): string {
  let start = 0
  let end = word.length
  while (start < end && word[start] === '(') start += 1
  while (end > start && '),.;:'.includes(word[end - 1] ?? '')) end -= 1
  return word.slice(start, end)
}

/** Slice 4d (issue #278): the retry paragraph of docs/runtime.md. Every number of attempts it states ("5 attempts",
 * "attempt 5") is the number both entry points and the dispatcher tests use, and every list of delays before "ms"
 * ("100, 200, 400 and 800 ms") is the backoff both dispatchers compute for the attempts after the first. Code spans and
 * the verified-by markers after `<!--` are not read. */
async function deliveryAttempts({ repo, line, lines }: CheckInput): Promise<string | undefined> {
  const attempts = deliveryNumber(repo, 'attempts')
  const delay = deliveryNumber(repo, 'delay')
  if (typeof attempts === 'string' || typeof delay === 'string') {
    return [attempts, delay].filter(problem => typeof problem === 'string').join('\n')
  }
  const wiring = deliveryWiring(repo, attempts.value)
  if (wiring) return wiring
  const words = lines.flatMap(({ line, text }) => (text.split('<!--')[0] ?? '').split('`').filter((_, index) => index % 2 === 0)
    .join(' ').split(/\s+/).map(word => ({ line, word: bareWord(word) })).filter(({ word }) => word))
  const number = (at: number) => /^\d+$/.test(words[at]?.word ?? '') ? Number(words[at]?.word) : undefined
  const problems: string[] = []
  let stated = 0
  let lists = 0
  const expected = Array.from({ length: Math.max(attempts.value - 1, 0) }, (_, index) => delay.value * 2 ** index)
  for (const [index, { line: at, word }] of words.entries()) {
    if (/^attempts?$/.test(word)) {
      const value = word === 'attempts' ? number(index - 1) : number(index + 1)
      if (value === undefined) continue
      stated += 1
      if (value !== attempts.value) problems.push(`line ${at}: the paragraph states ${value} attempts; ${attempts.source} is ${attempts.value}`)
    } else if (word === 'ms') {
      const delays: number[] = []
      for (let back = index - 1; back >= 0; back -= 1) {
        const value = number(back)
        if (value !== undefined) delays.unshift(value)
        else if (words[back]?.word !== 'and') break
      }
      if (!delays.length) continue
      lists += 1
      if (delays.join() !== expected.join()) {
        problems.push(`line ${at}: the paragraph lists delays of ${delays.join(', ')} ms; with ${attempts.value} attempts and a first delay of ` +
          `${delay.value} ms (${delay.source}) they are ${expected.join(', ')} ms`)
      }
    }
  }
  if (!stated) problems.push(`line ${line}: the paragraph states no number of attempts ("N attempts" or "attempt N")`)
  if (!lists) problems.push(`line ${line}: the paragraph lists no delays before "ms" (such as "${expected.join(', ')} ms")`)
  return problems.length ? problems.join('\n') : undefined
}

/** One event a manifest lists: its section, component and event, and the line it is on. */
type ManifestEntry = { direction: keyof Manifest; component: string; event: string; line: number }

/** The entries of a manifest in order, and why it is not one G3 accepts: a component or an event listed twice in a
 * section (G3's own comparison refuses both, after the reader). Lines are the manifest's own, 1-based. */
function manifestEntries(manifest: Manifest): { entries: ManifestEntry[]; twice: { line: number; text: string }[] } {
  const entries: ManifestEntry[] = []
  const twice: { line: number; text: string }[] = []
  for (const direction of ['publishes', 'handles'] as const) {
    const components = new Set<string>()
    for (const { component, line, events } of manifest[direction]) {
      if (components.has(component)) twice.push({ line, text: `component listed twice: ${direction} ${component}` })
      components.add(component)
      const names = new Set<string>()
      for (const { name, line: at } of events) {
        if (names.has(name)) twice.push({ line: at, text: `event listed twice: ${component} ${direction} ${name}` })
        names.add(name)
        entries.push({ direction, component, event: name, line: at })
      }
    }
  }
  return { entries, twice }
}

/** Slice 4f (issue #283): the block is a module.ts as G3 reads it. G3's own manifest reader (readManifest, which
 * checkEvents runs on each module.ts) reads the block from a file of its own in a fresh temporary directory, so the
 * page holds no copy of the grammar; a shape the reader refuses, a template literal or a component or event listed
 * twice fails. Then the example is no fiction: one Node module's real manifest under `repo`, read by the same reader,
 * lists every component and event the example lists, in the same section. */
async function g3Manifest({ repo, line, lines }: CheckInput): Promise<string | undefined> {
  const { ManifestShapeError } = await import('./engine/manifest-grammar.ts')
  const { ImportError } = await import('./scanned.ts')
  const { readManifest } = await import('./g3-events.ts')
  const first = lines[0]?.line ?? line + 1
  const at = (manifestLine: number) => first + manifestLine - 1
  const directory = mkdtempSync(path.join(tmpdir(), 'g3-manifest-'))
  const file = path.join(directory, 'module.ts')
  let example: Manifest
  try {
    writeFileSync(file, lines.map(({ text }) => text).join('\n') + '\n')
    example = readManifest(file)
  } catch (error) {
    if (!(error instanceof ManifestShapeError || error instanceof ImportError)) throw error
    const reason = error.message.startsWith(`${file}:`) ? error.message.slice(`${file}:${error.line}: `.length) : error.message
    return `line ${at(error.line)}: G3's manifest reader refuses the example (G3-manifest-shape): ${reason}`
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
  const { entries, twice } = manifestEntries(example)
  const problems = twice.map(({ line: manifestLine, text }) => `line ${at(manifestLine)}: G3 refuses the example (G3-manifest-shape): ${text}`)
  if (!entries.length) problems.push(`line ${line}: the example lists no event, so no module's manifest can back it`)
  if (problems.length) return problems.join('\n')
  const modules = await moduleManifests(repo)
  const lists = (manifest: Manifest, { direction, component, event }: ManifestEntry) =>
    manifest[direction].some(entry => entry.component === component && entry.events.some(listed => listed.name === event))
  if (modules.some(({ manifest }) => entries.every(entry => lists(manifest, entry)))) return undefined
  for (const entry of entries) {
    if (!modules.some(({ manifest }) => lists(manifest, entry))) {
      problems.push(`line ${at(entry.line)}: no module's manifest (${modules.map(({ file }) => file).join(', ') || 'none found'}) lists ` +
        `${entry.event} under ${entry.direction} ${entry.component}`)
    }
  }
  if (!problems.length) problems.push(`line ${line}: no one module's manifest lists every entry of the example; it mixes modules`)
  return problems.join('\n')
}

/** Where a gate-finding block's fixture lives: a directory under tools/verify/fixtures, named by plain segments. */
const GATE_FIXTURES = 'tools/verify/fixtures'
/** A fixture name: segments of lower-case letters, digits and `-`, joined by `/` (read segment by segment). */
export const fixtureName = (name: string) => name.split('/').every(segment => /^[a-z0-9][a-z0-9-]*$/.test(segment))

/** The `src/` of a gate-finding fixture under `root`'s tools/verify/fixtures, its real path, or undefined when the name
 * is not plain segments, the directory does not exist, or its real path (symbolic links resolved) leaves the fixtures. */
export function gateFixtureSource(root: string, fixture: string): string | undefined {
  if (!fixtureName(fixture)) return undefined
  const base = path.join(root, GATE_FIXTURES)
  const source = path.join(base, fixture, 'src')
  if (!existsSync(source)) return undefined
  const real = realpathSync(source)
  return real.startsWith(realpathSync(base) + path.sep) ? real : undefined
}

/** A finding line as the gates print it: the gate (G and a number), a space, then the file and line. */
const FINDING = /^G\d+ /

/** Issue #282: the block's lines are exactly the findings the gates (all.ts's G1-G4 run, as all.test.ts calls it) print
 * for the `src/` of the fixture `fixture=` names, against this repository's contracts, in the order they print them:
 * no line they do not print, no other line they print (a count or a contracts line), and none of their findings left
 * out. The fixture is read from this repository, wherever the page lives. */
async function gateFinding({ line, lines, options }: CheckInput): Promise<string | undefined> {
  const fixture = options?.fixture ?? ''
  const source = gateFixtureSource(SOURCE, fixture)
  if (!source) return `line ${line}: fixture=${fixture} names no directory with a src/ under ${GATE_FIXTURES}`
  const { runAll } = await import('./all.ts')
  const { repositoryPolicy } = await import('./repository-config.ts')
  const result = runAll(source, path.join(SOURCE, repositoryPolicy().library.roots.contracts))
  const shown = lines.filter(({ text }) => text.trim()).map(({ line: at, text }) => ({ at, text: text.trim() }))
  const where = `${GATE_FIXTURES}/${fixture}`
  const findings = result.lines.filter(printed => FINDING.test(printed))
  const problems: string[] = []
  if (!shown.length) problems.push(`line ${line}: the block shows no finding`)
  if (result.exitCode === 0) problems.push(`line ${line}: the gates pass on ${where}; a finding comes from a fixture they fail`)
  for (const { at, text } of shown) {
    if (findings.includes(text)) continue
    problems.push(result.lines.includes(text)
      ? `line ${at}: "${text}" is not a finding (a gate, then the file and line); the block shows only the findings the gates print`
      : `line ${at}: the gates do not print "${text}" for ${where}; ` +
        (findings.length ? `they print ${findings.map(finding => `"${finding}"`).join(', ')}` : 'they print no finding'))
  }
  for (const finding of findings.filter(finding => !shown.some(({ text }) => text === finding))) {
    problems.push(`line ${line}: the gates also print "${finding}" for ${where}; the block shows every finding they print`)
  }
  const order = shown.map(({ text }) => text).filter(text => findings.includes(text))
  if (!problems.length && order.join('\n') !== findings.join('\n')) {
    problems.push(`line ${line}: the block shows the findings in another order than the gates print them`)
  }
  return problems.length ? problems.join('\n') : undefined
}

/** Issue #286: the decisions log's table and decisions.ts's check (decisions-ledger.ts). */
async function decisionLedger({ repo, doc, line, lines }: CheckInput): Promise<string | undefined> {
  const { ledgerTableProblems } = await import('./decisions-ledger.ts')
  return ledgerTableProblems(repo, doc, line, lines)
}

/** The registry: `doc:check=<name>` resolves here. docs-standard.ts refuses any other name. */
export const GUIDE_CHECKS: Readonly<Record<string, Checker>> = {
  'contract-markers': { takes: 'prose', check: contractMarkers },
  'decision-ledger': { takes: 'prose', record: { onlyOn: LOG }, check: decisionLedger },
  'delivery-attempts': { takes: 'prose', check: deliveryAttempts },
  'event-envelope': { takes: 'json', check: eventEnvelope },
  'g3-manifest': { takes: 'ts', check: g3Manifest },
  'gate-finding': { takes: 'text', options: ['fixture'], check: gateFinding },
  'scenario-table': { takes: 'prose', check: scenarioTable },
}
