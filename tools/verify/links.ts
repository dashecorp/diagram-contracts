// The command for the docs kit's links and anchors check (issue #196); the check itself is ../docs-kit/links.ts (issue #296).
import path from 'node:path'

import { runDocsCheck } from '../docs-kit/docs-check.ts'
import { linksCheck } from '../docs-kit/links.ts'

export { checkLinks } from '../docs-kit/links.ts'

// The repository root is two folders up from this command; the kit takes it from here, not from its own place.
if (import.meta.main) runDocsCheck({ repo: path.resolve(import.meta.dirname, '../..'), entry: import.meta.filename }, linksCheck)
