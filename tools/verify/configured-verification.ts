import { existsSync } from 'node:fs'
import path from 'node:path'
import { droppedLine, readWithout } from './engine/report.ts'
import { checkRepositoryContainers } from './engine/containers.ts'
import { configuredDotnet } from './configured-dotnet.ts'
import { configuredNode } from './configured-node.ts'
import { configuredJava } from './engine/java-build.ts'
import { configuredKind, configuredRules } from './engine/rule-register.ts'
import { kitConfig } from '../docs-kit/config.ts'
import { docsReport, gatedContracts, standardPages } from './docs-standard.ts'
import type { loadRepositoryConfig } from './repository-config.ts'

/** Production command composition for a validated repository. Both reports use the same policy. */
export function configuredVerification(policy: ReturnType<typeof loadRepositoryConfig>) {
  const { library, build, parity, notes } = policy
  const node = configuredNode(library)
  const dotnet = configuredDotnet(library, build, parity)
  const java = configuredJava(library, policy.java)
  const rules = configuredRules(notes)
  const classify = configuredKind(library.roots.verifier)
  const usage = 'usage: node ' + library.roots.verifier + '/all.ts [--without worker]'
  function command(repo: string, args: string[], today: string, print: (line: string) => void): number {
    const without = readWithout(args, usage)
    const contracts = path.join(repo, library.roots.contracts)
    const result = node.runAll(path.join(repo, library.roots.nodeSource), contracts, node.repositoryStandards(repo, today), without)
    for (const line of result.lines) print(line)
    // The Node stage has already validated (or reported) the catalog. An absent .NET tree adds no lines.
    const managed = existsSync(path.join(repo, library.roots.dotnet, library.roots.dotnetSource))
      ? dotnet.runDotnet(repo, contracts, without)
      : { lines: [], dropped: 0, exitCode: 0 }
    for (const line of managed.lines) print(line)
    // ADR 0009: the Java gates that run before any JDK command. A missing Java tree is a JAVA-pin finding; only a
    // detached fixture with no apps/ directory adds no lines.
    const javaTree = existsSync(path.join(repo, java.root))
    const jvm = java.javaReport(repo, contracts, without, classify)
    for (const line of jvm.lines) print(line)
    // A detached fixture with no app tree still supports the partial-source report.
    const inventory = existsSync(path.join(repo, '.git')) || existsSync(path.join(repo, library.roots.apps))
      ? checkRepositoryContainers(repo, library, javaTree ? [java.entry] : []) : []
    for (const finding of inventory) print(finding)
    // The Docs Standard (issue #239): design rules only, so the switch drops none. A detached tree with no
    // docs-kit.config.json and no page adds no lines. Security review S1 (issue #304, finding M2): the kit's report
    // fails a page set that matches no page, so a repository with a config file is held to it.
    const detached = kitConfig(repo).source === 'default' && standardPages(repo).length === 0
    const docs = detached ? { lines: [], exitCode: 0 } : docsReport(repo, gatedContracts(library))
    for (const line of docs.lines) print(line)
    if (without !== null) print(droppedLine(without, result.dropped + managed.dropped + jvm.dropped))
    return Math.max(result.exitCode, managed.exitCode, jvm.exitCode, inventory.length ? 1 : 0, docs.exitCode)
  }
  return { node, dotnet, java, command, rules }
}
