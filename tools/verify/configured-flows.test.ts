import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { readConfigFile } from './engine/config-data.ts'
import { validateLibraryConfig } from './engine/config.ts'
import { MAX_LOG_BYTES, configuredFlows, type FlowRecord } from './engine/flows.ts'

test('G5 follows the newsroom diagram root and web participant in both recording modes', () => {
  const fixtures = path.join(import.meta.dirname, 'fixtures/newsroom')
  const config = validateLibraryConfig(readConfigFile(fixtures, 'policy.json'))
  const flows = configuredFlows(config)
  const root = mkdtempSync(path.join(tmpdir(), 'newsroom-flows-'))
  try {
    const diagrams = path.join(root, config.roots.contracts)
    mkdirSync(diagrams, { recursive: true })
    cpSync(path.join(fixtures, 'release-edition.md'), path.join(diagrams, 'release-edition.md'), { recursive: false })
    const designed = flows.loadRepositoryFlows(root)
    const [pilot] = designed
    assert.ok(pilot?.pilot && designed.length === 1)
    const flow = 'release-edition'
    const request: FlowRecord = { flow, seq: 1, sender: 'actor', receiver: 'proof',
      kind: 'call', name: 'POST /edition', publication: null }
    const dispatch: FlowRecord = { flow, seq: 2, sender: 'proof', receiver: 'story',
      kind: 'call', name: 'ReleaseEdition', publication: null }
    const delivery: FlowRecord = { flow, seq: 3, sender: 'story', receiver: 'feed',
      kind: 'event', name: 'EditionReleased', publication: 'issue-42' }
    const http = [request, dispatch, delivery]
    const useCase = [{ ...dispatch, seq: 1, sender: 'actor' }, { ...delivery, seq: 2 }]
    for (const [mode, records] of [['full', http], ['from-use-case', useCase]] as const) {
      const entries = [{ name: flow + '.jsonl', text: records.map(record => JSON.stringify(record)).join('\n') }]
      assert.deepEqual(flows.checkAppFlows(designed, 'news', mode, 'logs/news', entries), {
        lines: ['design vs tests: news flows 1/1'], failed: false,
        results: [{ flow: 'release-edition', pilot: true, outcome: 'matches the diagram' }],
      })
    }

    // Drop a real delivery while keeping policy fixed. G5 reports the missing record in either mode.
    for (const [mode, records, position] of [['full', http, 3], ['from-use-case', useCase, 2]] as const) {
      assert.deepEqual(flows.compareFlow(pilot.contract, records.slice(0, -1), mode), [{
        flow, position, expected: 'story-->>feed: EditionReleased (line 15)', recorded: 'nothing',
      }])
    }

    // Hold the diagram and records fixed. Removing just the endpoint binding breaks the use-case
    // projection while a full recording is unaffected.
    const changed = configuredFlows(validateLibraryConfig({ ...config, flows: { webParticipants: [] } }))
    assert.deepEqual(changed.compareFlow(pilot.contract, http, 'full'), [])
    const compare = () => changed.compareFlow(pilot.contract, useCase, 'from-use-case')
    assert.deepEqual(compare(), [{ flow, position: 1, expected: 'actor->>proof: POST /edition (line 13)',
      recorded: 'actor->>story: ReleaseEdition' }])
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('the standalone G5 command compares emitted files in the requested modes without installing TypeScript', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'flows-command-'))
  const verifier = path.join(root, 'tools/verify')
  const logs = path.join(root, 'logs')
  try {
    cpSync(import.meta.dirname, verifier, { recursive: true,
      filter: file => path.basename(file) !== 'fixtures' && !file.endsWith('.test.ts') })
    const contracts = path.join(root, 'docs/architecture')
    mkdirSync(contracts, { recursive: true })
    const diagram = readFileSync(path.join(import.meta.dirname, 'fixtures/newsroom/release-edition.md'), 'utf8')
    writeFileSync(path.join(contracts, 'release-edition.md'), diagram.replaceAll('proof', 'patronprofile'))

    function run(status: number, args = ['--logs', logs, '--app', 'node=full', '--app', 'dotnet=from-use-case']) {
      const child = spawnSync(process.execPath, ['--disallow-code-generation-from-strings', path.join(verifier, 'flows.ts'), ...args],
        { cwd: root, encoding: 'utf8', env: { PATH: process.env.PATH ?? '' } })
      if (child.error) throw child.error
      assert.equal(child.status, status, child.stdout + child.stderr)
      return child.stdout
    }

    const absent = run(1)
    for (const app of ['node', 'dotnet']) {
      assert.ok(absent.includes('FLOWS ' + app + ': ' + path.join(logs, app) + ' does not exist'))
      assert.ok(absent.includes('FLOWS ' + app + ' release-edition: a pilot flow has no log'))
      mkdirSync(path.join(logs, app), { recursive: true })
    }
    const flow = 'release-edition'
    function call(seq: number, sender: string, receiver: string, name: string) {
      return JSON.stringify({ flow, seq, sender, receiver, kind: 'call', name, publication: null })
    }
    function delivery(seq: number) {
      return JSON.stringify({ flow, seq, sender: 'story', receiver: 'feed', kind: 'event', name: 'EditionReleased', publication: '42' })
    }
    writeFileSync(path.join(logs, 'node', flow + '.jsonl'), [call(1, 'actor', 'patronprofile', 'POST /edition'),
      call(2, 'patronprofile', 'story', 'ReleaseEdition'), delivery(3)].join('\n'))
    writeFileSync(path.join(logs, 'dotnet', flow + '.jsonl'), [call(1, 'actor', 'story', 'ReleaseEdition'), delivery(2)].join('\n'))
    const matched = 'design vs tests: node flows 1/1\ndesign vs tests: dotnet flows 1/1\n'
    assert.equal(run(0), matched)
    // --report prints each app's per-flow results and verdict after the usual lines, which stay the same.
    assert.equal(run(0, ['--logs', logs, '--app', 'node=full', '--app', 'dotnet=from-use-case', '--report']), matched +
      ['G5 node release-edition: matches the diagram', 'G5 node (full): passed',
        'G5 dotnet release-edition: matches the diagram', 'G5 dotnet (from-use-case): passed', ''].join('\n'))

    // Model a reviewed policy update in this isolated repository. The new projection must supply
    // both the app-facing API's finding and the CLI's printed result for these unchanged logs.
    const policyFile = path.join(verifier, 'config/library.json')
    const adapter = path.join(verifier, 'repository-build-target.ts')
    const original = readFileSync(policyFile, 'utf8')
    const policy = validateLibraryConfig(JSON.parse(original))
    policy.flows.webParticipants = []
    const changed = JSON.stringify(policy)
    const hash = (bytes: string) => createHash('sha256').update(bytes).digest('hex')
    writeFileSync(policyFile, changed)
    // A broken diagram must not mask a changed policy file before its digest is reviewed.
    const contract = path.join(contracts, 'release-edition.md')
    const valid = readFileSync(contract, 'utf8')
    writeFileSync(contract, valid.replace('pilot: yes', 'pilot: invalid'))
    assert.equal(run(1, []), 'flows: usage: node tools/verify/flows.ts --logs <dir> --app <app>=full|from-use-case [--app ...] [--report]\n')
    assert.equal(run(1), 'flows: build configuration differs from its reviewed snapshot: library.json\n')
    writeFileSync(policyFile, original)
    assert.match(run(1), /the front matter must say/)
    writeFileSync(contract, valid)
    writeFileSync(policyFile, changed)
    writeFileSync(adapter, readFileSync(adapter, 'utf8').replace(hash(original), hash(changed)))
    const facade: typeof import('./flows.ts') = await import(path.join(verifier, 'flows.ts'))
    assert.deepEqual([...facade.WEB_PARTICIPANTS], [])
    const designed = facade.loadFlows(contracts)
    const [pilot] = designed
    assert.ok(pilot?.pilot)
    const log = path.join(logs, 'dotnet', flow + '.jsonl')
    const text = readFileSync(log, 'utf8')
    const expected = 'actor->>patronprofile: POST /edition (line 13)'
    const recorded = 'actor->>story: ReleaseEdition'
    assert.deepEqual(facade.compareFlow(pilot.contract, facade.readFlowLog(text, log), 'from-use-case'),
      [{ flow, position: 1, expected, recorded }])
    const finding = 'FLOWS dotnet release-edition: record 1: the diagram expects ' + expected + ', recorded ' + recorded
    const lines = [finding, 'design vs tests: dotnet flows 1/1']
    assert.deepEqual(facade.checkAppFlows(designed, 'dotnet', 'from-use-case', path.dirname(log),
      [{ name: path.basename(log), text }]), { failed: true, lines,
      results: [{ flow, pilot: true, outcome: 'does not match the diagram' }] })
    assert.equal(run(1), ['design vs tests: node flows 1/1', ...lines, ''].join('\n'))
  } finally { rmSync(root, { recursive: true, force: true }) }
})

