// The command for the docs kit's front matter check (issue #195); the check itself is ../docs-kit/frontmatter.ts (issue #296).
import { runDocsCheck } from '../docs-kit/docs-check.ts'
import { frontmatterCheck } from '../docs-kit/frontmatter.ts'

export { checkFrontmatter } from '../docs-kit/frontmatter.ts'

if (import.meta.main) runDocsCheck(import.meta.filename, frontmatterCheck)
