// Issue #359 (owner decision, 2026-12-16): the `coverage` command. It prints how much of a repository's docs CI
// holds: the pages held out of all pages under the standard, the decision records enforced out of all that can be in
// force (D94), and the active pages that no check holds. The counts come from the judging check's own loop
// (standard.ts, docsCoverage), so the figure cannot disagree with `check`. With `standard.coverage` naming a generated block, the command writes
// the figure into every `<!-- generated:<name> -->` block of the covered pages, and `coverage --check` fails when a
// block differs or no page holds one. Plain Node, no package (ADR 0002).
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { standardSettingsOf } from './config.ts'
import { logSafe } from './decisions-ledger.ts'
import { scanGeneratedBlocks } from './generated-blocks.ts'
import type { DocsPlugin } from './plugin.ts'
import { coverageText, docsCoverage, standardPages, strayCoverageBlocks, strayCoverageMessage } from './standard.ts'

/** What `coverage` prints and its exit code. Without `check` it writes each stale coverage block again; with it, it
 * writes nothing and counts each stale block as a problem. A configured block that no page holds, or one that is not
 * closed, is a problem either way: nothing would show the figure. So is a block on a page the standard does not
 * cover, which no check compares. */
export function coverageReport(repo: string, plugin: DocsPlugin, check: boolean): { lines: string[]; exitCode: number } {
  const settings = standardSettingsOf(repo)
  const coverage = docsCoverage(repo, plugin)
  const lines = [
    `DOCS coverage: ${coverage.held} of ${coverage.pages} page(s) held by CI`,
    `DOCS coverage: ${coverage.enforced} of ${coverage.decisions} decision record(s) enforced`,
    `DOCS coverage: ${coverage.unheld} active page(s) that no check holds`,
  ]
  const name = settings.coverage
  let problems = 0
  if (name !== undefined) {
    const expected = coverageText(coverage)
    const source = { generators: new Map([[name, () => expected]]), projectSourceLink: /(?!)/ }
    let blocks = 0
    for (const page of standardPages(repo, settings)) {
      const file = path.join(repo, page)
      const text = readFileSync(file, 'utf8')
      const targets = new Map<number, { name: string; matched: boolean }>()
      const stale = scanGeneratedBlocks(repo, text, source, new Map(), new Set(), targets).stale
      const staleStarts = new Set(stale.map(({ start }) => start))
      for (const [line, target] of targets) {
        if (target.name !== name) continue
        blocks += 1
        if (target.matched || staleStarts.has(line)) continue
        problems += 1
        lines.push(`DOCS ${logSafe(page)}:${line}: the generated block "${name}" is not closed`)
      }
      if (!stale.length) continue
      if (check) {
        problems += stale.length
        for (const { start } of stale) lines.push(`DOCS ${logSafe(page)}:${start}: stale generated block "${name}"; run the kit's coverage command`)
        continue
      }
      const pageLines = text.split('\n')
      // Work back from the last block so an edit cannot shift the next range; a CRLF page keeps its line ends.
      for (const { start, end } of stale.reverse()) {
        const ending = pageLines[start - 1]?.endsWith('\r') ? '\r' : ''
        pageLines.splice(start, end - start, ...expected.split('\n').map(line => line + ending))
      }
      writeFileSync(file, pageLines.join('\n'))
      lines.push(`DOCS coverage: wrote ${logSafe(page)}`)
    }
    // A block on a page the standard does not cover is never compared, so it is a problem here as in `check`.
    for (const { file, line } of strayCoverageBlocks(repo, settings)) {
      problems += 1
      lines.push(`DOCS ${logSafe(file)}:${line}: ${strayCoverageMessage(name)}`)
    }
    if (!blocks) {
      problems += 1
      lines.push(`DOCS coverage: no covered page holds a <!-- generated:${name} --> block, which standard.coverage names`)
    }
  }
  lines.push(`DOCS coverage: ${problems} problem(s)`)
  return { lines, exitCode: problems ? 1 : 0 }
}
