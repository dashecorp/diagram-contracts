// Issue #282 (Docs Standard slice 4e): docs/verification/README.md is a current reference. Its gate list and its list of
// CI steps are generated (verification-gates and ci-steps in docs-generators.ts), its example finding is a gate-finding
// check step, and its brain pin is a doc:ci block that all.ts matches against ci.yml.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { REPORT_ONLY_RULES, liveCiCommands, workflowSteps } from '../docs-kit/ci-workflow.ts'
import { DOCS_CHECKS_FAIL, generators } from './docs-generators.ts'
import { checkDocsStandard, type GatedContracts } from './docs-standard.ts'
import { configuredKind, ruleIds } from './engine/rule-register.ts'

const repo = path.resolve(import.meta.dirname, '../..')
const PAGE = 'docs/verification/README.md'
const CI = '.github/workflows/ci.yml'
const read = (file: string, root = repo) => readFileSync(path.join(root, file), 'utf8')
/** Contract pages are not read here, so no contract name is gated. */
const NONE: GatedContracts = { root: 'docs/architecture', names: [] }

function findings(root: string, page: string): string[] {
  return checkDocsStandard(root, NONE).violations.filter(({ file }) => file === page)
    .map(({ rule, line, message }) => `${rule} ${line}: ${message}`)
}

/** A generator's output for `root`; the test fails when it is not registered. */
function generate(name: string, root = repo): string {
  const generator = generators.get(name)
  assert.ok(generator, name)
  return generator(root)
}

/** A temporary repository holding `files` (path and text); the caller removes it. */
function tree(files: Record<string, string>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'verification-readme-'))
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    writeFileSync(path.join(root, file), text)
  }
  return root
}

