import { readFileSync } from 'node:fs'
import path from 'node:path'

import { entryKind } from './config.ts'
import { scanMarkdown } from './docs-check.ts'
import { isDate } from './review-dates.ts'
import type { Field } from './schema.ts'
import type { DocsViolation } from './standard.ts'
import { HTML_OPEN, tableCells } from './tables.ts'

const header = ['Id', 'Date', 'Speaker', 'Words', 'Source']
const rulingId = /^R[1-9]\d*$/
const pipe = /^ {0,3}\|/
const normalize = (text: string) => text.replace(/\r\n?/g, '\n')
const divider = (cells: string[]) => cells.every(cell => /^:?-+:?$/.test(cell))

function introductoryProse(line: string): boolean {
  if (/^(?: {4}| {0,3}\t)/.test(line)) return false
  if (/^ {0,3}(?:#{1,6}(?:\s|$)|[-=]+\s*$|>|[-+*]\s|\d+[.)]\s)/.test(line)) return false
  // A second table can omit the leading pipes. Detect its delimiter, even if its header looks like prose.
  return !line.includes('|') || !divider(tableCells(line))
}

function rulingTable(text: string, problem: (line: number, message: string) => void) {
  // #352 G1: inspect the original lines, including front matter and fences. Nothing may hide or replace the table.
  const { lines, frontmatterEnd, fences } = scanMarkdown(normalize(text))
  for (const [index, line] of lines.entries()) {
    if (HTML_OPEN.test(line)) problem(index + 1, 'no HTML comments or raw HTML in the rulings log')
  }
  for (const fence of fences) problem(fence.start + 1, 'no code fences in the rulings log')
  const title = lines.findIndex((line, i) => i > frontmatterEnd && line.trim() !== '')
  if (!/^ {0,3}#{1,6}[ \t]+\S/.test(lines[title] ?? '')) {
    problem(Math.max(1, title + 1), 'the rulings log starts with one heading after optional front matter')
  }
  const start = lines.findIndex((line, i) => i > frontmatterEnd && pipe.test(line))
  if (start < 0) {
    problem(1, 'the rulings table starts with a pipe')
    return []
  }
  let introduced = false
  for (let i = title + 1; i < start; i++) {
    const line = lines[i] ?? ''
    if (!line.trim()) continue
    if (introductoryProse(line)) introduced = true
    else problem(i + 1, 'only introductory prose may precede the single rulings table')
  }
  if (!introduced) problem(start + 1, 'introduce the rulings table after the heading')
  const cells = tableCells(lines[start] ?? '')
  if (cells.length !== header.length || !header.every((name, i) => cells[i] === name)) {
    problem(Math.max(1, start + 1), 'expected the rulings table | Id | Date | Speaker | Words | Source |')
  }
  const delimiter = tableCells(lines[start + 1] ?? '')
  if (!pipe.test(lines[start + 1] ?? '') || delimiter.length !== header.length || !divider(delimiter)) {
    problem(start + 2, 'expected a five-column table delimiter')
  }
  const rows: { text: string; line: number }[] = []
  let ended = false
  for (let i = start + 2; i < lines.length; i++) {
    const row = lines[i] ?? ''
    if (!pipe.test(row)) {
      if (row.trim()) problem(i + 1, 'a ruling row starts with a pipe and nothing follows the table')
      ended = true
    } else {
      if (ended) problem(i + 1, 'all ruling rows belong in one table')
      else rows.push({ text: row, line: i + 1 })
    }
  }
  return rows
}

export function readRulings(repo: string, file: string, violations: DocsViolation[]): Set<string> {
  const report = (line: number, message: string) => violations.push({ rule: 'DOCS-fields', file, line, message })
  const ids = new Set<string>()
  if (entryKind(repo, file) !== 'file') {
    report(1, 'the configured rulings log must be a regular file under real folders')
    return ids
  }
  let previous = 0n
  for (const row of rulingTable(readFileSync(path.join(repo, file), 'utf8'), report)) {
    const cells = tableCells(row.text)
    const [id = '', date = '', speaker, words = '', source] = cells
    if (cells.length !== 5 || !rulingId.test(id) || !isDate(date) || !speaker ||
      !/^".*\S.*"$/.test(words) || !source) {
      report(row.line, 'expected a ruling id, YYYY-MM-DD date, speaker, nonempty double-quoted words and source')
      continue
    }
    const correction = /^"Corrects (R[1-9]\d*):/.exec(words)
    if (/^"Corrects\s+R\d/.test(words) && !ids.has(correction?.[1] ?? '')) {
      report(row.line, 'a correction starts with Corrects R<n>: naming an earlier ruling')
    }
    const number = BigInt(id.slice(1))
    if (number <= previous) report(row.line, 'ruling ids must be unique and increasing')
    previous = number
    ids.add(id)
  }
  return ids
}

export function rulingReferences(fields: Map<string, Field>, ids: Set<string>,
  report: (rule: string, line: number, message: string) => void): void {
  const refs = fields.get('rulings')
  if (!refs || fields.has('kind')) return
  // #335: an ADR or a proposal may rest on rulings; on any other type the field would go unchecked, so it is refused.
  if (!['adr', 'proposal'].includes(fields.get('type')?.value ?? '')) {
    report('DOCS-fields', refs.line, 'rulings belongs on an adr or a proposal')
    return
  }
  const list = refs.value.slice(1, -1).trim()
  const names = refs.items ?? (list ? list.split(',').map(name => name.trim().replace(/^(['"])(.*)\1$/, '$2')) : [])
  if (!refs.list || names.some(name => !ids.has(name))) {
    report('DOCS-fields', refs.line, 'rulings must be a list of existing ruling ids: ' + refs.value)
  }
}

function withoutTrailingBlankLines(text: string): string {
  let end = text.length
  while (end > 0 && ' \t\n'.includes(text[end - 1] ?? 'x')) end--
  const newline = text.indexOf('\n', end)
  return newline < 0 ? text : text.slice(0, newline + 1)
}

export function rulingAppendProblems(file: string, before: string, after: string): DocsViolation[] {
  // Blank lines after the table carry nothing: a new row goes above them, so they are not part of the kept prefix.
  const old = withoutTrailingBlankLines(normalize(before))
  const now = normalize(after)
  if (!old || old === now) return []
  const suffix = now.slice(old.length)
  // A base without a final newline must not allow the last cell to grow.
  if (now.startsWith(old) && (old.endsWith('\n') || suffix.startsWith('\n')) &&
    suffix.split('\n').every(line => !line.trim() || /^ {0,3}\|\s*R[1-9]\d*\s*\|/.test(line))) return []
  const lines = now.split('\n')
  const original = old.split('\n')
  const first = original.findIndex((line, i) => line !== lines[i])
  return [{ rule: 'DOCS-append-only', file, line: first < 0 ? original.length + 1 : first + 1,
    message: 'the entire rulings log must remain identical; append a correction in a new row' }]
}
