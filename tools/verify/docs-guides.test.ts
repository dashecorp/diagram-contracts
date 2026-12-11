// Issue #252 (Docs Standard slice 3b, M168): the guide runner. The first tests are this repository's guide steps, one
// test per step, titled `<guide> step <n> (<role>)`; docs-evidence.ts, after G5, requires each one passed in the Tests
// step's JUnit report. The rest prove the runner on copies of fixtures/docs-standard-guides (a step may write, so a
// fixture is never run in place).
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test, { after } from 'node:test'
import { pathToFileURL } from 'node:url'

import { evidenceReport } from './docs-evidence.ts'
import { guideTest, runGuideStep } from './docs-guides.ts'
import { guideSteps, type GuideStep } from './docs-standard.ts'

const repo = path.resolve(import.meta.dirname, '../..')
const fixture = path.join(import.meta.dirname, 'fixtures/docs-standard-guides')

// One top-level test per step, called here so the report names this file (GUIDE_RUNNER) for each.
for (const step of guideSteps(repo)) test(...guideTest(repo, step))

const copy = realpathSync(mkdtempSync(path.join(tmpdir(), 'docs-guides-')))
cpSync(fixture, copy, { recursive: true })
after(() => rmSync(copy, { recursive: true, force: true }))

/** The fixture step titled `title`, run in the copy. */
async function run(title: string): Promise<string | undefined> {
  const step = guideSteps(copy).find(candidate => candidate.title === title)
  assert.ok(step, title)
  return runGuideStep(copy, step)
}

test('slice 3b: a step passes when each line exits 0 and its output is what the doc:output block shows', async () => {
  for (const title of ['docs/runtime/pass.md step 1 (run)', 'docs/good/current.md step 1 (run)', 'docs/good/current.md step 2 (run)',
    'docs/good/draft.md step 1 (run)']) assert.equal(await run(title), undefined, title)
  // The arguments as the reader sees them, PATH as the only environment variable, code generation from strings off.
  assert.equal(await run('docs/runtime/lines.md step 1 (run)'), undefined)
})

test('slice 3b: a failing line, a timeout, too much output and a wrong output each fail the step, naming the line', async () => {
  assert.equal(await run('docs/runtime/fail.md step 1 (run)'), 'line 12, "node tools/fail.mjs": exited with 3\nbroken step')
  assert.equal(await run('docs/runtime/second.md step 1 (run)'), 'line 13, "node tools/fail.mjs": exited with 3\nbroken step')
  const started = Date.now()
  assert.equal(await run('docs/runtime/slow.md step 1 (run)'), 'line 12, "node tools/sleep.mjs": did not finish within 1 s')
  assert.ok(Date.now() - started < 20_000)
  assert.equal(await run('docs/runtime/loud.md step 1 (run)'), 'line 12, "node tools/loud.mjs": printed more than 1048576 bytes')
  assert.equal(await run('docs/runtime/wrong.md step 1 (run)'), 'printed\nhello from a guide\nbut its doc:output block shows\ngoodbye')
})

test('slice 3b review L3: the abort signal of the test stops a running step and kills its process group', async () => {
  const step: GuideStep = { doc: 'docs/x.md', line: 1, title: 'x', role: 'run', cwd: '.', timeout: 60,
    commands: [{ line: 2, text: 'node tools/sleep.mjs' }, { line: 3, text: 'node tools/hello.mjs' }] }
  const controller = new AbortController()
  const started = Date.now()
  const running = runGuideStep(copy, step, controller.signal)
  setTimeout(() => controller.abort(), 300)
  assert.equal(await running, 'line 2, "node tools/sleep.mjs": stopped with the test (its process group was killed)')
  assert.ok(Date.now() - started < 20_000)
  // Already stopped: the next line does not start.
  assert.equal(await runGuideStep(copy, step, controller.signal), 'line 2, "node tools/sleep.mjs": not started, the test was stopped')
})

test('slice 3b: the runner refuses at run time every line all.ts refuses, and runs no server or check step yet', async () => {
  assert.match(await run('docs/broken/refused.md step 1 (run)') ?? '', /^line 12, "node tools\/hello\.mjs \| tr a-z A-Z": refused: "\|" is read by a shell/)
  const step = (text: string): GuideStep => ({ doc: 'docs/x.md', line: 1, title: 'x', role: 'run', commands: [{ line: 2, text }], cwd: '.', timeout: 5 })
  for (const [text, reason] of [
    ['node tools/hello.mjs; node tools/fail.mjs', '";" is read by a shell'],
    ['node tools/hello.mjs && node tools/fail.mjs', '"&" is read by a shell'],
    ['node ../outside.mjs', 'node runs a script inside the repository'],
    ['node /etc/hostname', 'node runs a script inside the repository'],
    ['npm run nope', 'package.json has no script "nope"'],
    ['npm test', 'npm test runs every test'],
    ['npm ci', 'npm ci may appear only in a doc:ci block'],
    ['dotnet build', 'dotnet may appear only in a doc:ci block'],
    ['git status', 'git may appear only in a doc:ci block'],
    ['sh -c true', 'sh may appear only in a doc:ci block'],
  ] as const) assert.equal((await runGuideStep(copy, step(text)))?.startsWith(`line 2, "${text}": refused: ${reason}`), true, text)
  assert.equal(await run('docs/broken/tags.md step 4 (server)'), 'no server runner is built yet (slices 3c and 3e)')
  assert.equal(await run('docs/broken/tags.md step 5 (check)'), 'no check runner is built yet (slices 3c and 3e)')
  assert.equal(await run('docs/broken/tags.md step 3 (run)'), 'the block holds no command')
})

