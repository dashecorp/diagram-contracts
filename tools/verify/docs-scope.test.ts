// Issue #250 (Docs Standard slice 2b, M168): a pull request that changes what a doc describes changes the doc or
// re-confirms it with a `docs-confirmed: <doc>` line in its body, which is untrusted input.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { baseView, changedFiles, confirmedDocs, contentOf, fileAt, guideRunLines, mergeBase, pullRequestOf, runLinesReport, scopeProblems, statusIn } from './docs-scope.ts'
import { scopedDocs, type ScopedDoc } from './docs-standard.ts'

const docs: ScopedDoc[] = [
  { doc: 'docs/runtime.md', line: 6, describes: ['apps/node/src/commons'], status: 'current' },
  { doc: 'docs/brain-site.md', line: 6, describes: ['scripts/brain-site-pages.mjs', '.github/workflows/site.yml'], status: 'current' },
]
const findings = (changed: string[], body: string) =>
  scopeProblems(changed, docs, body).problems.map(({ rule, file, line, message }) => `${rule} ${file}:${line}: ${message}`)
const runtimeProblem = (shown: string) => 'DOCS-scope docs/runtime.md:6: this pull request changes what the doc describes ' +
  `(${shown}) but not the doc: update it, or add the line "docs-confirmed: docs/runtime.md" to the pull request body and push a commit (editing the body does not re-run CI, and a re-run reads the old body)`

test('slice 2b: a change under a described path asks for the doc; changing the doc or confirming it answers', () => {
  const changed = ['apps/node/src/commons/clock.ts', 'README.md']
  assert.deepEqual(findings(changed, ''), [runtimeProblem('apps/node/src/commons/clock.ts')])
  assert.deepEqual(findings([...changed, 'docs/runtime.md'], ''), [])
  assert.deepEqual(scopeProblems(changed, docs, 'Summary.\r\n\r\ndocs-confirmed: docs/runtime.md\r\n'),
    { problems: [], confirmed: ['docs/runtime.md'], drafts: [], cosmetic: [], unused: 0 })
  // A directory covers what is under it, not a sibling that shares its prefix; a file covers itself.
  assert.deepEqual(findings(['apps/node/src/commons-old/x.ts', 'apps/node/src/common.ts'], ''), [])
  assert.deepEqual(findings(['.github/workflows/site.yml'], 'docs-confirmed: docs/brain-site.md'), [])
  // More than three paths are counted, not listed.
  assert.deepEqual(findings(['a', 'b', 'c', 'd', 'e'].map(name => `apps/node/src/commons/${name}.ts`), ''), [runtimeProblem(
    'apps/node/src/commons/a.ts, apps/node/src/commons/b.ts, apps/node/src/commons/c.ts and 2 more')])
})

test('only a current doc is required: a draft the change touches is listed as not required and never fails', () => {
  const scoped: ScopedDoc[] = [
    { doc: 'docs/contract-format.md', line: 6, describes: ['tools/verify/flows.ts'], status: 'current' },
    { doc: 'docs/engineering-approach.md', line: 6, describes: ['tools/verify'], status: 'draft' },
    { doc: 'docs/verification/README.md', line: 6, describes: ['tools/verify'], status: 'draft' },
  ]
  // A change to flows.ts (a comment-only one too: the check never reads what changed inside a file) asks for the
  // current doc only; the drafts are listed for the log.
  const changed = ['tools/verify/flows.ts']
  const result = scopeProblems(changed, scoped, '')
  assert.deepEqual(result.problems.map(({ rule, file }) => `${rule} ${file}`), ['DOCS-scope docs/contract-format.md'])
  assert.deepEqual(result.drafts, ['docs/engineering-approach.md', 'docs/verification/README.md'])
  assert.deepEqual(result.confirmed, [])
  // Confirming the current doc clears the step; a draft that is confirmed or changed is not listed as not required.
  assert.deepEqual(scopeProblems(changed, scoped, 'docs-confirmed: docs/contract-format.md\ndocs-confirmed: docs/engineering-approach.md'),
    { problems: [], confirmed: ['docs/contract-format.md', 'docs/engineering-approach.md'], drafts: ['docs/verification/README.md'], cosmetic: [], unused: 0 })
  assert.deepEqual(scopeProblems([...changed, 'docs/verification/README.md'], scoped, '').drafts, ['docs/engineering-approach.md'])
  // Only drafts touched: nothing fails.
  assert.deepEqual(scopeProblems(['tools/verify/all.ts'], scoped, ''),
    { problems: [], confirmed: [], drafts: ['docs/engineering-approach.md', 'docs/verification/README.md'], cosmetic: [], unused: 0 })
})

