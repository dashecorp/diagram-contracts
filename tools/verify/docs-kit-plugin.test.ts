// Docs kit build step C4 (issue #302): ci.yml now runs the kit's own command (tools/docs-kit/docs-kit.ts) for the
// scope, report and evidence steps, with the plugin docs-kit.config.json names. These tests hold that the command sees
// what this repository's own commands hand the kit, so the steps print what the old commands printed.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import test from 'node:test'

import { kitConfig } from '../docs-kit/config.ts'
import { loadPlugin } from '../docs-kit/docs-kit.ts'
import { evidenceReport as kitEvidenceReport } from '../docs-kit/evidence.ts'
import { contractReader } from './diagrams.ts'
import { evidenceReport } from './docs-evidence.ts'
import { PILOT_CHECKS } from './docs-guide-checks.ts'
import { ruleIds } from './engine/rule-register.ts'

const repo = path.resolve(import.meta.dirname, '../..')

function node(...args: string[]): { status: number | null; lines: string[]; stderr: string } {
  const result = spawnSync(process.execPath, ['--disallow-code-generation-from-strings', ...args], { cwd: repo, encoding: 'utf8', env: { PATH: process.env.PATH ?? '' } })
  return { status: result.status, lines: result.stdout.split('\n').filter(Boolean), stderr: result.stderr }
}

test('issue #302: the plugin docs-kit.config.json names gives the kit command the pilot plugin, its gated contracts, the scenario coverage and the contract reader', async () => {
  assert.equal(kitConfig(repo).plugin, 'tools/verify/docs-kit-plugin.ts')
  const plugin = await loadPlugin(repo)
  assert.deepEqual(plugin.ruleIds, ruleIds)
  assert.deepEqual(Object.keys(plugin.checkers).sort(), Object.keys(PILOT_CHECKS).sort())
  assert.equal(plugin.provenTests?.label, 'scenario test(s)')
  assert.equal(plugin.contractReader, contractReader)
  assert.equal(typeof plugin.contract, 'function')
  assert.ok(plugin.wholePages?.pages.has('docs/code-standards.md'))
  // The evidence step prints what docs-evidence.ts printed, findings and count line alike.
  const report = '<testsuites>\n<testcase name="x" file="tools/verify/x.test.ts"/>\n</testsuites>\n'
  assert.deepEqual(kitEvidenceReport(repo, plugin, [report]), evidenceReport(repo, report))
})

test('issue #302: the kit report step prints, after its version line, exactly what the six report-only commands printed', () => {
  const kit = node('tools/docs-kit/docs-kit.ts', 'report')
  assert.equal(kit.status, 0, kit.stderr)
  assert.equal(kit.stderr, '')
  assert.equal(kit.lines[0], 'docs-kit 0.2.0-pre report')
  const before = [['frontmatter.ts'], ['links.ts'], ['decisions.ts'], ['generated-blocks.ts', '--check'], ['freshness.ts'], ['diagrams.ts']]
    .flatMap(([script = '', ...args]) => {
      const ran = node(`tools/verify/${script}`, ...args)
      assert.equal(ran.status, 0, `${script}: ${ran.stderr}`)
      return ran.lines
    })
  assert.deepEqual(kit.lines.slice(1), before)
})
