// Issue #252 (Docs Standard slice 3b, M168): the guide runner. The first tests are this repository's guide steps, one
// test per step, titled `<guide> step <n> (<role>)`; docs-evidence.ts, after G5, requires each one passed in the Tests
// step's JUnit report. The rest prove the runner on copies of fixtures/docs-standard-guides (a step may write, so a
// fixture is never run in place).
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test, { after } from 'node:test'
import { pathToFileURL } from 'node:url'

import { newEvent } from '../../apps/node/src/commons/event.ts'
import { isGuideRunner } from '../docs-kit/guides.ts'
import { evidenceReport } from './docs-evidence.ts'
import { gateFixtureSource } from './docs-guide-checks.ts'
import { guideTest, runGuideStep } from './docs-guides.ts'
import { GUIDE_RUNNER, guideSteps, type GuideStep } from './docs-standard.ts'

const repo = path.resolve(import.meta.dirname, '../..')
const fixture = path.join(import.meta.dirname, 'fixtures/docs-standard-guides')

// The app code the checkers run (slice 3c): a verifier module never imports it, so this test file hands it in.
const code = { newEvent }

// One top-level test per step, called here so the report names this file (GUIDE_RUNNER) for each.
for (const step of guideSteps(repo)) test(...guideTest(repo, step, code))

// Issue #300 (review L2 of PR #299): the evidence step trusts the config's guide runner, so this file checks it is that
// runner; if the config named another file, every step above would be missing from the report under that name.
test('issue #300: this file is the guide runner docs-kit.config.json names, where the evidence step looks for each step', () => {
  assert.equal(path.relative(repo, import.meta.filename).split(path.sep).join('/'), GUIDE_RUNNER)
  assert.equal(isGuideRunner(repo, import.meta.filename), true)
  assert.equal(isGuideRunner(repo, path.join(repo, 'tools/verify/docs-evidence.test.ts')), false)
})

const copy = realpathSync(mkdtempSync(path.join(tmpdir(), 'docs-guides-')))
cpSync(fixture, copy, { recursive: true })
after(() => rmSync(copy, { recursive: true, force: true }))

