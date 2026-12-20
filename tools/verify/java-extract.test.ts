// ADR 0009, "Reader": the Java fact adapter. No JDK runs here (D24): these tests feed the adapter JSON fact sets and
// fake reader processes; CI's jdk job runs the real reader. Every refusal has a negative control: the same input
// without the break passes, so the finding comes from the rule and not from the fixture.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { configuredJavaExtractor, factsOfRun, parseJavaFacts, runCommand, JAVA_FACTS_LIMIT } from './engine/java-extraction.ts'
import { loadRepositoryConfig } from './repository-config.ts'

const repo = path.resolve(import.meta.dirname, '../..')
const contracts = path.join(repo, 'docs/architecture')
const fixtures = path.join(import.meta.dirname, 'fixtures/java-reader')
const goodRoot = path.join(fixtures, 'good')
const { library, java } = loadRepositoryConfig(repo)
const extractor = configuredJavaExtractor(library, java)
const goodText = readFileSync(path.join(fixtures, 'good-facts.json'), 'utf8')
const goodEntries = readFileSync(path.join(goodRoot, 'javac-sources.txt'), 'utf8').slice(0, -1).split('\n')
// One byte per UTF-16 unit: the facts are ASCII, and a wider character shows as a byte the reader never prints.
const bytes = (text: string) => Uint8Array.from(text, char => char.charCodeAt(0) & 0xff)

/** The good fixture's facts, changed by `edit` on a parsed copy, as the reader would print them. */
function edited(edit: (facts: { schema: string; files: Array<Record<string, unknown>> }) => void): string {
  const facts = JSON.parse(goodText)
  edit(facts)
  return JSON.stringify(facts) + '\n'
}

function judged(text: string, entries: readonly string[] = goodEntries) {
  const result = extractor.judgeFacts(parseJavaFacts(bytes(text)), entries, contracts)
  return { lines: extractor.reportLines('fixture', result), violations: result.violations.map(v => `${v.rule} ${v.file}:${v.line}: ${v.message}`) }
}

test('ADR 0009: the good fact set passes, every module edge built, and its files are the fixture\'s javac list', () => {
  const facts = parseJavaFacts(bytes(goodText))
  assert.deepEqual(facts.files.map(file => file.path), goodEntries)
  assert.deepEqual(judged(goodText).lines, ['design vs code: java modules 6/6 edges built', 'java facts: 0 violation(s)'])
  // The fixture exercises the class part too: a package, single-type imports and a top-level type.
  assert.deepEqual(facts.files.filter(file => !('module' in file)).map(file => 'types' in file ? file.types.map(type => type.kind) : []),
    [['INTERFACE'], ['CLASS']])
  const commons = facts.files.find(file => 'module' in file && file.module.name === 'library.commons')
  assert.deepEqual(commons !== undefined && 'module' in commons ? commons.module.exports.map(each => each.to) : null,
    [[], ['library.catalogue', 'library.lending']])
})

test('ADR 0009: a schema mismatch fails: a wrong type, an unknown field, a missing field, a wrong schema id', () => {
  const breaks: Array<[string, RegExp]> = [
    [edited(facts => { (facts.files[0] ?? {})['path'] = 7 }), /facts\.files\[0\]\.path: invalid spelling/],
    [edited(facts => { (facts.files[0] ?? {})['extra'] = 1 }), /unknown field extra/],
    [edited(facts => { delete (facts.files[1] ?? {})['imports'] }), /missing field imports/],
    [edited(facts => { facts.schema = 'java-facts/2' }), /facts\.schema: expected java-facts\/1/],
    [edited(facts => { (facts.files[1] ?? {})['types'] = [{ name: 'Clock', kind: 'ANNOTATION_TYPE', line: 5 }] }), /expected CLASS, INTERFACE, ENUM or RECORD/],
    [goodText.replace('"line":2', '"line":0'), /expected a line number/],
    [goodText.replace('"path":"src/main/library.catalogue', '"path":"../main/library.catalogue'), /invalid spelling/],
    [goodText.replace('{"schema"', '{"schema":"java-facts/1","schema"'), /duplicate configuration key: schema/],
    [goodText.replace('"java.time.Instant"', '"java.time.*"'), /invalid spelling/],
  ]
  for (const [text, error] of breaks) assert.throws(() => parseJavaFacts(bytes(text)), error, text.slice(0, 80))
  // Negative control: the unbroken set parses.
  assert.equal(parseJavaFacts(bytes(goodText)).files.length, goodEntries.length)
})

