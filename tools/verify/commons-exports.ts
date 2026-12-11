// Docs Standard slice 4d (issue #278; claude-3 docs/plans/2026-12-11-docs-standard-slice3.md, section 5): the export
// table of docs/runtime.md, read from the Node commons face apps/node/src/commons/index.ts. The face may only re-export
// whole modules (`export * from './<module>.ts'`). Each module is read through the gates' own token stream (imports.ts
// tokenize: the reviewed TypeScript scanner), so comments, strings and template text are never read as code, and an
// `export` anywhere in code counts wherever it stands on its line. Every `export` must be a top-level
// `export type|function|class|const <name>`; any other form fails the generator, so the table cannot leave out a name.
// Plain Node, no package (ADR 0002).
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { tokenize } from './imports.ts'
import type { Token } from './scanned.ts'

export const COMMONS_DIRECTORY = 'apps/node/src/commons'
export const COMMONS_FACE = `${COMMONS_DIRECTORY}/index.ts`
/** The generated block on docs/runtime.md that holds the table. */
export const EXPORTS_BLOCK = 'commons-exports'

export type CommonsExport = { name: string; kind: string; module: string; members: string[] }

const KINDS = new Set(['type', 'function', 'class', 'const'])
const NAME = /^[A-Za-z_$][\w$]*$/
const MODULE = /^\.\/([a-z][a-z0-9-]*\.ts)$/
const OPENING = new Set(['{', '(', '['])
const CLOSING = new Set(['}', ')', ']'])

/** A file's tokens, read as the gates read it; a leading byte order mark is not part of the code. */
function tokensOf(repo: string, file: string): Token[] {
  return tokenize(readFileSync(path.join(repo, file), 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n'), file)
}

const is = (token: Token | undefined, type: Token['type'], value?: string) =>
  token?.type === type && (value === undefined || token.value === value)

/** The bracket depth before each token. */
function depths(tokens: Token[]): number[] {
  let depth = 0
  return tokens.map(token => {
    if (token.type === 'punctuation' && CLOSING.has(token.value)) depth -= 1
    const before = depth
    if (token.type === 'punctuation' && OPENING.has(token.value)) depth += 1
    return token.type === 'punctuation' && CLOSING.has(token.value) ? depth : before
  })
}

/** The member names of the object type whose `{` is at `open`, in order: at its own level, a name at the start of a
 * member (after `{`, `;`, `,`, a line break or `readonly`) followed by `:`, `?`, `(` or `<`. */
function membersFrom(tokens: Token[], level: number[], open: number): string[] {
  const names: string[] = []
  const inside = (level[open] ?? 0) + 1
  let start = true
  for (let index = open + 1; index < tokens.length; index += 1) {
    const token = tokens[index]
    const previous = tokens[index - 1]
    if (!token || !previous) break
    if (level[index] === inside - 1 && is(token, 'punctuation', '}')) return names
    if (level[index] !== inside) continue
    if (token.line > previous.line) start = true
    if (start && token.type === 'identifier') {
      const next = tokens[index + 1]
      if (token.value === 'readonly' && next?.type === 'identifier') continue
      if (next?.type === 'punctuation' && [':', '?', '(', '<'].includes(next.value)) names.push(token.value)
    }
    start = token.type === 'punctuation' && [';', ',', '{'].includes(token.value)
  }
  throw new Error(`the object type opened on line ${tokens[open]?.line} is not closed`)
}

/** The index of the token after a type's name and its type parameters: `=`, or -1. */
function afterTypeParameters(tokens: Token[], index: number): number {
  if (!is(tokens[index], 'punctuation', '<')) return index
  let angles = 0
  for (let at = index; at < tokens.length; at += 1) {
    if (is(tokens[at], 'punctuation', '<')) angles += 1
    else if (is(tokens[at], 'punctuation', '>') && --angles === 0) return at + 1
  }
  return -1
}

/** The modules the face re-exports: only `export * from './<module>.ts'`, and nothing else in code. */
function faceModules(repo: string): string[] {
  const tokens = tokensOf(repo, COMMONS_FACE)
  const modules: string[] = []
  for (let index = 0; index < tokens.length; index += 4) {
    const [exported, star, from, specifier] = tokens.slice(index, index + 4)
    const module = specifier?.type === 'string' ? MODULE.exec(specifier.value)?.[1] : undefined
    if (!is(exported, 'identifier', 'export') || !is(star, 'punctuation', '*') || !is(from, 'identifier', 'from') || !module) {
      throw new Error(`${COMMONS_FACE}: line ${tokens[index]?.line} is not "export * from './<module>.ts'"`)
    }
    modules.push(module)
  }
  return modules
}

/** Every name the commons face exports, in the face's order and then each module's: its kind, its module and, for an
 * object type, its members. A face line that is not `export * from './<module>.ts'`, an `export` that is not a
 * top-level `export type|function|class|const <name>`, or a name two modules export fails. */
export function commonsExports(repo: string): CommonsExport[] {
  const seen = new Map<string, string>()
  return faceModules(repo).flatMap(module => {
    const file = `${COMMONS_DIRECTORY}/${module}`
    const tokens = tokensOf(repo, file)
    const level = depths(tokens)
    return tokens.flatMap((token, index) => {
      if (!is(token, 'identifier', 'export')) return []
      const kind = tokens[index + 1]
      const name = tokens[index + 2]
      if (level[index] !== 0 || kind?.type !== 'identifier' || !KINDS.has(kind.value) || name?.type !== 'identifier' || !NAME.test(name.value)) {
        throw new Error(`${file}: line ${token.line} exports in a form the commons export table cannot read ` +
          '(only a top-level export type, function, class or const)')
      }
      const first = seen.get(name.value)
      if (first) throw new Error(`${file}: line ${token.line} exports ${name.value}, which ${first} exports too`)
      seen.set(name.value, file)
      let members: string[] = []
      if (kind.value === 'type') {
        const equals = afterTypeParameters(tokens, index + 3)
        if (equals >= 0 && is(tokens[equals], 'punctuation', '=') && is(tokens[equals + 1], 'punctuation', '{')) {
          members = membersFrom(tokens, level, equals + 1)
        }
      }
      return [{ name: name.value, kind: kind.value, module, members }]
    })
  })
}

/** The table: one row per exported name. Names, members and module files are identifiers and file names (checked by
 * the patterns above), so no cell needs escaping. */
export function exportsTable(entries: CommonsExport[]): string {
  if (!entries.length) throw new Error(`${COMMONS_FACE} exports nothing`)
  const code = (text: string) => `\`${text}\``
  return ['| Export | Kind | Module | Members |', '|---|---|---|---|',
    ...entries.map(({ name, kind, module, members }) => `| ${code(name)} | ${kind} | ${code(module)} | ${members.map(code).join(', ')} |`),
  ].join('\n')
}