// The logs are written by app code (worker-written for C# and Java), so the command reads them as hostile input: a log
// over the size bound is refused unread, a link named like a log is not followed, and a name or value holding a
// control character never reaches the CI log raw, where a new line could be read as a workflow command.
test('G5: the standalone command refuses an oversized log, a link and a control character without printing it raw', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'flows-hostile-'))
  const verifier = path.join(root, 'tools/verify')
  const logs = path.join(root, 'logs', 'java')
  try {
    cpSync(import.meta.dirname, verifier, { recursive: true,
      filter: file => path.basename(file) !== 'fixtures' && !file.endsWith('.test.ts') })
    const contracts = path.join(root, 'docs/architecture')
    mkdirSync(contracts, { recursive: true })
    cpSync(path.join(import.meta.dirname, 'fixtures/newsroom/release-edition.md'), path.join(contracts, 'release-edition.md'),
      { recursive: false })
    mkdirSync(logs, { recursive: true })
    const run = () => {
      const child = spawnSync(process.execPath, ['--disallow-code-generation-from-strings', path.join(verifier, 'flows.ts'),
        '--logs', path.dirname(logs), '--app', 'java=full'], { cwd: root, encoding: 'utf8', env: { PATH: process.env.PATH ?? '' } })
      if (child.error) throw child.error
      assert.equal(child.status, 1, child.stdout + child.stderr)
      return child.stdout
    }
    const flow = 'release-edition'
    const record = (name: string) =>
      JSON.stringify({ flow, seq: 1, sender: 'actor', receiver: 'proof', kind: 'call', name, publication: null }) + '\n'
    // One byte over the bound, made of valid records, is refused without being read.
    const line = record('POST /edition')
    writeFileSync(path.join(logs, flow + '.jsonl'), line.repeat(Math.floor(MAX_LOG_BYTES / line.length) + 1))
    assert.equal(run(), `FLOWS java ${flow}: the log is larger than ${MAX_LOG_BYTES} bytes\ndesign vs tests: java flows 1/1\n`)
    // A value with a line break that would start a workflow command fails at its line, and is not printed.
    writeFileSync(path.join(logs, flow + '.jsonl'), record('POST /edition\n::error::planted'))
    const refused = run()
    assert.equal(refused, `FLOWS java ${flow}: ${path.join(logs, flow + '.jsonl')}:1: ` +
      'sender, receiver, name and publication may not hold a control character\ndesign vs tests: java flows 1/1\n')
    assert.ok(!refused.includes('::error::'))
    // A link named like the log is not followed, and a file name with a line break is printed escaped.
    rmSync(path.join(logs, flow + '.jsonl'))
    writeFileSync(path.join(root, 'outside.jsonl'), record('POST /edition'))
    symlinkSync(path.join(root, 'outside.jsonl'), path.join(logs, flow + '.jsonl'))
    writeFileSync(path.join(logs, 'x\n::error::planted.jsonl'), '')
    assert.equal(run(), [
      `FLOWS java ${flow}.jsonl: not a flow log (a file named <flow-name>.jsonl)`,
      'FLOWS java x\\u000a::error::planted.jsonl: not a flow log (a file named <flow-name>.jsonl)',
      `FLOWS java ${flow}: a pilot flow has no log`,
      'design vs tests: java flows 0/1',
      '',
    ].join('\n'))
  } finally { rmSync(root, { recursive: true, force: true }) }
})
