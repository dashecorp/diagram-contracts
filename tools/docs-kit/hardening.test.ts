// Docs kit build step C4 (issue #302): the kit's own tests of the low findings of the C3 review (PR #301) fixed in this
// step: own package scripts only (L1), folder names compared as a case-insensitive file system reads them (L2), an
// event named twice and the push trigger (L3), a comment as a whole value (L4), the runner's process-group kill and a
// linked script (the test parts of L5), and a run script that is a folder (L8).
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { triggerGap } from './ci-workflow.ts'
import { CONFIG_FILE, DEFAULT_STANDARD, entersNever, kitConfig } from './config.ts'
import { runGuideStep } from './guides.ts'
import { NO_PLUGIN } from './plugin.ts'
import { runPlan, type GuideStep } from './standard.ts'

function withFolder<T>(files: Record<string, string>, use: (root: string) => T): T {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'docs-kit-hardening-')))
  const done = () => rmSync(root, { recursive: true, force: true })
  try {
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
      writeFileSync(path.join(root, file), text)
    }
    const result = use(root)
    if (result instanceof Promise) return result.finally(done) as T
    done()
    return result
  } catch (error) {
    done()
    throw error
  }
}

const config = (standard: Record<string, unknown>) =>
  JSON.stringify({ version: 1, pages: { include: ['docs/**/*.md'] }, standard: { ...DEFAULT_STANDARD, ...standard } })

function configError(root: string): string {
  try {
    kitConfig(root)
    return ''
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}

const FLAG = '--disallow-code-generation-from-strings'

test('issue #302 (review L1 of PR #301): only a package script of its own counts, so constructor, toString or __proto__ is no script', () => {
  const run = [{ program: 'node' as const, script: 'bin/hello.mjs' }]
  withFolder({ 'bin/hello.mjs': '' }, root => {
    for (const name of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
      assert.deepEqual(runPlan(root, '.', `npm run ${name}`, {}, run), { problem: `package.json has no script "${name}"` }, name)
    }
    // A script of its own still expands.
    assert.deepEqual(runPlan(root, '.', 'npm run hello', { hello: 'node bin/hello.mjs' }, run), { args: [FLAG, 'bin/hello.mjs'] })
  })
})

test('issue #302 (review L2 of PR #301): node_modules, .git and .github are refused in any case and with a trailing dot', () => {
  for (const file of ['Node_Modules/x.js', '.GIT/x', '.git./x.ts', 'tools/.GitHub/x.mjs', 'a/node_modules ./b', '.git../x']) {
    assert.equal(entersNever(file), true, file)
  }
  for (const file of ['tools/x.mjs', 'gitx/a', '.gitignore', 'my.github/x', 'node_modules_x/y']) assert.equal(entersNever(file), false, file)
  withFolder({}, root => {
    for (const [script, message] of [
      ['Node_Modules/p/cli.js', 'a standard.run script may not be under node_modules, .git, .github: Node_Modules/p/cli.js'],
      ['.GIT/hooks.mjs', 'a standard.run script may not be under node_modules, .git, .github: .GIT/hooks.mjs'],
      ['.git./x.ts', 'a standard.run script must be a relative file path'],
      ['tools/x.mjs.', 'a standard.run script must be a relative file path'],
    ] as const) {
      writeFileSync(path.join(root, CONFIG_FILE), config({ run: [{ program: 'node', script }] }))
      assert.equal(configError(root), `${CONFIG_FILE}: ${message}`, script)
    }
  })
  const run = [{ program: 'node' as const, script: '.GIT/x.mjs' }]
  withFolder({ '.GIT/x.mjs': '' }, root => {
    assert.deepEqual(runPlan(root, '.', 'node .GIT/x.mjs', {}, run), { problem: 'node never runs a script under node_modules, .git, .github: .GIT/x.mjs' })
  })
})

test('issue #302 (review L3 and L4 of PR #301): an event named twice is refused, a comment as a whole value is read as none', () => {
  const jobs = '\njobs:\n  check:\n    runs-on: ubuntu-24.04\n    steps:\n      - run: node x.mjs --check\n'
  const cases: [string, string | undefined][] = [
    ['on:\n  pull_request:\n    paths: [docs/**]\n  pull_request:', 'its on: block names pull_request twice'],
    ['on:\n  - pull_request\n  - pull_request', 'its on: block names pull_request twice'],
    ['on: [pull_request, push, pull_request]', 'its on: block names pull_request twice'],
    ['on:\n  push:\n  pull_request:\n  push:\n    paths: [x]', 'its on: block names push twice'],
    // L4: a value that is only a comment.
    ['on:  # every pull request\n  pull_request: # all types\n  push:  # main only\n    branches: [main]', undefined],
    ['on: # a list\n  - pull_request', undefined],
    // L3: the push trigger is not required, so one that names only tags or other branches keeps a page current too.
    ['on:\n  pull_request:\n  push:\n    tags: [v*]', undefined],
    ['on:\n  pull_request:\n  push:\n    branches: [release]', undefined],
  ]
  for (const [on, gap] of cases) assert.equal(triggerGap(on + jobs), gap, on)
})

test('issue #302 (review L8 of PR #301): a run script that is a folder or a link is refused when the config is read', () => {
  withFolder({ 'bin/hello.mjs': '', 'tools/x/a.mjs': '' }, root => {
    symlinkSync(path.join(root, 'bin/hello.mjs'), path.join(root, 'bin/linked.mjs'))
    symlinkSync(path.join(root, 'bin'), path.join(root, 'linked'), 'dir')
    for (const script of ['tools/x', 'bin/linked.mjs', 'linked/hello.mjs']) {
      writeFileSync(path.join(root, CONFIG_FILE), config({ run: [{ program: 'node', script }] }))
      assert.equal(configError(root), `${CONFIG_FILE}: a standard.run script must be a regular file, not a folder or a link: ${script}`, script)
    }
    // A script that does not exist yet passes the config; the runner then finds no such script.
    writeFileSync(path.join(root, CONFIG_FILE), config({ run: [{ program: 'node', script: 'bin/hello.mjs' }, { program: 'node', script: 'bin/later.mjs' }] }))
    assert.equal(configError(root), '')
  })
})

test('issue #302 (review L5 of PR #301, M11): the runner refuses a listed script that is a link, at plan time too', () => {
  withFolder({ 'bin/hello.mjs': "console.log('hello')\n", 'outside.mjs': "console.log('outside')\n" }, root => {
    symlinkSync(path.join(root, 'outside.mjs'), path.join(root, 'bin/linked.mjs'))
    const run = [{ program: 'node' as const, script: 'bin/linked.mjs' }, { program: 'node' as const, script: 'bin/hello.mjs' }]
    assert.deepEqual(runPlan(root, '.', 'node bin/linked.mjs', {}, run), { problem: 'no such script: bin/linked.mjs' })
    assert.deepEqual(runPlan(root, '.', 'node bin/hello.mjs', {}, run), { args: [FLAG, 'bin/hello.mjs'] })
  })
})

/** Whether a process is gone: no such process, or a zombie nobody has reaped yet (Linux's /proc). */
function gone(pid: number): boolean {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8')
    return / Z /.test(stat.slice(stat.lastIndexOf(')') + 1, stat.lastIndexOf(')') + 4))
  } catch {
    return true
  }
}

