// Docs kit 0.1.1 part 2 (issue #315; security review S1, section 3): the kit's own tests of the python3 interpreter
// entry and of generated blocks whose expected text is a command's output. Every refusal is tested without Python;
// only the positive runs need a real, root-owned /usr/bin/python3 (CI's ubuntu-24.04 has one) and skip, with the
// reason, where there is none.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { CONFIG_FILE, DEFAULT_STANDARD, INTERPRETER_FLAGS, kitConfig } from './config.ts'
import { evidenceReport } from './evidence.ts'
import { checkGeneratedBlocks } from './generated-blocks.ts'
import { interpreterCheck, interpreterEnvironment, interpreterScriptProblem, runCommand, runGuideStep } from './guides.ts'
import { NO_PLUGIN, type DocsPlugin } from './plugin.ts'
import { programsReport } from './scope.ts'
import { checkDocsStandard, guideSteps, runPlan, standardOf, type GuideStep } from './standard.ts'

const KIT = import.meta.dirname

async function withFolder(files: Record<string, string>, use: (root: string) => void | Promise<void>): Promise<void> {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'docs-kit-interpreter-')))
  try {
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
      writeFileSync(path.join(root, file), text)
    }
    await use(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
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

const page = (fields: Record<string, string>, body: string) =>
  ['---', ...Object.entries(fields).map(([key, value]) => `${key}: ${value}`), '---', '', body, ''].join('\n')

/** An interpreter entry with the given fields over a plausible one. */
const python3 = (fields: Record<string, unknown> = {}) =>
  ({ path: '/usr/bin/python3', realPath: '/usr/bin/python3.12', version: 'Python 3.12.3', runRoots: ['kit'], ...fields })
const pythonRun = (script: string, args: string[] = [], cwd = '.') => ({ program: 'python3', script, args, cwd })

/** A root-owned program outside every folder the job writes, with no group or other write bit, or undefined. */
function rootOwned(file: string): string | undefined {
  if (process.platform === 'win32') return undefined
  try {
    const real = realpathSync(file)
    const stats = statSync(real)
    return stats.isFile() && stats.uid === 0 && (stats.mode & 0o022) === 0 ? real : undefined
  } catch {
    return undefined
  }
}

/** The machine's python3, when it is a root-owned /usr/bin/python3 that prints a version: the positive runs use it. */
function realPython(): { path: string; realPath: string; version: string } | undefined {
  const real = rootOwned('/usr/bin/python3')
  if (real === undefined) return undefined
  const ran = spawnSync(real, [...INTERPRETER_FLAGS, '--version'], { cwd: tmpdir(), encoding: 'utf8', env: { PATH: process.env.PATH ?? '' } })
  const version = String(ran.stdout || ran.stderr).trim()
  return /^Python \d+\.\d+\.\d+$/.test(version) ? { path: '/usr/bin/python3', realPath: real, version } : undefined
}

const PYTHON = realPython()
const NO_PYTHON = PYTHON ? false
  : 'no root-owned /usr/bin/python3 that prints its version here; the positive runs need a real interpreter (CI has one), the refusal tests run without it'
/** GNU echo prints its arguments: a root-owned program that runs, as an interpreter entry that is not Python. */
const ECHO = rootOwned('/bin/echo') ?? rootOwned('/usr/bin/echo')
const NO_ECHO = ECHO ? false : 'no root-owned echo here (Windows); the interpreter checks run on POSIX'

test('issue #315: an interpreter entry is absolute paths, a version and run roots, and a python3 run entry pins script, args and cwd under a run root', async () => {
  await withFolder({ 'kit/brain.py': '', 'tools/x.py': '', 'kit/real.py': '', 'kit/notes.txt': '' }, root => {
    const cases: [Record<string, unknown>, string][] = [
      // The bare word python3: no interpreter entry, no run entry.
      [{ run: [pythonRun('kit/brain.py')] }, 'standard.run names python3, which runs only through an interpreter entry (standard.interpreters.python3); this config has none'],
      [{ interpreters: { python3: python3({ path: 'python3' }) } }, 'standard.interpreters.python3.path must be an absolute path in normal form, such as /usr/bin/python3'],
      [{ interpreters: { python3: python3({ path: '/usr/bin/../bin/python3' }) } }, 'standard.interpreters.python3.path must be an absolute path in normal form, such as /usr/bin/python3'],
      [{ interpreters: { python3: python3({ realPath: 'python3.12' }) } }, 'standard.interpreters.python3.realPath must be an absolute path in normal form, such as /usr/bin/python3.12'],
      [{ interpreters: { python3: python3({ version: '3.12.3' }) } }, 'standard.interpreters.python3.version must be what --version prints, such as "Python 3.12.3"'],
      [{ interpreters: { python3: python3({ runRoots: [] }) } }, 'standard.interpreters.python3.runRoots must be a list of one or more relative folder paths'],
      [{ interpreters: { python3: python3({ runRoots: ['.git'] }) } }, 'standard.interpreters.python3.runRoots may not be under node_modules, .git, .github'],
      [{ interpreters: { python3: python3({ flags: ['-I'] }) } }, 'unknown key(s) in standard.interpreters.python3: flags'],
      [{ interpreters: { python3: { path: '/usr/bin/python3' } } }, 'standard.interpreters.python3 lacks realPath, version, runRoots'],
      [{ interpreters: { python: python3() } }, 'unknown key(s) in standard.interpreters: python'],
      [{ interpreters: { python3: python3() }, run: [{ program: 'python3', script: 'kit/brain.py' }] }, 'a python3 entry of standard.run pins args and cwd: kit/brain.py'],
      [{ interpreters: { python3: python3() }, run: [{ program: 'python3', script: 'kit/brain.py', args: [] }] }, 'a python3 entry of standard.run pins args and cwd: kit/brain.py'],
      [{ interpreters: { python3: python3() }, run: [pythonRun('kit/notes.txt')] }, 'a python3 entry of standard.run runs a .py script: kit/notes.txt'],
      // A script outside the run root.
      [{ interpreters: { python3: python3() }, run: [pythonRun('tools/x.py')] }, 'a python3 script lies under a run root of standard.interpreters.python3 (kit): tools/x.py'],
    ]
    for (const [standard, message] of cases) {
      writeFileSync(path.join(root, CONFIG_FILE), config(standard))
      assert.equal(configError(root), `${CONFIG_FILE}: ${message}`, JSON.stringify(standard))
    }
    // A symlinked script is refused when the config is read, as a node script is.
    symlinkSync(path.join(root, 'kit/real.py'), path.join(root, 'kit/linked.py'))
    writeFileSync(path.join(root, CONFIG_FILE), config({ interpreters: { python3: python3() }, run: [pythonRun('kit/linked.py')] }))
    assert.equal(configError(root), `${CONFIG_FILE}: a standard.run script must be a regular file, not a folder or a link: kit/linked.py`)
    writeFileSync(path.join(root, CONFIG_FILE), config({ interpreters: { python3: python3() }, run: [pythonRun('kit/brain.py', ['check', 'brain'])] }))
    assert.equal(configError(root), '')
    assert.deepEqual(kitConfig(root).standard?.interpreters, { python3: python3() })
  })
})

test('issue #315: a python3 run line runs only an allowlisted (script, args, cwd) entry, with -I -B added and no other option', async () => {
  await withFolder({ 'kit/brain.py': '', 'kit/other.py': '' }, root => {
    const interpreters = { python3: python3() }
    const run = [{ program: 'python3' as const, script: 'kit/brain.py', args: ['check', 'brain'], cwd: '.' }]
    const plan = (line: string, cwd = '.') => runPlan(root, cwd, line, {}, run, interpreters)
    const allowed = { program: 'python3', args: ['-I', '-B', 'kit/brain.py', 'check', 'brain'] }
    for (const line of ['python3 kit/brain.py check brain', 'python3 -I kit/brain.py check brain', 'python3 -B -I kit/brain.py check brain']) {
      assert.deepEqual(plan(line), allowed, line)
    }
    // No interpreter entry: the bare word python3 is refused, whatever the allowlist says.
    assert.deepEqual(runPlan(root, '.', 'python3 kit/brain.py check brain', {}, run, {}),
      { problem: 'python3 runs only through an interpreter entry (standard.interpreters.python3 in docs-kit.config.json), which this config does not have' })
    // An args mismatch, another directory, another script.
    assert.deepEqual(plan('python3 kit/brain.py check other'),
      { problem: 'standard.run allows python3 kit/brain.py only with ["check","brain"] from the repository root, not ["check","other"] from the repository root' })
    assert.deepEqual(plan('python3 kit/brain.py check brain extra'),
      { problem: 'standard.run allows python3 kit/brain.py only with ["check","brain"] from the repository root, not ["check","brain","extra"] from the repository root' })
    assert.deepEqual(plan('python3 brain.py check brain', 'kit'),
      { problem: 'standard.run allows python3 kit/brain.py only with ["check","brain"] from the repository root, not ["check","brain"] from kit' })
    assert.deepEqual(plan('python3 kit/other.py'),
      { problem: 'python3 runs only a script the run allowlist names (standard.run in docs-kit.config.json), not kit/other.py' })
    for (const option of ['-c', '-m', '-X', '-S', '-E', '-u', '-I -I']) {
      assert.match(String(Object.values(plan(`python3 ${option} kit/brain.py check brain`))[0]), /^python3 takes no option before its script but -I and -B/, option)
    }
    assert.deepEqual(plan('python3 ../kit/brain.py'), { problem: 'python3 runs a script inside the repository, named relative to the block\'s directory, not ../kit/brain.py' })
    assert.deepEqual(plan('python3 /usr/lib/x.py'), { problem: 'python3 runs a script inside the repository, named relative to the block\'s directory, not /usr/lib/x.py' })
    assert.deepEqual(plan('PYTHONPATH=x python3 kit/brain.py check brain'), { problem: '"PYTHONPATH=x" sets an environment variable; the runner passes PATH only' })
    // npm run expands to the same plan, and refuses the same lines.
    assert.deepEqual(runPlan(root, '.', 'npm run brain', { brain: 'python3 kit/brain.py check brain' }, run, interpreters), allowed)
  })
})

test('issue #315: before every run the interpreter must resolve to its real path, print its version and lie where the job cannot write', { skip: NO_ECHO }, async () => {
  await withFolder({}, async root => {
    const echo = ECHO ?? ''
    // A wrong real path.
    assert.deepEqual(await interpreterCheck(root, python3({ path: echo, realPath: '/usr/bin/python3.99' })),
      { problem: `the interpreter ${echo} resolves to ${echo}, not to /usr/bin/python3.99, the real path its entry names` })
    assert.deepEqual(await interpreterCheck(root, python3({ path: '/nonexistent/python3', realPath: '/nonexistent/python3' })),
      { problem: 'the interpreter /nonexistent/python3 does not resolve' })
    // A wrong version: echo prints the flags it was given, which also shows the kit adds -I -B.
    assert.deepEqual(await interpreterCheck(root, python3({ path: echo, realPath: echo })),
      { problem: `the interpreter ${echo} prints "-I -B --version" for --version, not "Python 3.12.3"` })
    assert.deepEqual(await interpreterCheck(root, python3({ path: echo, realPath: echo, version: '-I -B --version' })), { real: echo })
    // A file the job could have written: under the repository or the temporary folder.
    writeFileSync(path.join(root, 'python3'), '')
    const planted = path.join(root, 'python3')
    assert.deepEqual(await interpreterCheck(root, python3({ path: planted, realPath: planted })),
      { problem: `the interpreter ${planted} lies inside ${root}, which the job can write` })
    const temporary = realpathSync(mkdtempSync(path.join(tmpdir(), 'docs-kit-planted-')))
    try {
      const file = path.join(temporary, 'python3')
      writeFileSync(file, '')
      assert.deepEqual(await interpreterCheck(path.join(root), python3({ path: file, realPath: file })),
        { problem: `the interpreter ${file} lies inside ${realpathSync(tmpdir())}, which the job can write` })
    } finally {
      rmSync(temporary, { recursive: true, force: true })
    }
  })
})

test('issue #315: an interpreter not owned by root is refused', { skip: process.platform === 'win32' || statSync(process.execPath).uid === 0
  ? 'this Node is owned by root here, so it cannot stand for a file the job owns' : false }, async () => {
  await withFolder({}, async root => {
    const node = realpathSync(process.execPath)
    const problem = await interpreterCheck(root, python3({ path: node, realPath: node }))
    assert.ok('problem' in problem && (problem.problem.includes('not by root') || problem.problem.includes('which the job can write')), JSON.stringify(problem))
  })
})

test('issue #315: the runner starts an interpreter only with -I -B first and a script whose real path is under a run root', async () => {
  const files = {
    [CONFIG_FILE]: config({ interpreters: { python3: python3() }, run: [pythonRun('kit/brain.py')] }),
    'kit/brain.py': '', 'tools/outside.py': '',
  }
  await withFolder(files, async root => {
    // A missing -I (or -B, or the two in another order) is never started.
    for (const args of [['kit/brain.py'], ['-B', 'kit/brain.py'], ['-I', 'kit/brain.py'], ['-B', '-I', 'kit/brain.py']]) {
      assert.deepEqual(await runCommand(root, { program: 'python3', args }, '.', 5),
        { problem: `refused: the interpreter runs only with -I -B before its script, not ${JSON.stringify(args)}` }, args.join(' '))
    }
    assert.equal(interpreterScriptProblem(root, '.', 'kit/brain.py', python3()), undefined)
    assert.equal(interpreterScriptProblem(root, 'kit', 'brain.py', python3()), undefined)
    // A script outside the run root, by real path.
    assert.equal(interpreterScriptProblem(root, '.', 'tools/outside.py', python3()),
      `the script ${path.join(root, 'tools', 'outside.py')} lies under no run root of standard.interpreters.python3 (kit)`)
    // The script becomes a link after the config was read: reading the config again refuses it, and the runner's own
    // check of the real path refuses it too.
    rmSync(path.join(root, 'kit/brain.py'))
    symlinkSync(path.join(root, 'tools/outside.py'), path.join(root, 'kit/brain.py'))
    const thrown = await runCommand(root, { program: 'python3', args: ['-I', '-B', 'kit/brain.py'] }, '.', 5).then(() => '',
      (error: unknown) => error instanceof Error ? error.message : String(error))
    assert.equal(thrown, `${CONFIG_FILE}: a standard.run script must be a regular file, not a folder or a link: kit/brain.py`)
    assert.equal(interpreterScriptProblem(root, '.', 'kit/brain.py', python3()),
      `the script kit/brain.py resolves to ${path.join(root, 'tools', 'outside.py')}, not ${path.join(root, 'kit', 'brain.py')}: a link on its way is not followed`)
    // A run root that is a link is caught the same way.
    rmSync(path.join(root, 'kit'), { recursive: true })
    symlinkSync(path.join(root, 'tools'), path.join(root, 'kit'))
    assert.equal(interpreterScriptProblem(root, '.', 'kit/outside.py', python3()),
      `the script kit/outside.py resolves to ${path.join(root, 'tools', 'outside.py')}, not ${path.join(root, 'kit', 'outside.py')}: a link on its way is not followed`)
  })
  // Without an interpreter entry the runner refuses before it looks at anything else.
  await withFolder({ [CONFIG_FILE]: config({}) }, async root => {
    assert.deepEqual(await runCommand(root, { program: 'python3', args: ['-I', '-B', 'kit/brain.py'] }, '.', 5),
      { problem: 'refused: python3 runs only through an interpreter entry (standard.interpreters.python3), which this config does not have' })
  })
})

test('issue #315: the environment of the interpreter is PATH, HOME and TMPDIR alone: PYTHONPATH and the rest of the parent environment are not passed', () => {
  const saved = { PYTHONPATH: process.env.PYTHONPATH, PYTHONHOME: process.env.PYTHONHOME, PYTHONSTARTUP: process.env.PYTHONSTARTUP }
  process.env.PYTHONPATH = '/planted'
  process.env.PYTHONHOME = '/planted'
  process.env.PYTHONSTARTUP = '/planted/startup.py'
  try {
    const env = interpreterEnvironment('/fresh')
    assert.deepEqual(Object.keys(env).sort(), ['HOME', 'PATH', 'TMPDIR'])
    assert.equal(env.HOME, '/fresh')
    assert.equal(env.TMPDIR, '/fresh')
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
})

// Generated blocks from an allowlisted command. These run node scripts, so they need no Python.
const generatedFiles = (commands: Record<string, unknown>, block: string, run = [{ program: 'node', script: 'bin/table.mjs' }]) => ({
  [CONFIG_FILE]: config({ run: [...run, { program: 'node', script: 'bin/slow.mjs' }, { program: 'node', script: 'bin/loud.mjs' },
    { program: 'node', script: 'bin/fail.mjs' }], generatedCommands: commands, guideRunner: 'checks/guides.test.ts' }),
  'bin/table.mjs': "console.log('| field | meaning |')\nconsole.log('|---|---|')\n",
  'bin/other.mjs': "console.log('other')\n",
  'bin/slow.mjs': 'setTimeout(() => {}, 30000)\n',
  'bin/loud.mjs': "process.stdout.write('x'.repeat(2 * 1024 * 1024))\n",
  'bin/fail.mjs': "console.error('broken'); process.exit(3)\n",
  'docs/fields.md': page({ title: 'Fields', kind: 'reference', status: 'draft', owner: 'lead', describes: '[bin]' },
    `# Fields\n\n<!-- generated:fields -->\n${block}\n<!-- /generated:fields -->`),
})
const TABLE = '| field | meaning |\n|---|---|'

test('issue #315: a generatedCommands entry is a name, one run line and a timeout of 1 to 120 s', async () => {
  await withFolder({}, root => {
    for (const [commands, message] of [
      [[], 'standard.generatedCommands must be an object'],
      [{ 'bad name': { command: 'node x.mjs' } }, 'a standard.generatedCommands name is letters, digits, ., _ and -: "bad name"'],
      [{ fields: { command: '' } }, 'standard.generatedCommands.fields.command must be one run line'],
      [{ fields: { command: 'node a.mjs\nnode b.mjs' } }, 'standard.generatedCommands.fields.command must be one run line'],
      [{ fields: { command: 'node a.mjs', timeout: 0 } }, 'standard.generatedCommands.fields.timeout must be a whole number of seconds from 1 to 120'],
      [{ fields: { command: 'node a.mjs', timeout: 121 } }, 'standard.generatedCommands.fields.timeout must be a whole number of seconds from 1 to 120'],
      [{ fields: { command: 'node a.mjs', cwd: 'bin' } }, 'unknown key(s) in standard.generatedCommands.fields: cwd'],
    ] as const) {
      writeFileSync(path.join(root, CONFIG_FILE), config({ generatedCommands: commands }))
      assert.equal(configError(root), `${CONFIG_FILE}: ${message}`, JSON.stringify(commands))
    }
    writeFileSync(path.join(root, CONFIG_FILE), config({ generatedCommands: { fields: { command: ' node a.mjs ' } } }))
    assert.deepEqual(kitConfig(root).standard?.generatedCommands, { fields: { command: 'node a.mjs', timeout: 60 } })
  })
})

test('issue #315: the judging check plans the command of a command block and refuses one the run allowlist does not allow, without running it', async () => {
  const blocks = (root: string) => checkDocsStandard(root, NO_PLUGIN).violations.filter(({ rule }) => rule === 'DOCS-blocks')
    .map(({ file, line, message }) => `${file}:${line}: ${message}`)
  // Allowed: the check runs nothing, so even a stale block passes here; the Tests step compares it.
  await withFolder(generatedFiles({ fields: { command: 'node bin/table.mjs' } }, 'stale'), root => assert.deepEqual(blocks(root), []))
  // A non-allowlisted generator command.
  await withFolder(generatedFiles({ fields: { command: 'node bin/other.mjs' } }, TABLE), root => assert.deepEqual(blocks(root), [
    'docs/fields.md:11: generated block "fields" runs "node bin/other.mjs", which the runner refuses: node runs only a script the run allowlist names (standard.run in docs-kit.config.json), not bin/other.mjs',
  ]))
  await withFolder(generatedFiles({ fields: { command: 'python3 kit/brain.py' } }, TABLE), root => assert.deepEqual(blocks(root), [
    'docs/fields.md:11: generated block "fields" runs "python3 kit/brain.py", which the runner refuses: python3 runs only through an interpreter entry (standard.interpreters.python3 in docs-kit.config.json), which this config does not have',
  ]))
  // A name that is both a plugin generator and a command is refused.
  const plugin: DocsPlugin = { ...NO_PLUGIN, generated: { ...NO_PLUGIN.generated, source: { ...NO_PLUGIN.generated.source, generators: new Map([['fields', () => TABLE]]) } } }
  await withFolder(generatedFiles({ fields: { command: 'node bin/table.mjs' } }, TABLE), root => {
    assert.deepEqual(checkDocsStandard(root, plugin).violations.filter(({ rule }) => rule === 'DOCS-blocks').map(({ file, line, message }) => `${file}:${line}: ${message}`), [
      'docs-kit.config.json:1: "fields" is both a plugin generator and a standard.generatedCommands entry; one name runs one generator',
      'docs/fields.md:11: "fields" names both a generator and a command of standard.generatedCommands',
    ])
    // The report-only check knows the name too, and leaves the block to the Tests step.
    assert.deepEqual(checkGeneratedBlocks(root, NO_PLUGIN.generated.source, false, new Set(['fields'])), [])
    assert.deepEqual(checkGeneratedBlocks(root, NO_PLUGIN.generated.source), ['[DOCS-generated] docs/fields.md:11: unknown generator "fields"'])
  })
})

test('issue #315: the Tests step runs the command of a command block with the runner and its limits, and fails a stale block, an exit, a timeout and an overrun', async () => {
  const commands = {
    fields: { command: 'node bin/table.mjs' }, slow: { command: 'node bin/slow.mjs', timeout: 1 },
    loud: { command: 'node bin/loud.mjs' }, fail: { command: 'node bin/fail.mjs' }, other: { command: 'node bin/other.mjs' },
  }
  const run = async (root: string, name: string, text = TABLE) => {
    const [step] = guideSteps(root, NO_PLUGIN).filter(each => each.role === 'generated')
    assert.ok(step)
    return runGuideStep(root, NO_PLUGIN, { ...step, generated: { name, text }, timeout: name === 'slow' ? 1 : 60 })
  }
  await withFolder(generatedFiles(commands, TABLE), async root => {
    const steps = guideSteps(root, NO_PLUGIN).filter(each => each.role === 'generated')
    assert.deepEqual(steps.map(({ title, line, commands: lines, timeout }) => ({ title, line, lines, timeout })),
      [{ title: 'docs/fields.md generated block 1 (fields)', line: 11, lines: [{ line: 11, text: 'node bin/table.mjs' }], timeout: 60 }])
    assert.equal(await run(root, 'fields'), undefined)
    assert.equal(await run(root, 'fields', '| field | meaning |'),
      'generated block "fields" is stale: its command printed\n| field | meaning |\n|---|---|\nbut the block holds\n| field | meaning |')
    assert.equal(await run(root, 'fail'), 'line 11, "node bin/fail.mjs": exited with 3\nbroken')
    // A timeout and an output cap overrun.
    assert.equal(await run(root, 'slow'), 'line 11, "node bin/slow.mjs": did not finish within 1 s')
    assert.equal(await run(root, 'loud'), `line 11, "node bin/loud.mjs": printed more than ${1024 * 1024} bytes`)
    // A non-allowlisted command is refused at run time too, and so is a name the config no longer holds.
    assert.equal(await run(root, 'other'),
      'line 11, "node bin/other.mjs": refused: node runs only a script the run allowlist names (standard.run in docs-kit.config.json), not bin/other.mjs')
    assert.equal(await run(root, 'gone'), 'refused: standard.generatedCommands has no command "gone"')
    // The evidence step requires the block's test passed, as a guide step's.
    const runner = path.join(root, 'checks/guides.test.ts')
    const report = `<testsuites><testcase name="docs/fields.md generated block 1 (fields)" file="${runner}"/></testsuites>`
    assert.deepEqual(evidenceReport(root, NO_PLUGIN, [report]).lines,
      ['DOCS evidence: 0 problem(s) for 0 named test(s), 1 guide step(s) and 0 verified-by marker(s) in 1 reported test case(s)'])
    assert.equal(evidenceReport(root, NO_PLUGIN, ['<testsuites><testcase name="x" file="y"/></testsuites>']).exitCode, 1)
  })
})

test('issue #315: the write command writes a command block from the output of its command, and leaves it when the command fails', async () => {
  const write = (root: string) => spawnSync(process.execPath, ['--disallow-code-generation-from-strings', path.join(KIT, 'docs-kit.ts'), 'write'],
    { cwd: root, encoding: 'utf8', env: { PATH: process.env.PATH ?? '' } })
  await withFolder(generatedFiles({ fields: { command: 'node bin/table.mjs' } }, 'stale'), root => {
    const ran = write(root)
    assert.equal(ran.status, 0, String(ran.stdout) + String(ran.stderr))
    assert.ok(readFileSync(path.join(root, 'docs/fields.md'), 'utf8').includes(`<!-- generated:fields -->\n${TABLE}\n<!-- /generated:fields -->`))
  })
  await withFolder(generatedFiles({ fields: { command: 'node bin/fail.mjs' } }, 'stale'), root => {
    const ran = write(root)
    assert.equal(ran.status, 1)
    assert.match(String(ran.stdout), /\[DOCS-generated\] generatedCommands fields, "node bin\/fail\.mjs": exited with 3/)
    assert.ok(readFileSync(path.join(root, 'docs/fields.md'), 'utf8').includes('<!-- generated:fields -->\nstale\n'))
  })
})

test('issue #315: scope lists the interpreter and the generated-block commands, and nothing for a config without them', async () => {
  await withFolder({ [CONFIG_FILE]: config({}) }, root => assert.deepEqual(programsReport(standardOf(root).settings), []))
  await withFolder({
    [CONFIG_FILE]: config({ interpreters: { python3: python3() }, run: [pythonRun('kit/brain.py', ['fields'])],
      generatedCommands: { fields: { command: 'python3 kit/brain.py fields' } } }),
    'kit/brain.py': '',
  }, root => assert.deepEqual(programsReport(standardOf(root).settings), [
    'DOCS interpreter python3: /usr/bin/python3, real path /usr/bin/python3.12, Python 3.12.3, started with -I -B, scripts under kit; checked before every run',
    'DOCS generated-block command fields: python3 kit/brain.py fields (timeout 60 s; the Tests step runs it for each block)',
  ]))
})

// Positive runs with the machine's real python3.
const PROBE = [
  'import os, sys',
  "print('isolated', sys.flags.isolated, 'nobytecode', sys.flags.dont_write_bytecode)",
  "print('python-vars', ','.join(sorted(k for k in os.environ if k.startswith('PYTHON'))) or 'none')",
  // LC_CTYPE: Python's own locale coercion may set it. NODE_V8_COVERAGE: Node's spawn adds it to every child's
  // environment while the test run collects coverage (CI's Tests step does), whatever `env` says; it names a folder.
  "print('extra', ','.join(sorted(k for k in os.environ if k not in ('PATH', 'HOME', 'TMPDIR', 'LC_CTYPE', 'NODE_V8_COVERAGE'))) or 'none')",
  "print('home-is-tmp', os.environ.get('HOME') == os.environ.get('TMPDIR'), os.path.isdir(os.environ['HOME']))",
  "print('script-dir-on-path', os.path.dirname(os.path.abspath(sys.argv[0])) in sys.path)",
  "print('args', ' '.join(sys.argv[1:]))",
  '',
].join('\n')

test('issue #315: a real python3 runs an allowlisted script isolated, with -I -B, no PYTHON* variable and its own HOME', { skip: NO_PYTHON }, async () => {
  const entry = { ...PYTHON, runRoots: ['kit'] }
  await withFolder({
    [CONFIG_FILE]: config({ interpreters: { python3: entry }, guideRunner: 'checks/guides.test.ts',
      run: [pythonRun('kit/probe.py', ['one']), pythonRun('kit/table.py'), pythonRun('kit/slow.py'), pythonRun('kit/loud.py'), pythonRun('kit/fail.py')],
      generatedCommands: { fields: { command: 'python3 kit/table.py' } } }),
    'kit/probe.py': PROBE,
    'kit/table.py': "print('| field | meaning |')\nprint('|---|---|')\n",
    'kit/slow.py': 'import time\ntime.sleep(30)\n',
    'kit/loud.py': "import sys\nsys.stdout.write('x' * (2 * 1024 * 1024))\n",
    'kit/fail.py': "import sys\nprint('broken', file=sys.stderr)\nsys.exit(4)\n",
    'docs/fields.md': page({ title: 'Fields', kind: 'reference', status: 'draft', owner: 'lead', describes: '[kit]' },
      `# Fields\n\n<!-- generated:fields -->\n${TABLE}\n<!-- /generated:fields -->`),
  }, async root => {
    const step = (text: string, lines: string[], timeout = 30): GuideStep => ({ doc: 'docs/x.md', line: 1, title: 'x', role: 'run', cwd: '.', timeout,
      commands: [{ line: 2, text }], output: { lines, match: 'exact' } })
    const saved = { PYTHONPATH: process.env.PYTHONPATH, PYTHONHOME: process.env.PYTHONHOME }
    // A PYTHONHOME that reached the interpreter would stop it from starting at all.
    process.env.PYTHONPATH = '/planted'
    process.env.PYTHONHOME = '/planted'
    try {
      assert.equal(await runGuideStep(root, NO_PLUGIN, step('python3 kit/probe.py one', [
        'isolated 1 nobytecode 1', 'python-vars none', 'extra none', 'home-is-tmp True True', 'script-dir-on-path False', 'args one',
      ])), undefined)
      assert.equal(await runGuideStep(root, NO_PLUGIN, step('python3 -I kit/probe.py one', [
        'isolated 1 nobytecode 1', 'python-vars none', 'extra none', 'home-is-tmp True True', 'script-dir-on-path False', 'args one',
      ])), undefined)
    } finally {
      for (const [key, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[key]
        else process.env[key] = value
      }
    }
    const label = `(python3: ${entry.realPath}, ${entry.version})`
    assert.equal(await runGuideStep(root, NO_PLUGIN, step('python3 kit/fail.py', [])), `line 2, "python3 kit/fail.py": exited with 4 ${label}\nbroken`)
    assert.equal(await runGuideStep(root, NO_PLUGIN, step('python3 kit/slow.py', [], 1)), `line 2, "python3 kit/slow.py": did not finish within 1 s ${label}`)
    assert.equal(await runGuideStep(root, NO_PLUGIN, step('python3 kit/loud.py', [])), `line 2, "python3 kit/loud.py": printed more than ${1024 * 1024} bytes ${label}`)
    // An args mismatch is refused before anything starts.
    assert.equal(await runGuideStep(root, NO_PLUGIN, step('python3 kit/probe.py two', [])),
      'line 2, "python3 kit/probe.py two": refused: standard.run allows python3 kit/probe.py only with ["one"] from the repository root, not ["two"] from the repository root')
    // The generated block from python3: current, then stale.
    const [generated] = guideSteps(root, NO_PLUGIN).filter(each => each.role === 'generated')
    assert.ok(generated)
    assert.equal(await runGuideStep(root, NO_PLUGIN, generated), undefined)
    assert.match(String(await runGuideStep(root, NO_PLUGIN, { ...generated, generated: { name: 'fields', text: 'old' } })), /^generated block "fields" is stale/)
    // A wrong version in the entry stops the run before the script starts.
    writeFileSync(path.join(root, CONFIG_FILE), config({ interpreters: { python3: { ...entry, version: 'Python 0.0.1' } }, run: [pythonRun('kit/probe.py', ['one'])] }))
    assert.equal(await runGuideStep(root, NO_PLUGIN, step('python3 kit/probe.py one', [])),
      `line 2, "python3 kit/probe.py one": refused: the interpreter ${entry.realPath} prints "${entry.version}" for --version, not "Python 0.0.1"`)
    // -B: no bytecode was written into the checkout.
    assert.equal(existsSync(path.join(root, 'kit/__pycache__')), false)
  })
})
