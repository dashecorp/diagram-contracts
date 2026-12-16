// Issue #286 (Docs Standard, an owner question in the owner's slice 3 plan, section 5):
// docs/decisions-log.md is a ledger. Its rows hold the owner's words as they were given, so the page is current when
// no row is ever rewritten, and two checks hold that:
//
// - Append-only (rule DOCS-append-only), on a pull request, in docs-scope.ts's ci.yml step: the log's rows at the
//   merge base and at the head are compared. Rows are only added after the last row; an existing row changes only by
//   gaining `<br>**Superseded by D2**` or `<br>**Superseded in part by D2 (scope)**` at the end of its Decision cell
//   (a new row may also carry `<br>**Supersedes D1, 0001**`). A deleted, moved, inserted or edited row fails. Text
//   outside the rows (front matter, intro, headings) may change: the Docs Standard holds it as on any current page.
// - The ledger table (the kit's own `decision-ledger` checker, DECISION_LEDGER below), in the Tests step: the table
//   after the page's `<!-- doc:check=decision-ledger -->` marker holds every decision row, numbered D1 to Dn in
//   order, four cells each, every `<br>` part of a Decision cell a supersession marker; and decisions.ts's own check
//   (what `decisions.ts --fail` fails on: unique ids, both ends of every supersession, superseded ADR statuses) finds
//   nothing.
// Build step C2 (issue #298): moved into the docs kit from tools/verify, with the checker it backs.
// Plain Node, no package (ADR 0002).
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { checkDecisions, LOG, logRows, markerClaims, type LogRow } from './decisions.ts'
import { maskCodeSpans } from './docs-check.ts'
import type { GuideChecker } from './plugin.ts'
import { emptyCell, HTML_OPEN, tableCells } from './tables.ts'

/** A finding of the append-only check, as docs-scope.ts prints it. */
export type LedgerProblem = { rule: 'DOCS-append-only'; file: string; line: number; message: string }

/** The markers an existing row may gain, for the messages. */
const MAY_GAIN = 'an existing row changes only by appending <br>**Superseded by D2** or <br>**Superseded in part by D2 (scope)** to its Decision cell'
/** The header of the log's table, cell by cell. */
const HEADER = ['#', 'Decision', 'Decided', 'By']

/** Text shown in a CI log: each control character (a lone carriage return included) as `?`, so text from a page or a
 * pull request cannot start a new log line, and with it a workflow command. docs-scope.ts shows paths and run lines
 * through it too. */
export function logSafe(text: string): string {
  return text.replace(/[\u0000-\u001f\u007f]/g, '?')
}

const linesOf = (text: string) => text.replace(/^\uFEFF/, '').split(/\r?\n/)
const rowsOf = (text: string): LogRow[] => logRows(linesOf(text))

// #352 G2: only complete, single-line kit markers may open comments outside a row. The introduction also
// quotes the supersession syntax (including <br>) in code spans.
const KIT_MARKER = /<!-- (?:doc:check=decision-ledger|verified-by: (?:(?!<!--|-->).)+?) -->/y
function outsideHtml(line: string): boolean {
  // Every comment opening must be the start of one whole kit marker; the text between markers is then read for HTML.
  let prose = ''
  let at = 0
  for (;;) {
    const open = line.indexOf('<!--', at)
    if (open < 0) break
    KIT_MARKER.lastIndex = open
    const marker = KIT_MARKER.exec(line)
    if (!marker) return true
    prose += line.slice(at, open) + ' '
    at = open + marker[0].length
  }
  return HTML_OPEN.test(maskCodeSpans(prose + line.slice(at)))
}

/** Why `after`, an existing row as the head has it, is not `before` with only reverse supersession markers appended to
 * its Decision cell, or undefined when it is (cells are compared trimmed, so spacing around the pipes does not count). */
function rowChange(before: LogRow, after: LogRow): string | undefined {
  const old = tableCells(before.text)
  const now = tableCells(after.text)
  const decision = old[1] ?? ''
  const grown = now[1] ?? ''
  const kept = now.length === old.length && now.every((cell, column) => column === 1 || cell === old[column])
  if (!kept || !grown.startsWith(decision)) return `${before.id}'s text changed: ${MAY_GAIN}`
  const [glued, ...parts] = grown.slice(decision.length).split('<br>')
  if (glued?.trim()) return `${before.id}'s Decision cell gains text that is not a marker after a <br>: ${MAY_GAIN}`
  for (const part of parts) {
    const claims = markerClaims(part.trim(), after.line)
    if (claims.length !== 1 || claims[0]?.relation !== 'superseded_by') {
      return `${before.id}'s Decision cell gains "${part.trim()}", which is not a marker an existing row may gain: ${MAY_GAIN}`
    }
  }
  return undefined
}

/** The append-only check: the log's text at the merge base (`before`) and at the head (`after`); '' for a log that is
 * not there. One finding for the rows deleted, one for the first row out of order, one per row inserted before the last
 * existing row, and one per existing row edited other than by an appended marker. A log with no rows at the merge base
 * holds nothing to keep. */
