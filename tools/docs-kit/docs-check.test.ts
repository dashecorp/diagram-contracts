// Docs kit (issue #296, review of PR #297, M2): a command names the repository root itself, so the kit works vendored
// at any depth; every command says how many pages it read; and an empty page set fails unless the config allows it.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

const kit = import.meta.dirname
const VENDORED = 'pipeline/vendor/docs-kit'

/** A repository with the kit at pipeline/vendor/docs-kit and a links command at pipeline/docs-links.ts, which names
 * the repository root one folder up from itself. */
function withVendoredKit(files: Record<string, string>, use: (run: (...args: string[]) => { status: number | null; lines: string[] }) => void): void {
  const root = mkdtempSync(path.join(tmpdir(), 'docs-kit-vendored-'))
  try {
    cpSync(kit, path.join(root, VENDORED), { recursive: true })
    const entry = [
      "import path from 'node:path'",
      `import { runDocsCheck } from './vendor/docs-kit/docs-check.ts'`,
      `import { linksCheck } from './vendor/docs-kit/links.ts'`,
      "runDocsCheck({ repo: path.resolve(import.meta.dirname, '..'), entry: import.meta.filename }, linksCheck)",
      '',
    ].join('\n')
    writeFileSync(path.join(root, 'pipeline/docs-links.ts'), entry)
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
      writeFileSync(path.join(root, file), text)
    }
    use((...args) => {
      // Run from a folder other than the root: the command, not the working directory, names the root.
      const result = spawnSync(process.execPath, ['--disallow-code-generation-from-strings', path.join(root, 'pipeline/docs-links.ts'), ...args],
        { cwd: path.join(root, 'pipeline'), encoding: 'utf8', env: { PATH: process.env.PATH ?? '' } })
      assert.equal(result.stderr, '')
      return { status: result.status, lines: result.stdout.trimEnd().split('\n') }
    })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

test('issue #296: a kit vendored at pipeline/vendor/docs-kit reads the page set of the root its command names', () => {
  const config = JSON.stringify({ version: 1, pages: { include: ['README.md', 'spec/**/*.md'] } })
  withVendoredKit({
    'docs-kit.config.json': config,
    'README.md': '# Read me\n\n[Spec](spec/standard.md)\n',
    'spec/standard.md': '# Standard\n\n[Missing](gone.md)\n',
  }, run => {
    const { status, lines } = run()
    assert.equal(status, 0)
    assert.deepEqual(lines, [
      'LINKS: reads 2 page(s); page set from docs-kit.config.json',
      'LINKS [DOCS-links] spec/standard.md:3: gone.md: missing file',
      'LINKS: 1 broken link(s) (report-only)',
    ])
  })
})

test('issue #296: without a config and with no page in the default set, every command fails instead of checking nothing', () => {
  withVendoredKit({ 'spec/standard.md': '# Standard\n' }, run => {
    const { status, lines } = run()
    assert.equal(status, 1)
    assert.equal(lines.length, 1)
    assert.match(lines[0] ?? '', /^LINKS: the page set from the default page set \(no docs-kit\.config\.json\) matches no page in .+; set "allowEmpty": true in docs-kit\.config\.json if that is meant$/)
  })
})

test('issue #296: a config that matches no page fails, unless it sets allowEmpty', () => {
  const pages = { include: ['docs/**/*.md'] }
  withVendoredKit({ 'docs-kit.config.json': JSON.stringify({ version: 1, pages }) }, run => {
    const { status, lines } = run()
    assert.equal(status, 1)
    assert.match(lines[0] ?? '', /^LINKS: the page set from docs-kit\.config\.json matches no page in /)
  })
  withVendoredKit({ 'docs-kit.config.json': JSON.stringify({ version: 1, pages: { ...pages, allowEmpty: true } }) }, run => {
    const { status, lines } = run()
    assert.equal(status, 0)
    assert.deepEqual(lines, ['LINKS: reads 0 page(s); page set from docs-kit.config.json', 'LINKS: 0 broken link(s) (report-only)'])
  })
})

test('issue #298 (review of PR #297, L-c): the arguments are read before the empty page set, so misuse exits 2 whatever the pages', () => {
  withVendoredKit({ 'spec/standard.md': '# Standard\n' }, run => {
    const misuse = run('--bogus')
    assert.equal(misuse.status, 2)
    assert.deepEqual(misuse.lines, ['Usage: node pipeline/docs-links.ts [--fail]'])
    // A mode the command takes still meets the empty page set first.
    const fail = run('--fail')
    assert.equal(fail.status, 1)
    assert.match(fail.lines[0] ?? '', /^LINKS: the page set from the default page set \(no docs-kit\.config\.json\) matches no page in /)
  })
})
