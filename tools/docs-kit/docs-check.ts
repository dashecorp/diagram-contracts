// Docs kit (milestone C, build step C1, issue #296): the Markdown reading and the command runner the kit's checks
// share. The page set comes from the repository's docs-kit.config.json (config.ts).
import { lstatSync, readdirSync } from 'node:fs'
import path from 'node:path'

import { CONFIG_FILE, kitConfig, pagesOf } from './config.ts'

export function markdownPages(repo: string, dir: string): string[] {
  const pages: string[] = []
  for (const entry of readdirSync(path.join(repo, dir), { withFileTypes: true })) {
    // Keep finding paths portable and stay within the docs tree by skipping symlinks.
    const relative = `${dir}/${entry.name}`
    if (entry.isDirectory()) pages.push(...markdownPages(repo, relative))
    else if (entry.isFile() && entry.name.endsWith('.md')) pages.push(relative)
  }
  return pages
}

export function entryAt(file: string) {
  try {
    return lstatSync(file)
  } catch (error) {
    if (error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) {
      return undefined
    }
    throw error
  }
}

type MarkdownFence = { info: string; start: number; end: number; closed: boolean; body: string[] }

export function scanMarkdown(text: string) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/)
  const frontmatterEnd = lines[0]?.trimEnd() === '---' ? lines.findIndex((line, i) => i > 0 && /^---[ \t]*$/.test(line)) : -1
  const fences: MarkdownFence[] = []
  let open: { marker: string; quoteDepth: number; fence: MarkdownFence } | undefined
  for (const [index, line] of lines.entries()) {
    if (index <= frontmatterEnd) continue
    if (!line.trim()) {
      open?.fence.body.push('')
      continue
    }
    const quote = /^(?: {0,3}>[ \t]?)+/.exec(line)?.[0] ?? ''
    const quoteDepth = quote.split('>').length - 1
    const content = line.slice(quote.length)
    if (open && quoteDepth < open.quoteDepth) {
      open.fence.end = index
      open = undefined
    }
    if (open) {
      const end = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(content)?.[1]
      if (quoteDepth === open.quoteDepth && end?.startsWith(open.marker)) {
        open.fence.end = index + 1
        open.fence.closed = true
        open = undefined
      } else {
        open.fence.body.push(content)
      }
      continue
    }
    const start = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(content)
    if (start?.[1] && (!start[1].startsWith('`') || !start[2]?.includes('`'))) {
      const fence = { info: start[2]?.trim() ?? '', start: index, end: lines.length, closed: false, body: [] }
      fences.push(fence)
      open = { marker: start[1], quoteDepth, fence }
    }
  }
  return { lines, frontmatterEnd, fences }
}

export function markdownBody(text: string): string[] {
  const { lines, frontmatterEnd, fences } = scanMarkdown(text)
  // Keep the blank lines left by skipped blocks so findings use the original line numbers.
  const prose = lines.map(line => line.trim() ? line : '')
  prose.fill('', 0, frontmatterEnd + 1)
  for (const { start, end } of fences) prose.fill('', start, end)
  return prose
}

export function escaped(text: string, index: number): boolean {
  let start = index
  while (text[start - 1] === '\\') start--
  return (index - start) % 2 === 1
}