test('the stricter of base and head status: a doc current at the merge base stays required after a demotion', () => {
  const config = (status: string) => JSON.stringify({ schemaVersion: 1, pages: {
    'README.md': { title: 'R', kind: 'guide', status, owner: 'lead', describes: ['package.json'] } } })
  const scoped: ScopedDoc[] = [
    { doc: 'docs/runtime.md', line: 6, describes: ['apps/node/src/commons'], status: 'draft' },
    { doc: 'README.md', line: 1, describes: ['package.json'], status: 'draft' },
  ]
  const files: Record<string, string> = {
    'docs/runtime.md': '---\ntitle: Runtime\nkind: reference\nstatus: current\nowner: lead\n---\n\n# Runtime\n',
    'tools/verify/config/docs-standard.json': config('current'),
  }
  const before = (file: string) => files[file] ?? ''
  assert.equal(statusIn(files['docs/runtime.md'] ?? ''), 'current')
  assert.equal(statusIn('# no front matter\nstatus: current\n'), undefined)
  // runtime.md is draft at the head but current at the base: a change under it still asks for it.
  const changed = ['apps/node/src/commons/clock.ts', 'package.json']
  const strict = scopeProblems(changed, scoped, '', baseView(changed, before, config('current'), () => ''))
  assert.deepEqual(strict.problems.map(problem => problem.file), ['docs/runtime.md', 'README.md'])
  assert.deepEqual(strict.drafts, [])
  // Draft at both: only listed.
  const drafts = scopeProblems(changed, scoped, '', baseView(changed, () => '', config('draft'), () => ''))
  assert.deepEqual([drafts.problems, drafts.drafts], [[], ['docs/runtime.md', 'README.md']])
})

test('a root page counts as changed when its entry in the docs config changes, and only then', () => {
  const config = (describes: string[]) => JSON.stringify({ schemaVersion: 1, pages: {
    'README.md': { title: 'R', kind: 'guide', status: 'current', owner: 'lead', describes },
    'PRINCIPLES.md': { title: 'P', kind: 'guide', status: 'current', owner: 'lead', describes: ['starter/README.md'] } } })
  const scoped: ScopedDoc[] = [
    { doc: 'README.md', line: 1, describes: ['package.json', 'tools/verify/all.ts'], status: 'current' },
    { doc: 'PRINCIPLES.md', line: 1, describes: ['starter/README.md'], status: 'current' },
  ]
  const old = config(['package.json'])
  const now = config(['package.json', 'tools/verify/all.ts'])
  const before = (file: string) => file === 'tools/verify/config/docs-standard.json' ? old : ''
  const changed = ['tools/verify/config/docs-standard.json', 'package.json', 'starter/README.md']
  const view = baseView(changed, before, now, () => '')
  assert.deepEqual(view.edited, ['README.md'])
  // README's entry changed, so README counts as changed; PRINCIPLES's entry did not, so it is still asked for.
  assert.deepEqual(scopeProblems(changed, scoped, '', view).problems.map(problem => problem.file), ['PRINCIPLES.md'])
  // The same edit without the config file among the changed paths edits nothing.
  assert.deepEqual(baseView(['package.json'], before, now, () => '').edited, [])
  // An added config (nothing at the base) counts every root page in it as changed.
  assert.deepEqual(baseView(changed, () => '', now, () => '').edited, ['README.md', 'PRINCIPLES.md'])
})

test('slice 2b: only an exact `docs-confirmed: <doc>` line confirms, and only that doc', () => {
  const changed = ['apps/node/src/commons/clock.ts']
  for (const body of [
    'docs-confirmed: docs/brain-site.md', // another doc
    'see docs-confirmed: docs/runtime.md', // not at the start of the line
    '`docs-confirmed: docs/runtime.md`', // in a code span
    'docs-confirmed: docs/runtime.md trailing words',
    'docs-confirmed: docs/runtime.md.bak',
    'Docs-Confirmed: docs/runtime.md', // the key is lower case
    'docs-confirmed:docs/runtime', // a prefix of the path
  ]) assert.deepEqual(findings(changed, body), [runtimeProblem('apps/node/src/commons/clock.ts')], body)
  assert.deepEqual([...confirmedDocs('  docs-confirmed:\tdocs/a.md  \ndocs-confirmed: docs/b.md\r\n')], ['docs/a.md', 'docs/b.md'])
})

