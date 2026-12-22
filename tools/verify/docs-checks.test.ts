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
import { linkedPages } from './repository-links.ts'

const repo = path.resolve(import.meta.dirname, '../..')

function node(...args: string[]): { status: number | null; lines: string[]; stderr: string } {
  const result = spawnSync(process.execPath, ['--disallow-code-generation-from-strings', ...args], { cwd: repo, encoding: 'utf8', env: { PATH: process.env.PATH ?? '' } })
  return { status: result.status, lines: result.stdout.split('\n').filter(Boolean), stderr: result.stderr }
}

test('issue #319: docs-checks.ts prints what the kit report prints after its version line, but for the pages the link check reads (issue #424)', () => {
  const kit = node('tools/docs-kit/docs-kit.ts', 'report')
  assert.equal(kit.status, 0, kit.stderr)
  const ours = node('tools/verify/docs-checks.ts')
  assert.equal(ours.status, 0, ours.stderr)
  assert.equal(ours.stderr, '')
  // The link check is the one check that reads more pages here than the kit's report: the page set, the other root
  // pages and brain/. Every other line is the kit's.
  const reads = (lines: string[]) => lines.findIndex(line => line.startsWith('LINKS: reads '))
  const kitLines = kit.lines.slice(1)
  assert.equal(reads(ours.lines), reads(kitLines))
  assert.match(kitLines[reads(kitLines)] ?? '', /^LINKS: reads \d+ page\(s\); page set from docs-kit\.config\.json$/)
  assert.equal(ours.lines[reads(ours.lines)], `LINKS: reads ${linkedPages(repo).length} page(s); page set from docs-kit.config.json, the other root pages and brain/`)
  assert.ok(linkedPages(repo).length > Number(/\d+/.exec(kitLines[reads(kitLines)] ?? '')?.[0]))
  const others = (lines: string[]) => lines.filter((_, index) => index !== reads(lines))
  assert.deepEqual(others(ours.lines), others(kitLines))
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

test('issue #424: with --fail a broken link in a brain page or another root page fails the run; without it the finding is only listed', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'docs-checks-'))
  const log = console.log
  try {
    for (const folder of ['docs', 'brain/sources']) mkdirSync(path.join(root, folder), { recursive: true })
    writeFileSync(path.join(root, 'README.md'), '# Fixture\n\nSee [the page](docs/page.md).\n')
    writeFileSync(path.join(root, 'docs', 'page.md'), '---\ntitle: Page\nstatus: draft\n---\n\n# Page\n')
    writeFileSync(path.join(root, 'AGENTS.md'), 'See [nothing](docs/missing.md).\n')
    writeFileSync(path.join(root, 'brain', 'sources', 'source.md'), '# Source\n\nSee [the page](../../docs/page.md#absent).\n')
    const lines: string[] = []
    console.log = (line: string) => { lines.push(line) }
    const plugin = docsPlugin()
    assert.equal(runDocsChecks(root, plugin, false), 0)
    assert.ok(lines.includes('LINKS: reads 4 page(s); page set from the default page set (no docs-kit.config.json), the other root pages and brain/'), lines.join('\n'))
    assert.ok(lines.includes('LINKS: 2 broken link(s) (report-only)'), lines.join('\n'))
    lines.length = 0
    assert.equal(runDocsChecks(root, plugin, true), 1)
    assert.ok(lines.includes('LINKS [DOCS-links] AGENTS.md:1: docs/missing.md: missing file'), lines.join('\n'))
    assert.ok(lines.includes('LINKS [DOCS-links] brain/sources/source.md:3: ../../docs/page.md#absent: missing anchor'), lines.join('\n'))
    assert.ok(lines.includes('LINKS: 2 broken link(s)'), lines.join('\n'))
  } finally {
    console.log = log
    process.exitCode = 0
    rmSync(root, { recursive: true, force: true })
  }
})
