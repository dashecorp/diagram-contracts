import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { liveCiCommands, REPORT_ONLY_RULES, workflowSteps } from '../docs-kit/ci-workflow.ts'
import { listOf, readConfigFile, record, spelling } from './engine/config-data.ts'
import { loadFlows } from './engine/flows.ts'
import { validateRuleNotes } from './engine/policy-data.ts'
import { configuredKind, configuredRules, ruleIds } from './engine/rule-register.ts'
import { generatedFromInputs } from './generated.ts'

// Slice 4b (issue #273): the scenario coverage reads Node test titles with the parity gate's reader, which loads the
// reviewed TypeScript compiler. A standalone copy of the docs tools without it (generated-blocks.test.ts) still runs:
// there the import fails, and only a scenario-coverage block would fail, with that error as its generator's failure.
const coverage = await import('./scenario-coverage.ts').catch((error: unknown) => error instanceof Error ? error : new Error(String(error)))
// Slice 4d (issue #278): the commons export table reads the commons modules through the same tokenizer, so it is loaded
// the same way.
const commons = await import('./commons-exports.ts').catch((error: unknown) => error instanceof Error ? error : new Error(String(error)))

export const projectSourceLink = /^https?:\/\/github\.com\/[^/]+\/library-modular-monolith\//i

const readDomainPolicy = record({
  minimumCoverage: (value, label) => {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 100) {
      throw new Error(label + ': expected a percentage')
    }
    return value
  },
  mutations: listOf(record({
    scenario: spelling(/^S\d+(?:\/F\d+)?:$/),
    label: spelling(/^[a-z-]+$/),
    before: spelling(/.+/),
    after: spelling(/.+/),
  })),
})

/** The rows of the first table under `## <heading>` in `text`, as cells keyed by the header's names. */
export function tableUnder(text: string, heading: string, file: string): Record<string, string>[] {
  const lines = text.split(/\r?\n/)
  const at = lines.findIndex(line => line.trimEnd() === `## ${heading}`)
  if (at < 0) throw new Error(`${file}: no "## ${heading}" section`)
  const start = lines.findIndex((line, index) => index > at && line.startsWith('|'))
  const next = lines.findIndex((line, index) => index > at && line.startsWith('## '))
  if (start < 0 || (next >= 0 && start > next)) throw new Error(`${file}: no table under "## ${heading}"`)
  const end = lines.findIndex((line, index) => index > start && !line.startsWith('|'))
  const cells = (line: string) => line.replace(/^\|/, '').replace(/\|$/, '').split('|').map(cell => cell.trim())
  const header = cells(lines[start] ?? '')
  return lines.slice(start + 2, end < 0 ? undefined : end).map((line, index) => {
    const row = cells(line)
    if (row.length !== header.length) {
      throw new Error(`${file}: row ${index + 1} under "## ${heading}" has ${row.length} cells, its header ${header.length}`)
    }
    return Object.fromEntries(header.map((name, column) => [name, row[column] ?? '']))
  })
}

/** The number a cell starts with ("1,224 (and 6 plans)" is 1224). */
function leadingNumber(cell: string | undefined, label: string): number {
  const match = /^(\d{1,3}(?:,\d{3})*|\d+)(\.\d+)?(?:\s|$)/.exec(cell ?? '')
  if (!match) throw new Error(`${label}: expected a number, found "${cell}"`)
  return Number(match[1]?.replace(/,/g, '') + (match[2] ?? ''))
}

const WORKER_RECORDS = 'docs/experiments/worker-records.md'
/** Every phase of the records: its summary row and the ledger and first-pass rows that belong to it. The README
 * quotes J07 and P9, and P10's summary row is checked against its rows as theirs are; P2 is listed so that every row
 * belongs to exactly one phase. */