test('issue #269: a confirmation line naming no doc, or a doc not in scope, confirms nothing and is counted as unused', () => {
  const changed = ['apps/node/src/commons/clock.ts']
  for (const body of [
    'docs-confirmed:', // bare
    'docs-confirmed:   \t', // bare with trailing whitespace
    '  docs-confirmed:\r\n', // bare, indented, CRLF
    'docs-confirmed: docs/not-a-doc.md', // a doc that is not scoped at all
    'docs-confirmed: docs/brain-site.md', // a scoped doc this change does not touch
  ]) {
    const result = scopeProblems(changed, docs, body)
    assert.deepEqual(result.problems.map(({ rule, file }) => `${rule} ${file}`), ['DOCS-scope docs/runtime.md'], JSON.stringify(body))
    assert.deepEqual([result.confirmed, result.unused], [[], 1], JSON.stringify(body))
  }
  assert.equal(confirmedDocs('docs-confirmed:\ndocs-confirmed:  \n').size, 0)
  // Positive: the line naming the doc in scope confirms it; bare lines next to it are still counted as unused.
  const mixed = scopeProblems(changed, docs, 'docs-confirmed:\ndocs-confirmed: docs/runtime.md\ndocs-confirmed: docs/runtime.md')
  assert.deepEqual([mixed.problems, mixed.confirmed, mixed.unused], [[], ['docs/runtime.md'], 2])
})

test('issue #269: only a text change counts as updating a doc; spacing, status, comment and invisible-character edits do not', () => {
  const page = (status: string, body: string) => `---\ntitle: Runtime\nkind: reference\nstatus: ${status}\nowner: lead\ndescribes: [apps/node/src/commons]\n---\n\n# Runtime\n\n${body}\n`
  const base = page('current', 'The outbox is written in one transaction.')
  const changed = ['apps/node/src/commons/clock.ts', 'docs/runtime.md']
  const run = (head: string, body = '', status: ScopedDoc['status'] = 'current', from = base) => {
    const scoped: ScopedDoc[] = [{ doc: 'docs/runtime.md', line: 6, describes: ['apps/node/src/commons'], status }]
    const before = (file: string) => file === 'docs/runtime.md' ? from : ''
    const after = (file: string) => file === 'docs/runtime.md' ? head : ''
    return scopeProblems(changed, scoped, body, baseView(changed, before, '', after))
  }
  const cosmeticProblem = 'DOCS-scope docs/runtime.md:6: this pull request changes what the doc describes ' +
    '(apps/node/src/commons/clock.ts) but the doc has no change in the text beyond spacing, status or invisible characters, which does not count: update it, or add the line "docs-confirmed: docs/runtime.md" to the pull request body and push a commit (editing the body does not re-run CI, and a re-run reads the old body)'
  const shown = (result: ReturnType<typeof run>) => result.problems.map(({ rule, file, line, message }) => `${rule} ${file}:${line}: ${message}`)
  // Negative: trailing spaces, a blank line, CRLF line ends, a re-wrapped paragraph; invisible format characters (a
  // zero-width space, a word joiner, a byte order mark, a soft hyphen); an HTML comment added, or one removed.
  const commented = base.replace('# Runtime\n', '# Runtime\n<!-- reviewed 2026-12-11 -->\n')
  for (const [head, from] of [
    [base.replace('transaction.', 'transaction.   '), base],
    [base.replace('# Runtime\n', '# Runtime\n\n\n'), base],
    [base.replace(/\n/g, '\r\n'), base],
    [base.replace('in one transaction', 'in one\ntransaction'), base],
    [base.replace('outbox', 'out​box'), base],
    [base.replace('one', 'one⁠'), base],
    ['﻿' + base, base],
    [base.replace('transaction', 'trans­action'), base],
    [commented, base],
    [base.replace('# Runtime\n', '# Runtime\n<!-- a comment\nover two lines -->\n'), base],
    [base, commented],
  ] as const) {
    const result = run(head, '', 'current', from)
    assert.deepEqual(shown(result), [cosmeticProblem], JSON.stringify(head))
    assert.deepEqual(result.cosmetic, ['docs/runtime.md'])
  }
  // Negative: only the status changes (current to draft or stale); the doc is draft at the head, current at the base.
  for (const status of ['draft', 'stale']) {
    assert.deepEqual(shown(run(page(status, 'The outbox is written in one transaction.'), '', 'draft')), [cosmeticProblem], status)
  }
  // Positive: a real content change counts, with or without a status change.
  for (const head of [page('current', 'The outbox row is written in the same transaction as the change.'),
    page('draft', 'The outbox is written in one transaction.\n\nThe dispatcher retries.'),
    base.replace('describes: [apps/node/src/commons]', 'describes: [apps/node/src/commons, apps/dotnet/src/Library.Commons]')]) {
    assert.deepEqual(run(head, '', 'draft'), { problems: [], confirmed: [], drafts: [], cosmetic: [], unused: 0 })
  }
  // Positive: a whitespace-only edit plus a line naming the doc confirms it.
  assert.deepEqual(run(base.replace('transaction.', 'transaction. '), 'docs-confirmed: docs/runtime.md'),
    { problems: [], confirmed: ['docs/runtime.md'], drafts: [], cosmetic: [], unused: 0 })
  // A doc the pull request adds (nothing at the base) changes in content.
  const added = baseView(changed, () => '', '', () => base)
  assert.equal(added.changedContent('docs/runtime.md'), true)
  // Positive: visible text added next to an invisible character, or text moved out of a comment, still counts.
  assert.deepEqual(run(base.replace('outbox', 'out​box row')).problems, [])
  assert.deepEqual(run(base.replace('# Runtime\n', '# Runtime\nreviewed 2026-12-11\n'), '', 'current', commented).problems, [])
  // contentOf drops only the front matter's status line, comments, format characters and whitespace.
  assert.equal(contentOf('﻿---\nstatus: current\ntitle: A​\n---\n<!-- x -->B⁠C\n'), '---title:A---BC')
  assert.equal(contentOf('---\nstatus: current\ntitle: A\n---\n\nstatus: kept in the body\n'), '---title:A---status:keptinthebody')
  assert.equal(contentOf('no front matter\nstatus: x\n'), 'nofrontmatterstatus:x')
})

