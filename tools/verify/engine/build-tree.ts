// The tree walk NET-tree and JAVA-tree share (ADR 0005, ADR 0009): plain names, no link or special file, and a
// language's own refusal of a directory. The file rules stay with each language.
import { lstatSync, readdirSync } from 'node:fs'
import path from 'node:path'

export type TreeFinding = { rule: string; file: string; line: number; message: string }

// Review 4, R35, and review 5, R36: plain ASCII names only, so no name can carry a newline or a switch into a
// compiler response file. JavaScript's `$` without the m flag matches only at the very end.
export const SAFE_NAME = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/

/** D31's refusal of an unpinned dotfile, naming the pinned ones of the tree at `root`. */
export function dotfileAdvice(root: string, pinnedPaths: readonly string[]): string {
  const dotfiles = pinnedPaths.filter(file => file.split('/').at(-1)?.startsWith('.')).sort()
  if (dotfiles.length === 0) return `no dotfiles are allowed in ${root} (D31)`
  const list = new Intl.ListFormat('en').format(dotfiles)
  return dotfiles.length === 1 ? `the only dotfile in ${root} is the pinned ${list} (D31)` : `the only dotfiles in ${root} are the pinned ${list} (D31)`
}

export type TreeRules = {
  rule: string
  pinned: (file: string) => boolean
  dotfileAdvice: string
  /** Why the directory `file` (base name `name`) is refused, or null to walk into it. */
  directoryProblem: (file: string, name: string) => string | null
}

/** Every regular file beneath `root` (relative paths), with the findings of the names, links and directories. */
export function walkTree(root: string, rules: TreeRules, relative = '', files: string[] = [], findings: TreeFinding[] = []) {
  for (const entry of readdirSync(path.join(root, relative), { withFileTypes: true })) {
    const rel = relative === '' ? entry.name : `${relative}/${entry.name}`
    const stats = lstatSync(path.join(root, rel))
    if (!SAFE_NAME.test(entry.name) && !rules.pinned(rel)) {
      findings.push({
        rule: rules.rule,
        file: rel,
        line: 1,
        message: entry.name.startsWith('.')
          ? rules.dotfileAdvice
          : 'name not allowed: only A-Z a-z 0-9 _ . - (the VM refuses others, review R35)',
      })
    } else if (stats.isSymbolicLink() || !(stats.isFile() || stats.isDirectory())) {
      findings.push({ rule: rules.rule, file: rel, line: 1, message: 'not a regular file or directory' })
    } else if (stats.isDirectory()) {
      const problem = rules.directoryProblem(rel, entry.name)
      if (problem !== null) findings.push({ rule: rules.rule, file: rel, line: 1, message: problem })
      else walkTree(root, rules, rel, files, findings)
    } else {
      files.push(rel)
    }
  }
  return { files, findings }
}
