// Issue #197: a supersession is recorded at both ends so the decision it changes can be read on its own.
import { existsSync, lstatSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { frontMatter, normalizeFields } from './schema.ts'

import { markdownPages, type DocsCheck } from './docs-check.ts'

const RULE = 'DOCS-decisions'
export const LOG = 'docs/decisions-log.md'
const ADR_DIR = 'docs/adr'

type Relation = 'supersedes' | 'superseded_by'
export type Claim = { relation: Relation; target: string; line: number }
type Decision = { id: string; file: string; line: number; claims: Claim[]; status?: string }

function adrRecord(id: string, file: string, lines: string[]): Decision {
  const record: Decision = { id, file, line: 1, claims: [], status: '' }
  const end = lines.indexOf('---', 1)
  if (lines[0] !== '---' || end < 0) return record

  for (const [index, field] of lines.slice(1, end).entries()) {
    const [, key, value] = /^(status|supersedes|superseded_by):[ \t]*(.*)$/.exec(field.trimEnd()) ?? []
    if (!value) continue
    // Keep references as text so the leading zeroes of ADR numbers survive.
    const line = index + 2
    if (key === 'status') record.status = value.replace(/^(['"])(.*)\1$/, '$2')
    if (key === 'superseded_by') record.claims.push({ relation: key, target: value, line })
    if (key === 'supersedes') {
      const list = /^\[(.*)\]$/.exec(value)?.[1]
      for (const target of list?.split(',') ?? []) {
        if (target.trim()) record.claims.push({ relation: key, target: target.trim(), line })
      }
    }
  }
  const fields = frontMatter(lines.join('\n'))
  if (fields?.has('type') && record.status !== 'superseded') record.status = normalizeFields(fields).get('status')?.value ?? ''
  return record
}

/** A row of the log: a table line whose first cell is a decision id, with its line (1-based) and its Decision cell. */
export type LogRow = { id: string; line: number; text: string; cell: string }

/** Every row of the log, in page order: each line that starts `| D<number> |` and has a Decision cell after it. */
export function logRows(lines: readonly string[]): LogRow[] {
  return lines.flatMap((text, index) => {
    const [, id, cell] = /^\|\s*(D\d+)\s*\|((?:\\\||[^|])*)\|/.exec(text) ?? []
    return id && cell !== undefined ? [{ id, line: index + 1, text, cell }] : []
  })
}

/** The claims of one supersession marker (`**Supersedes D1, 0001 (scope)**`, `**Superseded by D2**`, `**Superseded in
 * part by D2 (scope)**`), or none when the text is not exactly one. */
export function markerClaims(marker: string, line: number): Claim[] {
  const forward = /^\*\*Supersedes ((?:D\d+|\d{4})(?:, (?:D\d+|\d{4}))*)(?: \([^()]+\))?\*\*$/.exec(marker)?.[1]
  // A scope in parentheses only on a partial supersession: a full one takes none.
  const [, whole, part] = /^\*\*Superseded (?:by (D\d+|\d{4})|in part by (D\d+|\d{4})(?: \([^()]+\))?)\*\*$/.exec(marker) ?? []
  const reverse = whole ?? part
  const claims: Claim[] = (forward?.split(', ') ?? []).map(target => ({ relation: 'supersedes', target, line }))
  if (reverse) claims.push({ relation: 'superseded_by', target: reverse, line })
  return claims
}

function* logRecords(lines: string[]): Iterable<Decision> {
  for (const { id, line, cell } of logRows(lines)) {
    // Only dedicated markers in the Decision cell count. The historical prose often names other decisions.
    const claims = cell.split('<br>').slice(1).flatMap(part => markerClaims(part.trim(), line))
    yield { id, file: LOG, line, claims }
  }
}

function* decisionsIn(repo: string): Iterable<Decision> {
  const docs = path.join(repo, 'docs')
  if (!existsSync(docs) || !lstatSync(docs).isDirectory()) return

  const readLines = (file: string) => readFileSync(path.join(repo, file), 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/)
  const adrDir = path.join(repo, ADR_DIR)
  if (existsSync(adrDir) && lstatSync(adrDir).isDirectory()) {
    for (const file of markdownPages(repo, ADR_DIR).sort()) {
      const id = /^docs\/adr\/(\d{4})(?:-[^/]+)?\.md$/.exec(file)?.[1]
      if (id) yield adrRecord(id, file, readLines(file))
    }
  }
  const log = path.join(repo, LOG)
  if (existsSync(log) && lstatSync(log).isFile()) yield* logRecords(readLines(LOG))
}

/** The files the check reads decisions from: the ADRs, then the log. */
export function decisionFiles(repo: string): string[] {
  return [...new Set([...decisionsIn(repo)].map(record => record.file))]
}

/** Report missing decisions, mismatched supersession claims and invalid superseded statuses. */
export function checkDecisions(repo: string): string[] {
  const records = [...decisionsIn(repo)]
  const byId = new Map<string, Decision>()
  for (const record of records) {
    if (!byId.has(record.id)) byId.set(record.id, record)
  }

  const problems: string[] = []
  for (const record of records) {
    const { id, file, line, claims, status } = record
    if (byId.get(id) !== record) problems.push(`${file}:${line}: duplicate decision ${id}`)
    for (const { relation, target, line: claimLine } of claims) {
      const location = `${file}:${claimLine}`
      const other = byId.get(target)
      const reciprocal = relation === 'supersedes' ? 'superseded_by' : 'supersedes'
      if (!other) {
        problems.push(`${location}: ${id} references missing decision ${target}`)
      } else if (!other.claims.some(claim => claim.relation === reciprocal && claim.target === id)) {
        problems.push(`${location}: ${id} declares ${relation} ${target} but ${target} lacks ${reciprocal} ${id}`)
      }
      if (relation === 'superseded_by' && status !== undefined && !status.startsWith('superseded')) {
        problems.push(`${location}: ADR ${id} status must start with superseded when superseded_by is set`)
      }
    }
  }
  return problems
}

/** The check as a command (a repository's entry runs it with runDocsCheck). */
export const decisionsCheck: DocsCheck = {
  label: 'DECISIONS', rule: RULE, pages: decisionFiles, pageSet: `the ADRs under ${ADR_DIR}/ and ${LOG} (not the config page set)`,
  summary: 'problem(s)', check: checkDecisions,
}