const PHASES = [
  { phase: /^P2 /, jobs: /^J0[2-6](?!\d)/ },
  { phase: /^J07 /, jobs: /^J07-/ },
  { phase: /^P9 /, jobs: /^(?:P9\b|C# )/ },
  { phase: /^P10 /, jobs: /^P10-/ },
]
const QUOTED_PHASES = PHASES.slice(1)

/** Each row belongs to exactly one phase: a row no pattern claims, or two claim, would be summed wrongly or not at all. */
function oneEach(rows: Record<string, string>[], column: string, pattern: (phase: typeof PHASES[number]) => RegExp, table: string) {
  for (const row of rows) {
    const owners = PHASES.filter(phase => pattern(phase).test(row[column] ?? '')).length
    if (owners !== 1) {
      throw new Error(`${WORKER_RECORDS}: ${table} row "${row[column]}" belongs to ${owners ? 'more than one' : 'no'} phase`)
    }
  }
}

/** The phase summary's rows of J07, P9 and P10 (the README quotes all three), each checked against the rows it was summed from: jobs and rework
 * (fix and sweep rows) and requests and cost from the job ledger, first-pass lines from the first-pass table, the
 * rate per 100 lines from its own columns. Only "Findings above P3" is a reviewer's count and is taken as typed. */
export function workerPhases(repo: string) {
  const text = readFileSync(path.join(repo, WORKER_RECORDS), 'utf8')
  const ledger = tableUnder(text, 'Job ledger', WORKER_RECORDS)
  const firstPass = tableUnder(text, 'First-pass quality', WORKER_RECORDS)
  const summary = tableUnder(text, 'Summary per phase', WORKER_RECORDS)
  oneEach(ledger, 'Job', phase => phase.jobs, 'job ledger')
  oneEach(firstPass, 'Job', phase => phase.jobs, 'first-pass')
  oneEach(summary, 'Phase', phase => phase.phase, 'phase summary')
  return QUOTED_PHASES.map(({ phase, jobs }) => {
    const rows = summary.filter(candidate => phase.test(candidate['Phase'] ?? ''))
    const row = rows[0]
    if (!row || rows.length > 1) throw new Error(`${WORKER_RECORDS}: ${rows.length} phase rows match ${phase}, not one`)
    const label = `${WORKER_RECORDS} "${row['Phase']}"`
    const own = ledger.filter(entry => jobs.test(entry['Job'] ?? ''))
    const passes = firstPass.filter(entry => jobs.test(entry['Job'] ?? ''))
    if (!own.length || !passes.length) throw new Error(`${label}: no ledger or first-pass rows for its jobs`)
    const sum = (rows: Record<string, string>[], column: string) =>
      rows.reduce((total, entry) => total + leadingNumber(entry[column], `${label}, ${entry['Job']}, ${column}`), 0)
    const rework = own.filter(entry => /\b(?:fix|sweep)\b/.test(entry['Job'] ?? '')).length
    const derived = {
      jobs: `${own.length} (${rework})`,
      requests: sum(own, 'Worker requests'),
      cost: Math.round(sum(own, 'Worker cost (USD)') * 100) / 100,
      lines: sum(passes, 'Changed lines (first patch)'),
    }
    const findings = leadingNumber(row['Findings above P3'], `${label}, Findings above P3`)
    const typed = {
      jobs: row['Jobs (rework)'],
      requests: leadingNumber(row['Worker requests'], `${label}, Worker requests`),
      cost: leadingNumber(row['Worker cost (USD)'], `${label}, Worker cost (USD)`),
      lines: leadingNumber(row['First-pass lines'], `${label}, First-pass lines`),
    }
    for (const key of Object.keys(derived) as (keyof typeof derived)[]) {
      if (typed[key] !== derived[key]) throw new Error(`${label}: ${key} is ${typed[key]}, but its rows sum to ${derived[key]}`)
    }
    const per100 = Math.round(findings * 10000 / derived.lines) / 100
    const typedPer100 = leadingNumber(row['Per 100 lines'], `${label}, Per 100 lines`)
    if (typedPer100 !== per100) throw new Error(`${label}: per 100 lines is ${typedPer100}, but ${findings} in ${derived.lines} lines is ${per100}`)
    return { ...derived, findings, per100 }
  })
}

export const generators = new Map<string, (repo: string) => string>([
  ['worker-evidence', repo => {
    const [j07, p9, p10] = workerPhases(repo)
    if (!j07 || !p9 || !p10) throw new Error('internal: three quoted phases')
    const count = (lines: number) => lines.toLocaleString('en-US')
    const j07Findings = j07.findings === 0 ? 'had no finding above P3' : `had ${j07.findings} finding(s) above P3`
    return `Across the J07 jobs so far, ${j07.lines} worker lines ${j07Findings} at their first review, for USD ` +
      `${j07.cost.toFixed(2)} of model requests; across the C# port (P9), ${p9.findings} findings above P3 in ` +
      `${count(p9.lines)} lines (${p9.per100.toFixed(2)} per 100); across the Java app (P10), which the worker built from ` +
      `the docs, the lead's tests and the lead's briefs without seeing another app's code, ${p10.findings} in ` +
      `${count(p10.lines)} lines (${p10.per100.toFixed(2)} per 100), for USD ${p10.cost.toFixed(2)}.`
  }],
  ['rule-kinds', ruleKinds],
  // Issue #282: the verification README's gate list and its list of what CI runs.
  ['verification-gates', gatesTable],
  ['ci-steps', ciStepsTable],
  ['architecture-flows', repo => {
    const flows = loadFlows(path.join(repo, 'docs/architecture'))
    const pilot = flows.filter(flow => flow.pilot).length
    return `[Flows](flows/) (G5) has ${flows.length} sequence diagrams. The pilot covers ${pilot} of them.`
  }],
  ['domain-policy', repo => {
    const file = 'scripts/ci/domain-policy.json'
    const { minimumCoverage, mutations } = readDomainPolicy(readConfigFile(repo, file), file)
    const scenarios = mutations.map(({ scenario, label }) => `${label} (${scenario.split(/[:/]/)[0]})`)
    return `Each Node domain file needs ${minimumCoverage}% line coverage. The ${scenarios.length} patron policy checks cover ${scenarios.join(', ')}.`
  }],
  // Slice 4b (issue #273): the Java reference's "Covered by" table, from the test titles that cite each scenario.
  ['scenario-coverage', repo => {
    if (coverage instanceof Error) throw coverage
    return coverage.coverageTable(coverage.scenarioCoverage(repo))
  }],
  // Slice 4d (issue #278): docs/runtime.md's table of what the Node commons face exports (commons-exports.ts).
  ['commons-exports', repo => {
    if (commons instanceof Error) throw commons
    return commons.exportsTable(commons.commonsExports(repo))
  }],
  // Slice 4f (issue #283): docs/verification/source-rules.md's table of the rules the Node source gates fail on.
  ['source-rules', sourceRulesTable],
])

function ruleKinds(): string {
  const design = ruleIds.map(configuredKind('tools/verify')).filter(kind => kind === 'design').length
  return `**Rule kinds (D52):** ${design} design and ${ruleIds.length - design} worker rules.`
}

/** Issue #321: the live ci.yml command that runs the six always-on docs checks (REPORT_ONLY_RULES) and fails on a
 * finding. While a live step runs it, the six are rules CI fails on; without it they are report-only in CI. */
export const DOCS_CHECKS_FAIL = 'node --disallow-code-generation-from-strings tools/verify/docs-checks.ts --fail'

/** Issue #282: every rule of the register, by gate in register order, a worker rule marked; the DOCS rules split into
 * those CI fails on and those it runs report-only. Issue #321: the six always-on checks (REPORT_ONLY_RULES) count as
 * failing CI when a live ci.yml step runs DOCS_CHECKS_FAIL, read from the workflow. A listed id the register lacks fails. */
function gatesTable(repo: string): string {
  const stray = REPORT_ONLY_RULES.filter(id => !ruleIds.includes(id))
  if (stray.length) throw new Error(`REPORT_ONLY_RULES names rule(s) the register lacks: ${stray.join(', ')}`)
  const failing = liveCiCommands(readFileSync(path.join(repo, CI_WORKFLOW), 'utf8'))
    .some(command => command.words.join(' ') === DOCS_CHECKS_FAIL)
  const rows = new Map<string, string[]>()
  for (const rule of configuredRules(validateRuleNotes(readConfigFile(repo, RULE_NOTES), ruleIds))) {
    const reportOnly = !failing && REPORT_ONLY_RULES.includes(rule.id)
    const gate = rule.gate !== 'DOCS' ? rule.gate : reportOnly ? 'DOCS, report-only in CI' : 'DOCS, fails CI'
    rows.set(gate, [...rows.get(gate) ?? [], `\`${rule.id}\`${rule.kind === 'worker' ? ' (worker)' : ''}`])
  }
  return ['| Gate | Rules |', '|---|---|', ...[...rows].map(([gate, ids]) => `| ${gate} | ${ids.length}: ${ids.join(', ')} |`)].join('\n')
}

const CI_WORKFLOW = '.github/workflows/ci.yml'

/** Issue #282: every step of ci.yml in file order, the job on its first step (with the job's name), each step by its
 * name, or by the action it uses without its pin; a step that is not live (workflowSteps: it, its job or a job it needs has an `if:` or a
 * `continue-on-error:`) says so. */
function ciStepsTable(repo: string): string {
  const steps = workflowSteps(readFileSync(path.join(repo, CI_WORKFLOW), 'utf8'))
  if (!steps.length) throw new Error(`${CI_WORKFLOW}: no job with steps`)
  const rows = steps.map((step, index) => {
    const first = steps[index - 1]?.job !== step.job
    const job = first ? `\`${step.job}\`${step.jobName ? ` (${tableCell(step.jobName)})` : ''}` : ''
    const what = step.name ? tableCell(step.name) : step.uses ? `\`${tableCell(step.uses.replace(/@.*$/, ''))}\`` : 'a step with no name'
    return `| ${job} | ${what}${step.live ? '' : ' (not live)'} |`
  })
  return ['| Job | Step |', '|---|---|', ...rows].join('\n')
}

// Slice 4c (issue #275): docs/code-standards.md is written whole, so no line of it can drift from the register.
export const CODE_STANDARDS = 'docs/code-standards.md'
const RULE_REGISTER = 'tools/verify/engine/rule-register.ts'
const RULE_NOTES = 'tools/verify/config/rule-notes.json'
const PACKAGE = 'package.json'
const TSCONFIG = 'tools/verify/tsconfig.json'
/** What `npm run typecheck` must run for the page to say which compiler options the type check sets. */
const TYPECHECK = `--noEmit --strict -p ${TSCONFIG}`

/** Outside a code span, characters Markdown or HTML would read: `&` and `<` (an entity or a tag), `\` (an escape). */
const PLAIN_ESCAPES: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '\\': '\\\\' }

/** A table cell. A line break would end the row and a `|` the cell, inside a code span too (GFM removes the
 * backslash of `\|` there). Outside code spans `&`, `<` and `\` are escaped; inside one they are literal already. A
 * backtick without its pair opens no span, so then nothing counts as code. */
export function tableCell(text: string): string {
  const flat = text.replace(/\s+/g, ' ')
  const spans = flat.split('`').length % 2 === 1
  let code = false
  let out = ''
  for (const char of flat) {
    if (char === '`' && spans) code = !code
    out += char === '|' ? '\\|' : code ? char : PLAIN_ESCAPES[char] ?? char
  }
  return out
}

/** The compiler options the type check turns on: those `tools/verify/tsconfig.json` sets to true, once
 * `npm run typecheck` is checked to run tsc with that file. */
function typecheckOptions(repo: string): string[] {
  const scripts = (readConfigFile(repo, PACKAGE) as { scripts?: Record<string, unknown> }).scripts ?? {}
  const typecheck = scripts['typecheck']
  if (typeof typecheck !== 'string' || !typecheck.endsWith(`/tsc.js ${TYPECHECK}`)) {
    throw new Error(`${PACKAGE}: the typecheck script no longer ends with "/tsc.js ${TYPECHECK}"`)
  }
  const options = (readConfigFile(repo, TSCONFIG) as { compilerOptions?: Record<string, unknown> }).compilerOptions ?? {}
  const enabled = Object.keys(options).filter(name => options[name] === true)
  if (!enabled.length) throw new Error(`${TSCONFIG}: no compiler option is set to true`)
  return enabled
}

/** Every registered rule with its id, gate and kind from the register and its rule and motivation from the notes. */
function registeredRules(repo: string) {
  return configuredRules(validateRuleNotes(readConfigFile(repo, RULE_NOTES), ruleIds))
}

/** The gates that read Node source as docs/verification/source-rules.md explains it. */
const SOURCE_GATES = ['G1', 'G2', 'G3', 'G4']

/** One row per rule of the Node source gates, in register order: its id, gate and rule, as docs/code-standards.md
 * states them. */
function sourceRulesTable(repo: string): string {
  return ['| Rule id | Gate | Rule |', '|---|---|---|', ...registeredRules(repo).filter(rule => SOURCE_GATES.includes(rule.gate))
    .map(rule => `| \`${rule.id}\` | ${rule.gate} | ${tableCell(rule.summary)} |`)].join('\n')
}

/** The whole of docs/code-standards.md: one row per registered rule, its id, gate and kind from the engine's register
 * and its rule and motivation from the repository's rule notes, and the type check's options, under a stamp of the
 * sha256 of its input files (line endings as LF, as the comparison reads them). */
export function codeStandardsPage(repo: string): string {
  const hash = createHash('sha256')
  for (const file of [RULE_REGISTER, RULE_NOTES, PACKAGE, TSCONFIG]) {
    hash.update(file + '\0' + readFileSync(path.join(repo, file), 'utf8').replace(/\r\n/g, '\n') + '\0')
  }
  const rules = registeredRules(repo)
  const options = typecheckOptions(repo).map(name => `\`${name}\``)
  return ['---', 'title: Code standards', 'kind: reference', 'status: current', 'owner: lead',
    'generated_by: tools/verify/docs-standard.ts', `describes: [${RULE_REGISTER}, ${RULE_NOTES}, ${PACKAGE}, ${TSCONFIG}]`,
    'enforced_by: [DOCS-blocks, DOCS-current]', '---', '',
    '# Code standards', '',
    generatedFromInputs('tools/verify/docs-standard.ts', hash.digest('hex')), '',
    `Every rule the gates fail on, one row per rule. The id, gate and kind come from the rule register (\`${RULE_REGISTER}\`), ` +
      `the rule and what motivated it from \`${RULE_NOTES}\`. What review checks beyond the gates is in the ` +
      '[review checklist](review-checklist.md).', '',
    '## What the gates check', '',
    ruleKinds() + ' A `design` rule holds good design or trustworthy evidence for any team; a `worker` rule is a guard ' +
      'rail for the DeepSeek worker (D19).', '',
    '| Rule id | Gate | Kind | Rule | Motivated by |', '|---|---|---|---|---|',
    ...rules.map(rule => `| \`${rule.id}\` | ${rule.gate} | ${rule.kind} | ${tableCell(rule.summary)} | ${tableCell(rule.motivatedBy)} |`),
    '', '## Type check (G7)', '',
    `\`npm run typecheck\` runs tsc ${TYPECHECK.replace(TSCONFIG, `\`${TSCONFIG}\``)}, outside all.ts. That file sets ` +
      `${options.slice(0, -1).join(', ')} and ${options.at(-1) ?? ''} to true.`,
    ''].join('\n')
}
