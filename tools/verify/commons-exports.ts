// Docs Standard slice 4d (issue #278; claude-3 docs/plans/2026-12-11-docs-standard-slice3.md, section 5): the export
// table of docs/runtime.md, read from the Node commons face apps/node/src/commons/index.ts. The face may only re-export
// whole modules (`export * from './<module>.ts'`). Each module's top-level `export` lines are read one by one, and any
// export form this reader does not know fails the generator, so the table cannot silently leave out a name.
// Plain Node, no package (ADR 0002).
import { readFileSync } from 'node:fs'
import path from 'node:path'

export const COMMONS_DIRECTORY = 'apps/node/src/commons'
export const COMMONS_FACE = `${COMMONS_DIRECTORY}/index.ts`
/** The generated block on docs/runtime.md that holds the table. */
export const EXPORTS_BLOCK = 'commons-exports'

export type CommonsExport = { name: string; kind: string; module: string; members: string[] }

const RE_EXPORT = /^export \* from '\.\/([a-z][a-z0-9-]*\.ts)'$/
const DECLARATION = /^export (type|function|class|const) ([A-Za-z_$][\w$]*)(?![\w$])/
/** A member of an object type: a line indented by exactly two spaces, `name:`, `name?:`, `name(` or `name<`. */
const MEMBER = /^ {2}(?:readonly )?([A-Za-z_$][\w$]*)\??[(:<]/

function linesOf(repo: string, file: string): string[] {
  return readFileSync(path.join(repo, file), 'utf8').split(/\r?\n/)
}

/** The member names of `export type X = {` at `start`, in order, up to its closing `}`; none for any other type. */
function membersAt(lines: string[], start: number, label: string): string[] {
  if (!(lines[start] ?? '').trimEnd().endsWith('= {')) return []
  const names: string[] = []
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith('}')) return names
    const name = MEMBER.exec(line)?.[1]
    if (name) names.push(name)
  }
  throw new Error(`${label}: the object type is not closed by a "}" at the start of a line`)
}

/** Every name the commons face exports, in the face's order and then each module's: its kind, its module and, for an
 * object type, its members. A face line that is not `export * from './<module>.ts'`, an export form other than
 * `export type|function|class|const <name>`, or a name two modules export fails. */
export function commonsExports(repo: string): CommonsExport[] {
  const seen = new Map<string, string>()
  return linesOf(repo, COMMONS_FACE).flatMap((line, index) => {
    if (!line.trim()) return []
    const module = RE_EXPORT.exec(line)?.[1]
    if (!module) throw new Error(`${COMMONS_FACE}: line ${index + 1} is not "export * from './<module>.ts'"`)
    const file = `${COMMONS_DIRECTORY}/${module}`
    const lines = linesOf(repo, file)
    return lines.flatMap((text, at) => {
      if (!/^export\b/.test(text)) return []
      const [, kind, name] = DECLARATION.exec(text) ?? []
      if (!kind || !name) throw new Error(`${file}: line ${at + 1} exports in a form the commons export table cannot read: ${text.trim()}`)
      const first = seen.get(name)
      if (first) throw new Error(`${file}: line ${at + 1} exports ${name}, which ${first} exports too`)
      seen.set(name, file)
      return [{ name, kind, module, members: kind === 'type' ? membersAt(lines, at, `${file}: line ${at + 1}`) : [] }]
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
