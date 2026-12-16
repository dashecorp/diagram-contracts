import { parseJson, readJsonFile } from './config.ts'
import type { Outcome } from './evidence.ts'
import type { DocsViolation } from './standard.ts'

const checks = ['contract-diagram', 'guide-steps', 'describes', 'generated', 'enforced', 'verified-by'] as const
type Check = typeof checks[number]
type Claim = { page: string; check: Check; target: string }
type Result = Claim & { seen: boolean; failed: boolean; pending?: boolean }
const key = (page: string, check: Check, target: string) => JSON.stringify([page, check, target])
const label = (check: Check, target: string) => target ? `${check} ${JSON.stringify(target)}` : check
const object = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const name = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.trim() === value && !/[\x00-\x1f\x7f]/.test(value)

/** Obligations come only from the reviewed file. Page checkers record the results for each occurrence. */
export class CheckInventory {
  private claims = new Map<string, Result>()
  readonly violations: DocsViolation[] = []
  /** The violations that are a missing or failed run alone: what plain check defers, and evidence must still hold. */
  readonly unproven: DocsViolation[] = []
  private pagesWithClaims = new Set<string>()
  private outcomes: ReadonlyMap<string, Outcome[]> | undefined
  private file: string

  constructor(repo: string, file: string, outcomes?: ReadonlyMap<string, Outcome[]>, snapshot?: string) {
    this.file = file
    this.outcomes = outcomes
    try {
      // Scope applies the same schema and duplicate-key guard to the committed text on each side.
      const data = snapshot === undefined ? readJsonFile(repo, file) : parseJson(snapshot)
      if (!object(data) || data.version !== 1 || !Array.isArray(data.claims) || Object.keys(data).some(k => !['version', 'claims'].includes(k))) {
        throw new Error('expected an object with version 1 and a claims array')
      }
      for (const [i, entry] of data.claims.entries()) {
        if (!object(entry) || !name(entry.page) || !name(entry.check) || Object.keys(entry).some(k => !['page', 'check', 'target'].includes(k))) {
          this.problem(file, 1, `claims[${i}] requires page, check and the target of that check`)
          continue
        }
        const check = checks.find(id => id === entry.check)
        if (!check) {
          this.problem(file, 1, `claims[${i}] on ${entry.page}: unknown check ${JSON.stringify(entry.check)}`)
          continue
        }
        const target = check === 'guide-steps' && entry.target === undefined ? 'steps' : entry.target
        if (!name(target) || (check === 'guide-steps' && target !== 'steps')) {
          this.problem(file, 1, `claims[${i}] on ${entry.page}: invalid target for ${check}`)
          continue
        }
        const id = key(entry.page, check, target)
        if (this.claims.has(id)) this.problem(entry.page, 1, `duplicate claim: ${label(check, target)}`)
        else this.claims.set(id, { page: entry.page, check, target, seen: false, failed: false })
        this.pagesWithClaims.add(entry.page)
      }
    } catch (error) {
      this.problem(file, 1, error instanceof Error ? error.message : String(error))
    }
  }

  problem(file: string, line: number, message: string): void {
    this.violations.push({ rule: 'DOCS-inventory', file, line, message })
  }

  contractPage(page: string): void {
    if (!this.pagesWithClaims.has(page)) this.problem(page, 1, 'contract page has no claim')
  }

  declares(page: string, check: Check, target: string): boolean {
    return this.claims.has(key(page, check, target))
  }

  declarations(): Iterable<Readonly<Claim>> {
    return this.claims.values()
  }

  observe(page: string, check: Check, target: string, line: number, problem?: string, test?: string): void {
    const claim = this.claims.get(key(page, check, target))
    if (!claim) {
      this.problem(page, line, `undeclared ${label(check, target)}: add a claim or remove the marker in a reviewed change`)
      return
    }
    claim.seen = true
    if (!problem && test !== undefined) {
      // #352 M5: only plain check defers a run. Even an empty report must prove every named case.
      if (this.outcomes === undefined) {
        claim.pending = true
        return
      }
      const runs = this.outcomes.get(test)
      const bad = runs?.find(run => run !== 'passed')
      if (!runs?.length) problem = `no JUnit evidence for ${test}`
      else if (bad) problem = `JUnit reports ${bad} for ${test}`
      if (problem) this.unproven.push({ rule: 'DOCS-inventory', file: page, line, message: `${label(check, target)}: ${problem}` })
    }
    if (problem !== undefined) {
      claim.failed = true
      this.problem(page, line, `${label(check, target)}: ${problem}`)
    }
  }

  finish(pages: readonly string[], findings: readonly DocsViolation[]): string[] {
    const covered = new Set(pages)
    const pending = new Set<string>()
    const byPage = new Map<string, string[]>()
    for (const [, claim] of [...this.claims].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) {
      const { page, check, target } = claim
      if (!claim.seen) this.problem(page, 1, `${label(check, target)}: ${covered.has(page) ? 'missing target' : 'missing page or outside the standard page set'}`)
      const results = byPage.get(page) ?? []
      const result = !claim.seen || claim.failed ? 'failed' : claim.pending ? 'pending' : 'passed'
      if (result === 'pending') pending.add(page)
      results.push(`  ${label(check, target)}: ${result}`)
      byPage.set(page, results)
    }
    const failures = new Set([...findings, ...this.violations].map(v => v.file))
    return [...new Set([...pages, ...byPage.keys()])].sort().flatMap(page => {
      const results = byPage.get(page) ?? []
      const status = failures.has(page) || failures.has(this.file) ? 'failed'
        : pending.has(page) ? 'claims pending evidence' : results.length ? 'verified' : 'no claims'
      return [`DOCS inventory ${page}: ${status}`, ...results]
    })
  }
}
