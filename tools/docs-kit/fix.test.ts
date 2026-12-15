import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test, { after } from 'node:test'

const roots: string[] = []
after(() => { for (const root of roots) rmSync(root, { recursive: true, force: true }) })

function fixture() {
  const root = mkdtempSync(path.join(tmpdir(), 'docs-fix-'))
  roots.push(root)
  mkdirSync(path.join(root, 'docs'))
  const put = (file: string, text: string) => writeFileSync(path.join(root, file), text)
  const read = (file: string) => readFileSync(path.join(root, file), 'utf8')
  put('docs-kit.config.json', JSON.stringify({ version: 1, pages: { include: ['docs/*.md'], exclude: ['docs/excluded.md'] },
    standard: { fields: 'fields.json', rootPages: ['README.md'], nestedPages: ['docs/export.md'], run: [],
      guideRunner: 'guide.test.ts', pathRoots: [], testRoots: ['docs'], workflow: '.github/workflows/test.yml' } }))
  const run = (...args: string[]) => spawnSync(process.execPath, ['--disallow-code-generation-from-strings',
    path.join(import.meta.dirname, 'docs-kit.ts'), ...args], { cwd: root, encoding: 'utf8', env: { PATH: process.env.PATH ?? '' } })
  return { put, read, run }
}

const body = '\r\n# Notes\n\r\nkind: literal\r\nstatus: literal  \n\u00e6\u2014\ud83d\udcda'
const page = (kind: string, status: string, extra = '') =>
  '---\r\ntitle: Notes\r\nowner: team\r\nkind: ' + kind + '\r\nstatus: ' + status + '\r\n' + extra + '---\r\n' + body

test('fix plans and writes mechanical pages, preserves body bytes and keys, and check passes on a second run', () => {
  const { put, read, run } = fixture()
  for (const [kind, status, extra] of [
    ['reference', 'draft', 'describes: docs\r\n'],
    ['contract', 'draft', 'describes: docs\r\n'],
    ['decision', 'superseded', 'superseded_by: D2\r\n'],
    ['illustration', 'historical', 'describes: docs\r\n'],
    ['working-paper', 'historical', ''],
  ] as const) put('docs/' + kind + '.md', page(kind, status, extra + 'extra: "preserve this"\r\n'))
  const current = page('reference', 'current', 'describes: docs\r\n').split(body)[0] ?? ''
  put('docs/claim.test.ts', "import test from 'node:test'\ntest('claim holds', () => {})\n")
  put('docs/live.md', current + 'A claim. <!-- verified-by: docs/claim.test.ts > claim holds -->\n')
  put('docs/proposal.md', page('decision', 'draft'))
  put('docs/past.md', page('decision', 'historical'))
  put('docs/excluded.md', page('illustration', 'historical'))
  put('README.md', body)
  put('docs/export.md', body)
  const entry = { title: 'Notes', owner: 'team', kind: 'illustration', status: 'historical', describes: 'docs', extra: ['one', 'two'] }
  const exportEntry = { ...entry, kind: 'guide', status: 'draft', describes: 'docs' }
  const sidecar = JSON.stringify({ pages: { 'README.md': entry, 'docs/export.md': exportEntry }, generators: {}, other: 42 })
  put('fields.json', sidecar)
  const dry = run('fix', '--to', 'v0.2')
  assert.equal(dry.status, 0, dry.stderr)
  assert.match(dry.stdout, /Plan docs\/decision.md: type: adr, lifecycle: archived, status: superseded/)
  assert.match(dry.stdout, /Plan docs\/live.md: type: reference, lifecycle: active/)
  assert.equal(read('fields.json'), sidecar)
  assert.ok(read('docs/live.md').startsWith(current))
  const wrote = run('fix', '--to', 'v0.2', '--write')
  assert.equal(wrote.status, 0, wrote.stderr)
  assert.match(wrote.stdout, /Skipped docs\/export.md:.*how-to/)
  for (const [kind, type, lifecycle] of [
    ['decision', 'adr', 'archived'], ['reference', 'reference', 'draft'], ['working-paper', 'working-paper', 'archived'],
    ['illustration', 'illustration', 'archived'], ['contract', 'contract', 'draft'],
  ] as const) {
    const text = read('docs/' + kind + '.md')
    assert.ok(text.includes('type: ' + type + '\r\n'))
    assert.ok(text.includes('lifecycle: ' + lifecycle + '\r\n'))
    assert.ok(text.endsWith('extra: "preserve this"\r\n---\r\n' + body))
  }
  assert.ok(read('docs/decision.md').includes('status: superseded\r\nsuperseded_by: D2'))
  assert.ok(read('docs/proposal.md').includes('lifecycle: draft\r\nstatus: proposed'))
  assert.ok(read('docs/past.md').includes('lifecycle: archived\r\nstatus: accepted'))
  assert.equal(read('docs/excluded.md'), page('illustration', 'historical'))
  assert.deepEqual(JSON.parse(read('fields.json')), { pages: { 'README.md': { title: 'Notes', owner: 'team',
    describes: 'docs', extra: ['one', 'two'], type: 'illustration', lifecycle: 'archived' }, 'docs/export.md': exportEntry }, generators: {}, other: 42 })
  assert.equal(read('README.md'), body)
  assert.equal(read('docs/export.md'), body)
  const check = run('check')
  assert.equal(check.status, 0, check.stdout + check.stderr)
  const again = run('fix', '--to', 'v0.2', '--write')
  assert.equal(again.status, 0)
  assert.equal(again.stdout.includes('Wrote'), false)
})

test('fix lists every outstanding human call and leaves those pages untouched', () => {
  const { put, read, run } = fixture()
  const cases = [
    ['decision', 'current', '', /type: adr, lifecycle: active, status: accepted.*inventory/],
    ['contract', 'current', '', /inventory/],
    ['guide', 'draft', 'type: legacy\r\n', /existing type.*tutorial or how-to/],
    ['reference', 'draft', 'type: old-reference\r\n', /existing type/],
  ] as const
  for (const [kind, status, extra] of cases) put('docs/' + kind + '.md', page(kind, status, extra))
  for (const args of [[], ['--write']]) {
    const result = run('fix', '--to', 'v0.2', ...args)
    assert.equal(result.status, 0)
    for (const [kind, status, extra, reason] of cases) {
      const file = 'docs/' + kind + '.md'
      assert.match(result.stdout.split('\n').find(line => line.startsWith('Skipped ' + file)) ?? '', reason)
      assert.equal(read(file), page(kind, status, extra))
    }
  }
  for (const args of [[], ['--write'], ['--to', 'v0.1'], ['--to', 'v0.2', '--force']]) {
    assert.equal(run('fix', ...args).status, 2)
  }
})
