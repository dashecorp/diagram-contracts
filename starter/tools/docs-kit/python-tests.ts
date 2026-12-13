// Docs kit 0.1.1 part 1 (issue #312): a verified-by marker may name a Python unittest test, `<file> > <Class>.<method>`.
// The kit never runs Python. It reads the named file as text, as it reads a `.test.ts` file (standard.ts, definesTest):
// the file lies under a root and matches a file name pattern the config gives (StandardSettings.pythonTests), and it
// defines that class at the top level with that test method directly in its body, neither marked skipped nor expected
// to fail. In CI the evidence step then requires the test passed in the JUnit report the repository's own Python runner
// writes, keyed by its `file`, `classname` and `name` (evidence.ts). Plain Node, no package (ADR 0002).
import { posix } from 'node:path'

import { entersNever, NEVER_ENTERED, pathMatches, type PythonTests } from './config.ts'

/** A marker's target that is a Python test: a `.py` file, ` > `, a title. Anything else is left to the other forms. */
const PYTHON_TARGET = /^(\S+\.py) > (\S.*)$/
/** A Python test title: a class name, `.`, a method name unittest runs (it starts with `test`). */
const PYTHON_TITLE = /^([A-Za-z_][A-Za-z0-9_]*)\.(test[A-Za-z0-9_]*)$/
/** One path segment, as config.ts reads one: letters, digits, `.`, `_` and `-`, never ending in `.`. */
const SEGMENT = /^[A-Za-z0-9._-]*[A-Za-z0-9_-]$/
/** A decorator that keeps unittest from counting a test as passed. */
const NOT_RUN = /\b(?:skip|skipIf|skipUnless|expectedFailure)\b/

/** A marker target read as a Python test: undefined when it is not one (no `.py` file before ` > `); otherwise the
 * file and title, or why the marker cannot name it. Path rules as for a `.test.ts` file and the config's paths: in
 * normal form (no `.` or `..` segment, no `//`), every segment a plain name without a trailing dot, never through
 * node_modules, .git or .github in any letter case, never under a `fixtures` folder, its first folder a configured
 * root and its file name a configured pattern. */
export function pythonTarget(target: string, settings: PythonTests | undefined):
  { file: string; className: string; method: string } | { problem: string } | undefined {
  const [, file = '', title = ''] = PYTHON_TARGET.exec(target) ?? []
  if (!file) return undefined
  if (!settings) return { problem: `a verified-by marker names a Python test, which needs standard.pythonTests in docs-kit.config.json: ${target}` }
  const segments = file.split('/')
  if (posix.normalize(file) !== file || file.startsWith('/') || !segments.every(segment => SEGMENT.test(segment))) {
    return { problem: `a Python test file is a relative path in normal form, each segment a plain name: ${file}` }
  }
  if (entersNever(file)) return { problem: `a Python test file is never under ${NEVER_ENTERED.join(', ')}: ${file}` }
  if (segments.some(segment => segment.toLowerCase() === 'fixtures')) return { problem: `a Python test file is never under a fixtures folder: ${file}` }
  if (segments.length < 2 || !settings.roots.includes(segments[0] ?? '')) {
    return { problem: `a Python test file lies under ${settings.roots.map(root => `${root}/`).join(', ')} (standard.pythonTests.roots): ${file}` }
  }
  const name = segments.at(-1) ?? ''
  if (!settings.files.some(pattern => pathMatches(pattern, name))) {
    return { problem: `a Python test file's name matches ${settings.files.join(', ')} (standard.pythonTests.files): ${file}` }
  }
  const [, className = '', method = ''] = PYTHON_TITLE.exec(title) ?? []
  if (!className) return { problem: `a Python test is named <Class>.<method>, the method starting with test: ${target}` }
  return { file, className, method }
}

/** The source with the inside of every string literal and every comment blanked, line breaks kept, so a `class` or
 * `def` written in a docstring or a comment is not read as code. Prefixes (`r`, `b`, `f` ...) stay as code; a backslash
 * escapes the next character, as it keeps a quote from closing even a raw string. */
