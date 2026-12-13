// Issue #319: tools/verify/docs-checks.ts runs the kit report's six docs checks as one command, report-only by default
// and failing with --fail, so ci.yml can make its docs step fail by changing that step's command alone.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { docsChecks, runDocsChecks } from './docs-checks.ts'
import { docsPlugin } from './docs-kit-plugin.ts'

const repo = path.resolve(import.meta.dirname, '../..')

function node(...args: string[]): { status: number | null; lines: string[]; stderr: string } {
  const result = spawnSync(process.execPath, ['--disallow-code-generation-from-strings', ...args], { cwd: repo, encoding: 'utf8', env: { PATH: process.env.PATH ?? '' } })
  return { status: result.status, lines: result.stdout.split('\n').filter(Boolean), stderr: result.stderr }
}

test('issue #319: docs-checks.ts prints exactly what the kit report prints after its version line', () => {
  const kit = node('tools/docs-kit/docs-kit.ts', 'report')
  assert.equal(kit.status, 0, kit.stderr)
  const ours = node('tools/verify/docs-checks.ts')
  assert.equal(ours.status, 0, ours.stderr)
  assert.equal(ours.stderr, '')
  assert.deepEqual(ours.lines, kit.lines.slice(1))
})

test('issue #319: docs-checks.ts --fail passes on this repository; only overdue reviews keep their report-only mark', () => {
  const report = node('tools/verify/docs-checks.ts')
  const strict = node('tools/verify/docs-checks.ts', '--fail')
  assert.equal(strict.status, 0, strict.lines.join('\n'))
  assert.deepEqual(strict.lines, report.lines.map(line => line.includes(' overdue') ? line : line.replace(/ \(report-only\)$/, '')))
})

test('issue #319: docs-checks.ts refuses unknown arguments with exit 2', () => {
  for (const args of [['--check'], ['--fail', '--fail'], ['--json']]) {
    const ran = node('tools/verify/docs-checks.ts', ...args)
    assert.equal(ran.status, 2, args.join(' '))
    assert.deepEqual(ran.lines, ['Usage: node tools/verify/docs-checks.ts [--fail]'])
  }
})

test('issue #319: with --fail a finding of any of the six fails the run; without it the same finding is only listed', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'docs-checks-'))
  const log = console.log
  try {
    mkdirSync(path.join(root, 'docs'))
    writeFileSync(path.join(root, 'README.md'), '# Fixture\n\nSee [the page](docs/page.md).\n')
    writeFileSync(path.join(root, 'docs', 'page.md'), '---\ntitle: Page\nstatus: draft\n---\n\n# Page\n\nSee [nothing](missing.md).\n')
    const lines: string[] = []
    console.log = (line: string) => { lines.push(line) }
    const plugin = docsPlugin()
    assert.equal(docsChecks(root, plugin).length, 6)
    assert.equal(runDocsChecks(root, plugin, false), 0)
    assert.ok(lines.includes('LINKS: 1 broken link(s) (report-only)'), lines.join('\n'))
    lines.length = 0
    assert.equal(runDocsChecks(root, plugin, true), 1)
    assert.ok(lines.includes('LINKS [DOCS-links] docs/page.md:8: missing.md: missing file'), lines.join('\n'))
    assert.ok(lines.includes('LINKS: 1 broken link(s)'), lines.join('\n'))
  } finally {
    console.log = log
    process.exitCode = 0
    rmSync(root, { recursive: true, force: true })
  }
})