test('slice 3b: a step that writes into the checkout is caught by ci.yml\'s clean-checkout proof after the Tests step', async () => {
  // The runner itself lets the write through (it cannot tell a step's write from another test file's in parallel)...
  assert.equal(await run('docs/runtime/write.md step 1 (run)'), undefined)
  assert.ok(existsSync(path.join(copy, 'written.txt')))
  // ...and the check job proves the checkout unchanged after the Tests step, before G5 and before the evidence step.
  const ci = readFileSync(path.join(repo, '.github/workflows/ci.yml'), 'utf8')
  const at = (text: string) => ci.indexOf(text)
  assert.ok(at('      - name: Tests\n') > 0)
  assert.ok(at('      - name: Tests\n') < at('git_clean diff --exit-code'))
  assert.ok(at('test -z "$status"') < at('tools/verify/docs-evidence.ts --junit'))
})

/** This process's environment without node:test's own variables, so a nested `node --test` uses its reporters. */
function childEnv(): Record<string, string> {
  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(process.env)) if (value !== undefined && !key.startsWith('NODE_TEST')) env[key] = value
  return env
}

test('slice 3b: end to end, every guide step is a test in the JUnit report, and docs-evidence.ts requires each passed', () => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'docs-guides-e2e-')))
  try {
    cpSync(fixture, root, { recursive: true })
    rmSync(path.join(root, 'docs/broken'), { recursive: true })
    for (const page of ['lines', 'fail', 'slow', 'wrong', 'loud', 'second', 'write']) rmSync(path.join(root, `docs/runtime/${page}.md`))
    // The loop at the top of this file, pointed at the copy.
    const runner = pathToFileURL(path.join(import.meta.dirname, 'docs-guides.ts')).href
    const standard = pathToFileURL(path.join(import.meta.dirname, 'docs-standard.ts')).href
    mkdirSync(path.join(root, 'tools/verify'), { recursive: true })
    writeFileSync(path.join(root, 'tools/verify/docs-guides.test.ts'), [
      "import test from 'node:test'",
      `import { guideSteps } from ${JSON.stringify(standard)}`,
      `import { guideTest } from ${JSON.stringify(runner)}`,
      `for (const step of guideSteps(${JSON.stringify(root)})) test(...guideTest(${JSON.stringify(root)}, step))`,
      '',
    ].join('\n'))
    const report = path.join(root, 'report.xml')
    const tests = () => spawnSync(process.execPath, ['--disallow-code-generation-from-strings', '--test', '--test-reporter=junit',
      `--test-reporter-destination=${report}`, 'tools/verify/docs-guides.test.ts'], { cwd: root, encoding: 'utf8', env: childEnv() })
    const first = tests()
    assert.equal(first.status, 0, first.stdout + first.stderr)
    assert.deepEqual(evidenceReport(root, readFileSync(report, 'utf8')), {
      lines: ['DOCS evidence: 0 problem(s) for 0 named test(s) and 4 guide step(s) in 4 reported test case(s)'], exitCode: 0,
    })
    // A step the run did not hold (here: a guide added after it) fails the evidence step.
    writeFileSync(path.join(root, 'docs/runtime/fail.md'), readFileSync(path.join(fixture, 'docs/runtime/fail.md'), 'utf8'))
    assert.deepEqual(evidenceReport(root, readFileSync(report, 'utf8')).lines[0],
      "DOCS docs/runtime/fail.md:11: this run's report does not hold the guide step (not run by tools/verify/docs-guides.test.ts): docs/runtime/fail.md step 1 (run)")
    // A failing step fails the Tests step, and the evidence step too.
    assert.equal(tests().status, 1)
    assert.deepEqual(evidenceReport(root, readFileSync(report, 'utf8')), {
      lines: [
        'DOCS docs/runtime/fail.md:11: this run reports the guide step as failed, not passed: docs/runtime/fail.md step 1 (run)',
        'DOCS evidence: 1 problem(s) for 0 named test(s) and 5 guide step(s) in 5 reported test case(s)',
      ],
      exitCode: 1,
    })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