test('ADR 0009: facts over the size limit, not printable ASCII or not one JSON line fail', () => {
  const padded = (size: number) => goodText.slice(0, -2) + ' '.repeat(size - goodText.length) + '}\n'
  assert.throws(() => parseJavaFacts(bytes(padded(JAVA_FACTS_LIMIT + 1))), /over the limit of 1048576/)
  assert.throws(() => parseJavaFacts(bytes(goodText.replace('library.main"', 'library.ma\u00efn"'))), /not printable ASCII/)
  assert.throws(() => parseJavaFacts(bytes(goodText.replace('],"', '],\n"'))), /not one JSON line/)
  assert.throws(() => parseJavaFacts(bytes(goodText.slice(0, -1))), /not one JSON line/)
  // Negative control: exactly at the limit, the same set passes.
  assert.equal(parseJavaFacts(bytes(padded(JAVA_FACTS_LIMIT))).files.length, goodEntries.length)
})

test('ADR 0009: a configured module with no module-info.java fails, and so does a module the diagram lacks', () => {
  const without = edited(facts => { facts.files = facts.files.filter(file => file['path'] !== 'src/main/library.main/module-info.java') })
  const entries = goodEntries.filter(entry => entry !== 'src/main/library.main/module-info.java')
  const found = judged(without, entries).violations
  assert.ok(found.includes('JAVA-reader src/main/library.main/module-info.java:1: configured module library.main has no module-info.java in the facts (ADR 0009: a module with no file fails)'), found.join('\n'))
  const stranger = edited(facts => {
    const file = facts.files.find(each => each['path'] === 'src/main/library.main/module-info.java') ?? {}
    file['path'] = 'src/main/library.other/module-info.java'
    file['module'] = { name: 'library.other', line: 1, requires: [], exports: [] }
  })
  const strangerEntries = goodEntries.map(entry => entry.replace('library.main', 'library.other')).sort()
  assert.ok(judged(stranger, strangerEntries).violations.includes('JAVA-reader src/main/library.other/module-info.java:1: module library.other is not a module of the modules diagram'))
  // Negative control: the whole set has no reader finding.
  assert.deepEqual(judged(goodText).violations, [])
})

test('ADR 0009: an edge the code has and the diagram lacks fails at its requires line', () => {
  const extra = edited(facts => {
    const file = facts.files.find(each => each['path'] === 'src/main/library.catalogue/module-info.java') ?? {}
    file['module'] = { name: 'library.catalogue', line: 1, requires: [{ name: 'library.commons', line: 2 }, { name: 'library.lending', line: 3 }], exports: [] }
  })
  const { lines, violations } = judged(extra)
  assert.deepEqual(violations, ['JAVA-module-edge src/main/library.catalogue/module-info.java:3: module edge not in modules: catalogue --> lending'])
  assert.deepEqual(lines.slice(-2), ['design vs code: java modules 6/6 edges built (1 not designed)', 'java facts: 1 violation(s)'])
  const outside = edited(facts => {
    const file = facts.files.find(each => each['path'] === 'src/main/library.commons/module-info.java') ?? {}
    file['module'] = { name: 'library.commons', line: 1, requires: [{ name: 'java.sql', line: 2 }, { name: 'java.desktop', line: 3 }], exports: [] }
  })
  // D32: commons may require java.sql (granted); java.desktop is no diagram module and no grant.
  assert.deepEqual(judged(outside).violations, ['JAVA-module-edge src/main/library.commons/module-info.java:3: requires java.desktop: not a module of the modules diagram'])
  assert.deepEqual(judged(goodText).violations, [])
})

