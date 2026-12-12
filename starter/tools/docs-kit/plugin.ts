// Docs kit (milestone C, build step C2, issue #298): what a repository's own code hands the Docs Standard (standard.ts).
// The kit imports nothing outside its folder; whatever reads a repository's own sources (a contract reader, a generator,
// a named checker) is the repository's code, written as a plugin and passed in by the repository's own command, or,
// build step C4 (issue #302), loaded by the kit's command (docs-kit.ts) from the one module the config's `plugin` key
// names. The settings that are data (paths, folders, the workflow) come from docs-kit.config.json instead (config.ts).
// Plain Node, no package (ADR 0002).
import type { ContractReader } from './diagrams.ts'
import type { GeneratorSource } from './generated-blocks.ts'

/** A page's front matter (or its config entry): each key with its value and line. */
export type PageFields = ReadonlyMap<string, { value: string; line: number }>

/** The snippet a named checker reads: the body of its block, or the paragraph after its marker, with file line numbers,
 * the block's options (`fixture=...`), each one the checker takes, and whatever the repository's runner hands its
 * checkers (`code`; the kit never reads it). */
export type CheckInput = { repo: string; doc: string; line: number; lines: { line: number; text: string }[]; code?: unknown
  options?: Readonly<Record<string, string>> | undefined }

/** A checker a guide calls with a `doc:check=<name>` block or a `<!-- doc:check=<name> -->` marker. The Docs Standard
 * reads what it takes; the check runs in the Tests step, never in the judging check. */
export type GuideChecker = {
  /** `json`, `text` or `ts`: a ```json doc:check=<name>``` (or `text`, `ts`) block; `prose`: the paragraph or table
   * after a comment marker. */
  takes: 'json' | 'text' | 'ts' | 'prose'
  /** The options its block must give (`fixture=<directory>`); a block takes no other option. */
  options?: readonly string[]
  /** Why the block's options are wrong beyond being present (a malformed value), or undefined. */
  optionProblem?(options: ReadonlyMap<string, string>): string | undefined
  /** The snippet is a record: its words are kept as given, so the inline-command, path and rule-id rules of a current
   * page skip its lines. Only the page `onlyOn` names may use such a checker. Only the kit's own checkers hold a record
   * (build step C3): a plugin checker that sets it is refused (standard.ts, guideCheckers). */
  record?: { onlyOn: string }
  /** Why the snippet is wrong, one problem per line, or undefined when it holds. */
  check(input: CheckInput): Promise<string | undefined>
}

/** Pages a generator of the repository writes whole: every line must be what it writes now (DOCS-blocks). */
export type WholePages = {
  /** The generator as the fields file's generators map names it (a page's `generated_by`). */
  generator: string
  /** A live workflow command that also runs this check, besides the generator's own `check` (the pilot's all.ts). */
  alsoRunBy?: string
  /** The command that writes the pages again, for the finding. */
  write: string
  /** Each page and the function that writes it. */
  pages: ReadonlyMap<string, (repo: string) => string>
}

/** What a repository plugs into the Docs Standard. Every hook is optional except the lists. */
export type DocsPlugin = {
  /** Rule ids the repository's own gates register; the kit's ids (KIT_RULE_IDS) are always known. A page may name
   * either kind in `enforced_by` and in code spans. */
  ruleIds: readonly string[]
  /** Named checkers, besides the kit's own (`decision-ledger`); a name may not be both. */
  checkers: Readonly<Record<string, GuideChecker>>
  /** The generators of generated blocks, and the command that writes stale blocks again, for the finding. */
  generated: { source: GeneratorSource; write: string }
  /** Pages written whole by a generator. */
  wholePages?: WholePages
  /** Why a page of kind `contract` may not be current, or undefined when the repository's gates read it. Without this
   * hook no contract is current: nothing in the kit reads a contract. */
  contract?(repo: string, page: { file: string; text: string; fields: PageFields }): string | undefined
  /** Tests a verified-by marker may name besides a `test(` or `it(` call in a test file: a reference form (two
   * groups, the file and the title) and whether such a test runs. */
  extraTests?: { reference: RegExp; runs(repo: string, file: string, title: string): boolean }
  /** Checker files besides test files and workflows that `enforced_by` may name (a current decision still names
   * rule ids or tests, not a file). */
  checkerFiles?: readonly RegExp[]
  /** Build step C3 (issue #300): tests the evidence step requires passed besides those current decisions name, the
   * guide steps and the verified-by markers, such as the tests a generated block lists (the pilot's scenario coverage).
   * `label` names them in the evidence line's count (`40 scenario test(s)`), `names` in a finding (`the
   * scenario-coverage block lists a Node test`), and `rule` is the rule a finding reports under. */
  provenTests?: { label: string; names: string; rule: string; tests(repo: string): ProvenTest[] }
  /** Build step C4 (issue #302): the reader the diagrams check (and the freshness check's `--json` report) holds a
   * `%% contract:` diagram to. Without it no diagram counts as a contract the repository's gates read. */
  contractReader?: ContractReader
}

/** A test the evidence step requires passed: the page and line that ask for it, and its test file and title. */
export type ProvenTest = { doc: string; line: number; file: string; title: string }

/** A plugin that adds nothing: no rule ids, no checkers, no generators. */
export const NO_PLUGIN: DocsPlugin = {
  ruleIds: [],
  checkers: {},
  generated: { source: { generators: new Map(), projectSourceLink: /(?!)/ }, write: 'regenerate the block' },
}