/** The fixture step titled `title`, run in the copy. */
async function run(title: string): Promise<string | undefined> {
  const step = guideSteps(copy).find(candidate => candidate.title === title)
  assert.ok(step, title)
  return runGuideStep(copy, step, undefined, code)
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

test('slice 3b: the runner refuses at run time every line all.ts refuses, and runs no server step yet', async () => {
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
  assert.equal(await run('docs/broken/tags.md step 4 (server)'), 'no server runner is built yet (slice 3e)')
  assert.equal(await run('docs/broken/tags.md step 6 (check)'), 'refused: no checker named "nothing" is registered')
  assert.equal(await run('docs/broken/tags.md step 3 (run)'), 'the block holds no command')
})

// Issue #256 (slice 3c): the named checkers hold a guide's snippets to this repository's code.
test('slice 3c: event-envelope fails a missing field, a wrong type, an unknown field, a wrong version or type, and bad JSON', async () => {
  assert.equal(await run('docs/checks/envelope.md step 1 (check)'), 'line 11: the envelope lacks "correlationId"; newEvent() always sets it')
  assert.equal(await run('docs/checks/envelope.md step 2 (check)'), [
    'line 28: "occurredAt" is "soon", not a whole number (DomainEvent.occurredAt: number)',
    'line 30: "causationId" is 7, not a string or null (DomainEvent.causationId: string | null)',
    'line 32: "payload" is [], not a JSON object (DomainEvent.payload: Readonly<Record<string, unknown>>)',
  ].join('\n'))
  assert.equal(await run('docs/checks/envelope.md step 3 (check)'),
    'line 45: "traceId" is not an envelope field; newEvent() returns eventId, type, schemaVersion, occurredAt, aggregateId, causationId, correlationId, payload')
  assert.equal(await run('docs/checks/envelope.md step 4 (check)'), [
    'line 54: "schemaVersion" is 2; newEvent() publishes version 1',
    'line 53: "type" is "BookTeleported", which no module manifest in apps/node/src publishes (read by the G3 manifest reader)',
  ].join('\n'))
  assert.match(await run('docs/checks/envelope.md step 5 (check)') ?? '', /^the example is not JSON: /)
  assert.equal(await run('docs/broken/tags.md step 5 (check)'),
    'line 52: the envelope lacks "eventId", "type", "schemaVersion", "occurredAt", "aggregateId", "causationId", "correlationId", "payload"; newEvent() always sets them')
  // A right envelope passes: the fields, types and version newEvent() builds, and a type a module publishes.
  assert.equal(await run('docs/checks/envelope.md step 6 (check)'), undefined)
  // Without the app code handed in, the checker refuses rather than pass.
  const right = guideSteps(copy).find(step => step.title === 'docs/checks/envelope.md step 6 (check)')
  assert.ok(right)
  assert.equal(await runGuideStep(copy, right), 'refused: the runner was given no app code; docs-guides.test.ts passes newEvent() from apps/node/src/commons/event.ts')
})

test('slice 3c review L2: the payload may abbreviate the publisher\'s payload type, never add or misspell a key', async () => {
  assert.equal(await run('docs/checks/envelope.md step 7 (check)'), [
    'line 89: the payload key "patronID" is not a field of BookPlacedOnHold (apps/node/src/lending/patron/domain/events.ts: patronId, bookId, libraryBranchId, till)',
    'line 89: the payload key "colour" is not a field of BookPlacedOnHold (apps/node/src/lending/patron/domain/events.ts: patronId, bookId, libraryBranchId, till)',
  ].join('\n'))
  // An event whose publisher declares no payload type in a domain/events.ts cannot be the example.
  assert.equal(await run('docs/checks/envelope.md step 8 (check)'),
    'line 102: no apps/node/src/**/domain/events.ts declares the payload type BookDuplicateHoldFound, so its payload cannot be checked')
})

test('slice 3c review L1: the guide\'s example is a root BookPlacedOnHold, as the use case publishes it (causationId null)', () => {
  const page = readFileSync(path.join(repo, 'docs/contract-format.md'), 'utf8')
  const block = /```json doc:check=event-envelope\n([\s\S]*?)\n```/.exec(page)?.[1]
  assert.ok(block)
  const example = JSON.parse(block) as { type: string; causationId: unknown }
  assert.deepEqual([example.type, example.causationId], ['BookPlacedOnHold', null])
  const useCase = readFileSync(path.join(repo, 'apps/node/src/lending/patron/application/place-on-hold.ts'), 'utf8')
  assert.match(useCase, /publishPatronEvent\(\s*ports,\s*'BookPlacedOnHold',[^()]*,\s*null,\s*\)/)
})

test('slice 3c: contract-markers fails a marker the contract reader refuses or no linked page holds', async () => {
  assert.equal(await run('docs/checks/markers.md step 1 (check)'),
    'line 12: the contract reader refuses "%% contract modules" in a flowchart diagram: malformed contract marker')
  assert.equal(await run('docs/checks/markers.md step 2 (check)'),
    'line 15: "%% test: place-on-hold" follows no "%% contract: ..." example; a sequence diagram carries "%% contract: flow" then "%% test: <flow>"')
  assert.equal(await run('docs/checks/markers.md step 3 (check)'),
    'line 18: the contract reader refuses "%% contract: flow" in a flowchart diagram: flowchart contract must not be named "flow"')
  assert.equal(await run('docs/checks/markers.md step 4 (check)'),
    'line 21: the contract reader refuses "%% contract: flow" with "%% test: Place_On_Hold" in a sequence diagram: third line must be "%% test: <flow-name>", the file\'s name (Place_On_Hold)')
  assert.equal(await run('docs/checks/markers.md step 5 (check)'), [
    'line 24: no page the paragraph links to (docs/checks/flows/place-on-hold.md) holds a flowchart contract "catalogue"',
    'line 25: no page the paragraph links to (docs/checks/flows/place-on-hold.md) holds a sequence contract "flow" for flow "return-book"',
  ].join('\n'))
  assert.equal(await run('docs/checks/markers.md step 6 (check)'), 'line 27: the paragraph after the marker shows no Mermaid marker (`%% ...`) in inline code')
  assert.equal(await run('docs/checks/markers.md step 7 (check)'), undefined)
})

// Issue #282: gate-finding runs the gates on the fixture its block names and holds each line to what they print.
test('issue #282: gate-finding fails a line the gates do not print, a fixture they pass and a fixture that does not exist', async () => {
  const fixtures = 'tools/verify/fixtures'
  const finding = 'G2 src/catalogue/domain/a.ts:1: built-in not allowed in domain: node:fs'
  assert.equal(await run('docs/checks/gate.md step 1 (check)'),
    `line 14: the gates do not print "${finding.replace('node:fs', 'node:path')}" for ${fixtures}/g2/domain-uses-fs; they print "${finding}"\n` +
    `line 13: the gates also print "${finding}" for ${fixtures}/g2/domain-uses-fs; the block shows every finding they print`)
  assert.equal(await run('docs/checks/gate.md step 2 (check)'), [
    `line 19: the gates pass on ${fixtures}/good; a finding comes from a fixture they fail`,
    `line 20: the gates do not print "${finding}" for ${fixtures}/good; they print no finding`,
  ].join('\n'))
  assert.equal(await run('docs/checks/gate.md step 3 (check)'), `line 25: fixture=g2/no-such-fixture names no directory with a src/ under ${fixtures}`)
  // The finding the gates print passes; a block without a fixture, or with one outside the fixtures, is refused.
  assert.equal(await run('docs/checks/gate.md step 4 (check)'), undefined)
  assert.equal(await run('docs/checks/gate.md step 5 (check)'), `line 37: fixture= names no directory with a src/ under ${fixtures}`)
  assert.equal(await run('docs/checks/gate.md step 7 (check)'), `line 55: fixture=../g2 names no directory with a src/ under ${fixtures}`)
  // A name through .. is refused even where it reaches a fixture that exists.
  assert.equal(await run('docs/checks/gate.md step 8 (check)'), `line 67: fixture=g2/../g2/domain-uses-fs names no directory with a src/ under ${fixtures}`)
  // Review M1: the block is exactly the findings, in order: none left out, no count or other line, no other order.
  const g3 = 'G3 src/catalogue/index.ts:1: module.ts missing for catalogue'
  assert.equal(await run('docs/checks/gate.md step 9 (check)'),
    `line 73: the gates also print "${g3}" for ${fixtures}/g1/commons-imports-catalogue; the block shows every finding they print`)
  assert.equal(await run('docs/checks/gate.md step 10 (check)'), 'line 81: "G1: 0 violation(s); G2: 1 violation(s); G3: 0 violation(s); ' +
    'G4: 0 violation(s)" is not a finding (a gate, then the file and line); the block shows only the findings the gates print')
  assert.equal(await run('docs/checks/gate.md step 11 (check)'), 'line 86: the block shows the findings in another order than the gates print them')
  // Review L3: a fixture whose real path leaves the fixtures through a symbolic link is refused.
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'gate-fixtures-')))
  try {
    mkdirSync(path.join(root, fixtures, 'inside/src'), { recursive: true })
    mkdirSync(path.join(root, 'outside/src'), { recursive: true })
    symlinkSync(path.join(root, 'outside'), path.join(root, fixtures, 'linked'), 'dir')
    assert.equal(gateFixtureSource(root, 'inside'), path.join(root, fixtures, 'inside/src'))
    assert.equal(gateFixtureSource(root, 'linked'), undefined)
    assert.equal(gateFixtureSource(root, 'missing'), undefined)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
  // The verification README's example is this check, on the fixture all.test.ts holds to the same line.
  const readme = guideSteps(repo).filter(step => step.doc === 'docs/verification/README.md')
  assert.deepEqual(readme.map(step => [step.title, step.check?.name, step.check?.options, step.check?.lines.map(line => line.text)]), [
    ['docs/verification/README.md step 1 (check)', 'gate-finding', { fixture: 'g2/domain-uses-fs' }, [finding]],
  ])
})

