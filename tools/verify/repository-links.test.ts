// Issue #424: this repository's link check (repository-links.ts) reads the docs kit's page set, the other root pages and
// brain/. The check's own rules (anchors, images, parentheses, linked folders) are tested in links.test.ts.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { checkLinks, linkedPages } from './repository-links.ts'

const repo = path.resolve(import.meta.dirname, '../..')

function withTempRepo(check: (root: string) => void): void {
  const root = mkdtempSync(path.join(tmpdir(), 'repository-links-'))
  try {
    check(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

test('issue #424: the link check also reads the brain pages and the other root pages, for files and heading anchors', () => {
  withTempRepo(root => {
    for (const folder of ['docs', 'brain/records', 'brain/sources']) mkdirSync(path.join(root, folder), { recursive: true })
    writeFileSync(path.join(root, 'README.md'), '# Fixture\n')
    writeFileSync(path.join(root, 'docs/page.md'), '# Page\n\n## A heading\n')
    writeFileSync(path.join(root, 'AGENTS.md'), [
      '[Good](docs/page.md#a-heading)',
      '[No heading](docs/page.md#absent)',
      '[No file](docs/gone.md)',
    ].join('\n'))
    writeFileSync(path.join(root, 'brain/records/record.md'), [
      '---', 'id: record', '---', '', '# Record', '',
      '[Source](../sources/source.md#evidence)',
      '[No heading](../../README.md#absent)',
    ].join('\n'))
    writeFileSync(path.join(root, 'brain/sources/source.md'), [
      '# Source', '', '## Evidence', '',
      '[Page](../../docs/page.md#a-heading)',
      '[No file](../../docs/gone.md#a-heading)',
      '[No heading](../../docs/page.md#absent)',
    ].join('\n'))
    assert.deepEqual(linkedPages(root), ['AGENTS.md', 'README.md', 'brain/records/record.md', 'brain/sources/source.md', 'docs/page.md'])
    assert.deepEqual(checkLinks(root), [
      'AGENTS.md:2: docs/page.md#absent: missing anchor',
      'AGENTS.md:3: docs/gone.md: missing file',
      'brain/records/record.md:8: ../../README.md#absent: missing anchor',
      'brain/sources/source.md:6: ../../docs/gone.md#a-heading: missing file',
      'brain/sources/source.md:7: ../../docs/page.md#absent: missing anchor',
    ])
  })
})

test('issue #424: a repository with no brain folder reads its root pages, and a linked brain folder is not followed', () => {
  withTempRepo(root => {
    writeFileSync(path.join(root, 'README.md'), '# Fixture\n')
    writeFileSync(path.join(root, 'SECURITY.md'), '[No heading](README.md#absent)\n')
    assert.deepEqual(linkedPages(root), ['README.md', 'SECURITY.md'])
    assert.deepEqual(checkLinks(root), ['SECURITY.md:1: README.md#absent: missing anchor'])
    withTempRepo(outside => {
      writeFileSync(path.join(outside, 'page.md'), '[No file](gone.md)\n')
      symlinkSync(outside, path.join(root, 'brain'), 'dir')
      assert.deepEqual(linkedPages(root), ['README.md', 'SECURITY.md'])
      assert.deepEqual(checkLinks(root), ['SECURITY.md:1: README.md#absent: missing anchor'])
    })
  })
})

test('issue #424: in this repository the link check reads the root pages and the brain, besides the page set', () => {
  const pages = linkedPages(repo)
  for (const page of ['AGENTS.md', 'PRINCIPLES.md', 'README.md', 'SECURITY.md', 'brain/MAP.md', 'brain/README.md']) {
    assert.ok(pages.includes(page), page)
  }
  for (const folder of ['brain/records/', 'brain/sources/', 'docs/']) assert.ok(pages.some(page => page.startsWith(folder)), folder)
  assert.deepEqual(pages, [...new Set(pages)].sort())
})

test('issue #424: the command reports by default, fails on request, names the pages it read and rejects unknown arguments', () => {
  withTempRepo(root => {
    const verifier = path.join(root, 'tools/verify')
    mkdirSync(verifier, { recursive: true })
    cpSync(path.join(import.meta.dirname, '../docs-kit'), path.join(root, 'tools/docs-kit'), { recursive: true })
    cpSync(path.join(import.meta.dirname, 'repository-links.ts'), path.join(verifier, 'repository-links.ts'), { recursive: false })
    mkdirSync(path.join(root, 'brain'))
    writeFileSync(path.join(root, 'README.md'), '# Fixture\n')
    writeFileSync(path.join(root, 'brain/MAP.md'), '[No heading](../README.md#absent)\n')
    const run = (...args: string[]) => {
      const result = spawnSync(process.execPath,
        ['--disallow-code-generation-from-strings', path.join(verifier, 'repository-links.ts'), ...args],
        { cwd: root, encoding: 'utf8', env: { PATH: process.env.PATH ?? '' } })
      if (result.error) throw result.error
      return result
    }
    const report = run()
    assert.equal(report.status, 0, report.stderr)
    assert.deepEqual(report.stdout.trimEnd().split(/\r?\n/), [
      'LINKS: reads 2 page(s); page set from the default page set (no docs-kit.config.json), the other root pages and brain/',
      'LINKS [DOCS-links] brain/MAP.md:1: ../README.md#absent: missing anchor',
      'LINKS: 1 broken link(s) (report-only)',
    ])
    const strict = run('--fail')
    assert.equal(strict.status, 1, strict.stdout + strict.stderr)
    assert.equal(strict.stdout.trimEnd().split(/\r?\n/).at(-1), 'LINKS: 1 broken link(s)')
    const unknown = run('--unknown')
    assert.equal(unknown.status, 2, unknown.stdout + unknown.stderr)
    assert.match(unknown.stdout, /^Usage: node tools\/verify\/repository-links\.ts \[--fail\]/)
  })
})