test('issue #269: a root page entry changed only in its status does not count as changing the page', () => {
  const entry = (status: string, describes: string[]) => JSON.stringify({ schemaVersion: 1, pages: {
    'README.md': { title: 'R', kind: 'guide', status, owner: 'lead', describes } } }, null, 2)
  const scoped: ScopedDoc[] = [{ doc: 'README.md', line: 1, describes: ['package.json'], status: 'draft' }]
  const changed = ['tools/verify/config/docs-standard.json', 'package.json']
  const old = entry('current', ['package.json'])
  const before = (file: string) => file === 'tools/verify/config/docs-standard.json' ? old : ''
  // Negative: current to draft only (and a re-indented config) leaves README required, since it was current at the base.
  const demoted = baseView(changed, before, JSON.stringify(JSON.parse(entry('draft', ['package.json']))), () => '')
  assert.deepEqual([demoted.edited, demoted.statusOnly], [[], ['README.md']])
  const result = scopeProblems(changed, scoped, '', demoted)
  assert.deepEqual(result.cosmetic, ['README.md'])
  assert.deepEqual(result.problems.map(({ file, message }) => `${file}: ${message.split(':')[0]}`), ['README.md: this pull request ' +
    'changes what the doc describes (package.json) but the doc has no change in the text beyond spacing, status or invisible characters, which does not count'])
  // An untouched entry is neither edited nor status-only.
  assert.deepEqual([baseView(changed, before, old, () => '').edited, baseView(changed, before, old, () => '').statusOnly], [[], []])
  // Positive: a change to the entry beyond its status counts.
  const real = baseView(changed, before, entry('draft', ['package.json', 'tools/verify/all.ts']), () => '')
  assert.deepEqual(real.edited, ['README.md'])
  assert.deepEqual(scopeProblems(changed, scoped, '', real).problems, [])
  // Positive: the body line still confirms it.
  assert.deepEqual(scopeProblems(changed, scoped, 'docs-confirmed: README.md', demoted).confirmed, ['README.md'])
})

