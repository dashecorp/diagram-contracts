// Docs kit build step C4 (issue #302; the owner's milestone C plan, sections 2 and 3.2): the
// kit's own tests of its command (docs-kit.ts) and its lock (lock.ts). The first copies the kit alone, as a consumer
// vendors it, into a new folder with the fixture repository fixtures/kit-alone, and runs every command there: each
// must print its version line and its count line, exit as expected and write nothing to stderr, so a module error or a
// swallowed import() cannot pass (the plan's kit-alone test).
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { appendFileSync, copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { CONFIG_FILE } from './config.ts'
import { loadPlugin, main, pluginProblem } from './docs-kit.ts'
import { KIT_NAME, KIT_VERSION, LOCK_FILE, lockedFiles, lockReport, lockWrite, MANIFEST_FILE, manifestOf, readLock } from './lock.ts'
import { NO_PLUGIN } from './plugin.ts'
import { pullRequestReport } from './scope.ts'
import { checkDocsStandard } from './standard.ts'

const kit = import.meta.dirname
const FIXTURE = path.join(kit, 'fixtures/kit-alone')
const VENDORED = 'vendor/docs-kit'
const VERSION = `${KIT_NAME} ${KIT_VERSION}`

/** The guide runner a consumer writes (README, "The guide runner"), at the path the fixture's config names. */
const RUNNER = [
  "import path from 'node:path'",
  "import test from 'node:test'",
  '',
  "import { loadPlugin } from '../vendor/docs-kit/docs-kit.ts'",
  "import { guideTest, isGuideRunner } from '../vendor/docs-kit/guides.ts'",
  "import { guideSteps } from '../vendor/docs-kit/standard.ts'",
  '',
  "const repo = path.resolve(import.meta.dirname, '..')",
  "test('this file is the guide runner the config names', () => {",
  "  if (!isGuideRunner(repo, import.meta.filename)) throw new Error('standard.guideRunner names another file')",
  '})',
  'const plugin = await loadPlugin(repo)',
  'for (const step of guideSteps(repo, plugin)) test(...guideTest(repo, plugin, step))',
  '',
].join('\n')

/** A new folder that is removed afterwards. */
function withFolder(use: (root: string) => void): void {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'docs-kit-alone-')))
  try {
    use(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

/** Copies the kit's shipped files (those its manifest lists) and its lock and manifest into `target`. */
function vendorKit(target: string): void {
  mkdirSync(target, { recursive: true })
  for (const file of [...lockedFiles(kit).files, LOCK_FILE, MANIFEST_FILE]) {
    mkdirSync(path.dirname(path.join(target, file)), { recursive: true })
    copyFileSync(path.join(kit, file), path.join(target, file))
  }
}

type Ran = { status: number | null; lines: string[]; stderr: string }

/** Runs a program with PATH alone in its environment, so nothing of this test run (node:test's own variables) leaks in. */
function spawn(cwd: string, args: string[]): Ran {
  const result = spawnSync(process.execPath, args, { cwd, encoding: 'utf8', env: { PATH: process.env.PATH ?? '' } })
  return { status: result.status, lines: result.stdout.split('\n').filter(Boolean), stderr: result.stderr }
}

/** Runs the vendored kit's command in `root`. */
const kitCommand = (root: string, ...args: string[]): Ran =>
  spawn(root, ['--disallow-code-generation-from-strings', path.join(root, VENDORED, 'docs-kit.ts'), ...args])

function git(root: string, ...args: string[]): string {
  const result = spawnSync('git', ['-c', 'user.name=Docs Kit', '-c', 'user.email=docs-kit@example.invalid', '-c', 'commit.gpgsign=false', ...args],
    { cwd: root, encoding: 'utf8', env: { PATH: process.env.PATH ?? '', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', HOME: root } })
  assert.equal(result.status, 0, result.stderr)
  return result.stdout.trim()
}

// Exercise the real merge-base comparison for front matter and fields-file entries in the same commits.
function scopeFixture(root: string) {
  const put = (file: string, text: string) => writeFileSync(path.join(root, file), text)
  mkdirSync(path.join(root, 'docs'))
  const configure = (inventory?: string, include = ['docs/*.md']) => put(CONFIG_FILE, JSON.stringify({ version: 1, pages: { include },
    standard: { inventory, fields: 'fields.json', rootPages: ['README.md'], types: ['story'], run: [],
      guideRunner: 'guide.test.ts', pathRoots: [], testRoots: ['tests'], workflow: '.github/workflows/test.yml' } }))
  configure()
  mkdirSync(path.join(root, 'tests'))
  put('tests/limits.test.ts', "import test from 'node:test'\ntest('limit', () => {})\n")
  put('code.ts', 'original')
  put('other.ts', '')
  const pages = (fields: Record<string, string>, title = 'Notes') => {
    const data = { title, owner: 'team', ...fields }
    const body = '# Notes\n\n' + (fields.type === 'architecture' || fields.type === 'story'
      ? 'The limit is 99.\n' : 'The limit is five. <!-- verified-by: tests/limits.test.ts > limit -->\n')
    put('README.md', body)
    put('fields.json', JSON.stringify({ pages: { 'README.md': data } }))
    put('docs/page.md', ['---', ...Object.entries(data).map(([k, v]) => k + ': ' + v), '---', body].join('\n'))
  }
  git(root, 'init', '-q')
  const commit = () => {
    git(root, 'add', '.')
    git(root, 'commit', '-qm', 'Fixture', '--allow-empty')
    return git(root, 'rev-parse', 'HEAD')
  }
  const scope = (base: string, head: string, body = '') => pullRequestReport(root, NO_PLUGIN, { base, head, body })
  return { put, pages, commit, scope, configure }
}

function claimFixture(root: string) {
  const f = scopeFixture(root)
  f.configure('claims.json')
  const page = 'docs/page.md'
  const target = 'tests/limits.test.ts > limit'
  const pathClaim = { page, check: 'describes', target: 'code.ts' }
  const markerClaim = { page, check: 'verified-by', target }
  const inventory = (claims: object[], file = 'claims.json') => f.put(file, JSON.stringify({ version: 1, claims }))
  const draft = '---\ntitle: Notes\nowner: team\ntype: reference\nlifecycle: draft\ndescribes: code.ts\n---\n# Notes\n\n'
  f.put('fields.json', '{}')
  f.put(page, draft + 'The limit is five. <!-- verified-by: ' + target + ' -->\n')
  inventory([pathClaim, markerClaim])
  const base = f.commit()
  const markerLine = 'docs-claim-removed: ' + page + ' verified-by ' + target
  const pathLine = 'docs-claim-removed: ' + page + ' describes code.ts'
  return { ...f, base, inventory, page, draft, pathClaim, markerLine, pathLine }
}

test('#352 M3 B1: removing a marker and claim together needs its exact body line, even with other edits', () => {
  withFolder(root => {
    const f = claimFixture(root)
    f.put(f.page, f.draft + 'The limit is 99.\n')
    f.inventory([f.pathClaim])
    assert.deepEqual(checkDocsStandard(root, NO_PLUGIN).violations, [])
    const head = f.commit()
    const rejected = f.scope(f.base, head, ['docs-confirmed: ' + f.page, 'prefix ' + f.markerLine, f.markerLine + ' extra'].join('\n'))
    assert.equal(rejected.exitCode, 1)
    assert.ok(rejected.lines.some(line => line.includes('[DOCS-scope]') && line.includes(f.markerLine)))
    const accepted = f.scope(f.base, head, 'Reviewed.\r\n' + f.markerLine + '\r\n')
    assert.equal(accepted.exitCode, 0)
    assert.ok(accepted.lines.some(line => line.includes(f.markerLine)))
  })
})

test('#352 M3 B3: repointing the inventory to an empty file requires every lost claim', () => {
  withFolder(root => {
    const f = claimFixture(root)
    f.inventory([], 'empty.json')
    f.configure('empty.json')
    const head = f.commit()
    const one = f.scope(f.base, head, f.markerLine)
    assert.equal(one.exitCode, 1)
    assert.ok(one.lines.some(line => line.includes('[DOCS-scope]') && line.includes(f.pathLine)))
    assert.ok(one.lines.some(line => line.includes(f.markerLine)))
    assert.equal(f.scope(f.base, head, f.pathLine + '\n' + f.markerLine).exitCode, 0)
  })
})

test('#352 M3 B4: a page excluded at the head loses its claims even if the inventory is unchanged', () => {
  withFolder(root => {
    const f = claimFixture(root)
    f.configure('claims.json', ['other/*.md'])
    const head = f.commit()
    // The checkout (for example a merge commit) can include the page again.
    f.configure('claims.json')
    const result = f.scope(f.base, head)
    assert.equal(result.exitCode, 1)
    for (const lost of [f.pathLine, f.markerLine]) assert.ok(result.lines.some(line => line.includes(lost)))
  })
})

test('#352 M3 B8: removing standard.inventory fails even if the body confirms all the claims', () => {
  withFolder(root => {
    const f = claimFixture(root)
    f.configure()
    const result = f.scope(f.base, f.commit(), f.pathLine + '\n' + f.markerLine)
    assert.equal(result.exitCode, 1)
    assert.match(result.lines.join('\n'), /\[DOCS-scope\].*standard\.inventory/)
  })
})

test('#352 M3: moving the same claims keeps coverage, and a removed guide uses the implicit steps target', () => {
  withFolder(root => {
    const f = claimFixture(root)
    const guide = { page: f.page, check: 'guide-steps' }
    f.inventory([guide, f.pathClaim])
    const base = f.commit()
    f.configure('moved.json')
    f.inventory([f.pathClaim, { ...guide, target: 'steps' }], 'moved.json')
    const moved = f.commit()
    f.inventory([f.pathClaim], 'moved.json')
    const removed = f.commit()
    assert.equal(f.scope(base, moved).exitCode, 0)
    const line = 'docs-claim-removed: ' + f.page + ' guide-steps steps'
    assert.ok(f.scope(base, removed).lines.some(message => message.includes(line)))
    assert.equal(f.scope(base, removed, line).exitCode, 0)
  })
})

const confirmations = 'docs-confirmed: README.md\ndocs-confirmed: docs/page.md'

test('#352 M2 A3, A4, A12c: losing a check or any described path requires confirmation even after a real edit', () => {
  withFolder(root => {
    const { pages, commit, scope, put } = scopeFixture(root)
    const describes = '[code.ts, other.ts]'
    pages({ kind: 'reference', status: 'current', describes })
    assert.deepEqual(checkDocsStandard(root, NO_PLUGIN).violations, [])
    const base = commit()
    for (const fields of [
      { type: 'story', lifecycle: 'active', describes },
      { type: 'reference', lifecycle: 'active', describes: 'other.ts' },
      { type: 'architecture', lifecycle: 'active' },
    ] as const) {
      pages(fields, 'The limit is 99')
      assert.deepEqual(checkDocsStandard(root, NO_PLUGIN).violations, [])
      const head = commit()
      const failed = scope(base, head)
      assert.equal(failed.exitCode, 1, failed.lines.join('\n'))
      assert.ok(failed.lines.some(line => line.includes('docs-confirmed: docs/page.md')))
      assert.ok(failed.lines.some(line => line.includes('docs-confirmed: README.md')))
      const confirmed = scope(base, head, confirmations)
      assert.equal(confirmed.exitCode, 0)
      assert.match(confirmed.lines.join('\n'), /2 re-confirmed/)
      assert.match(confirmed.lines.join('\n'), /record|lost.*code\.ts/)
      put('code.ts', 'changed')
    }
    pages({ type: 'reference', lifecycle: 'active', describes }, 'A real update')
    const active = commit()
    assert.equal(scope(base, active).exitCode, 0)
    pages({ type: 'architecture', lifecycle: 'active' })
    assert.equal(scope(active, commit()).exitCode, 1)
  })
})

test('#352 M4 A12, A12b and G3: unchanged, migrated and demoted pages still need an update in either vocabulary', () => {
  withFolder(root => {
    const { pages, commit, scope, put } = scopeFixture(root)
    const legacy = { kind: 'reference', status: 'current', describes: 'code.ts' }
    const active = { type: 'reference', lifecycle: 'active', describes: 'code.ts' }
    pages(legacy)
    const base = commit()
    put('code.ts', 'changed')
    const untouched = commit()
    const fix = spawn(root, ['--disallow-code-generation-from-strings', path.join(kit, 'docs-kit.ts'), 'fix', '--to', 'v0.2', '--write'])
    assert.equal(fix.status, 0, fix.stderr)
    assert.equal(fix.lines.filter(line => line.startsWith('Wrote ')).length, 2)
    const migrated = commit()
    pages({ ...legacy, status: 'draft' })
    const oldDraft = commit()
    pages({ ...active, lifecycle: 'draft' })
    put('code.ts', 'changed again')
    const draft = commit()
    for (const [from, to] of [[base, untouched], [base, migrated], [base, oldDraft], [migrated, draft], [base, draft]] as const) {
      const failed = scope(from, to)
      assert.equal(failed.exitCode, 1, failed.lines.join('\n'))
      assert.match(failed.lines.join('\n'), /2 problem\(s\)/)
      assert.equal(scope(from, to, confirmations).exitCode, 0)
    }
  })
})

const SIX_CHECKS = (blocks: string[]) => [
  'FRONTMATTER: reads 2 page(s); every Markdown page under docs/ (not the config page set)',
  'FRONTMATTER: 0 page(s) without the agreed keys (report-only)',
  'LINKS: reads 3 page(s); page set from docs-kit.config.json',
  'LINKS: 0 broken link(s) (report-only)',
  'DECISIONS: reads 0 page(s); the ADRs under docs/adr/ and docs/decisions-log.md (not the config page set)',
  'DECISIONS: 0 problem(s) (report-only)',
  'BLOCKS: reads 3 page(s); page set from docs-kit.config.json',
  ...blocks,
  'FRESHNESS: reads 3 page(s); page set from docs-kit.config.json',
  'FRESHNESS: 0 problem(s), 0 overdue page(s) (report-only)',
  'DIAGRAMS: reads 3 page(s); page set from docs-kit.config.json',
  'DIAGRAMS: 0 problem(s), 0 overdue (report-only)',
]

test('issue #302: the kit alone, vendored into a repository of its own, runs every command: version line, count line, exit, no stderr', () => {
  withFolder(root => {
    cpSync(FIXTURE, root, { recursive: true })
    vendorKit(path.join(root, VENDORED))
    // Vendoring step 2 of the README: the copy's lock records the commit it was copied at.
    const lockFile = path.join(root, VENDORED, LOCK_FILE)
    writeFileSync(lockFile, readFileSync(lockFile, 'utf8').replace('"commit": null', `"commit": "${'c'.repeat(40)}"`))
    writeFileSync(path.join(root, 'checks/guides.test.ts'), RUNNER)
    const files = lockedFiles(kit).files.length
    const expect = (args: string[], status: number, lines: string[]) => {
      const ran = kitCommand(root, ...args)
      assert.deepEqual({ status: ran.status, lines: ran.lines, stderr: ran.stderr }, { status, lines, stderr: '' }, args.join(' '))
    }

    expect(['--version'], 0, [VERSION])
    expect(['lock', 'check'], 0, [`${VERSION} lock check`, `DOCS-KIT lock: 0 problem(s) for ${files} file(s) of ${VERSION}`])
    // Security review S1 (issue #304, M3): the consumer's form, which also requires the recorded commit.
    expect(['lock', 'check', '--vendored'], 0, [`${VERSION} lock check`, `DOCS-KIT lock: 0 problem(s) for ${files} file(s) of ${VERSION}`])
    expect(['lock', 'print'], 0, [`${VERSION} lock print`, ...readFileSync(lockFile, 'utf8').split('\n').filter(Boolean)])
    // Review M1 of PR #303: a copy pinned at a commit never rewrites its own lock.
    const written = kitCommand(root, 'lock', 'write')
    assert.equal(written.status, 1)
    assert.equal(written.stderr, `${VERSION}: lock write refused: this copy is vendored from dashecorp/diagram-contracts at ${'c'.repeat(40)}; ` +
      'only the canonical copy (commit null) rewrites its lock\n')
    expect(['lock', 'check'], 0, [`${VERSION} lock check`, `DOCS-KIT lock: 0 problem(s) for ${files} file(s) of ${VERSION}`])
    // The fixture's block is stale: the check fails on it, and the report only reports it. The generator is the
    // plugin's, so the plugin was loaded (without it the block's generator would be unknown).
    expect(['check'], 1, [`${VERSION} check`,
      'DOCS docs/facts.md:13: stale generated block "greeting"; run node vendor/docs-kit/docs-kit.ts write', 'DOCS: 1 violation(s) in 3 page(s)'])
    expect(['report'], 0, [`${VERSION} report`, ...SIX_CHECKS([
      'BLOCKS [DOCS-generated] docs/facts.md:13: stale generated block "greeting"; run with --write', 'BLOCKS: 1 problem(s) (report-only)'])])
    expect(['write'], 0, [`${VERSION} write`, 'BLOCKS: reads 3 page(s); page set from docs-kit.config.json', 'BLOCKS: 0 problem(s)'])
    assert.match(readFileSync(path.join(root, 'docs/facts.md'), 'utf8'), /<!-- generated:greeting -->\nHello from the plugin\.\n<!-- \/generated:greeting -->/)
    expect(['check'], 0, [`${VERSION} check`, 'DOCS: 0 violation(s) in 3 page(s)'])
    expect(['report'], 0, [`${VERSION} report`, ...SIX_CHECKS(['BLOCKS: 0 problem(s) (report-only)'])])

    // A pull request: the base commit, then a change to the draft guide.
    git(root, 'init', '-q')
    git(root, 'add', '-A')
    git(root, 'commit', '-q', '-m', 'base')
    const base = git(root, 'rev-parse', 'HEAD')
    appendFileSync(path.join(root, 'docs/guide.md'), '\nIt prints one line.\n')
    git(root, 'commit', '-q', '-a', '-m', 'head')
    const event = path.join(root, '..', `${path.basename(root)}-event.json`)
    writeFileSync(event, JSON.stringify({ pull_request: { base: { sha: base }, head: { sha: git(root, 'rev-parse', 'HEAD') }, body: '' } }))
    try {
      expect(['scope', '--event', event], 0, [`${VERSION} scope`,
        'DOCS guide steps this pull request runs (added or changed doc:run lines; the Tests step runs each as written): none',
        'DOCS scope: 0 problem(s), 0 re-confirmed, 0 draft(s) not required, 1 changed path(s), 3 scoped doc(s)',
        'DOCS decisions log: 0 problem(s); rows are only appended, and an existing row only gains a supersession marker'])
    } finally {
      rmSync(event, { force: true })
    }

    // The guide runner runs the guide's step in the repository's own tests; the evidence step reads their report.
    const report = path.join(root, 'checks/junit.xml')
    const tests = spawn(root, ['--disallow-code-generation-from-strings', '--test', '--test-reporter=junit', `--test-reporter-destination=${report}`,
      'checks/guides.test.ts'])
    assert.equal(tests.status, 0, tests.stderr + tests.lines.join('\n'))
    assert.match(readFileSync(report, 'utf8'), /<testcase name="docs\/guide\.md step 1 \(run\)"[^>]*\/>/)
    assert.match(readFileSync(report, 'utf8'), /<testcase name="this file is the guide runner the config names"[^>]*\/>/)
    expect(['evidence', '--junit', report], 0, [`${VERSION} evidence`,
      'DOCS evidence: 0 problem(s) for 0 named test(s), 1 guide step(s) and 0 verified-by marker(s) in 2 reported test case(s)'])
    // Negative control: a report without the step fails it.
    writeFileSync(report, '<testsuites>\n<testcase name="another" file="checks/other.test.ts"/>\n</testsuites>\n')
    const missing = kitCommand(root, 'evidence', '--junit', report)
    assert.equal(missing.status, 1)
    assert.equal(missing.lines.at(-1), 'DOCS evidence: 1 problem(s) for 0 named test(s), 1 guide step(s) and 0 verified-by marker(s) in 1 reported test case(s)')

    // The lock check of the copy still holds: no command wrote into the kit.
    expect(['lock', 'check'], 0, [`${VERSION} lock check`, `DOCS-KIT lock: 0 problem(s) for ${files} file(s) of ${VERSION}`])
  })
})

test('issue #302: misuse exits 2 before any config is read, and a repository without a config file is refused', () => {
  withFolder(root => {
    vendorKit(path.join(root, VENDORED))
    for (const args of [[], ['bogus'], ['check', '--fail'], ['report', 'x'], ['scope'], ['scope', '--event'], ['evidence'],
      ['evidence', '--junit', 'a.xml', 'b.xml'], ['lock'], ['lock', 'verify'], ['lock', 'check', 'x'], ['--version', 'x']]) {
      const ran = kitCommand(root, ...args)
      assert.equal(ran.status, 2, args.join(' '))
      assert.ok(ran.lines.some(line => line.startsWith('Usage: node <kit>/docs-kit.ts <command>')), args.join(' '))
    }
    // No config: the kit never falls back to the pilot's paths (review L7 of PR #301). The lock needs none.
    const refused = kitCommand(root, 'check')
    assert.equal(refused.status, 2)
    assert.equal(refused.stderr, `${VERSION}: no ${CONFIG_FILE} in ${root}; run the kit from the repository root\n`)
    assert.equal(kitCommand(root, 'lock', 'check').status, 0)
    // A config without a standard section runs the report but not the Docs Standard.
    mkdirSync(path.join(root, 'docs'))
    writeFileSync(path.join(root, 'docs/a.md'), '---\ntitle: A\nstatus: draft\n---\n\n# A\n')
    writeFileSync(path.join(root, CONFIG_FILE), JSON.stringify({ version: 1, pages: { include: ['docs/**/*.md'] } }))
    assert.equal(kitCommand(root, 'report').status, 0)
    const noStandard = kitCommand(root, 'check')
    assert.equal(noStandard.status, 2)
    assert.match(noStandard.stderr, /docs-kit\.config\.json: the Docs Standard reads its "standard" section, which this file lacks/)
  })
})

test('issue #302: the kit loads only the plugin module its config names: a regular file under real folders, outside node_modules, .git and .github', async () => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'docs-kit-plugin-')))
  try {
    const config = (plugin: unknown) => writeFileSync(path.join(root, CONFIG_FILE), JSON.stringify({ version: 1, plugin, pages: { include: ['*.md'] } }))
    const refusal = async (): Promise<string> => {
      try {
        await loadPlugin(root)
        return ''
      } catch (error) {
        return error instanceof Error ? error.message : String(error)
      }
    }
    mkdirSync(path.join(root, 'tools/real'), { recursive: true })
    writeFileSync(path.join(root, 'tools/plugin.ts'), "export function docsPlugin() { return { ruleIds: ['MINE-1'] } }\n")
    config('tools/plugin.ts')
    const loaded = await loadPlugin(root)
    assert.deepEqual(loaded.ruleIds, ['MINE-1'])
    assert.deepEqual(loaded.checkers, {})
    for (const [plugin, message] of [
      ['node_modules/p/index.ts', 'docs-kit.config.json: plugin may not be under node_modules, .git, .github'],
      ['.GitHub/plugin.ts', 'docs-kit.config.json: plugin may not be under node_modules, .git, .github'],
      ['tools/plugin.json', 'docs-kit.config.json: plugin must be a relative path of a .ts or .mjs file'],
      ['../plugin.ts', 'docs-kit.config.json: plugin must be a relative path of a .ts or .mjs file'],
      ['tools/real', 'docs-kit.config.json: plugin must be a relative path of a .ts or .mjs file'],
      ['tools/missing.ts', 'docs-kit.config.json: plugin tools/missing.ts is not a regular file under real folders'],
    ] as const) {
      config(plugin)
      assert.equal(await refusal(), message, plugin)
    }
    // A link, at the end of the path or on the way, is refused when the config is read.
    symlinkSync(path.join(root, 'tools/plugin.ts'), path.join(root, 'tools/linked.ts'))
    symlinkSync(path.join(root, 'tools'), path.join(root, 'linked'), 'dir')
    for (const plugin of ['tools/linked.ts', 'linked/plugin.ts']) {
      config(plugin)
      assert.equal(await refusal(), `docs-kit.config.json: plugin ${plugin} is not a regular file under real folders`, plugin)
    }
    // The module must export docsPlugin(), returning hooks the kit knows.
    for (const [index, [source, message]] of ([
      ['export const plugin = {}\n', 'tools/bad.ts must export a function docsPlugin()'],
      ['export function docsPlugin() { return [] }\n', 'tools/bad.ts: docsPlugin() must return an object'],
      ['export function docsPlugin() { return { rules: [] } }\n', 'tools/bad.ts: docsPlugin() returns unknown hook(s): rules'],
      ['export function docsPlugin() { return { ruleIds: [1] } }\n', 'tools/bad.ts: docsPlugin() ruleIds must be a list of strings'],
    ] as const).entries()) {
      const file = `tools/bad-${index}.ts`
      writeFileSync(path.join(root, file), source)
      config(file)
      assert.equal(await refusal(), message.replace('tools/bad.ts', file), source)
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
  assert.equal(pluginProblem({ generated: { source: { generators: {}, projectSourceLink: /x/ }, write: 'w' } }),
    'generated must be { source: { generators: Map, projectSourceLink: RegExp }, write: string }')
  assert.equal(pluginProblem({ contractReader: 'x' }), 'contractReader must be a function')
})

test('issue #302: lock check fails on a changed, added or missing file, a link, a stale lock and another version', () => {
  withFolder(root => {
    const copy = path.join(root, 'kit')
    const problems = () => lockReport(copy).lines.slice(0, -1)
    vendorKit(copy)
    assert.deepEqual(lockReport(copy), { exitCode: 0, lines: [`DOCS-KIT lock: 0 problem(s) for ${lockedFiles(kit).files.length} file(s) of ${VERSION}`] })
    const lock = readLock(copy)
    assert.ok(typeof lock !== 'string')
    assert.equal(lock.version, KIT_VERSION)
    assert.equal(lock.source, 'dashecorp/diagram-contracts')

    // The kit's tests and their fixtures are not shipped and not locked; a copy may hold them or not.
    writeFileSync(path.join(copy, 'extra.test.ts'), '')
    assert.deepEqual(problems(), [])
    appendFileSync(path.join(copy, 'links.ts'), '// changed\n')
    writeFileSync(path.join(copy, 'added.ts'), '')
    rmSync(path.join(copy, 'tables.ts'))
    symlinkSync(path.join(copy, 'config.ts'), path.join(copy, 'linked.ts'))
    assert.deepEqual(problems(), [
      'DOCS-KIT lock linked.ts: not a regular file (a kit holds files and folders only)',
      `DOCS-KIT lock added.ts: not in ${MANIFEST_FILE}`,
      'DOCS-KIT lock links.ts: changed since docs-kit.sha256 was written',
      `DOCS-KIT lock tables.ts: in ${MANIFEST_FILE} but not in the kit`,
    ])
    assert.equal(lockReport(copy).exitCode, 1)
  })
  withFolder(root => {
    const copy = path.join(root, 'kit')
    vendorKit(copy)
    const lockFile = path.join(copy, LOCK_FILE)
    const lock = JSON.parse(readFileSync(lockFile, 'utf8')) as Record<string, unknown>
    const problems = (changed: Record<string, unknown>) => {
      writeFileSync(lockFile, JSON.stringify({ ...lock, ...changed }))
      return lockReport(copy).lines.slice(0, -1)
    }
    assert.deepEqual(problems({ commit: 'a'.repeat(40) }), [])
    assert.deepEqual(problems({ version: '0.0.9' }), [`DOCS-KIT lock ${LOCK_FILE} names version 0.0.9; the kit's code is ${KIT_VERSION}`])
    assert.deepEqual(problems({ kit: 'other-kit' }), [`DOCS-KIT lock ${LOCK_FILE} names the kit "other-kit", not ${KIT_NAME}`])
    assert.deepEqual(problems({ sha256: '0'.repeat(64) }), [`DOCS-KIT lock ${LOCK_FILE}: sha256 is not the SHA-256 of ${MANIFEST_FILE}`])
    assert.deepEqual(problems({ commit: 'main' }), [`DOCS-KIT lock ${LOCK_FILE}: commit is a full commit id, or null in the canonical copy`])
    assert.deepEqual(problems({ extra: 1 }), [`DOCS-KIT lock ${LOCK_FILE} holds exactly the keys kit, version, sha256, source, commit`])
    writeFileSync(lockFile, '{"kit": "docs-kit", "kit": "docs-kit"}')
    assert.deepEqual(lockReport(copy).lines.slice(0, -1), [`DOCS-KIT lock ${LOCK_FILE} cannot be read: duplicate key: kit`])
    // A manifest the lock matches but whose lines are out of order is refused too.
    writeFileSync(lockFile, JSON.stringify(lock))
    const manifest = path.join(copy, MANIFEST_FILE)
    writeFileSync(manifest, readFileSync(manifest, 'utf8').split('\n').filter(Boolean).reverse().join('\n') + '\n')
    assert.ok(lockReport(copy).lines.includes(`DOCS-KIT lock ${MANIFEST_FILE} is not in the order and form lock write gives it`))
  })
})

test('issue #302 (review M1 and L2 of PR #303): only the canonical copy rewrites its lock, and a pinned copy ships no test or fixture', () => {
  withFolder(root => {
    const copy = path.join(root, 'kit')
    vendorKit(copy)
    const lockFile = path.join(copy, LOCK_FILE)
    // The canonical copy (commit null) may rewrite both files after a change, and its lock then holds again.
    appendFileSync(path.join(copy, 'links.ts'), '// changed\n')
    assert.equal(lockReport(copy).exitCode, 1)
    assert.deepEqual(lockWrite(copy), [MANIFEST_FILE, LOCK_FILE])
    assert.equal(lockReport(copy).exitCode, 0)
    // A copy pinned at a commit refuses: an edit followed by lock write would otherwise pass as the pinned commit.
    const pinned = readFileSync(lockFile, 'utf8').replace('"commit": null', `"commit": "${'a'.repeat(40)}"`)
    writeFileSync(lockFile, pinned)
    const manifest = readFileSync(path.join(copy, MANIFEST_FILE), 'utf8')
    appendFileSync(path.join(copy, 'links.ts'), '// changed again\n')
    assert.throws(() => lockWrite(copy), /^Error: lock write refused: this copy is vendored from dashecorp\/diagram-contracts at a{40}; only the canonical copy \(commit null\) rewrites its lock$/)
    assert.equal(readFileSync(lockFile, 'utf8'), pinned)
    assert.equal(readFileSync(path.join(copy, MANIFEST_FILE), 'utf8'), manifest)
    assert.deepEqual(lockReport(copy).lines.slice(0, -1), ['DOCS-KIT lock links.ts: changed since docs-kit.sha256 was written'])
  })
  withFolder(root => {
    const copy = path.join(root, 'kit')
    vendorKit(copy)
    const lockFile = path.join(copy, LOCK_FILE)
    writeFileSync(path.join(copy, 'extra.test.ts'), '')
    mkdirSync(path.join(copy, 'fixtures/x'), { recursive: true })
    writeFileSync(path.join(copy, 'fixtures/x/page.md'), '')
    // Unshipped files are the canonical copy's own; in a pinned copy each one is a problem.
    assert.equal(lockReport(copy).exitCode, 0)
    writeFileSync(lockFile, readFileSync(lockFile, 'utf8').replace('"commit": null', `"commit": "${'b'.repeat(40)}"`))
    assert.deepEqual(lockReport(copy).lines.slice(0, -1), [
      'DOCS-KIT lock extra.test.ts: not shipped (a test or fixture) in a copy pinned at a commit',
      'DOCS-KIT lock fixtures/x/page.md: not shipped (a test or fixture) in a copy pinned at a commit',
    ])
  })
})

test('issue #302: the canonical copy matches its lock, which records version 0.2.0-pre and no commit', () => {
  assert.equal(KIT_VERSION, '0.2.0-pre')
  assert.deepEqual(lockReport(kit).lines, [`DOCS-KIT lock: 0 problem(s) for ${lockedFiles(kit).files.length} file(s) of ${VERSION}`])
  assert.equal(readFileSync(path.join(kit, MANIFEST_FILE), 'utf8'), manifestOf(kit))
  assert.deepEqual(readLock(kit), { ...readLock(kit) as object, kit: KIT_NAME, version: KIT_VERSION, source: 'dashecorp/diagram-contracts', commit: null })
  // The shipped files: the code, the README and the licence; never a test or a fixture.
  const files = lockedFiles(kit).files
  assert.ok(files.includes('docs-kit.ts') && files.includes('README.md') && files.includes('LICENSE'), files.join(', '))
  assert.ok(files.every(file => !file.endsWith('.test.ts') && !file.startsWith('fixtures/')), files.join(', '))
})

test('issue #302: --version prints the name and version alone, and every other command prints them first', async () => {
  const log = console.log
  const printed: string[] = []
  console.log = (line: string) => { printed.push(line) }
  try {
    assert.equal(await main(['--version']), 0)
    assert.equal(await main(['lock', 'check']), 0)
  } finally {
    console.log = log
  }
  assert.equal(printed[0], VERSION)
  assert.equal(printed[1], `${VERSION} lock check`)
})
