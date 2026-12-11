// Docs Standard slice 4b (issue #273; claude-3 docs/plans/2026-12-11-docs-standard-slice3.md, section 5, the
// docs/java-reference/README.md row): the scenarios of the Java reference and the tests that cite them.
//
// A test cites a scenario when its title starts with the scenario's id, alone or among other ids before the first
// ": " ("S18/S19/F2: ..."); a range "S4-S12" cites every id from S4 to S12. Node titles are read as the parity gate
// reads them (nodeTitles: literal test(...) titles), C# names from their literal DisplayName (csharpNames).
// - The generator `scenario-coverage` (docs-generators.ts) writes the page's "Covered by" table from this, so all.ts
//   fails a stale table (DOCS-blocks).
// - docs-evidence.ts requires every Node test the table lists passed in the Tests step's own JUnit report.
// - The checker `scenario-table` (docs-guide-checks.ts) holds the hand-written scenario table's ids to the titles.
// The dotnet job writes no JUnit report the evidence step reads, so a C# test is listed by its DisplayName and not
// proven one by one; that job's Test step fails unless every C# test passed and none was skipped.
// Plain Node, no package (ADR 0002).
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { csharpNames, nodeTitles } from './engine/parity.ts'
import { filesUnder } from './engine/source-files.ts'
import { repositoryPolicy } from './repository-config.ts'

/** The page whose hand-written table lists the scenarios, and the generated block that shows their tests. */
export const SCENARIO_PAGE = 'docs/java-reference/README.md'
export const COVERAGE_BLOCK = 'scenario-coverage'
/** The pin of the owner-approved scenario rows: their count, last id and SHA-256 (scenarioRowsHash). */
export const SCENARIO_PIN = 'tools/verify/config/scenario-table.json'
/** Cell texts that hold no statement: a scenario row states each of its cells. */
const PLACEHOLDERS = new Set(['tbd', 'todo', '-', '?', 'n/a'])

/** A test title that cites scenarios, the ids it cites and the files that define it, per app. */
export type CitingTest = { title: string; ids: string[]; node: string[]; csharp: string[] }
/** One scenario of the table and the tests that cite it, in the order they were found (Node files first). */
export type ScenarioCoverage = { id: string; tests: CitingTest[] }

/** The scenario ids a test title cites, read from the parts before its first ": ", split at "/". A part `S<n>` is that
 * id and `S<a>-S<b>` each id from a to b; any other part (`F2`, `J07-3`, `S-10`) cites no scenario. */
export function citedScenarios(title: string): string[] {
  const colon = title.indexOf(': ')
  const ids: string[] = []
  for (const part of colon < 0 ? [] : title.slice(0, colon).split('/')) {
    const single = /^S(\d{1,4})$/.exec(part)?.[1]
    const range = /^S(\d{1,4})-S(\d{1,4})$/.exec(part)
    if (single !== undefined) ids.push(`S${Number(single)}`)
    if (!range) continue
    const from = Number(range[1] ?? '')
    const to = Number(range[2] ?? '')
    if (!(from < to)) throw new Error(`the test "${title}" cites ${part}, which is not a range from a lower id to a higher one`)
    for (let id = from; id <= to; id += 1) ids.push(`S${id}`)
  }
  return [...new Set(ids)]
}

/** The files under `root` (relative to the repository) ending in `extension`, outside build output. */
function testFiles(repo: string, root: string, extension: string): string[] {
  const directory = path.join(repo, root)
  if (!existsSync(directory)) return []
  return filesUnder(directory, extension).filter(file => !file.split('/').some(part => part === 'obj' || part === 'bin'))
    .map(file => `${root}/${file}`)
}

/** Every literal Node test title and C# DisplayName in `repo` that cites a scenario, Node files first, each in file
 * and line order. A title found in several files lists each file once. */
export function citingTests(repo: string): CitingTest[] {
  const { nodeTests, dotnet, dotnetTests } = repositoryPolicy().library.roots
  const tests = new Map<string, CitingTest>()
  const add = (title: string, file: string, app: 'node' | 'csharp') => {
    const ids = citedScenarios(title)
    if (!ids.length) return
    const test = tests.get(title) ?? { title, ids, node: [], csharp: [] }
    if (!test[app].includes(file)) test[app].push(file)
    tests.set(title, test)
  }
  for (const file of testFiles(repo, nodeTests, '.ts')) {
    for (const { title } of nodeTitles(readFileSync(path.join(repo, file), 'utf8'), file).titles) add(title, file, 'node')
  }
  for (const file of testFiles(repo, `${dotnet}/${dotnetTests}`, '.cs')) {
    for (const name of csharpNames(readFileSync(path.join(repo, file), 'utf8'))) add(name, file, 'csharp')
  }
  return [...tests.values()]
}

