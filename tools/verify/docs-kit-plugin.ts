// Docs kit build step C4 (issue #302; claude-3 docs/plans/2026-12-12-docs-standard-kit.md, sections 2, 4 and 5): the
// plugin module docs-kit.config.json names (`plugin`), which the kit's command, tools/docs-kit/docs-kit.ts, loads for
// ci.yml's scope, report and evidence steps. It is this repository's plugin (docs-plugin.ts) with everything the
// repository's own commands hand the kit: the gates' contracts, read from the library policy as all.ts reads them (a
// page of kind `contract`), the scenario coverage as proven tests (docs-evidence.ts), and the contract reader of the
// diagrams and freshness checks (diagrams.ts). Loading it loads the reviewed TypeScript compiler through the
// generators, as all.ts does; the kit's `lock` command never loads it. Plain Node, no package (ADR 0002).
import type { DocsPlugin } from '../docs-kit/plugin.ts'
import { contractReader } from './diagrams.ts'
import { COVERAGE_TESTS } from './docs-evidence.ts'
import { gatedContracts, pilotPlugin } from './docs-plugin.ts'
import { repositoryPolicy } from './repository-config.ts'

/** The plugin the kit's command uses here. */
export function docsPlugin(): DocsPlugin {
  return { ...pilotPlugin(gatedContracts(repositoryPolicy().library)), provenTests: COVERAGE_TESTS, contractReader }
}
