// The command for the docs kit's diagram check (issue #200) with this repository's contract reader (contracts.ts);
// the check itself is ../docs-kit/diagrams.ts (issue #296).
import path from 'node:path'

import { runDocsCheck } from '../docs-kit/docs-check.ts'
import { checkDiagrams as checkWith, diagramsCheck, UNRECOGNIZED_CONTRACT, type ContractReader } from '../docs-kit/diagrams.ts'
import { ContractError, extractContracts } from './contracts.ts'

/** A contract diagram counts only under docs/architecture/, as exactly one contract the gates' reader recognizes. */
export const contractReader: ContractReader = (file, block) => {
  try {
    if (file.startsWith('docs/architecture/') && extractContracts(block, file).length === 1) return undefined
    return { line: 1, message: UNRECOGNIZED_CONTRACT }
  } catch (error) {
    if (!(error instanceof ContractError)) throw error
    return { line: error.line, message: error.message.slice(`${file}:${error.line}: `.length) }
  }
}

/** Every diagram problem and overdue diagram review of the repository's pages, read with this repository's reader. */
export function checkDiagrams(repo: string, today?: string) {
  return checkWith(repo, today, contractReader)
}

// The repository root is two folders up from this command; the kit takes it from here, not from its own place.
if (import.meta.main) runDocsCheck({ repo: path.resolve(import.meta.dirname, '../..'), entry: import.meta.filename }, diagramsCheck(contractReader))