/** The ids of the hand-written scenario table: each row that starts `| S<n> |`, in page order. The generated table
 * writes its ids in bold, so it is never read as the scenario table (repo-map.ts reads the rows the same way). */
export function scenarioIds(text: string): string[] {
  return [...text.matchAll(/^\| (S\d+) \|/gm)].map(match => match[1] ?? '')
}

/** One line per test that cites an id the scenario table does not list. */
export function unlistedCitations(ids: readonly string[], tests: readonly CitingTest[]): string[] {
  return tests.flatMap(test => test.ids.filter(id => !ids.includes(id)).map(id =>
    `${[...test.node, ...test.csharp].join(', ')}: the test "${test.title}" cites ${id}, which the scenario table does not list`))
}

/** Each scenario of the page's table with the tests that cite it. Throws when a test cites a scenario the table does
 * not list, so the generated block fails instead of dropping that test. */
export function scenarioCoverage(repo: string): ScenarioCoverage[] {
  const ids = scenarioIds(readFileSync(path.join(repo, SCENARIO_PAGE), 'utf8'))
  if (!ids.length) throw new Error(`${SCENARIO_PAGE} lists no scenario (no table row starts with "| S<n> |")`)
  const tests = citingTests(repo)
  const unlisted = unlistedCitations(ids, tests)
  if (unlisted.length) throw new Error(unlisted.join('; '))
  return ids.map(id => ({ id, tests: tests.filter(test => test.ids.includes(id)) }))
}

/** The Node tests the coverage lists, each once: the tests docs-evidence.ts requires passed. */
export function listedNodeTests(coverage: readonly ScenarioCoverage[]): { file: string; title: string }[] {
  const seen = new Map<string, { file: string; title: string }>()
  for (const { tests } of coverage) {
    for (const { title, node } of tests) for (const file of node) seen.set(`${file} > ${title}`, { file, title })
  }
  return [...seen.values()]
}

/** The cells of a table row, split at each `|` that is not escaped (an escaped `\|` stays in its cell), trimmed. */
export function tableCells(text: string): string[] {
  return text.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '').split(/(?<!\\)\|/).map(cell => cell.trim())
}

/** The SHA-256 of the scenario rows as their cells say them: each row's trimmed cells joined by " | ", one row per
 * line. Spacing and outer pipes do not change it; any change to a cell, to the rows' order or to the rows does. */
export function scenarioRowsHash(rows: readonly string[]): string {
  return createHash('sha256').update(rows.map(row => tableCells(row).join(' | ')).join('\n')).digest('hex')
}

/** Whether a cell holds no statement: empty, or a placeholder (TBD, TODO, -, ?, n/a). */
export function emptyCell(cell: string): boolean {
  return !cell || PLACEHOLDERS.has(cell.toLowerCase())
}

/** The approved rows' pin in `repo`, or why it cannot be read. */
export function scenarioPin(repo: string): { rows: number; last: string; sha256: string } | string {
  const file = path.join(repo, SCENARIO_PIN)
  if (!existsSync(file)) return `${SCENARIO_PIN} does not exist: it pins the owner-approved scenario rows`
  let pin: unknown
  try {
    pin = JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    return `${SCENARIO_PIN} is not JSON: ${error instanceof Error ? error.message : String(error)}`
  }
  const fields = typeof pin === 'object' && pin !== null && !Array.isArray(pin) ? pin as Record<string, unknown> : {}
  const { rows, last, sha256 } = fields
  if (typeof rows !== 'number' || typeof last !== 'string' || typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(sha256)) {
    return `${SCENARIO_PIN} needs "rows" (a number), "last" (the last id) and "sha256" (64 hex digits)`
  }
  return { rows, last, sha256 }
}

/** A Markdown table cell showing `text` as written: each backslash and pipe is escaped, so neither ends the cell nor
 * escapes the character after it. */
function cellText(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\|/g, '\\|')
}

/** The generated "Covered by" table: one row per scenario and citing test, or one row saying `none`. */
export function coverageTable(coverage: readonly ScenarioCoverage[]): string {
  const files = (list: readonly string[]) => list.length ? list.map(file => `\`${file}\``).join(', ') : 'none'
  const rows = coverage.flatMap(({ id, tests }) => tests.length
    ? tests.map(test => `| **${id}** | ${cellText(test.title)} | ${files(test.node)} | ${files(test.csharp)} |`)
    : [`| **${id}** | none | none | none |`])
  return ['| Scenario | Test title | Node test | C# test |', '|---|---|---|---|', ...rows].join('\n')
}
