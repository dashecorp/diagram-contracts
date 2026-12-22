// Issue #319: the six always-on docs checks the kit's `report` command runs (front matter, links, decision records,
// generated blocks and prose line numbers, review dates, diagrams), as one command with this repository's plugin.
// Without arguments it prints what `docs-kit.ts report` prints after its version line and exits 0, but for the link
// check's first line: here that check also reads the other root pages and brain/ (repository-links.ts, issue #424). With `--fail` it
// exits 1 when any of the six finds a problem, so ci.yml can make its report-only docs step fail by changing that
// step's command alone. Overdue reviews stay report-only either way: the weekly freshness workflow lists them.
// Plain Node, no package (ADR 0002).
import path from 'node:path'

import { kitConfig } from '../docs-kit/config.ts'
import { decisionsCheck } from '../docs-kit/decisions.ts'
import { diagramsCheck, UNRECOGNIZED_CONTRACT, type ContractReader } from '../docs-kit/diagrams.ts'
import { runDocsCheck, type DocsCheck } from '../docs-kit/docs-check.ts'
import { freshnessCheck } from '../docs-kit/freshness.ts'
import { frontmatterCheck } from '../docs-kit/frontmatter.ts'
import { generatedBlocksCheck } from '../docs-kit/generated-blocks.ts'
import type { DocsPlugin } from '../docs-kit/plugin.ts'
import { docsPlugin } from './docs-kit-plugin.ts'
import { linksCheck } from './repository-links.ts'

const USAGE = 'Usage: node tools/verify/docs-checks.ts [--fail]'

/** The six checks in the order the kit's `report` runs them, with the plugin's generators and contract reader. The
 * link check is this repository's (repository-links.ts, issue #424): the kit's check over the page set, the other root pages and
 * brain/. */
export function docsChecks(repo: string, plugin: DocsPlugin): DocsCheck[] {
  const reader: ContractReader = plugin.contractReader ?? (() => ({ line: 1, message: UNRECOGNIZED_CONTRACT }))
  const commands = new Set(Object.keys(kitConfig(repo).standard?.generatedCommands ?? {}))
  return [frontmatterCheck, linksCheck(repo), decisionsCheck, generatedBlocksCheck(plugin.generated.source, commands),
    freshnessCheck(reader), diagramsCheck(reader)]
}

/** Runs every check, each with its own lines and count; the exit code is 1 when one failed (with `fail`, any finding;
 * without, only a page set that matches no page), else 0. */
export function runDocsChecks(repo: string, plugin: DocsPlugin, fail: boolean): number {
  let failed = 0
  for (const check of docsChecks(repo, plugin)) {
    process.exitCode = 0
    runDocsCheck({ repo, entry: import.meta.filename }, check, fail ? ['--fail'] : [])
    if (process.exitCode !== 0) failed = 1
  }
  return failed
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  if (args.length > 1 || (args.length === 1 && args[0] !== '--fail')) {
    console.log(USAGE)
    process.exitCode = 2
  } else {
    process.exitCode = runDocsChecks(path.resolve(import.meta.dirname, '../..'), docsPlugin(), args[0] === '--fail')
  }
}
