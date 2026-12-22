// Issue #424: this repository's links and anchors check. The check itself is the docs kit's (../docs-kit/links.ts,
// issue #296); here it reads more than the kit's page set. People and the brain site also read the brain pages and the
// root pages the page set does not hold, and a link written there was held by nothing (a brain record's link only for
// its file, never for its heading). So this check reads the page set, every other Markdown page at the repository root
// and every page under brain/, for files and heading anchors alike. docs-checks.ts runs it as its link check, so the
// docs checks step fails on a finding. links.ts stays the kit's check over the page set alone: the starter copies it.
// Plain Node, no package (ADR 0002).
import path from 'node:path'

import { CONFIG_FILE, kitConfig } from '../docs-kit/config.ts'
import { docsPages, entryAt, markdownPages, runDocsCheck, type DocsCheck } from '../docs-kit/docs-check.ts'
import { linkProblems, linksCheck as kitLinksCheck } from '../docs-kit/links.ts'

/** Folders outside the page set whose Markdown pages the link check also reads. */
export const LINKED_FOLDERS: readonly string[] = ['brain']

/** The pages the link check reads here, each once, sorted: the kit's page set, every Markdown page at the repository
 * root and every page under a linked folder. A folder that is missing or a symbolic link adds nothing. */
export function linkedPages(repo: string): string[] {
  const pages = new Set(docsPages(repo, true))
  for (const folder of LINKED_FOLDERS) {
    if (entryAt(path.join(repo, folder))?.isDirectory()) for (const page of markdownPages(repo, folder)) pages.add(page)
  }
  return [...pages].sort()
}

/** Broken local destinations in the linked pages, reported in path and source order. */
export function checkLinks(repo: string): string[] {
  return linkProblems(repo, linkedPages(repo)).map(({ page, line, target, problem }) => `${page}:${line}: ${target}: ${problem}`)
}

/** The check as a command for `repo`: the kit's label, rule and summary, with this repository's pages. Its first line
 * names them, so the count does not claim the page set alone. */
export function linksCheck(repo: string): DocsCheck {
  const source = kitConfig(repo).source === 'config' ? CONFIG_FILE : `the default page set (no ${CONFIG_FILE})`
  return {
    ...kitLinksCheck, pages: linkedPages, check: checkLinks,
    pageSet: `page set from ${source}, the other root pages and ${LINKED_FOLDERS.map(folder => `${folder}/`).join(', ')}`,
  }
}

// The repository root is two folders up from this command; the kit takes it from here, not from its own place.
if (import.meta.main) {
  const repo = path.resolve(import.meta.dirname, '../..')
  runDocsCheck({ repo, entry: import.meta.filename }, linksCheck(repo))
}