test('issue #302 (review L5 of PR #301, M9): a step that times out is killed with everything it started (its process group)', { skip: process.platform !== 'linux' }, async () => {
  const spawner = [
    "import { spawn } from 'node:child_process'",
    "import { writeFileSync } from 'node:fs'",
    "const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' })",
    "writeFileSync('grandchild.pid', String(child.pid))",
    'setTimeout(() => {}, 60000)',
    '',
  ].join('\n')
  await withFolder({ [CONFIG_FILE]: config({ run: [{ program: 'node', script: 'bin/spawn.mjs' }] }), 'bin/spawn.mjs': spawner }, async root => {
    const step: GuideStep = { doc: 'docs/x.md', line: 1, title: 'x', role: 'run', cwd: '.', timeout: 2, commands: [{ line: 2, text: 'node bin/spawn.mjs' }] }
    assert.equal(await runGuideStep(root, NO_PLUGIN, step), 'line 2, "node bin/spawn.mjs": did not finish within 2 s')
    const file = path.join(root, 'grandchild.pid')
    assert.ok(existsSync(file), 'the step started its own child')
    const pid = Number(readFileSync(file, 'utf8'))
    assert.ok(Number.isInteger(pid) && pid > 0)
    try {
      // SIGKILL reaches the group at once; allow the kernel a moment to take the grandchild down.
      for (let wait = 0; wait < 40 && !gone(pid); wait++) await new Promise<void>(resolve => setTimeout(() => resolve(), 50))
      assert.equal(gone(pid), true, 'the grandchild outlived the step: only the step itself was killed')
    } finally {
      try {
        process.kill(pid, 'SIGKILL')
      } catch {
        // Already gone.
      }
    }
  })
})
