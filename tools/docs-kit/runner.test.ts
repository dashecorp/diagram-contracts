// Docs kit build step C3 (issue #300; the owner's milestone C plan, sections 2 to 4): the kit's
// own tests of what moved in with this step, on small repositories of their own: the run allowlist of (program,
// script) pairs and the folders no list may name (review L1 of PR #299), the guide runner, the record exemption kept
// to the kit's own checkers (review L3), the workflow's `on:` block, and the evidence step's repeated reports and
// plugin hook.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { triggerGap } from './ci-workflow.ts'
import { CONFIG_FILE, DEFAULT_STANDARD, kitConfig, NEVER_ENTERED } from './config.ts'
import { evidenceReport, mergedOutcomes, repeatedOption } from './evidence.ts'
import { isGuideRunner, runGuideStep } from './guides.ts'
import { NO_PLUGIN, type DocsPlugin } from './plugin.ts'
import { checkDocsStandard, guideCheckers, guideSteps, runPlan, type GuideStep } from './standard.ts'

function withFolder(files: Record<string, string>, use: (root: string) => void | Promise<void>): Promise<void> | void {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'docs-kit-runner-')))
  const done = () => rmSync(root, { recursive: true, force: true })
  try {
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
      writeFileSync(path.join(root, file), text)
    }
    const result = use(root)
    if (result instanceof Promise) return result.finally(done)
    done()
    return undefined
  } catch (error) {
    done()
    throw error
  }
}

const config = (standard: Record<string, unknown>) =>
  JSON.stringify({ version: 1, pages: { include: ['docs/**/*.md'] }, standard: { ...DEFAULT_STANDARD, ...standard } })