test('slice 3c: docs/contract-format.md is a current guide whose two checks run as its steps', () => {
  assert.deepEqual(guideSteps(repo).filter(step => step.doc === 'docs/contract-format.md').map(step => [step.title, step.check?.name]), [
    ['docs/contract-format.md step 1 (check)', 'contract-markers'],
    ['docs/contract-format.md step 2 (check)', 'event-envelope'],
  ])
  assert.match(readFileSync(path.join(repo, 'docs/contract-format.md'), 'utf8'), /^status: current$/m)
})

test('slice 3b: a step that writes into the checkout is caught by ci.yml\'s clean-checkout proof after the Tests step', async () => {
  // The runner itself lets the write through (it cannot tell a step's write from another test file's in parallel)...
  assert.equal(await run('docs/runtime/write.md step 1 (run)'), undefined)
  assert.ok(existsSync(path.join(copy, 'written.txt')))
  // ...and the check job proves the checkout unchanged after the Tests step, before G5 and before the evidence step.
  const ci = readFileSync(path.join(repo, '.github/workflows/ci.yml'), 'utf8')
  // Within the check job: the jdk job, earlier in the file, has its own clean-checkout proof before its G5 step.
  const check = ci.indexOf('\n  check:\n')
  const at = (text: string) => ci.indexOf(text, check)
  assert.ok(check > 0)
  assert.ok(at('      - name: Tests\n') > 0)
  assert.ok(at('      - name: Tests\n') < at('git_clean diff --exit-code'))
  assert.ok(at('test -z "$status"') < at('tools/docs-kit/docs-kit.ts evidence --junit'))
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
    rmSync(path.join(root, 'docs/checks'), { recursive: true })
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
      lines: ['DOCS evidence: 0 problem(s) for 0 named test(s), 4 guide step(s), 0 verified-by marker(s) and 0 scenario test(s) in 4 reported test case(s)'], exitCode: 0,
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
        'DOCS evidence: 1 problem(s) for 0 named test(s), 5 guide step(s), 0 verified-by marker(s) and 0 scenario test(s) in 5 reported test case(s)',
      ],
      exitCode: 1,
    })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