test('ADR 0009: a designed module edge that is not built fails; the whole slice is built at once', () => {
  const unbuilt = edited(facts => {
    const file = facts.files.find(each => each['path'] === 'src/main/library.main/module-info.java') ?? {}
    file['module'] = { name: 'library.main', line: 1, requires: [{ name: 'library.catalogue', line: 2 }, { name: 'library.commons', line: 3 }], exports: [] }
  })
  const { lines, violations } = judged(unbuilt)
  assert.deepEqual(violations, ['JAVA-module-edge src/main/library.main/module-info.java:1: designed edge not built: main --> lending (ADR 0009: the whole slice is built at once)'])
  assert.deepEqual(lines.slice(-2), ['design vs code: java modules 5/6 edges built', 'java facts: 1 violation(s)'])
  assert.deepEqual(judged(goodText).lines, ['design vs code: java modules 6/6 edges built', 'java facts: 0 violation(s)'])
})

test('ADR 0009: facts that are not exactly the javac file list, or a source outside its package directory, fail', () => {
  const shorter = goodEntries.filter(entry => !entry.endsWith('/Ids.java'))
  assert.deepEqual(judged(goodText, shorter).violations.filter(v => v.startsWith('JAVA-reader javac-sources.txt')),
    ['JAVA-reader javac-sources.txt:3: the facts\' files differ from the javac file list: expected src/main/library.commons/module-info.java, found src/main/library.commons/library/commons/Ids.java (ADR 0009: the reader reads exactly the committed list)'])
  const misplaced = edited(facts => { (facts.files[1] ?? {})['package'] = 'library.commons.other' })
  assert.deepEqual(judged(misplaced).violations, ['JAVA-reader src/main/library.commons/library/commons/Clock.java:1: package library.commons.other does not match its directory: a source sits in its package\'s directory under its module, src/main/<module>/<package path> (ADR 0009)'])
  assert.deepEqual(judged(goodText).violations, [])
})

test('ADR 0009: the reader\'s output is refused on a non-zero exit, a timeout, too much output or bad JSON', () => {
  const work = mkdtempSync(path.join(tmpdir(), 'java-reader-run-'))
  try {
    const script = (name: string, body: string) => {
      const file = path.join(work, name + '.mjs')
      writeFileSync(file, body)
      return (timeout = 10_000) => factsOfRun(runCommand(process.execPath, [file], work, timeout), timeout)
    }
    const good = script('good', `import { readFileSync } from 'node:fs'\nprocess.stdout.write(readFileSync(${JSON.stringify(path.join(fixtures, 'good-facts.json'))}))\n`)
    const failing = script('failing', `process.stderr.write('java-reader: an on-demand import\\n')\nprocess.exitCode = 1\n`)
    const slow = script('slow', 'setTimeout(() => {}, 60000)\n')
    const flood = script('flood', `process.stdout.write('x'.repeat(${JAVA_FACTS_LIMIT + 10}))\n`)
    const bad = script('bad', `process.stdout.write('{"schema":"java-facts/1"}\\n')\n`)
    assert.equal(failing(), 'the reader exited with status 1: java-reader: an on-demand import')
    assert.equal(slow(500), 'the reader did not finish within 500 ms')
    assert.equal(flood(), `the reader printed more than ${JAVA_FACTS_LIMIT} bytes`)
    assert.match(String(bad()), /^the reader printed facts that do not match the schema: facts: missing field files$/)
    const refused = extractor.judgeOutput(String(failing()), goodRoot, contracts)
    assert.deepEqual(extractor.reportLines('fixture', refused),
      ['JAVA fixture/javac-sources.txt:1: the reader exited with status 1: java-reader: an on-demand import', 'java facts: 1 violation(s)'])
    // Negative control: the same run with the good facts is accepted and judged.
    const facts = good()
    if (typeof facts === 'string') assert.fail(facts)
    assert.deepEqual(extractor.reportLines('fixture', extractor.judgeOutput(facts, goodRoot, contracts)),
      ['design vs code: java modules 6/6 edges built', 'java facts: 0 violation(s)'])
  } finally { rmSync(work, { recursive: true, force: true }) }
})

