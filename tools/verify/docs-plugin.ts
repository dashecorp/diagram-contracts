// Docs kit build step C2 (issue #298; claude-3 docs/plans/2026-12-12-docs-standard-kit.md, section 2): this
// repository's plugin for the docs kit's Docs Standard (../docs-kit/standard.ts). The kit loads nothing outside its
// folder; everything that reads this repository's own sources comes in here, through the hooks of
// ../docs-kit/plugin.ts: the rule register's ids, the six named checkers (docs-guide-checks.ts), the generators of
// generated blocks and of the pages written whole (docs-generators.ts), the contract reader and the gates' contracts
// (a page of kind `contract`), the port contract helpers' tests (a verified-by marker's other form) and the checker
// files `enforced_by` may name. Some of these load the reviewed TypeScript compiler (the scenario coverage and commons
// export generators, the g3-manifest checker); the kit reaches them only through this plugin.
// Plain Node, no package (ADR 0002).
import { readFileSync } from 'node:fs'
import path from 'node:path'

import type { DocsPlugin, PageFields } from '../docs-kit/plugin.ts'
import { entryInside, openBrackets, runnableOptions, testFileViews } from '../docs-kit/standard.ts'
import { ContractError, extractContracts } from './contracts.ts'
import { CODE_STANDARDS, codeStandardsPage, generators, projectSourceLink } from './docs-generators.ts'
import { PILOT_CHECKS } from './docs-guide-checks.ts'
import type { LibraryConfig } from './engine/config.ts'
import { ruleIds } from './engine/rule-register.ts'

/** Where the contracts live and the contract names a gate reads (all.ts passes them from the library policy). */
export type GatedContracts = { root: string; names: readonly string[] }

/** The flowchart contracts the gates consume: G1-G4's configured ones, each nested module's component chart, and
 * the container chart (engine/containers.ts). Flows are read by G5, which fails a run only for pilot flows. */
export function gatedContracts(library: LibraryConfig): GatedContracts {
  const components = library.modules.domains.flatMap(module => 'components' in module.layout ? [module.layout.contract] : [])
  return { root: library.roots.contracts, names: [...Object.values(library.contracts), ...components, 'containers'] }
}

/** Why a page of kind `contract` may not be current: it lies under the contracts root, the contract reader the gates
 * use reads it, and a gate reads each contract it holds (a flow only as a pilot, `pilot: yes`). */
function contractNotCurrent(gated: GatedContracts, page: { file: string; text: string; fields: PageFields }): string | undefined {
  if (!page.file.startsWith(gated.root + '/')) return `a contract is current only under ${gated.root}/, where the gates read it`
  let names: string[]
  try {
    names = extractContracts(page.text, page.file).map(contract => contract.name)
  } catch (error) {
    if (!(error instanceof ContractError)) throw error
    return 'the contract reader refuses this page: ' + error.message
  }
  if (names.length === 0) return 'a current contract holds at least one `%% contract:` diagram the gates read'
  const unread = names.filter(name => name !== 'flow' && !gated.names.includes(name))
  if (unread.length) return `no gate reads the contract(s) ${unread.join(', ')}; a gate reads ${gated.names.join(', ')} and pilot flows`
  if (names.includes('flow') && page.fields.get('pilot')?.value !== 'yes') {
    return 'G5 fails a run only for a pilot flow (`pilot: yes`); a flow that is not a pilot stays draft'
  }
  return undefined
}

/** Slice 4d (issue #278, review M2): a port contract helper under an app's test directory (not a test file itself)
 * defines its tests as `test(`${name}: <text>`, ...)` inside an exported function, and each test file that calls it
 * runs them under its own name. node:test reports such a test with the helper's file and the expanded title. */