export function maskCodeSpans(text: string): string {
  return text.replace(/[^\n]+(?:\n[^\n]+)*/g, paragraph => {
    const ticks = [...paragraph.matchAll(/`+/g)]
    const nextByLength = new Map<number, number>()
    const closing: (number | undefined)[] = []
    for (let i = ticks.length - 1; i >= 0; i--) {
      const length = ticks[i]?.[0].length ?? 0
      closing[i] = nextByLength.get(length)
      nextByLength.set(length, i)
    }
    let result = ''
    let offset = 0
    for (let i = 0; i < ticks.length; i++) {
      const open = ticks[i]
      const closeIndex = closing[i]
      if (!open || closeIndex === undefined || escaped(paragraph, open.index)) continue
      const close = ticks[closeIndex]
      if (!close) continue
      const end = close.index + close[0].length
      result += paragraph.slice(offset, open.index) + paragraph.slice(open.index, end).replace(/[^\n]/g, ' ')
      offset = end
      i = closeIndex
    }
    return result + paragraph.slice(offset)
  })
}

/** The pages the checks read, sorted: the config's page set and, with `allRootPages`, every Markdown file at the
 * repository root as well. */
export function docsPages(repo: string, allRootPages = false): string[] {
  const { pages } = kitConfig(repo)
  return pagesOf(repo, allRootPages ? { include: [...pages.include, '*.md'], exclude: pages.exclude } : pages)
}

type DocsFindings = {
  problems: string[]
  reportOnly: { findings: string[]; summary: string }
}

/** One check as a command: its label and rule on each finding line, the summary of its count line, its modes, and
 * the pages it reads (counted on the command's first line). `pageSet` names the pages of a check that does not read
 * the config's page set (build step C2, review of PR #297, L-b), so its count line does not claim the config's. */
export type DocsCheck = {
  label: string
  pages: (repo: string) => string[]
  pageSet?: string
  rule?: string
  summary: string
  writable?: true
  json?: (repo: string) => unknown
  check: (repo: string, write: boolean) => string[] | DocsFindings
}

/** Where a command runs: the repository root, which the command (its entry) names itself, since only it knows where
 * it lies in the repository; and the entry's own file (`import.meta.filename`) for its usage line. */
export type DocsCommand = { repo: string; entry: string }

/** Runs a check as a command. The arguments are read first, so misuse exits 2 whatever the pages (review of PR #297,
 * L-c). Then, before the check (and before `--json`), it fails (exit 1) when the repository's page set matches no page
 * and the config does not allow that, so a missing config or a wrong root cannot pass by checking nothing. `args` are
 * the command's own arguments: the process's by default, none when the kit's `report` command runs the check (build
 * step C4, issue #302). */
export function runDocsCheck({ repo, entry }: DocsCommand, { label, rule, summary, writable, json, pages, pageSet, check }: DocsCheck,
  args: readonly string[] = process.argv.slice(2)): void {
  const asJson = json !== undefined && args.length === 1 && args[0] === '--json'
  const fail = args.length === 1 && args[0] === '--fail'
  const write = writable === true && args.length === 1 && args[0] === '--write'
  const report = args.length === 0 || (writable === true && args.length === 1 && args[0] === '--check')
  if (!asJson && !report && !fail && !write) {
    // Exit 2 distinguishes command misuse from findings.
    const options = writable ? ['--check', '--fail', '--write'] : ['--fail']
    if (json) options.push('--json')
    console.log(`Usage: node ${path.relative(repo, entry).split(path.sep).join('/')} [${options.join(' | ')}]`)
    process.exitCode = 2
    return
  }
  const config = kitConfig(repo)
  const source = config.source === 'config' ? CONFIG_FILE : `the default page set (no ${CONFIG_FILE})`
  if (!config.pages.allowEmpty && docsPages(repo).length === 0) {
    const message = `${label}: the page set from ${source} matches no page in ${repo}; set "allowEmpty": true in ${CONFIG_FILE} if that is meant`
    console.log(message)
    process.exitCode = 1
    return
  }
  if (asJson && json) {
    console.log(JSON.stringify(json(repo)))
    return
  }

  console.log(`${label}: reads ${pages(repo).length} page(s); ${pageSet ?? `page set from ${source}`}`)
  const result = check(repo, write)
  const { problems, reportOnly } = Array.isArray(result) ? { problems: result, reportOnly: undefined } : result
  const prefix = rule ? `${label} [${rule}]` : label
  for (const problem of problems) console.log(`${prefix} ${problem}`)
  const counts = `${label}: ${problems.length} ${summary}`
  if (reportOnly) {
    for (const finding of reportOnly.findings) console.log(`${prefix} ${finding}`)
    console.log(`${counts}, ${reportOnly.findings.length} ${reportOnly.summary} (report-only)`)
  } else {
    console.log(`${counts}${report ? ' (report-only)' : ''}`)
  }
  process.exitCode = !report && problems.length > 0 ? 1 : 0
}
