// The command for the docs kit's decision records check (issue #197); the check itself is ../docs-kit/decisions.ts (issue #296).
import { runDocsCheck } from '../docs-kit/docs-check.ts'
import { decisionsCheck } from '../docs-kit/decisions.ts'

export { checkDecisions } from '../docs-kit/decisions.ts'

if (import.meta.main) runDocsCheck(import.meta.filename, decisionsCheck)
