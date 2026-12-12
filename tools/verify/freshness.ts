// The command for the docs kit's review-date check (issue #199); its --json report reads diagrams with this
// repository's contract reader. The check itself is ../docs-kit/freshness.ts (issue #296).
import { runDocsCheck } from '../docs-kit/docs-check.ts'
import { freshnessCheck } from '../docs-kit/freshness.ts'
import { contractReader } from './diagrams.ts'

export { checkFreshness } from '../docs-kit/freshness.ts'

if (import.meta.main) runDocsCheck(import.meta.filename, freshnessCheck(contractReader))
