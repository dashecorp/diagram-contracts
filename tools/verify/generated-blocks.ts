// The command for the docs kit's generated-blocks check (issue #198) with this repository's generators
// (docs-generators.ts); the check itself is ../docs-kit/generated-blocks.ts (issue #296).
import path from 'node:path'

import { runDocsCheck } from '../docs-kit/docs-check.ts'
import { checkGeneratedBlocks as checkWith, generatedBlocksCheck, scanGeneratedBlocks as scanWith, type GeneratorSource } from '../docs-kit/generated-blocks.ts'
import { generators, projectSourceLink } from './docs-generators.ts'

const source: GeneratorSource = { generators, projectSourceLink }

/** The generated blocks of one page compared with this repository's generators. */
export function scanGeneratedBlocks(repo: string, text: string, cache?: Map<string, string>) {
  return scanWith(repo, text, source, cache)
}

/** Every generated-block and prose line-number problem of the repository's pages; `write` rewrites stale blocks. */
export function checkGeneratedBlocks(repo: string, write = false): string[] {
  return checkWith(repo, source, write)
}

// The repository root is two folders up from this command; the kit takes it from here, not from its own place.
if (import.meta.main) runDocsCheck({ repo: path.resolve(import.meta.dirname, '../..'), entry: import.meta.filename }, generatedBlocksCheck(source))
