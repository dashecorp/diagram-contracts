// Docs kit build step C4 (issue #302; claude-3 docs/plans/2026-12-12-docs-standard-kit.md, section 3.2): the kit's
// version and its lock, modelled on the brain-site kit's kit.lock and manifest. The kit folder holds two files of its
// own besides its code:
//
// - docs-kit.sha256, the manifest: one line `<SHA-256 of the file's bytes>  <path>` per file of the kit, sorted by
//   path, as `sha256sum --check` reads it from inside the folder;
// - docs-kit.lock, JSON: the kit's name, its version, the SHA-256 of the manifest's bytes (the tree), and where the
//   copy came from (`source`, a GitHub repository, and `commit`, the commit it was copied at; null in the canonical
//   copy, which is no copy).
//
// The files of the kit are every regular file of its folder except the lock and the manifest themselves, the kit's
// own tests (`*.test.ts`) and their fixtures (the top-level `fixtures/` folder): those stay in the canonical copy and
// are not shipped. A symbolic link or any other entry that is not a regular file or a folder fails the check.
// `lock check` holds the folder to both files and the version below; a copy cannot be trusted to check itself, so a
// consumer can also check its copy with `sha256sum --check docs-kit.sha256` from inside the folder (README). Plain
// Node, no package (ADR 0002).
import { createHash } from 'node:crypto'
import { lstatSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { parseJson } from './config.ts'

/** The kit's name, as its lock records it. */
export const KIT_NAME = 'docs-kit'
/** The kit's version, printed by every command and recorded in its lock. */
export const KIT_VERSION = '0.1.0'
/** The repository of the canonical copy. */
export const CANONICAL_SOURCE = 'dashecorp/diagram-contracts'
/** The lock's and the manifest's file names, inside the kit folder. */
export const LOCK_FILE = 'docs-kit.lock'
export const MANIFEST_FILE = 'docs-kit.sha256'

/** The lock as docs-kit.lock holds it. */
export type KitLock = { kit: string; version: string; sha256: string; source: string; commit: string | null }

const LOCK_KEYS = ['kit', 'version', 'sha256', 'source', 'commit']
const SHA256 = /^[0-9a-f]{64}$/
const COMMIT = /^[0-9a-f]{40}$/
const REPOSITORY = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/

const sha256 = (data: Uint8Array | string): string => createHash('sha256').update(data).digest('hex')

/** Whether a kit file (relative, `/`-separated) is left out of the lock: the lock and manifest, a test, a fixture. */
export function unlocked(file: string): boolean {
  return file === LOCK_FILE || file === MANIFEST_FILE || file.endsWith('.test.ts') || file.startsWith('fixtures/')
}

/** The kit's locked files, relative and sorted by path (code unit order), and the entries that may not be in a kit. */
export function lockedFiles(kit: string): { files: string[]; problems: string[]; unshipped: string[] } {
  const files: string[] = []
  const problems: string[] = []
  const unshipped: string[] = []
  const walk = (dir: string): void => {
    for (const name of readdirSync(path.join(kit, dir))) {
      const relative = dir ? `${dir}/${name}` : name
      const entry = lstatSync(path.join(kit, relative))
      if (entry.isDirectory()) walk(relative)
      else if (!entry.isFile()) problems.push(`${relative}: not a regular file (a kit holds files and folders only)`)
      else if (!unlocked(relative)) files.push(relative)
      else if (relative !== LOCK_FILE && relative !== MANIFEST_FILE) unshipped.push(relative)
    }
  }
  walk('')
  const byPath = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0
  return { files: files.sort(byPath), problems, unshipped: unshipped.sort(byPath) }
}

/** The manifest of the kit's files as they are now. */
export function manifestOf(kit: string, files: readonly string[] = lockedFiles(kit).files): string {
  return files.map(file => `${sha256(readFileSync(path.join(kit, file)))}  ${file}\n`).join('')
}

/** The lock file's text for a manifest, with the source and commit given. */
export function lockText(manifest: string, source: string, commit: string | null): string {
  const lock: KitLock = { kit: KIT_NAME, version: KIT_VERSION, sha256: sha256(manifest), source, commit }
  return JSON.stringify(lock, null, 2) + '\n'
}

/** The kit's lock file, read and checked for its form; a string says why it cannot be read. */
export function readLock(kit: string): KitLock | string {
  let value: unknown
  try {
    value = parseJson(readFileSync(path.join(kit, LOCK_FILE), 'utf8'))
  } catch (error) {
    return `${LOCK_FILE} cannot be read: ${error instanceof Error ? error.message : String(error)}`
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return `${LOCK_FILE} is not a JSON object`
  const lock = Object.fromEntries(Object.entries(value))
  const keys = Object.keys(lock)
  if (keys.length !== LOCK_KEYS.length || !LOCK_KEYS.every(key => keys.includes(key))) return `${LOCK_FILE} holds exactly the keys ${LOCK_KEYS.join(', ')}`
  const { kit: name, version, sha256: tree, source, commit } = lock
  if (typeof name !== 'string' || typeof version !== 'string' || typeof tree !== 'string' || typeof source !== 'string') {
    return `${LOCK_FILE}: kit, version, sha256 and source are strings`
  }
  if (!SHA256.test(tree)) return `${LOCK_FILE}: sha256 is 64 lowercase hex digits`
  if (!REPOSITORY.test(source)) return `${LOCK_FILE}: source is a GitHub repository, owner/name`
  if (commit !== null && (typeof commit !== 'string' || !COMMIT.test(commit))) return `${LOCK_FILE}: commit is a full commit id, or null in the canonical copy`
  return { kit: name, version, sha256: tree, source, commit }
}

/** `lock check`: every problem of the kit folder against its manifest, its lock and this code's version, and the
 * count line. Exit 1 on any problem. Security review S1 (issue #304, finding M3): `lock check --vendored`, which a
 * consumer's workflow runs, also fails a lock whose `commit` is null, since only a copy that records its pin is held to
 * ship no test or fixture, and only a recorded pin can be compared with upstream. */
export function lockReport(kit: string, vendored = false): { lines: string[]; exitCode: number } {
  const { files, problems, unshipped } = lockedFiles(kit)
  let listed = ''
  try {
    listed = readFileSync(path.join(kit, MANIFEST_FILE), 'utf8')
  } catch (error) {
    problems.push(`${MANIFEST_FILE} cannot be read: ${error instanceof Error ? error.message : String(error)}`)
  }
  const want = new Map<string, string>()
  for (const line of listed.split('\n').filter(Boolean)) {
    const [, hash, file] = /^([0-9a-f]{64}) {2}(\S+)$/.exec(line) ?? []
    if (hash === undefined || file === undefined) problems.push(`${MANIFEST_FILE}: not a manifest line: ${JSON.stringify(line.slice(0, 120))}`)
    else if (want.has(file)) problems.push(`${MANIFEST_FILE} lists ${file} twice`)
    else want.set(file, hash)
  }
  for (const file of files) {
    const hash = want.get(file)
    if (hash === undefined) problems.push(`${file}: not in ${MANIFEST_FILE}`)
    else if (hash !== sha256(readFileSync(path.join(kit, file)))) problems.push(`${file}: changed since ${MANIFEST_FILE} was written`)
  }
  for (const file of want.keys()) if (!files.includes(file)) problems.push(`${file}: in ${MANIFEST_FILE} but not in the kit`)
  if (!problems.length && listed !== manifestOf(kit, files)) problems.push(`${MANIFEST_FILE} is not in the order and form lock write gives it`)
  const lock = readLock(kit)
  if (typeof lock === 'string') {
    problems.push(lock)
  } else {
    if (lock.kit !== KIT_NAME) problems.push(`${LOCK_FILE} names the kit ${JSON.stringify(lock.kit)}, not ${KIT_NAME}`)
    if (lock.version !== KIT_VERSION) problems.push(`${LOCK_FILE} names version ${lock.version}; the kit's code is ${KIT_VERSION}`)
    if (lock.sha256 !== sha256(listed)) problems.push(`${LOCK_FILE}: sha256 is not the SHA-256 of ${MANIFEST_FILE}`)
    // Review L2 of PR #303: a vendored copy (a commit pinned) ships no test or fixture, which the lock does not cover.
    if (lock.commit !== null) for (const file of unshipped) problems.push(`${file}: not shipped (a test or fixture) in a copy pinned at a commit`)
    if (vendored && lock.commit === null) {
      problems.push(`${LOCK_FILE}: commit is null, but --vendored checks a copy, whose lock records the commit it was copied at (README, Vendor it, step 2)`)
    }
  }
  const lines = problems.map(problem => `DOCS-KIT lock ${problem}`)
  lines.push(`DOCS-KIT lock: ${problems.length} problem(s) for ${files.length} file(s) of ${KIT_NAME} ${KIT_VERSION}`)
  return { lines, exitCode: problems.length ? 1 : 0 }
}

/** `lock print`: the lock the kit's files give now, keeping the source and commit of the lock it has (the canonical
 * source and no commit when it has none it can read). */
export function lockPrint(kit: string): string {
  const old = readLock(kit)
  return lockText(manifestOf(kit), typeof old === 'string' ? CANONICAL_SOURCE : old.source, typeof old === 'string' ? null : old.commit)
}

/** `lock write`: writes the manifest and the lock again from the kit's files, in the canonical copy only (review M1 of
 * PR #303): a copy whose lock names a commit is vendored, and rewriting its lock would make an edited copy claim the
 * pinned commit. Such a copy is fixed upstream and vendored again. */
export function lockWrite(kit: string): string[] {
  const old = readLock(kit)
  if (typeof old !== 'string' && old.commit !== null) {
    throw new Error(`lock write refused: this copy is vendored from ${old.source} at ${old.commit}; only the canonical copy (commit null) rewrites its lock`)
  }
  const { files, problems } = lockedFiles(kit)
  if (problems.length) throw new Error(problems.join('; '))
  const text = lockPrint(kit)
  writeFileSync(path.join(kit, MANIFEST_FILE), manifestOf(kit, files))
  writeFileSync(path.join(kit, LOCK_FILE), text)
  return [MANIFEST_FILE, LOCK_FILE]
}