export function pythonCode(source: string): string {
  const blank = (text: string) => text.replace(/[^\n]/g, ' ')
  let code = ''
  let index = 0
  while (index < source.length) {
    const char = source[index] ?? ''
    if (char === '#') {
      const close = source.indexOf('\n', index)
      const stop = close < 0 ? source.length : close
      code += blank(source.slice(index, stop))
      index = stop
    } else if (char === "'" || char === '"') {
      const quote = source.startsWith(char.repeat(3), index) ? char.repeat(3) : char
      let end = index + quote.length
      while (end < source.length && !source.startsWith(quote, end) && (quote.length === 3 || source[end] !== '\n')) {
        end += source[end] === '\\' ? 2 : 1
      }
      const close = source.startsWith(quote, end) ? quote : ''
      code += quote + blank(source.slice(index + quote.length, Math.min(end, source.length))) + close
      index = Math.min(end, source.length) + close.length
    } else {
      code += char
      index++
    }
  }
  return code
}

/** Whether the decorators right above `at` hold one that keeps the test from running. A decorator starts with `@` at
 * `indent` and may run on over the lines its open brackets span (`@unittest.skip(`, its reason, then `)`). Walking up
 * from `at`, a line at `indent` that is no `@` line and opens with no closing bracket, a line less indented, or a blank
 * line ends the decorators; an `@` line counts with the lines below it when its brackets stay open until the last of
 * them closes them. Strings and comments are blanked already, so their brackets do not count. A decorator read
 * through a name (`S = unittest.skip('x')`, then `@S`) is not seen: see pythonTestProblem. */
function notRunAbove(lines: readonly string[], at: number, indent: string): boolean {
  let start = at
  for (let index = at - 1; index >= 0; index--) {
    const line = lines[index] ?? ''
    if (!line.trim()) return false
    if (!line.startsWith(indent + '@')) {
      const deeper = line.startsWith(indent) && /^[ \t]/.test(line.slice(indent.length))
      if (!deeper && !/^[)\]}]/.test(line.trimStart())) return false
      continue
    }
    let depth = 0
    for (const [offset, text] of lines.slice(index, start).entries()) {
      if (offset > 0 && depth <= 0) return false
      for (const char of text) depth += '([{'.includes(char) ? 1 : ')]}'.includes(char) ? -1 : 0
    }
    if (depth !== 0) return false
    if (NOT_RUN.test(lines.slice(index, start).join('\n'))) return true
    start = index
  }
  return false
}

/** Why `source` does not define the test `<className>.<method>` as unittest runs it, or undefined when it does:
 * exactly one top-level `class <className>`, and in its body, at the body's own indent, a `def <method>(` (or `async
 * def`; the last one counts, as in Python). Neither the class nor the method may carry a skip or expectedFailure
 * decorator. A method the class inherits is not defined here, so a marker names the class that defines it.
 * This is a static pre-check that the test exists, not proof that it runs: a skip applied through a name (`@S`), a
 * later `test_x = None` or `del test_x`, or a skip inside the method passes here. The evidence step is the proof: it
 * requires the test passed in the run's JUnit report. */
export function pythonTestProblem(source: string, className: string, method: string): string | undefined {
  const lines = pythonCode(source.replace(/^\uFEFF/, '')).split(/\r?\n/)
  const header = new RegExp(`^class[ \\t]+${className}[ \\t]*[(:]`)
  const classes = lines.flatMap((line, index) => header.test(line) ? [index] : [])
  if (classes.length !== 1) return classes.length ? `defines class ${className} more than once` : `defines no top-level class ${className}`
  const start = classes[0] ?? 0
  if (notRunAbove(lines, start, '')) return `class ${className} is marked skipped or expected to fail`
  let end = start + 1
  while (end < lines.length && (!(lines[end] ?? '').trim() || /^[ \t]/.test(lines[end] ?? ''))) end++
  const body = lines.slice(start + 1, end)
  const indent = /^([ \t]+)\S/.exec(body.find(line => line.trim()) ?? '')?.[1]
  if (indent === undefined) return `class ${className} has no body`
  const def = new RegExp(`^${indent}(?:async[ \\t]+)?def[ \\t]+${method}[ \\t]*\\(`)
  const found = body.flatMap((line, index) => def.test(line) ? [index] : []).at(-1)
  if (found === undefined) return `class ${className} defines no method ${method} in its own body`
  if (notRunAbove(body, found, indent)) return `${className}.${method} is marked skipped or expected to fail`
  return undefined
}
