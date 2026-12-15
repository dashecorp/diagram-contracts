// Issue #198: compare live Markdown facts with their inputs and keep source locations out of prose.
// Docs kit (issue #296): the generators come from the repository (GeneratorSource), not from a file of the kit.
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { docsPages, markdownBody, maskCodeSpans, type DocsCheck } from './docs-check.ts'

/** What a repository hands the kit: its named generators (each takes the repository root and returns the block's
 * Markdown without a trailing newline), and the links to its own sources that may carry a line number. */
export type GeneratorSource = {
  generators: ReadonlyMap<string, (repo: string) => string>
  projectSourceLink: RegExp
}

const BLOCK_RULE = 'DOCS-generated'
const PROSE_RULE = 'DOCS-line-numbers'
const MARKER = /^ {0,3}<!-- (\/?)generated:([^\s<>]+) -->[ \t]*$/
const EXCEPTION = /^<!-- allow-line-number: [^\s].*? -->$/
const COMMENT = /<!--[\s\S]*?(?:-->|$)/g
const LOCATION = /(?:(?<![\w./\\-])[\w./\\-]+\.[a-z][\w-]*(?::|#L)\d+|\b(?:lines?|l\.)[ \t]+\d+)(?:[ \t]*[-\u2013][ \t]*L?\d+)?\b/gi

function blankComment(comment: string): string {
  return comment.replace(/[^\n]/g, ' ')
}

function proseProblems(lines: string[], { projectSourceLink }: GeneratorSource, report: (line: number, message: string) => void): void {
  const visible = maskCodeSpans(lines.join('\n')).replace(COMMENT, comment =>
    EXCEPTION.test(comment) ? ' <!-- allow-line-number --> ' : blankComment(comment))
  for (const [index, line] of visible.split('\n').entries()) {
    if (line.includes('<!-- allow-line-number -->')) continue
    // External source links may point at a pinned upstream revision.
    const local = line.replace(/https?:\/\/[^\s<>()]+/g, url =>
      projectSourceLink.test(url) ? url : '')
    for (const [location] of local.matchAll(LOCATION)) {
      report(index, `line number reference "${location}"; use a symbol or heading`)
    }
  }
}

/** Positive evidence for a claim: an opening marker alone cannot prove its contents were compared. */
export type GeneratedTarget = { name: string; matched: boolean }

type BlockScan = {
  /** Problems with the page's generated blocks, at 0-based line indexes. */
  problems: { index: number; message: string }[]
  /** Each stale block's content lines (between its markers) and what its generator writes now. */
  stale: { name: string; start: number; end: number; expected: string }[]
  /** The prose with every marker and block blanked, for the line-number check. */
  prose: string[]
  /** Kit 0.1.1 part 2 (issue #315): each block that names a command (one of `commands`) rather than a generator: its
   * name, the 1-based line of its opening marker and its text between the markers. Not compared here: the guide runner
   * runs the command in the Tests step and compares its output (guides.ts). */
  commands: { name: string; start: number; text: string }[]
}

/** The generated blocks of one page compared with their generators. `cache` keeps one output per generator. A
 * generator that throws is a problem of its block, not a crash, so one bad input does not hide the others. A block
 * whose name is one of `commands` (kit 0.1.1 part 2, issue #315: the names of the config's generatedCommands) and no
 * generator's is listed in `commands`, not compared; a name that is both is a problem. */
export function scanGeneratedBlocks(repo: string, text: string, { generators }: GeneratorSource, cache = new Map<string, string>(),
  commands: ReadonlySet<string> = new Set(), targets?: Map<number, GeneratedTarget>): BlockScan {
  const lines = text.split('\n')
  const prose = markdownBody(text)
  const markers = maskCodeSpans(prose.join('\n')).replace(COMMENT, comment =>
    MARKER.test(comment) ? comment : blankComment(comment)).split('\n')
  const problems: BlockScan['problems'] = []
  const stale: BlockScan['stale'] = []
  const commandBlocks: BlockScan['commands'] = []
  let open: { index: number; name: string } | undefined
  for (const [index, line] of markers.entries()) {
    if (line !== prose[index]) continue
    const [, closing, name] = MARKER.exec(line) ?? []
    if (!name) continue
    prose[index] = ''
    if (!closing) {
      targets?.set(index + 1, { name, matched: false })
      if (open) problems.push({ index: open.index, message: `unclosed generated block "${open.name}"` })
      open = { index, name }
      if (generators.has(name) && commands.has(name)) {
        problems.push({ index, message: `"${name}" names both a generator and a command of standard.generatedCommands` })
      } else if (!generators.has(name) && !commands.has(name)) problems.push({ index, message: `unknown generator "${name}"` })
      continue
    }
    if (open?.name !== name) {
      problems.push({ index, message: `unexpected closing marker for "${name}"` })
      continue
    }
    const start = open.index
    open = undefined
    prose.fill('', start, index)
    if (commands.has(name) && !generators.has(name)) {
      commandBlocks.push({ name, start: start + 1, text: lines.slice(start + 1, index).map(line => line.replace(/\r$/, '')).join('\n') })
      continue
    }
    const generate = generators.get(name)
    if (!generate) continue
    let expected = cache.get(name)
    if (expected === undefined) {
      try {
        expected = generate(repo)
      } catch (error) {
        problems.push({ index: start, message: `generator "${name}" failed: ${error instanceof Error ? error.message : String(error)}` })
        continue
      }
      cache.set(name, expected)
    }
    const actual = lines.slice(start + 1, index).map(line => line.replace(/\r$/, '')).join('\n')
    if (actual !== expected) stale.push({ name, start: start + 1, end: index, expected })
    else targets?.set(start + 1, { name, matched: true })
  }
  if (open) problems.push({ index: open.index, message: `unclosed generated block "${open.name}"` })
  return { problems, stale, prose, commands: commandBlocks }
}

/** The generated-blocks check on the page set; with `write`, stale blocks are written again first. Blocks of
 * `commands` (kit 0.1.1 part 2, issue #315) are known but neither compared nor written: the Tests step compares them. */
export function checkGeneratedBlocks(repo: string, source: GeneratorSource, write = false, commands: ReadonlySet<string> = new Set()): string[] {
  const problems: string[] = []
  const cache = new Map<string, string>()
  let edited = false
  for (const page of docsPages(repo)) {
    const file = path.join(repo, page)
    const text = readFileSync(file, 'utf8')
    const lines = text.split('\n')
    const scan = scanGeneratedBlocks(repo, text, source, cache, commands)
    const findings = scan.problems.map(({ index, message }) => ({ index, rule: BLOCK_RULE, message }))
    const edits: { start: number; end: number; content: string[] }[] = []
    for (const { name, start, end, expected } of scan.stale) {
      if (write) {
        const ending = lines[start - 1]?.endsWith('\r') ? '\r' : ''
        edits.push({ start, end, content: expected.split('\n').map(line => line + ending) })
      } else {
        findings.push({ index: start - 1, rule: BLOCK_RULE, message: `stale generated block "${name}"; run with --write` })
      }
    }
    proseProblems(scan.prose, source, (index, message) => findings.push({ index, rule: PROSE_RULE, message }))

    // Work back from the last block so an edit cannot shift the next range.
    for (const { start, end, content } of edits.reverse()) lines.splice(start, end - start, ...content)
    if (edits.length) {
      writeFileSync(file, lines.join('\n'))
      edited = true
    }
    for (const { index, rule, message } of findings.sort((a, b) => a.index - b.index)) {
      problems.push(`[${rule}] ${page}:${index + 1}: ${message}`)
    }
  }
  // A block can change the line numbers of later findings.
  return edited ? checkGeneratedBlocks(repo, source, false, commands) : problems
}

/** The check as a command with a repository's generators (its entry runs it with runDocsCheck), and the names of
 * blocks a command generates, which it leaves to the Tests step. */
export function generatedBlocksCheck(source: GeneratorSource, commands: ReadonlySet<string> = new Set()): DocsCheck {
  return {
    label: 'BLOCKS', summary: 'problem(s)', pages: repo => docsPages(repo),
    writable: true, check: (repo, write) => checkGeneratedBlocks(repo, source, write, commands),
  }
}