test('ADR 0009: the reader runs with the configured modules, its list, a fixed class and its temporary files outside the tree', () => {
  assert.deepEqual(extractor.readerArgs('/r', '/x/apps/java', '/w'), ['-XX:+DisableAttachMechanism', '-XX:-UsePerfData', '--limit-modules',
    'jdk.compiler', '-Djava.io.tmpdir=/w', '-cp', '/r', 'FactReader', '/x/apps/java', '/x/apps/java/javac-sources.txt',
    'library.catalogue', 'library.commons', 'library.lending', 'library.main'])
})

test('ADR 0009: the reader parses only, with no annotation processing and both paths an empty directory', () => {
  const source = readFileSync(path.join(import.meta.dirname, 'java/FactReader.java'), 'utf8')
  const code = source.split('\n').filter(line => !line.trim().startsWith('//') && !line.trim().startsWith('*') && !line.trim().startsWith('/**')).join('\n')
  const problems = (text: string) => [
    ...['task.parse()', '"-proc:none"', '"-classpath", empty.toString()', '"--processor-path", empty.toString()']
      .filter(needed => !text.includes(needed)).map(needed => 'missing ' + needed),
    ...['.analyze(', '.generate(', '.call(', '-Xplugin', '"-processor"', '"-processorpath"', 'ProcessBuilder', 'Runtime.getRuntime']
      .filter(refused => text.includes(refused)).map(refused => 'has ' + refused),
  ]
  assert.deepEqual(problems(code), [])
  // Negative controls: the check sees a missing flag and a call past parse.
  assert.deepEqual(problems(code.replace('"-proc:none", ', '')), ['missing "-proc:none"'])
  assert.deepEqual(problems(code.replace('task.parse()', 'task.analyze()')), ['missing task.parse()', 'has .analyze('])
})

test('ADR 0009: the command reads facts from a file, prints the design line and a count, and refuses a bad call', () => {
  const run = (...args: string[]) => {
    // NODE_OPTIONS carries a local runner's preload, if any; CI sets none.
    const env: Record<string, string> = { PATH: process.env.PATH ?? '' }
    if (process.env.NODE_OPTIONS !== undefined) env['NODE_OPTIONS'] = process.env.NODE_OPTIONS
    const cli = spawnSync(process.execPath, ['--disallow-code-generation-from-strings', path.join(import.meta.dirname, 'java-extract.ts'), ...args],
      { cwd: repo, encoding: 'utf8', env })
    if (cli.error) throw cli.error
    return { status: cli.status, stdout: cli.stdout }
  }
  const rel = path.relative(repo, goodRoot)
  assert.deepEqual(run('--facts', path.join(fixtures, 'good-facts.json'), '--root', rel),
    { status: 0, stdout: 'design vs code: java modules 6/6 edges built\njava facts: 0 violation(s)\n' })
  const work = mkdtempSync(path.join(tmpdir(), 'java-facts-'))
  try {
    writeFileSync(path.join(work, 'facts.json'), goodText.replace('"line":2', '"line":"2"'))
    const refused = run('--facts', path.join(work, 'facts.json'), '--root', rel)
    assert.equal(refused.status, 1)
    assert.match(refused.stdout, /^JAVA tools\/verify\/fixtures\/java-reader\/good\/javac-sources\.txt:1: the facts file is refused: facts\.files\[0\]\.module\.requires\[0\]\.line: expected a line number\njava facts: 1 violation\(s\)\n$/)
  } finally { rmSync(work, { recursive: true, force: true }) }
  for (const args of [[], ['--facts'], ['--facts', 'a', '--java', 'j'], ['--java', 'j', '--reader', 'r'], ['--other', 'x']]) {
    assert.equal(run(...args).status, 2, args.join(' '))
  }
  // The working directory of a reader run must lie outside the checkout.
  assert.equal(run('--java', '/bin/false', '--reader', '/r', '--work', path.join(repo, 'tools')).status, 2)
})