test('slice 2b: a hostile pull request body is only text: no expression, command or extra line gets through', () => {
  const changed = ['apps/node/src/commons/clock.ts', 'scripts/brain-site-pages.mjs']
  const body = [
    '${{ github.token }} ${{ secrets.ANY }}',
    'docs-confirmed: ${{ github.event.pull_request.head.ref }}',
    'docs-confirmed: `touch /tmp/pwned`',
    'docs-confirmed: $(touch /tmp/pwned)',
    'docs-confirmed: docs/runtime.md; touch /tmp/pwned',
    'docs-confirmed: docs/runtime.md\u0000docs/brain-site.md',
    '::error::forged docs-confirmed: docs/brain-site.md',
    'docs-confirmed: ::stop-commands::x',
    'x\ndocs-confirmed: docs/brain-site.md\rdocs-confirmed: docs/runtime.md',
  ].join('\n')
  // Only two lines have the confirmation's shape, and neither names a doc: one value holds a NUL, the other is a
  // workflow command. A bare \r is not a line break, so the last line confirms nothing. Neither doc is confirmed, and
  // nothing from the body reaches a message (the check prints only doc paths it read from the repository).
  assert.deepEqual([...confirmedDocs(body)], ['docs/runtime.md\u0000docs/brain-site.md', '::stop-commands::x'])
  const result = scopeProblems(changed, docs, body)
  assert.deepEqual(result.confirmed, [])
  assert.deepEqual(result.problems.map(problem => problem.file), ['docs/runtime.md', 'docs/brain-site.md'])
  for (const { message } of result.problems) assert.ok(!/\$\{\{|`touch|\$\(|::/.test(message), message)
  // A path the author chose cannot start a log line: control characters are shown as `?`.
  const [problem] = scopeProblems(['apps/node/src/commons/a\n::error::x.ts'], docs, '').problems
  assert.ok(problem && !problem.message.includes('\n') && problem.message.includes('a?::error::x.ts'))
})

test('slice 2b: the event file gives base, head and body; any other event is not a pull request', () => {
  const sha = (digit: string) => digit.repeat(40)
  const event = (pr: unknown) => ({ action: 'opened', pull_request: pr })
  assert.equal(pullRequestOf({ ref: 'refs/heads/main', before: sha('a'), after: sha('b') }), undefined)
  assert.deepEqual(pullRequestOf(event({ base: { sha: sha('a') }, head: { sha: sha('b') }, body: 'docs-confirmed: x' })),
    { base: sha('a'), head: sha('b'), body: 'docs-confirmed: x' })
  assert.deepEqual(pullRequestOf(event({ base: { sha: sha('a') }, head: { sha: sha('b') }, body: null })),
    { base: sha('a'), head: sha('b'), body: '' })
  assert.throws(() => pullRequestOf(event({ base: { sha: 'main' }, head: { sha: sha('b') } })), /base\.sha is not a commit id/)
  assert.throws(() => pullRequestOf(event({ base: { sha: sha('a') }, head: { sha: `${sha('b')};x` } })), /head\.sha/)
  assert.throws(() => pullRequestOf(event({ base: { sha: sha('a') }, head: { sha: sha('b') }, body: ['x'] })), /body is not text/)
  assert.throws(() => changedFiles('.', '--output=/tmp/x', sha('b')), /40-digit commit ids/)
})

/** Run git in `root` with no user or system config. */
function git(root: string, ...args: string[]): string {
  const run = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...args],
    { cwd: root, encoding: 'utf8', env: { PATH: process.env.PATH ?? '', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' } })
  assert.equal(run.status, 0, run.stderr)
  return run.stdout.trim()
}

test('slice 2b: the changed paths come from git, from the merge base to the head, renames as both paths', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'docs-scope-'))
  const write = (file: string, text: string) => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    writeFileSync(path.join(root, file), text)
  }
  try {
    git(root, 'init', '-q', '-b', 'main')
    write('docs/runtime.md', '---\ntitle: Runtime\nkind: reference\nstatus: current\nowner: lead\ndescribes: [apps/src]\n---\n\n# Runtime\n')
    write('docs/notes.md', '---\ntitle: Notes\nkind: reference\nstatus: draft\nowner: lead\ndescribes: [apps]\n---\n\n# Notes\n')
    write('docs/old.md', '---\ntitle: Old\nkind: reference\nstatus: historical\nowner: lead\ndescribes: [apps/src]\n---\n\n# Old\n')
    write('apps/src/a.ts', 'export const a = 1\n')
    git(root, 'add', '-A')
    git(root, 'commit', '-q', '-m', 'base')
    const base = git(root, 'rev-parse', 'HEAD')
    git(root, 'switch', '-q', '-c', 'topic')
    git(root, 'mv', 'apps/src/a.ts', 'apps/lib-a.ts')
    write('apps/src/new\nline.ts', 'export {}\n')
    git(root, 'add', '-A')
    git(root, 'commit', '-q', '-m', 'topic')
    const head = git(root, 'rev-parse', 'HEAD')
    // main moves on after the branch: its own change is not the pull request's.
    git(root, 'switch', '-q', 'main')
    write('apps/src/later.ts', 'export {}\n')
    git(root, 'add', '-A')
    git(root, 'commit', '-q', '-m', 'later')
    const later = git(root, 'rev-parse', 'HEAD')
    assert.deepEqual(changedFiles(root, later, head).sort(), ['apps/lib-a.ts', 'apps/src/a.ts', 'apps/src/new\nline.ts'])
    assert.notEqual(base, later)
    // A historical page is a record and is not scoped; the draft is scoped but only listed; the current page is asked for.
    const scoped = scopedDocs(root)
    assert.deepEqual(scoped, [
      { doc: 'docs/notes.md', line: 6, describes: ['apps'], status: 'draft' },
      { doc: 'docs/runtime.md', line: 6, describes: ['apps/src'], status: 'current' },
    ])
    const result = scopeProblems(changedFiles(root, later, head), scoped, '')
    assert.deepEqual(result.problems.map(problem => problem.file), ['docs/runtime.md'])
    assert.deepEqual(result.drafts, ['docs/notes.md'])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('issue #269: from git, a doc edited only in whitespace is still required; a content edit answers', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'docs-scope-content-'))
  const write = (file: string, text: string) => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    writeFileSync(path.join(root, file), text)
  }
  const page = (body: string) => `---\ntitle: Runtime\nkind: reference\nstatus: current\nowner: lead\ndescribes: [apps/src]\n---\n\n# Runtime\n\n${body}\n`
  try {
    git(root, 'init', '-q', '-b', 'main')
    write('docs/runtime.md', page('One transaction.'))
    write('apps/src/a.ts', 'export const a = 1\n')
    git(root, 'add', '-A')
    git(root, 'commit', '-q', '-m', 'base')
    const base = git(root, 'rev-parse', 'HEAD')
    git(root, 'switch', '-q', '-c', 'topic')
    write('apps/src/a.ts', 'export const a = 2\n')
    write('docs/runtime.md', page('One  transaction. '))
    git(root, 'add', '-A')
    git(root, 'commit', '-q', '-m', 'whitespace')
    const check = (head: string) => {
      const changed = changedFiles(root, base, head)
      const view = baseView(changed, file => fileAt(root, base, file), '', file => fileAt(root, head, file))
      return scopeProblems(changed, scopedDocs(root), '', view)
    }
    const cosmetic = check(git(root, 'rev-parse', 'HEAD'))
    assert.deepEqual([cosmetic.problems.map(problem => problem.file), cosmetic.cosmetic], [['docs/runtime.md'], ['docs/runtime.md']])
    write('docs/runtime.md', page('One transaction, and a second.'))
    git(root, 'add', '-A')
    git(root, 'commit', '-q', '-m', 'content')
    assert.deepEqual(check(git(root, 'rev-parse', 'HEAD')).problems, [])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('docs-scope.ts: exit 2 on misuse, and a push event (no pull request) checks nothing', () => {
  const script = path.join(import.meta.dirname, 'docs-scope.ts')
  const env = { PATH: process.env.PATH ?? '' }
  const misuse = spawnSync(process.execPath, ['--disallow-code-generation-from-strings', script], { cwd: tmpdir(), encoding: 'utf8', env })
  assert.equal(misuse.status, 2)
  assert.match(misuse.stdout, /^Usage: node tools\/verify\/docs-scope\.ts --event /)
  const root = mkdtempSync(path.join(tmpdir(), 'docs-scope-event-'))
  try {
    writeFileSync(path.join(root, 'event.json'), JSON.stringify({ ref: 'refs/heads/main', before: 'a'.repeat(40), after: 'b'.repeat(40) }))
    const push = spawnSync(process.execPath, ['--disallow-code-generation-from-strings', script, '--event', path.join(root, 'event.json')],
      { cwd: root, encoding: 'utf8', env })
    assert.equal(push.status, 0, push.stderr)
    assert.equal(push.stdout, 'DOCS scope: not a pull request, nothing to check\n')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('slice 3b review L1: the log lists every doc:run line the pull request adds or changes, and npm run lines when package.json changes', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'docs-scope-runs-'))
  const write = (file: string, text: string) => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    writeFileSync(path.join(root, file), text)
  }
  const guide = (title: string, ...blocks: string[]) =>
    `---\ntitle: ${title}\nkind: guide\nstatus: draft\nowner: lead\ndescribes: [tools]\n---\n\n# ${title}\n\n` +
    blocks.map(lines => '```sh doc:run\n' + lines + '\n```\n').join('\n')
  try {
    git(root, 'init', '-q', '-b', 'main')
    write('tools/a.mjs', '')
    write('tools/b.mjs', '')
    write('package.json', '{ "scripts": { "a": "node tools/a.mjs" } }\n')
    write('docs/kept.md', guide('Kept', 'npm run a\nnode tools/a.mjs'))
    write('docs/edited.md', guide('Edited', 'node tools/a.mjs\nnode tools/a.mjs one'))
    git(root, 'add', '-A')
    git(root, 'commit', '-q', '-m', 'base')
    const base = git(root, 'rev-parse', 'HEAD')
    git(root, 'switch', '-q', '-c', 'topic')
    // edited.md: one line kept, one changed, a copy of a kept line added; added.md is new; kept.md is untouched.
    write('docs/edited.md', guide('Edited', 'node tools/a.mjs\nnode tools/a.mjs two', 'node tools/a.mjs'))
    write('docs/added.md', guide('Added', 'node tools/b.mjs'))
    git(root, 'add', '-A')
    git(root, 'commit', '-q', '-m', 'topic')
    const head = git(root, 'rev-parse', 'HEAD')
    const start = mergeBase(root, base, head)
    assert.equal(start, base)
    const changed = changedFiles(root, base, head)
    const runs = guideRunLines(root, changed, file => fileAt(root, start, file))
    assert.deepEqual(runLinesReport(runs), [
      'DOCS guide steps this pull request runs (added or changed doc:run lines; the Tests step runs each as written):',
      'DOCS run docs/added.md:12: node tools/b.mjs',
      'DOCS run docs/edited.md:13: node tools/a.mjs two',
      'DOCS run docs/edited.md:17: node tools/a.mjs',
    ])
    // A changed package.json may change what an untouched npm run line runs: it is listed with its script.
    write('package.json', '{ "scripts": { "a": "node tools/b.mjs" } }\n')
    git(root, 'add', '-A')
    git(root, 'commit', '-q', '-m', 'script')
    const next = git(root, 'rev-parse', 'HEAD')
    assert.deepEqual(runLinesReport(guideRunLines(root, changedFiles(root, base, next), file => fileAt(root, start, file))).slice(1), [
      'DOCS run docs/added.md:12: node tools/b.mjs',
      'DOCS run docs/edited.md:13: node tools/a.mjs two',
      'DOCS run docs/edited.md:17: node tools/a.mjs',
      'DOCS run docs/kept.md:12: npm run a (package script: node tools/b.mjs)',
    ])
    // Nothing added: one line saying so. Control characters cannot start a new log line.
    assert.deepEqual(runLinesReport(guideRunLines(root, [], () => '')), [
      'DOCS guide steps this pull request runs (added or changed doc:run lines; the Tests step runs each as written): none',
    ])
    assert.deepEqual(runLinesReport([{ doc: 'docs/x\n.md', line: 3, text: 'node tools/a.mjs \u001b]x\r::error::y' }]).slice(1),
      ['DOCS run docs/x?.md:3: node tools/a.mjs ?]x?::error::y'])
    assert.equal(fileAt(root, base, 'docs/added.md'), '')
    assert.throws(() => fileAt(root, '--output=x', 'docs/added.md'), /40-digit commit id/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