export function appendOnlyProblems(before: string, after: string): LedgerProblem[] {
  const base = rowsOf(before)
  const lines = linesOf(after)
  const head = logRows(lines)
  const problems: LedgerProblem[] = []
  const report = (line: number, message: string) => problems.push({ rule: 'DOCS-append-only', file: LOG, line, message: logSafe(message) })
  const rows = new Set(head.map(row => row.line))
  for (const [index, line] of lines.entries()) {
    if (!rows.has(index + 1) && outsideHtml(line)) report(index + 1, 'no HTML comments or raw HTML outside decision rows except the kit markers')
  }
  const headIds = new Set(head.map(row => row.id))
  const baseIds = new Set(base.map(row => row.id))
  for (const row of base.filter(row => !headIds.has(row.id))) {
    report(row.line, `${row.id} (this line at the merge base) is deleted: a decision row is never removed; mark it superseded instead`)
  }
  const kept = head.filter(row => baseIds.has(row.id))
  const expected = base.filter(row => headIds.has(row.id))
  const moved = kept.findIndex((row, index) => row.id !== expected[index]?.id)
  const row = kept[moved]
  const was = expected[moved]
  if (row && !was) report(row.line, `${row.id} is written again: a decision id is used by one row`)
  if (row && was) report(row.line, `the rows are reordered: ${row.id} stands where ${was.id} stood at the merge base; existing rows keep their order`)
  const last = head.findLastIndex(row => baseIds.has(row.id))
  for (const row of head.slice(0, Math.max(last, 0)).filter(row => !baseIds.has(row.id))) {
    report(row.line, `${row.id} is inserted among the existing rows: a new row goes after the last row (${head[last]?.id ?? ''})`)
  }
  for (const row of base) {
    const now = head.find(candidate => candidate.id === row.id)
    const change = now && now.text !== row.text ? rowChange(row, now) : undefined
    if (now && change) report(now.line, change)
  }
  return problems
}

/** The `decision-ledger` check of the table after the marker on `doc` (`line` is the marker's line, `lines` the table
 * with its file lines), one problem per line, or undefined when it holds. `repo` holds the page and the ADRs. */
export function ledgerTableProblems(repo: string, doc: string, line: number, lines: readonly { line: number; text: string }[]): string | undefined {
  if (doc !== LOG) return `line ${line}: the decision-ledger check holds only ${LOG}'s table, not ${doc}`
  const [header, delimiter, ...rows] = lines
  if (!header || !delimiter || tableCells(header.text).join('|') !== HEADER.join('|') ||
    !tableCells(delimiter.text).every(cell => /^:?-+:?$/.test(cell))) {
    return `line ${line}: the marker is not followed by the log's table: | ${HEADER.join(' | ')} |, a delimiter row, then the rows`
  }
  const problems: string[] = []
  let previous = 0
  for (const { line: at, text } of rows) {
    const [row] = logRows([text])
    if (!row) {
      problems.push(`line ${at}: not a decision row: each row starts | D<number> |`)
      continue
    }
    const cells = tableCells(text)
    const number = Number(row.id.slice(1))
    if (number !== previous + 1) problems.push(`line ${at}: ${row.id} follows ${previous ? `D${previous}` : 'the header'}; the rows are numbered in order from D1`)
    previous = number
    if (cells.length !== HEADER.length) problems.push(`line ${at}: ${row.id} has ${cells.length} cells, the header ${HEADER.length}`)
    const empty = cells.flatMap((cell, column) => emptyCell(cell) ? [column + 1] : [])
    if (empty.length) problems.push(`line ${at}: cell ${empty.join(', ')} of ${row.id} is empty or a placeholder`)
    for (const part of row.cell.split('<br>').slice(1)) {
      if (!markerClaims(part.trim(), at).length) {
        problems.push(`line ${at}: "${part.trim()}" in ${row.id}'s Decision cell is not a supersession marker ` +
          '(<br>**Supersedes D1, 0001**, <br>**Superseded by D2** or <br>**Superseded in part by D2 (scope)**)')
      }
    }
  }
  const all = rowsOf(readFileSync(path.join(repo, LOG), 'utf8'))
  const inTable = new Set(rows.map(({ line: at }) => at))
  for (const row of all.filter(row => !inTable.has(row.line))) {
    problems.push(`line ${row.line}: ${row.id} is a decision row outside the checked table; every decision is a row of it`)
  }
  for (const problem of checkDecisions(repo)) problems.push(`DOCS-decisions ${problem}`)
  return problems.length ? problems.map(logSafe).join('\n') : undefined
}

/** The kit's own named checker (issue #286): `<!-- doc:check=decision-ledger -->` before the decisions log's table. Its
 * rows are a record of the owner's words, so it is a record checker, allowed only on the log. */
export const DECISION_LEDGER: GuideChecker = {
  takes: 'prose',
  record: { onlyOn: LOG },
  check: async ({ repo, doc, line, lines }) => ledgerTableProblems(repo, doc, line, lines),
}