test('issue #282: the verification README is a current reference: a checked finding, generated tables and the brain pin as CI runs it', () => {
  const text = read(PAGE)
  assert.match(text, /^status: current$/m)
  assert.match(text, /^```text doc:check=gate-finding fixture=g2\/domain-uses-fs\nG2 src\/catalogue\/domain\/a\.ts:1: /m)
  for (const name of ['verification-gates', 'rule-kinds', 'domain-policy', 'ci-steps']) assert.ok(text.includes(`<!-- generated:${name} -->\n`), name)
  assert.deepEqual(findings(repo, PAGE), [])
  // The pin is bumped as the notes page says, which the README links.
  assert.ok(text.includes('[verification notes](notes.md#the-shared-brain-pin)'))
  const notes = read('docs/verification/notes.md')
  assert.match(notes, /^status: draft$/m)
  const pin = notes.slice(notes.indexOf('\n## The shared brain pin\n'))
  assert.match(pin, /^To bump the pin, in one pull request:$/m)
  assert.match(pin, /^2\. Set `revision` in `brain\/references\.json` to the commit that tag points to/m)
  // A pin CI no longer runs fails all.ts: in a copy, the kit at another commit and the pull request check made to
  // require the latest release each break one doc:ci line.
  const kit = 'KIT_TAG=v0.1.3 KIT_COMMIT=d5b15d5d8e2e91adf8562000dd9ea6d16839592d python3 -I <kit>/kit/brain.py check brain'
  const check = 'python3 -I scripts/check-brain.py <evidence>'
  const root = tree({
    [CI]: read(CI).replace('KIT_COMMIT: d5b15d5d8e2e91adf8562000dd9ea6d16839592d', 'KIT_COMMIT: 0000000000000000000000000000000000000000')
      .replace('python3 -I scripts/check-brain.py "$RUNNER_TEMP', 'python3 -I scripts/check-brain.py --require-current-release "$RUNNER_TEMP'),
    'package.json': read('package.json'),
    [PAGE]: text,
  })
  try {
    const lines = text.split('\n')
    assert.deepEqual(findings(root, PAGE).filter(finding => finding.startsWith('DOCS-guide ')), [
      `DOCS-guide ${lines.indexOf(check) + 1}: no live step of ${CI} in job project-brain runs "${check}" from the repository root`,
      `DOCS-guide ${lines.indexOf(kit) + 1}: no live step of ${CI} in job project-brain runs "${kit}" from the repository root`,
    ])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('issue #282: ci.yml checks the brain at its pinned revision and kit commit; the Brain release workflow requires the latest release', () => {
  assert.match(JSON.parse(read('brain/references.json'))['shared-engineering-brain'].revision, /^[0-9a-f]{40}$/)
  const brain = liveCiCommands(read(CI)).filter(command => command.job === 'project-brain')
  const lineOf = (match: (words: string[]) => boolean) => {
    const found = brain.filter(command => match(command.words))
    assert.equal(found.length, 1, String(match))
    return found[0]?.line ?? 0
  }
  // The pull request check reads the pinned revision only.
  const checks = brain.filter(command => command.words.includes('scripts/check-brain.py'))
  assert.deepEqual(checks.map(command => command.words.includes('--require-current-release')), [false])
  // The kit: fetched at its tag, stopped unless the fetched commit is the pinned one, checked out at it, then run.
  const env = brain.find(command => command.words.includes('$KIT_COMMIT'))?.env
  assert.ok(env?.get('KIT_TAG')?.startsWith('v') && /^[0-9a-f]{40}$/.test(env.get('KIT_COMMIT') ?? ''))
  const fetch = lineOf(words => words[0] === 'git' && words.includes('fetch') && words.at(-1) === 'refs/tags/$KIT_TAG')
  const pinned = lineOf(words => words[0] === 'test' && words[1]?.includes('FETCH_HEAD^{commit}') === true && words.at(-1) === '$KIT_COMMIT')
  const checkout = lineOf(words => words[0] === 'git' && words.includes('checkout') && words.at(-1) === '$KIT_COMMIT')
  const run = lineOf(words => words[0] === 'python3' && words.slice(-2).join(' ') === 'check brain')
  assert.ok(fetch < pinned && pinned < checkout && checkout < run, [fetch, pinned, checkout, run].join(' '))
  // Only the Brain release workflow requires the latest release: weekly and on demand.
  const release = read('.github/workflows/brain-release.yml')
  assert.match(release, /^ {4}- cron: '0 6 \* \* 1'$/m)
  assert.match(release, /^ {2}workflow_dispatch:$/m)
  assert.deepEqual(liveCiCommands(release).filter(command => command.words.includes('scripts/check-brain.py'))
    .map(command => command.words.includes('--require-current-release')), [true])
})

test('issue #321: the gates table lists every registered rule once, by gate, and the six docs checks with the rules CI fails on', () => {
  const rows = generate('verification-gates').split('\n').slice(2).map(row => {
    const [, gate = '', count = '', ids = ''] = /^\| ([^|]+) \| (\d+): ([^|]+) \|$/.exec(row) ?? []
    return { gate, count: Number(count), ids: ids.split(', ') }
  })
  const listed = rows.flatMap(row => row.ids.map(id => id.replace(/^`([^`]+)`(?: \(worker\))?$/, '$1')))
  assert.deepEqual([...listed].sort(), [...ruleIds].sort())
  for (const row of rows) assert.equal(row.count, row.ids.length, row.gate)
  // A worker rule is marked, and only a worker rule.
  const kind = configuredKind('tools/verify')
  for (const id of rows.flatMap(row => row.ids)) assert.equal(id.endsWith(' (worker)'), kind(id.replace(/^`([^`]+)`.*$/, '$1')) === 'worker', id)
  assert.deepEqual(rows.map(row => row.gate), ['G1', 'G2', 'G3', 'G4', 'G6', 'G7', 'G8', 'DOTNET', 'DOTNET-TESTS', 'PARITY', 'BUILD-FILES', 'JAVA',
    'DOCS, fails CI'])
  const fails = rows.find(row => row.gate === 'DOCS, fails CI')?.ids ?? []
  for (const id of REPORT_ONLY_RULES) assert.ok(fails.includes(`\`${id}\``), id)
  // Issue #321 (owner yes, 2026-12-13): the six always-on checks run in one live step, docs-checks.ts with --fail, which
  // exits 1 on a finding (overdue reviews stay report-only); no live step runs the kit's report command, which never
  // fails, or one of the six checks' own commands.
  const commands = liveCiCommands(read(CI))
  const scripts: Record<string, string> = {
    'DOCS-frontmatter': 'frontmatter.ts', 'DOCS-links': 'links.ts', 'DOCS-generated': 'generated-blocks.ts',
    'DOCS-line-numbers': 'generated-blocks.ts', 'DOCS-freshness': 'freshness.ts', 'DOCS-diagrams': 'diagrams.ts',
  }
  assert.deepEqual(Object.keys(scripts), REPORT_ONLY_RULES)
  assert.equal(commands.filter(command => command.words.join(' ') === DOCS_CHECKS_FAIL).length, 1)
  assert.ok(commands.every(command => !(command.words.includes('tools/docs-kit/docs-kit.ts') && command.words.includes('report'))))
  for (const [rule, script] of Object.entries(scripts)) {
    assert.ok(commands.every(command => !command.words.includes(`tools/verify/${script}`) && !command.words.includes(`tools/docs-kit/${script}`)), rule)
  }
  assert.ok(commands.some(command => command.words.join(' ') === 'node --disallow-code-generation-from-strings tools/verify/all.ts'))
  // Issue #286: the decision records check runs inside the docs checks step (issue #321: with --fail); DOCS-decisions
  // also fails CI through the decisions log's decision-ledger check, a step of the Tests step.
  assert.ok(commands.every(command => !command.words.includes('tools/verify/decisions.ts')))
  assert.ok(rows.find(row => row.gate === 'DOCS, fails CI')?.ids.includes('`DOCS-decisions`'))
  assert.match(read('docs/decisions-log.md'), /^<!-- doc:check=decision-ledger -->$/m)
})

