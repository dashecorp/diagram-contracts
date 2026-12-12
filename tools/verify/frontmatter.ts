// The command for the docs kit's front matter check (issue #195); the check itself is ../docs-kit/frontmatter.ts (issue #296).
import path from 'node:path'

import { runDocsCheck } from '../docs-kit/docs-check.ts'
import { frontmatterCheck } from '../docs-kit/frontmatter.ts'

export { checkFrontmatter } from '../docs-kit/frontmatter.ts'

// The repository root is two folders up from this command; the kit takes it from here, not from its own place.
if (import.meta.main) runDocsCheck({ repo: path.resolve(import.meta.dirname, '../..'), entry: import.meta.filename }, frontmatterCheck)
