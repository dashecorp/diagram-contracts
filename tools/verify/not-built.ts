// The designed edges each app's code does not have yet, by name, for the diagrams `npm run verify` counts in its
// `design vs code: <diagram> N/M edges built` lines: one `design vs code: [dotnet ]<diagram> not built: <edge>` line per
// edge, in the same diagram order, then one `design vs code: N designed edge(s) not built` count. The gates allow such an edge (a designed connection can wait for a later feature;
// only a built edge outside the design fails), so this command lists them and exits 0 whenever the code can be read.
// The site workflow runs it beside all.ts, so the Contracts pages can name each designed edge that is not built yet.
//
//   node tools/verify/not-built.ts
import { existsSync } from 'node:fs'
import path from 'node:path'

import type { Comparison } from './engine/model-format.ts'
import { configuredVerification } from './configured-verification.ts'
import { repositoryPolicy } from './repository-config.ts'

export type ComparedDiagram = { name: string; comparison: Comparison }

/** One line per designed edge the code does not have, diagram by diagram; the C# lines say `dotnet` as all.ts does. */
export function notBuiltLines(port: 'node' | 'dotnet', diagrams: ComparedDiagram[]): string[] {
  const prefix = port === 'dotnet' ? 'dotnet ' : ''
  return diagrams.flatMap(({ name, comparison }) =>
    comparison.notBuilt.map((edge) => `design vs code: ${prefix}${name} not built: ${edge}`))
}

/** The last line: how many edges the lines above name, so a reader can tell a complete run from a cut-off one. */
export function countLine(lines: string[]): string {
  return `design vs code: ${lines.length} designed edge(s) not built`
}

/** The lines for this checkout: the Node diagrams, then the C# ones when the C# source exists (as all.ts runs them). */
export function repositoryNotBuilt(repo: string): string[] {
  const policy = repositoryPolicy()
  const { roots } = policy.library
  const verifier = configuredVerification(policy)
  const contracts = path.join(repo, roots.contracts)
  const lines = notBuiltLines('node', verifier.node.extractDiagrams(path.join(repo, roots.nodeSource), contracts))
  const dotnetSource = path.join(repo, roots.dotnet, roots.dotnetSource)
  if (existsSync(dotnetSource)) lines.push(...notBuiltLines('dotnet', verifier.dotnet.extractDiagrams(dotnetSource, contracts).diagrams))
  return lines
}

if (import.meta.main) {
  try {
    if (process.argv.length > 2) throw new Error('usage: node tools/verify/not-built.ts')
    const lines = repositoryNotBuilt(path.resolve(import.meta.dirname, '../..'))
    for (const line of [...lines, countLine(lines)]) console.log(line)
  } catch (error) {
    console.log(`not-built: ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  }
}
