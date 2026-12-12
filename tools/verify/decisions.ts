// The command for the docs kit's decision records check (issue #197); the check itself is ../docs-kit/decisions.ts (issue #296).
import path from 'node:path'

import { runDocsCheck } from '../docs-kit/docs-check.ts'
import { decisionsCheck } from '../docs-kit/decisions.ts'

export { checkDecisions } from '../docs-kit/decisions.ts'

// The repository root is two folders up from this command; the kit takes it from here, not from its own place.
if (import.meta.main) runDocsCheck({ repo: path.resolve(import.meta.dirname, '../..'), entry: import.meta.filename }, decisionsCheck)