test('issue #282: the CI table lists every step of ci.yml in order by job, and marks a step that may not run', () => {
  const workflow = [
    'on: push', 'jobs:', '  build:', '    name: Build it', '    runs-on: x', '    steps:',
    '      - uses: actions/checkout@0123456789abcdef # v6', '      - name: Compile (fast) # a comment', '        run: node a.ts',
    '      - run: node b.ts', '      - name: Maybe', '        if: always()', '        run: node c.ts',
    '      - name: "Gate #1" # quoted, so its # is text', '        run: node e.ts',
    '  later:', '    continue-on-error: true', '    steps:', '      - name: Pipes | and <tags>', '        run: node d.ts',
    // Review L1: a job-level if:, and jobs that need a job that may not run (a flow list, a block list) or a missing one.
    '  gated:', "    if: github.event_name == 'push'", '    steps:', '      - run: node f.ts',
    '  after:', '    needs: [build, later]', '    steps:', '      - name: After later', '        run: node g.ts',
    '  chained:', '    needs:', '      - build', '      - gated', '    steps:', '      - name: After gated', '        run: node h.ts',
    '  orphan:', '    needs: nowhere', '    steps:', '      - name: After a missing job', '        run: node i.ts',
    '  fine:', '    needs: build # a comment', '    steps:', '      - name: After build', '        run: node j.ts', '',
  ].join('\n')
  const root = tree({ [CI]: workflow })
  try {
    assert.equal(generate('ci-steps', root), [
      '| Job | Step |', '|---|---|',
      '| `build` (Build it) | `actions/checkout` |',
      '|  | Compile (fast) |',
      '|  | a step with no name |',
      '|  | Maybe (not live) |',
      '|  | Gate #1 |',
      '| `later` | Pipes \\| and &lt;tags> (not live) |',
      '| `gated` | a step with no name (not live) |',
      '| `after` | After later (not live) |',
      '| `chained` | After gated (not live) |',
      '| `orphan` | After a missing job (not live) |',
      '| `fine` | After build |',
    ].join('\n'))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
  // The real workflow: one row per step item, in file order, each named step under its own name.
  const text = read(CI)
  const steps = workflowSteps(text)
  const table = generate('ci-steps').split('\n').slice(2)
  assert.equal(table.length, text.split('\n').filter(line => /^ {6}- (?:name|uses|run):/.test(line)).length)
  assert.equal(table.length, steps.length)
  const named = text.split('\n').flatMap(line => /^ {6}- name: (.*)$/.exec(line)?.[1] ?? []).map(name => name.replace(/ #.*$/, ''))
  assert.deepEqual(steps.flatMap(step => step.name ?? []), named)
  assert.ok(steps.every(step => step.live))
})

test('issue #282: a stale gates or CI table fails all.ts', () => {
  const notes = 'tools/verify/config/rule-notes.json'
  const page = (gates: string, ci: string) => ['---', 'title: V', 'kind: reference', 'status: draft', 'owner: lead', 'describes: [tools]', '---',
    '', '# V', '', '<!-- generated:verification-gates -->', gates, '<!-- /generated:verification-gates -->', '',
    '<!-- generated:ci-steps -->', ci, '<!-- /generated:ci-steps -->', ''].join('\n')
  const root = tree({ [CI]: read(CI), [notes]: read(notes) })
  try {
    const stale = (name: string, line: number) => `DOCS-blocks ${line}: stale generated block "${name}"; run node tools/verify/generated-blocks.ts --write`
    const gates = generate('verification-gates', root)
    const ci = generate('ci-steps', root)
    mkdirSync(path.join(root, 'docs'))
    writeFileSync(path.join(root, 'docs/v.md'), page(gates, ci))
    assert.deepEqual(findings(root, 'docs/v.md'), [])
    // A gate row dropped from the page, and a step renamed in the workflow.
    writeFileSync(path.join(root, 'docs/v.md'), page(gates.replace(/^\| G7 .*\n/m, ''), ci))
    assert.deepEqual(findings(root, 'docs/v.md'), [stale('verification-gates', 11)])
    writeFileSync(path.join(root, 'docs/v.md'), page(gates, ci))
    writeFileSync(path.join(root, CI), read(CI).replace('- name: Tests\n', '- name: Node tests\n'))
    assert.deepEqual(findings(root, 'docs/v.md'), [stale('ci-steps', 11 + gates.split('\n').length + 3)])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
