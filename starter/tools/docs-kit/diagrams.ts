// Issue #200: every diagram needs a code gate or a recorded human review.
// Docs kit (issue #296): a diagram marked as a contract is read by the repository's own contract reader
// (ContractReader); without one, every contract marker is reported as not recognized.
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { docsPages, scanMarkdown, type DocsCheck } from './docs-check.ts'
import { isDate, REVIEW_KEYS } from './review-dates.ts'

const TYPES = new Set(`
  architecture-beta block block-beta C4Context C4Container C4Component C4Dynamic C4Deployment
  classDiagram classDiagram-v2 erDiagram flowchart flowchart-elk gantt gitGraph graph info
  journey kanban mindmap packet packet-beta pie quadrantChart radar-beta requirementDiagram
  sankey sankey-beta sequenceDiagram stateDiagram stateDiagram-v2 timeline treemap treemap-beta
  xychart xychart-beta zenuml
`.trim().split(/\s+/))
const CONTRACT = /^%%\s*contract\b/i
const ILLUSTRATIVE = /^%%\s*illustrative\b/i
const FIELDS = new RegExp(`^%% illustrative: ${REVIEW_KEYS.map(key => `${key}=([^;\\s]+)`).join('; ')}$`)
const MAX_REVIEW_PERIOD = 90 * 24 * 60 * 60 * 1000

/** The finding for a contract diagram the repository's reader does not take. */
export const UNRECOGNIZED_CONTRACT = 'contract is outside the gated tree or is not recognized by the contract reader'

/** A repository's reader of one `%% contract` Mermaid block of `file`, the fence lines included: a problem at a line of
 * the block (the opening fence is line 1), or undefined when the reader takes the block as exactly one contract. */
export type ContractReader = (file: string, block: string) => { line: number; message: string } | undefined

const NO_READER: ContractReader = () => ({ line: 1, message: UNRECOGNIZED_CONTRACT })

function reviewProblem(owner: string, checkedOn: string, reviewBy: string): string | undefined {
  if (owner !== 'lead' && owner !== 'owner') return 'owner must be lead or owner'
  if (!isDate(checkedOn)) return 'checked_on must be a valid YYYY-MM-DD date'
  if (!isDate(reviewBy)) return 'review_by must be a valid YYYY-MM-DD date'
  if (reviewBy < checkedOn) return 'review_by is before checked_on'
  if (Date.parse(reviewBy) - Date.parse(checkedOn) > MAX_REVIEW_PERIOD) {
    return 'review_by must be within 90 days of checked_on'
  }
  return undefined
}

export function pageDiagrams(file: string, text: string, today: string, readContract = NO_READER,
  onContract?: (name: string, line: number, problem?: string) => void) {
  const { lines, fences } = scanMarkdown(text)
  const problems: string[] = []
  const overdue: { file: string; line: number; reviewBy: string }[] = []
  const report = (line: number, message: string) => problems.push(`${file}:${line}: ${message}`)
  for (const fence of fences) {
    // Mermaid is the only diagram language used in the covered pages.
    if (fence.info.split(/\s/, 1)[0] !== 'mermaid') continue
    const { start, end, closed, body } = fence
    const first = problems.length
    if (!closed) report(start + 1, 'unclosed Mermaid fence')
    const content = body.map(line => line.trim())
    const header = content.findIndex(line => line && !line.startsWith('%%'))
    const type = content[header]?.split(/[\s;]/, 1)[0] ?? ''
    if (!TYPES.has(type)) {
      report(header < 0 ? start + 1 : start + 2 + header, 'expected a known Mermaid diagram type')
    }

    const hasContract = content.some(line => CONTRACT.test(line))
    let hasIllustrative = false
    for (const [index, marker] of content.entries()) {
      if (!ILLUSTRATIVE.test(marker)) continue
      const line = start + 2 + index
      if (hasIllustrative) {
        report(line, 'duplicate illustrative marker')
        continue
      }
      hasIllustrative = true
      if (hasContract) report(line, 'diagram has both contract and illustrative markers')
      const [, owner, checkedOn, reviewBy] = FIELDS.exec(marker) ?? []
      if (!owner || !checkedOn || !reviewBy) {
        report(line, 'expected %% illustrative: owner=<role>; checked_on=YYYY-MM-DD; review_by=YYYY-MM-DD')
        continue
      }
      const problem = reviewProblem(owner, checkedOn, reviewBy)
      if (problem) report(line, problem)
      else if (reviewBy < today) overdue.push({ file, line, reviewBy })
    }
    if (!hasContract && !hasIllustrative) report(start + 1, 'missing contract or illustrative marker')
    if (!hasContract) continue
    if (closed) {
      try {
        const problem = readContract(file, lines.slice(start, end).join('\n'))
        if (problem) report(start + problem.line, problem.message)
      } catch (error) {
        if (!onContract) throw error
        report(start + 1, `contract reader failed: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
    if (onContract) {
      const markers = content.filter(line => CONTRACT.test(line))
      for (const marker of markers) {
        const name = /^%%\s*contract:\s*(.+)$/i.exec(marker)?.[1] ?? ''
        const problem = markers.length > 1 ? 'multiple contract markers in one diagram' : problems[first]
        onContract(name, start + 1, problem)
      }
    }
  }
  return { problems, overdue }
}

export function checkDiagrams(repo: string, today = new Date().toISOString().slice(0, 10), readContract = NO_READER) {
  const problems: string[] = []
  const overdue: { file: string; line: number; reviewBy: string }[] = []
  for (const file of docsPages(repo, true)) {
    const page = pageDiagrams(file, readFileSync(path.join(repo, file), 'utf8'), today, readContract)
    problems.push(...page.problems)
    overdue.push(...page.overdue)
  }
  return { problems, overdue }
}

/** The check as a command with a repository's contract reader (its entry runs it with runDocsCheck). */
export function diagramsCheck(readContract: ContractReader): DocsCheck {
  return {
    label: 'DIAGRAMS', rule: 'DOCS-diagrams', summary: 'problem(s)', pages: repo => docsPages(repo, true),
    check: repo => {
      const { problems, overdue } = checkDiagrams(repo, undefined, readContract)
      const findings = overdue.map(({ file, line, reviewBy }) => `${file}:${line}: overdue since ${reviewBy}`)
      return { problems, reportOnly: { findings, summary: 'overdue' } }
    },
  }
}