const CONTRACT_REFERENCE = /^(apps\/(?:[A-Za-z0-9._-]+\/)*test\/(?:[A-Za-z0-9._-]+\/)*[A-Za-z0-9_-]+\.ts) > (\S.*)$/
const CONTRACT_TEMPLATE = /^\$\{[A-Za-z_$][\w$]*\}: ([^`$\\]+)$/

/** Whether the contract helper `file` defines a test that some instance runs as `title`: a call `test(` at the start
 * of a line, directly in the body of an `export function` at the top level, whose title is the template
 * `${<name>}: <text>` with `title` ending in `: <text>` after a non-empty instance name; with no options, or options
 * without skip or todo, in a file with no `.skip(` or `.todo(` call. Which instance names exist is not read here: in
 * CI the evidence step requires the expanded title passed in the Tests step's report, under this file. */
function contractTestRuns(repo: string, file: string, title: string): boolean {
  if (!CONTRACT_REFERENCE.test(`${file} > ${title}`) || file.split('/').includes('fixtures') || entryInside(repo, file)?.isFile() !== true) return false
  const source = readFileSync(path.join(repo, file), 'utf8')
  const { code, skeleton } = testFileViews(source)
  if (/\.(?:skip|todo)\s*\(/.test(skeleton)) return false
  return [...code.matchAll(/^[ \t]*test\(`/gm)].some(match => {
    const open = match.index + match[0].length - 1
    const close = source.indexOf('`', open + 1)
    const text = CONTRACT_TEMPLATE.exec(close < 0 ? '' : source.slice(open + 1, close))?.[1]
    if (!text || !title.endsWith(`: ${text}`) || title.length <= text.length + 2) return false
    const stack = openBrackets(skeleton, match.index)
    const body = stack[0]
    // The statement the body belongs to starts on the last line before it that starts with a letter (a signature may
    // run over several lines, which start with spaces or a closing bracket).
    const statement = body ? skeleton.slice(0, body.at).split('\n').reverse().find(line => /^[A-Za-z]/.test(line)) : undefined
    if (stack.length !== 1 || body?.char !== '{' || !/^export function [A-Za-z_$][\w$]*\(/.test(statement ?? '')) return false
    return runnableOptions(code.slice(close + 1))
  })
}

/** This repository's Docs Standard command as a generator, and the gates' step that also runs it (all.ts calls
 * docsReport through configured-verification.ts). */
const SELF = 'tools/verify/docs-standard.ts'
const ALL_TS = 'node --disallow-code-generation-from-strings tools/verify/all.ts'

/** Slice 4c (issue #275): the pages this repository's Docs Standard command writes whole. Every line of one must be
 * what it writes now. */
export const WHOLE_PAGES = new Map<string, (repo: string) => string>([[CODE_STANDARDS, codeStandardsPage]])

/** What else may enforce a decision here besides a test file or a workflow: a verifier module, or a test helper or
 * C# test under an app's test directory (never a fixture). */
const CHECKER_FILES = [
  /^tools\/verify\/(?:engine\/)?[A-Za-z0-9_-]+\.ts$/,
  /^apps\/(?:[A-Za-z0-9._-]+\/)*tests?\/(?:[A-Za-z0-9._-]+\/)*[A-Za-z0-9._-]+\.(?:ts|cs)$/,
]

/** This repository's plugin. `gated` (the gates' contracts) is what makes a page of kind `contract` current; without
 * it no contract is. */
export function pilotPlugin(gated?: GatedContracts): DocsPlugin {
  return {
    ruleIds,
    checkers: PILOT_CHECKS,
    generated: { source: { generators, projectSourceLink }, write: 'node tools/verify/generated-blocks.ts --write' },
    wholePages: { generator: SELF, alsoRunBy: ALL_TS, write: `node ${SELF} --write`, pages: WHOLE_PAGES },
    ...gated ? { contract: (_repo: string, page: { file: string; text: string; fields: PageFields }) => contractNotCurrent(gated, page) } : {},
    extraTests: { reference: CONTRACT_REFERENCE, runs: contractTestRuns },
    checkerFiles: CHECKER_FILES,
  }
}
