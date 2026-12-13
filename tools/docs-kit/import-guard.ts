// Docs kit (milestone C, build step C1, issue #296): the kit imports nothing outside its own folder, so a copy of the
// folder is the whole kit. Every import specifier of every kit file is read with a small tokenizer (comments, strings,
// template literals and regular expression literals are skipped, so text that only looks like an import is not one):
// a static `import ... from`, a bare `import '...'`, an `export ... from` and a dynamic `import(...)`. Each must be a
// string literal naming a `node:` built-in or an existing file inside the kit. A dynamic `import()` of anything but a
// string literal fails, as does `require(...)`, because neither can be read here. Because a named file must exist, a
// module that catches a failed `import()` and goes on cannot hide a missing file. A name that loads modules at run
// time without an import (`getBuiltinModule`, `createRequire`) fails too.
//
// One exception, build step C4 (issue #302; the plan's section 4, "the kit must load only the one path its config
// names"): the kit's command, docs-kit.ts, holds exactly one `import(pluginUrl)`, which loads the repository's plugin
// module after config.ts and docs-kit.ts have checked it is a regular file inside the repository (PLUGIN_IMPORT). Any
// other non-literal import(), a second one in docs-kit.ts, or one in another kit file still fails.
//
// This is a syntax check of the kit's own source, not a runtime boundary: it reads the files and runs nothing, and
// code that builds a loader some other way is not seen. Where JavaScript's grammar is ambiguous (a `/` after `)` or
// `}`) it follows the usual rule: after the `)` of `if`, `for`, `while` or `with` a `/` starts a regular expression,
// after any other `)` or a `}` it divides. A file it cannot read to the end fails. In the pilot, the TypeScript-based
// scanner of tools/verify/production-dependencies.test.ts cross-checks the same rule. Plain Node, no package (ADR 0002).
import { lstatSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

/** A token; `control` marks the `)` that closes the condition of `if`, `for`, `while` or `with`. */
type Token = { kind: 'name' | 'string' | 'template' | 'punct'; text: string; line: number; control?: true }

/** One specifier: the literal text, or undefined when the specifier is not a string literal. A `loader` is a name that
 * loads modules without an import (its text is the name). */
export type Specifier = { line: number; kind: 'static' | 'dynamic' | 'require' | 'loader'; value: string | undefined; argument?: string }

/** The one import() whose specifier is not a literal: in this kit file, with exactly this name as its argument. */
export const PLUGIN_IMPORT = { file: 'docs-kit.ts', argument: 'pluginUrl' } as const

// One string, split, so this file holds no string that is a loader's name itself (see importSpecifiers).
const LOADERS = new Set('getBuiltinModule createRequire'.split(' '))

/** Security review S1 (issue #304, finding L1): the built-ins a kit file may import, an allowlist rather than a
 * denylist, so `node:vm`, `node:worker_threads` or `node:inspector` cannot come in unseen. Only the guide runner and
 * the scope command start a process (`node:child_process`). The kit's own tests, which are not shipped, may also use
 * the test runner, assertions and child processes. */
const BUILTINS: readonly string[] = ['node:crypto', 'node:fs', 'node:os', 'node:path', 'node:url', 'node:util']
const PROCESS_FILES: readonly string[] = ['guides.ts', 'scope.ts']
const TEST_BUILTINS: readonly string[] = ['node:assert/strict', 'node:child_process', 'node:test']

/** The built-ins `file` (relative to the kit) may import. */
function builtinsOf(file: string): string[] {
  const extra = file.endsWith('.test.ts') ? TEST_BUILTINS : PROCESS_FILES.includes(file) ? ['node:child_process'] : []
  return [...BUILTINS, ...extra].sort()
}
const builtinAllowed = (file: string, value: string): boolean => builtinsOf(file).includes(value)
const CONTROL = new Set(['if', 'for', 'while', 'with'])

// A number reads as a name too, so a `/` after it divides.
const NAME_START = /[\w$]/
const NAME_PART = /[\w$]/
// After these, a `/` starts a regular expression literal, not a division.
const REGEX_AFTER_NAMES = new Set(['return', 'typeof', 'case', 'do', 'else', 'in', 'of', 'new', 'delete', 'void', 'throw', 'yield', 'await', 'instanceof'])

class Reader {
  readonly tokens: Token[] = []
  /** For each open `(`, whether it opens the condition of a CONTROL keyword. */
  readonly parens: boolean[] = []
  readonly text: string
  readonly file: string
  index = 0
  line = 1
  constructor(text: string, file: string) {
    this.text = text
    this.file = file
  }

  fail(message: string): never {
    throw new Error(`${this.file}:${this.line}: ${message}`)
  }

  regexAllowed(): boolean {
    const last = this.tokens[this.tokens.length - 1]
    if (!last) return true
    if (last.kind === 'name') return REGEX_AFTER_NAMES.has(last.text)
    if (last.kind === 'punct' && last.text === ')') return last.control === true
    if (last.kind === 'punct') return ![']', '}'].includes(last.text)
    return false
  }

  /** Reads tokens until the end of the text, or until a `}` that closes a template literal's `${` when `nested`. */
  readCode(nested: boolean): void {
    let depth = 0
    while (this.index < this.text.length) {
      const char = this.text[this.index] ?? ''
      const next = this.text[this.index + 1] ?? ''
      if (char === '\n') {
        this.line++
        this.index++
      } else if (/\s/.test(char)) {
        this.index++
      } else if (char === '/' && next === '/') {
        while (this.index < this.text.length && this.text[this.index] !== '\n') this.index++
      } else if (char === '/' && next === '*') {
        const end = this.text.indexOf('*/', this.index + 2)
        if (end < 0) this.fail('unclosed comment')
        this.line += this.text.slice(this.index, end).split('\n').length - 1
        this.index = end + 2
      } else if (char === '\'' || char === '"') {
        this.readString(char)
      } else if (char === '`') {
        this.readTemplate()
      } else if (char === '/' && this.regexAllowed()) {
        this.readRegex()
      } else if (NAME_START.test(char)) {
        const start = this.index
        while (this.index < this.text.length && NAME_PART.test(this.text[this.index] ?? '')) this.index++
        this.tokens.push({ kind: 'name', text: this.text.slice(start, this.index), line: this.line })
      } else {
        if (nested && char === '}' && depth === 0) {
          this.index++
          return
        }
        if (char === '{') depth++
        if (char === '}') depth--
        const before = this.tokens[this.tokens.length - 1]
        const token: Token = { kind: 'punct', text: char, line: this.line }
        if (char === '(') this.parens.push(before?.kind === 'name' && CONTROL.has(before.text))
        if (char === ')' && this.parens.pop() === true) token.control = true
        this.tokens.push(token)
        this.index++
      }
    }
    if (nested) this.fail('unclosed template literal')
  }

  readString(quote: string): void {
    const line = this.line
    let value = ''
    this.index++
    for (;;) {
      const char = this.text[this.index]
      if (char === undefined || char === '\n') this.fail('unclosed string')
      this.index++
      if (char === quote) break
      if (char === '\\') {
        const escaped = this.text[this.index] ?? ''
        if (escaped === '\n') this.line++
        value += escaped
        this.index++
      } else {
        value += char
      }
    }
    this.tokens.push({ kind: 'string', text: value, line })
  }

  readTemplate(): void {
    const line = this.line
    this.index++
    for (;;) {
      const char = this.text[this.index]
      if (char === undefined) this.fail('unclosed template literal')
      this.index++
      if (char === '`') break
      if (char === '\n') this.line++
      if (char === '\\') {
        this.index++
      } else if (char === '$' && this.text[this.index] === '{') {
        this.index++
        this.readCode(true)
      }
    }
    this.tokens.push({ kind: 'template', text: '', line })
  }

  readRegex(): void {
    let inClass = false
    this.index++
    for (;;) {
      const char = this.text[this.index]
      if (char === undefined || char === '\n') this.fail('unclosed regular expression')
      this.index++
      if (char === '\\') this.index++
      else if (char === '[') inClass = true
      else if (char === ']') inClass = false
      else if (char === '/' && !inClass) break
    }
    while (NAME_PART.test(this.text[this.index] ?? '')) this.index++
    this.tokens.push({ kind: 'punct', text: '/regex/', line: this.line })
  }
}

/** The tokens of a TypeScript file's code, comments left out. */
function tokensOf(text: string, file: string): Token[] {
  const reader = new Reader(text, file)
  reader.readCode(false)
  return reader.tokens
}

/** Every import specifier of a file, in source order. */
export function importSpecifiers(text: string, file = 'input'): Specifier[] {
  const tokens = tokensOf(text, file)
  const specifiers: Specifier[] = []
  for (const [index, token] of tokens.entries()) {
    const before = tokens[index - 1]
    const next = tokens[index + 1]
    // Security review S1 (finding L1): a property read by a string with a loader's name (`process['getBuiltinModule']`)
    // counts as the name.
    const indexed = token.kind === 'string' && before?.kind === 'punct' && before.text === '['
    if ((token.kind === 'name' || indexed) && LOADERS.has(token.text)) {
      specifiers.push({ line: token.line, kind: 'loader', value: token.text })
      continue
    }
    if (token.kind !== 'name' || (before?.kind === 'punct' && before.text === '.')) continue
    const literal = next?.kind === 'string' ? next.text : undefined
    if (token.text === 'from' && next?.kind === 'string') {
      specifiers.push({ line: token.line, kind: 'static', value: literal })
    } else if (token.text === 'import' && next?.kind === 'string') {
      specifiers.push({ line: token.line, kind: 'static', value: literal })
    } else if ((token.text === 'import' || token.text === 'require') && next?.kind === 'punct' && next.text === '(') {
      const argument = tokens[index + 2]
      const after = tokens[index + 3]
      const plain = argument?.kind === 'string' && after?.kind === 'punct' && (after.text === ')' || after.text === ',')
      const named = argument?.kind === 'name' && after?.kind === 'punct' && after.text === ')' ? { argument: argument.text } : {}
      specifiers.push({ line: token.line, kind: token.text === 'import' ? 'dynamic' : 'require', value: plain ? argument.text : undefined, ...named })
    }
  }
  return specifiers
}

function regularFile(file: string): boolean {
  try {
    return lstatSync(file).isFile()
  } catch (error) {
    if (error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) return false
    throw error
  }
}

/** Why a specifier of `file` (a path relative to the kit) leaves the kit, or undefined when it stays inside. */
function specifierProblem(kit: string, file: string, specifier: Specifier): string | undefined {
  const { kind, value } = specifier
  if (kind === 'require') return 'require() is not allowed in the kit; use a static import'
  if (kind === 'loader') return `${value ?? ''} loads modules at run time; the kit uses static imports only`
  if (value === undefined) return 'an import() whose specifier is not a string literal cannot be checked'
  if (value.startsWith('node:')) {
    if (value === 'node:module') return 'node:module can load code outside the kit'
    return builtinAllowed(file, value) ? undefined : `${value} is not a built-in this kit file may import (${builtinsOf(file).join(', ')})`
  }
  if (!value.startsWith('./') && !value.startsWith('../')) return `"${value}" is a package or a path outside the kit`
  const target = path.resolve(kit, path.dirname(file), value)
  const relative = path.relative(kit, target)
  if (relative.startsWith('..') || path.isAbsolute(relative)) return `"${value}" leaves the kit folder`
  if (!regularFile(target)) return `"${value}" names no file in the kit`
  return undefined
}

/** Every file in the kit folder, relative and `/`-separated; a symlink or a non-TypeScript source is a problem. */
function kitFiles(kit: string, dir = ''): { files: string[]; problems: string[] } {
  const files: string[] = []
  const problems: string[] = []
  for (const entry of readdirSync(path.join(kit, dir), { withFileTypes: true })) {
    const relative = dir ? `${dir}/${entry.name}` : entry.name
    if (entry.isDirectory()) {
      const inner = kitFiles(kit, relative)
      files.push(...inner.files)
      problems.push(...inner.problems)
    } else if (!entry.isFile()) {
      problems.push(`${relative}: not a regular file`)
    } else if (/\.(?:[cm]?js|[cm]ts|tsx|jsx)$/.test(entry.name)) {
      problems.push(`${relative}: the kit's code is .ts files only`)
    } else {
      files.push(relative)
    }
  }
  return { files, problems }
}

/** Every import of every kit file that leaves the kit, as `<file>:<line>: <problem>`; empty when none does. */
export function importProblems(kit: string): string[] {
  const { files, problems } = kitFiles(kit)
  for (const file of files.filter(name => name.endsWith('.ts')).sort()) {
    let pluginImports = 0
    let specifiers: Specifier[]
    try {
      specifiers = importSpecifiers(readFileSync(path.join(kit, file), 'utf8'), file)
    } catch (error) {
      problems.push(`${file}: cannot be read: ${error instanceof Error ? error.message : String(error)}`)
      continue
    }
    for (const specifier of specifiers) {
      if (file === PLUGIN_IMPORT.file && specifier.kind === 'dynamic' && specifier.value === undefined &&
        specifier.argument === PLUGIN_IMPORT.argument && pluginImports++ === 0) continue
      const problem = specifierProblem(kit, file, specifier)
      if (problem) problems.push(`${file}:${specifier.line}: ${problem}`)
    }
  }
  return problems
}
