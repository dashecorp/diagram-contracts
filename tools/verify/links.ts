// The command for the docs kit's links and anchors check (issue #196); the check itself is ../docs-kit/links.ts (issue #296).
import { runDocsCheck } from '../docs-kit/docs-check.ts'
import { linksCheck } from '../docs-kit/links.ts'

export { checkLinks } from '../docs-kit/links.ts'

if (import.meta.main) runDocsCheck(import.meta.filename, linksCheck)
