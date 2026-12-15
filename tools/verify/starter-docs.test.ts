import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { LOCK_FILE, lockedFiles, MANIFEST_FILE } from '../docs-kit/lock.ts'

const repo = path.resolve(import.meta.dirname, '../..')
const starter = path.join(repo, 'starter')
const checks = ['frontmatter', 'links', 'decisions', 'generated-blocks', 'freshness', 'diagrams']

function node(cwd: string, ...args: string[]): string {
  const result = spawnSync(process.execPath, ['--disallow-code-generation-from-strings', ...args],
    { cwd, encoding: 'utf8', env: { PATH: process.env.PATH ?? '' } })
  if (result.error) throw result.error
  assert.equal(result.status, 0, result.stderr + result.stdout)
  return result.stdout.trimEnd()
}

test('starter docs and weekly workflow match their generator', () => {
  assert.equal(node(repo, 'tools/verify/starter-docs.ts', '--check'), 'Starter docs files are current.')
})

test('a standalone starter runs all six checks and detects all six broken fixtures using Node alone', () => {
  const copy = mkdtempSync(path.join(tmpdir(), 'starter-docs-'))
  try {
    cpSync(starter, copy, { recursive: true })
    assert.match(node(copy, 'tools/docs/selftest.ts'), /\n6 broken docs fixtures detected\.$/)
    for (const check of checks) assert.match(node(copy, `tools/docs/${check}.ts`, '--fail'), /: 0 /)
  } finally {
    rmSync(copy, { recursive: true, force: true })
  }
})

test('issue #302: the starter carries the docs kit byte for byte with its manifest and lock, and the copy passes its lock check', () => {
  const kit = path.join(repo, 'tools/docs-kit')
  const shipped = [...lockedFiles(kit).files, MANIFEST_FILE, LOCK_FILE]
  for (const file of shipped) {
    assert.deepEqual(readFileSync(path.join(starter, 'tools/docs-kit', file)), readFileSync(path.join(kit, file)), file)
  }
  // Its tests and their fixtures stay in the canonical copy.
  assert.equal(existsSync(path.join(starter, 'tools/docs-kit/docs-kit.test.ts')), false)
  assert.equal(existsSync(path.join(starter, 'tools/docs-kit/fixtures')), false)
  const copy = mkdtempSync(path.join(tmpdir(), 'starter-kit-'))
  try {
    cpSync(starter, copy, { recursive: true })
    assert.equal(node(copy, 'tools/docs-kit/docs-kit.ts', 'lock', 'check'),
      `docs-kit 0.2.0-pre lock check\nDOCS-KIT lock: 0 problem(s) for ${lockedFiles(kit).files.length} file(s) of docs-kit 0.2.0-pre`)
  } finally {
    rmSync(copy, { recursive: true, force: true })
  }
})

function workflow(root: string, file: string): string {
  return readFileSync(path.join(root, '.github/workflows', file), 'utf8').replace(/\r\n/g, '\n')
}

test('starter workflows use the main action pins and least privilege for each job', () => {
  const main = workflow(repo, 'ci.yml')
  const ci = workflow(starter, 'ci.yml')
  const weekly = workflow(starter, 'docs-freshness.yml')
  const actionPins = (text: string) => [...text.matchAll(/^ +(?:- )?uses: (\S+)/gm)].map(match => match[1])
  for (const text of [ci, weekly]) {
    const pins = actionPins(text)
    assert.deepEqual(pins, [...new Set(actionPins(main))])
    assert.equal(pins.length, 2)
    for (const pin of pins) assert.match(pin ?? '', /^actions\/(?:checkout|setup-node)@[0-9a-f]{40}$/)
    assert.match(text, /^permissions: \{\}$/m)
    assert.match(text, /persist-credentials: false/)
    assert.match(text, /package-manager-cache: false/)
    assert.equal(/^\s*node-version: .*$/m.exec(text)?.[0], /^\s*node-version: .*$/m.exec(main)?.[0])
    const jobs = text.split('\njobs:\n')[1] ?? ''
    assert.deepEqual([...jobs.matchAll(/^  (\w+):\n    \S/gm)].map(match => match[1]),
      text === ci ? ['check'] : ['report'])
  }
  assert.match(ci, /^on:\n  pull_request:\n  push:\n    branches: \[main\]\n/m)
  assert.match(ci, /^    permissions:\n      contents: read\n    steps:/m)
  assert.ok(ci.includes(`for check in ${checks.join(' ')}; do\n` +
    '            node --disallow-code-generation-from-strings "tools/docs/${check}.ts"\n'))
  assert.match(weekly, /^on:\n  schedule:\n    - cron: '0 6 \* \* 1'\n  workflow_dispatch:\n/m)
  assert.match(weekly, /^    if: github\.ref == format\('refs\/heads\/\{0\}', github\.event\.repository\.default_branch\)$/m)
  assert.match(weekly, /^    permissions:\n      contents: read\n      issues: write\n    steps:/m)
  assert.match(weekly, /env:\n          GITHUB_TOKEN: \$\{\{ github\.token \}\}\n        run: \|\n/)
  assert.deepEqual(weekly.match(/^        run:.*/gm), ['        run: |'])
  assert.match(weekly.trimEnd(), /node --disallow-code-generation-from-strings tools\/docs\/freshness\.ts --json \\\n +\| node --disallow-code-generation-from-strings scripts\/ci\/docs-freshness\.mjs$/)
})

test('issue #296: the starter check fails on a file in a generated folder that the generator no longer writes, and a run removes it', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'starter-extra-'))
  try {
    for (const dir of ['tools/verify', 'tools/docs-kit', 'starter', 'scripts/ci', '.github/workflows']) {
      cpSync(path.join(repo, dir), path.join(root, dir), { recursive: true })
    }
    const extra = path.join(root, 'starter/tools/docs-kit/retired.ts')
    writeFileSync(extra, 'export {}\n')
    const check = spawnSync(process.execPath, ['--disallow-code-generation-from-strings', 'tools/verify/starter-docs.ts', '--check'],
      { cwd: root, encoding: 'utf8', env: { PATH: process.env.PATH ?? '' } })
    assert.equal(check.status, 1)
    assert.match(check.stderr, /Starter docs files are stale: tools\/docs-kit\/retired\.ts \(no longer generated\)\./)
    assert.equal(node(root, 'tools/verify/starter-docs.ts'), 'Generated starter docs files.')
    assert.equal(existsSync(extra), false)
    assert.ok(existsSync(path.join(root, 'starter/tools/docs/selftest.ts')), 'the hand-written selftest stays')
    assert.equal(node(root, 'tools/verify/starter-docs.ts', '--check'), 'Starter docs files are current.')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