/** The message kitConfig throws for the folder's config file; empty when it throws none. */
function configError(root: string): string {
  try {
    kitConfig(root)
    return ''
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}

const page = (fields: Record<string, string>, body: string) =>
  ['---', ...Object.entries(fields).map(([key, value]) => `${key}: ${value}`), '---', '', body, ''].join('\n')

test('issue #300: no settings list, path or run script may name node_modules, .git or .github, and a run entry names node and one script', () => {
  assert.deepEqual(NEVER_ENTERED, ['node_modules', '.git', '.github'])
  withFolder({}, root => {
    for (const [standard, message] of [
      [{ pathRoots: ['apps', 'node_modules'] }, 'standard.pathRoots may not name node_modules, .git, .github'],
      [{ testRoots: ['.git'] }, 'standard.testRoots may not name node_modules, .git, .github'],
      [{ rootPages: ['.github'] }, 'standard.rootPages may not name node_modules, .git, .github'],
      [{ fields: 'node_modules/x.json' }, 'standard.fields may not be under node_modules, .git, .github'],
      [{ guideRunner: '.github/x.test.ts' }, 'standard.guideRunner may not be under node_modules, .git, .github'],
      [{ run: [{ program: 'node', script: 'node_modules/p/cli.js' }] }, 'a standard.run script may not be under node_modules, .git, .github: node_modules/p/cli.js'],
      [{ run: [{ program: 'node', script: 'tools/.git/hooks.mjs' }] }, 'a standard.run script may not be under node_modules, .git, .github: tools/.git/hooks.mjs'],
      [{ run: [{ program: 'node', script: '.github/x.mjs' }] }, 'a standard.run script may not be under node_modules, .git, .github: .github/x.mjs'],
      [{ run: [{ program: 'node', script: 'tools' }, { program: 'node', script: 'tools' }] }, 'standard.run lists tools twice; a script listed more than once pins args on every entry'],
      [{ run: [{ program: 'node', script: '../x.mjs' }] }, 'a standard.run script must be a relative file path'],
      [{ run: [{ program: 'node', script: 'tools/*.mjs' }] }, 'a standard.run script must be a relative file path'],
      // Kit 0.1.1 part 2 (issue #315): python3 only through an interpreter entry, which this config does not have.
      [{ run: [{ program: 'python3', script: 'kit/brain.py' }] },
        'standard.run names python3, which runs only through an interpreter entry (standard.interpreters.python3); this config has none'],
      [{ run: [{ program: '/usr/bin/node', script: 'x.mjs' }] }, 'standard.run allows the programs node, python3 only, not "/usr/bin/node"'],
      [{ run: [{ program: 'python', script: 'x.py' }] }, 'standard.run allows the programs node, python3 only, not "python"'],
      [{ run: [{ program: 'node', script: 'x.mjs', flags: ['-I'] }] }, 'unknown key(s) in a standard.run entry: flags'],
      [{ run: ['node x.mjs'] }, 'a standard.run entry must be an object'],
    ] as const) {
      writeFileSync(path.join(root, CONFIG_FILE), config(standard))
      assert.equal(configError(root), `${CONFIG_FILE}: ${message}`, JSON.stringify(standard))
    }
    // The workflow lives under .github by GitHub's rule, so it alone may.
    writeFileSync(path.join(root, CONFIG_FILE), config({ workflow: '.github/workflows/docs.yml', run: [] }))
    assert.equal(configError(root), '')
  })
})

test('issue #300: a run line runs only a script the allowlist names exactly, never under node_modules, .git or .github', () => {
  const run = [{ program: 'node' as const, script: 'bin/hello.mjs' }]
  withFolder({ 'bin/hello.mjs': '', 'bin/other.mjs': '', 'node_modules/p/cli.js': '', 'package.json': '' }, root => {
    const flag = '--disallow-code-generation-from-strings'
    assert.deepEqual(runPlan(root, '.', 'node bin/hello.mjs one', {}, run), { args: [flag, 'bin/hello.mjs', 'one'] })
    // The block's directory is part of the script's path, as the reader sees it.
    assert.deepEqual(runPlan(root, 'bin', 'node hello.mjs', {}, run), { args: [flag, 'hello.mjs'] })
    const refused = 'node runs only a script the run allowlist names (standard.run in docs-kit.config.json), not '
    assert.deepEqual(runPlan(root, '.', 'node bin/other.mjs', {}, run), { problem: refused + 'bin/other.mjs' })
    assert.deepEqual(runPlan(root, '.', 'npm run other', { other: 'node bin/other.mjs' }, run),
      { problem: `npm run other is "node bin/other.mjs", which the runner cannot run: ${refused}bin/other.mjs` })
    assert.deepEqual(runPlan(root, '.', 'npm run hello', { hello: 'node bin/hello.mjs' }, run), { args: [flag, 'bin/hello.mjs'] })
    // A folder the kit never enters is refused before the allowlist is read, even when an entry names it.
    const listed = [{ program: 'node' as const, script: 'node_modules/p/cli.js' }]
    assert.deepEqual(runPlan(root, '.', 'node node_modules/p/cli.js', {}, listed),
      { problem: 'node never runs a script under node_modules, .git, .github: node_modules/p/cli.js' })
    assert.deepEqual(runPlan(root, 'node_modules', 'node p/cli.js', {}, listed),
      { problem: 'node never runs a script under node_modules, .git, .github: node_modules/p/cli.js' })
    // Without a config file the allowlist is the pilot's: one script, not this repository's bin/.
    assert.deepEqual(runPlan(root, '.', 'node bin/hello.mjs', {}), { problem: refused + 'bin/hello.mjs' })
  })
})

test('issue #300: the runner runs an allowed script with PATH alone, and refuses an unlisted one at run time too', async () => {
  await withFolder({
    [CONFIG_FILE]: config({ run: [{ program: 'node', script: 'bin/env.mjs' }], guideRunner: 'checks/guides.test.ts' }),
    'bin/env.mjs': "console.log(process.env.PATH ? 'PATH' : 'no PATH', process.env.DOCS_KIT_PROBE ?? 'nothing else')\n",
    'bin/other.mjs': "console.log('ran')\n",
  }, async root => {
    const step = (text: string): GuideStep => ({ doc: 'docs/x.md', line: 1, title: 'x', role: 'run', cwd: '.', timeout: 20,
      commands: [{ line: 2, text }], output: { lines: ['PATH nothing else'], match: 'exact' } })
    // A variable of the test's own environment does not reach the step: PATH is the only one passed.
    process.env.DOCS_KIT_PROBE = 'leaked'
    try {
      assert.equal(await runGuideStep(root, NO_PLUGIN, step('node bin/env.mjs')), undefined)
    } finally {
      delete process.env.DOCS_KIT_PROBE
    }
    assert.equal(await runGuideStep(root, NO_PLUGIN, step('node bin/other.mjs')),
      'line 2, "node bin/other.mjs": refused: node runs only a script the run allowlist names (standard.run in docs-kit.config.json), not bin/other.mjs')
    // Review L2 of PR #299: a runner file can tell whether it is the one the config names.
    assert.equal(isGuideRunner(root, path.join(root, 'checks/guides.test.ts')), true)
    assert.equal(isGuideRunner(root, path.join(root, 'checks/other.test.ts')), false)
  })
})

test('issue #300: only the kit\'s own checkers hold a record; a plugin checker that claims one is refused', () => {
  const claims: DocsPlugin = { ...NO_PLUGIN, checkers: { notes: { takes: 'prose', record: { onlyOn: 'docs/notes.md' }, check: async () => undefined } } }
  assert.throws(() => guideCheckers(claims), /^Error: the plugin's checker\(s\) notes claim a record; only the kit's own checkers hold one$/)
  // The kit's decision-ledger keeps its record on the decisions log only; a plain plugin checker exempts no line.
  const plain: DocsPlugin = { ...NO_PLUGIN, checkers: { notes: { takes: 'prose', check: async () => undefined } } }
  withFolder({
    [CONFIG_FILE]: config({ run: [] }),
    'docs/notes.md': page({ title: 'Notes', kind: 'guide', status: 'current', owner: 'lead', describes: '[docs]' },
      '# Notes\n\n<!-- doc:check=notes -->\nRun `npm ci` and read `docs/missing.md`.'),
  }, root => {
    assert.deepEqual(checkDocsStandard(root, plain).violations.map(({ rule, line, message }) => `${rule} ${line}: ${message}`), [
      'DOCS-guide 12: a command in inline code is a step CI never runs: put `npm ci` in a doc:run or doc:ci block',
      'DOCS-exists 12: names a missing path: docs/missing.md',
    ])
  })
})

test('issue #300: a workflow counts only when it runs on every pull request, read from its on: block', () => {
  const jobs = '\njobs:\n  check:\n    runs-on: ubuntu-24.04\n    steps:\n      - run: node x.mjs --check\n'
  const cases: [string, string | undefined][] = [
    ['on:\n  pull_request:\n  push:\n    branches: [main]', undefined],
    ['on: [push, pull_request]', undefined],
    ['on: pull_request', undefined],
    ['"on":\n  - pull_request\n  - push', undefined],
    ['on:\n  pull_request:\n    # the defaults and edited\n    types: [opened, synchronize, reopened, edited]\n  push:\n    branches:\n      - main\n    tags: [v*]', undefined],
    ['on:\n  pull_request: {}\n  workflow_dispatch:', undefined],
    ['', 'it has no on: block'],
    ['on: push', 'it has no pull_request trigger'],
    ['on:\n  push:\n  schedule:\n    - cron: 0 6 * * 1', 'it has no pull_request trigger'],
    ['on:\n  pull_request:\n    paths: [docs/**]', 'its pull_request trigger has a paths: filter'],
    ['on:\n  pull_request:\n    paths-ignore:\n      - docs/**', 'its pull_request trigger has a paths-ignore: filter'],
    ['on:\n  pull_request:\n    branches: [main]', 'its pull_request trigger has a branches: filter'],
    ['on:\n  pull_request:\n    branches-ignore: [wip]', 'its pull_request trigger has a branches-ignore: filter'],
    ['on:\n  pull_request:\n    types: [opened]', 'its pull_request types leave out synchronize, reopened'],
    ['on:\n  pull_request:\n  push:\n    paths: [src/**]', 'its push trigger has a paths: filter'],
    ['on:\n  pull_request:\n  push:\n    paths-ignore: [docs/**]', 'its push trigger has a paths-ignore: filter'],
    ['on:\n  pull_request:\n    unknown: x', 'its pull_request trigger holds unknown:, which is not read'],
    ['on:\n  pull_request: { paths: [x] }', 'its pull_request trigger is not read: { paths: [x] }'],
    ['on: { pull_request: {} }', 'its on: value is not read: { pull_request: {} }'],
    ['on: pull_request\non: push', 'it has more than one on: key'],
  ]
  for (const [on, gap] of cases) assert.equal(triggerGap(on + jobs), gap, on)
})

test('issue #300: a step of a workflow with a paths: filter keeps neither a doc:ci line nor a generated page current', () => {
  const generated = 'docs/generated.md'
  const files = (on: string): Record<string, string> => ({
    [CONFIG_FILE]: config({ fields: 'fields.json', run: [] }),
    'fields.json': JSON.stringify({ pages: {}, generators: { 'bin/gen.mjs': { pages: [generated], check: 'node bin/gen.mjs --check' } } }),
    'bin/gen.mjs': '',
    '.github/workflows/ci.yml': `${on}\njobs:\n  check:\n    runs-on: ubuntu-24.04\n    steps:\n      - run: node bin/gen.mjs --check\n`,
    [generated]: page({ title: 'Gen', kind: 'reference', status: 'current', owner: 'lead', describes: '[bin/gen.mjs]', generated_by: 'bin/gen.mjs' },
      '# Gen\n\nGenerated by bin/gen.mjs (v1). Do not edit; regenerate it.'),
    'docs/guide.md': page({ title: 'Guide', kind: 'guide', status: 'draft', owner: 'lead', describes: '[bin/gen.mjs]' },
      '# Guide\n\n```sh doc:ci\nnode bin/gen.mjs --check\n```'),
  })
  const shown = (root: string) => checkDocsStandard(root, NO_PLUGIN).violations.map(({ rule, file, line, message }) => `${rule} ${file}:${line}: ${message}`)
  withFolder(files('on:\n  pull_request:\n  push:\n    branches: [main]'), root => assert.deepEqual(shown(root), []))
  withFolder(files('on:\n  pull_request:\n    paths: [docs/**]'), root => assert.deepEqual(shown(root), [
    'DOCS-current docs/generated.md:4: .github/workflows/ci.yml does not run on every pull request (its pull_request trigger has a paths: filter), so no step of it keeps this page current',
    'DOCS-guide docs/guide.md:12: .github/workflows/ci.yml does not run on every pull request (its pull_request trigger has a paths: filter), so no step of it keeps this line true',
  ]))
})

test('issue #300: the evidence step reads one report or several, and the plugin\'s proven tests come in through its hook', () => {
  const report = (file: string, cases: string) => `<testsuites>\n${cases.replaceAll('FILE', file)}\n</testsuites>\n`
  withFolder({
    [CONFIG_FILE]: config({ run: [{ program: 'node', script: 'bin/hello.mjs' }], testRoots: ['checks'], guideRunner: 'checks/guides.test.ts' }),
    'bin/hello.mjs': '',
    'checks/a.test.ts': "test('listed', () => {})\n",
    'docs/guide.md': page({ title: 'Guide', kind: 'guide', status: 'draft', owner: 'lead', describes: '[bin/hello.mjs]' },
      '# Guide\n\n```sh doc:run\nnode bin/hello.mjs\n```'),
  }, root => {
    const runner = path.join(root, 'checks/guides.test.ts')
    const listed = path.join(root, 'checks/a.test.ts')
    const guides = report(runner, '<testcase name="docs/guide.md step 1 (run)" file="FILE"/>')
    const plugin: DocsPlugin = { ...NO_PLUGIN, provenTests: { label: 'listed test(s)', names: 'the listing names a test', rule: 'DOCS-blocks',
      tests: () => [{ doc: 'docs/guide.md', line: 9, file: 'checks/a.test.ts', title: 'listed' }] } }
    assert.deepEqual(guideSteps(root, NO_PLUGIN).map(step => step.title), ['docs/guide.md step 1 (run)'])
    // Without the hook the count line names no other tests.
    assert.deepEqual(evidenceReport(root, NO_PLUGIN, [guides]).lines,
      ['DOCS evidence: 0 problem(s) for 0 named test(s), 1 guide step(s) and 0 verified-by marker(s) in 1 reported test case(s)'])
    // With it, its test must have passed too: absent from the one report, then passed in a second one.
    assert.deepEqual(evidenceReport(root, plugin, [guides]), { exitCode: 1, lines: [
      "DOCS docs/guide.md:9: the listing names a test this run's report does not hold (not run, renamed, or a test with subtests): checks/a.test.ts > listed",
      'DOCS evidence: 1 problem(s) for 0 named test(s), 1 guide step(s), 0 verified-by marker(s) and 1 listed test(s) in 1 reported test case(s)',
    ] })
    const second = report(listed, '<testcase name="listed" file="FILE"/>')
    assert.deepEqual(evidenceReport(root, plugin, [guides, second]), { exitCode: 0, lines: [
      'DOCS evidence: 0 problem(s) for 0 named test(s), 1 guide step(s), 0 verified-by marker(s) and 1 listed test(s) in 2 reported test case(s)',
    ] })
    // A test in two reports counts only when it passed in both.
    const failed = report(listed, '<testcase name="listed" file="FILE"><failure message="no"/></testcase>')
    assert.deepEqual(mergedOutcomes([second, failed], root).get('checks/a.test.ts > listed'), ['passed', 'failed'])
    assert.equal(evidenceReport(root, plugin, [guides, second, failed]).exitCode, 1)
    // No test case in any report is a problem in itself.
    assert.ok(evidenceReport(root, NO_PLUGIN, ['<testsuites/>', '<testsuites/>']).lines
      .includes('DOCS evidence: the reports hold no test case; was it written by the Tests step?'))
  })
})

test('issue #300: --junit may be given more than once; anything else is misuse', () => {
  const exitCode = process.exitCode
  const log = console.log
  const printed: string[] = []
  console.log = (line: string) => { printed.push(line) }
  try {
    assert.deepEqual(repeatedOption('--junit', 'usage', ['--junit', 'a.xml']), ['a.xml'])
    assert.deepEqual(repeatedOption('--junit', 'usage', ['--junit', 'a.xml', '--junit', 'b.xml']), ['a.xml', 'b.xml'])
    for (const args of [[], ['--junit'], ['--junit', ''], ['--junit', 'a.xml', 'b.xml'], ['--event', 'a.json'], ['--junit', 'a.xml', '--other', 'b']]) {
      process.exitCode = 0
      assert.equal(repeatedOption('--junit', 'usage', args), undefined, args.join(' '))
      assert.equal(process.exitCode, 2)
    }
  } finally {
    console.log = log
    process.exitCode = exitCode
  }
  assert.equal(printed.length, 6)
})
