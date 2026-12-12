// The command for the docs kit's review-date check (issue #199); its --json report reads diagrams with this
// repository's contract reader. The check itself is ../docs-kit/freshness.ts (issue #296).
import path from 'node:path'

import { runDocsCheck } from '../docs-kit/docs-check.ts'
import { freshnessCheck } from '../docs-kit/freshness.ts'
import { contractReader } from './diagrams.ts'

export { checkFreshness } from '../docs-kit/freshness.ts'

// The repository root is two folders up from this command; the kit takes it from here, not from its own place.
if (import.meta.main) runDocsCheck({ repo: path.resolve(import.meta.dirname, '../..'), entry: import.meta.filename }, freshnessCheck(contractReader))
