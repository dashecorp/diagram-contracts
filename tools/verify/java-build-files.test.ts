// ADR 0009: the Java gates that run before any JDK command. Each rule has a broken fixture and a negative control:
// the same tree passes without the break, so the finding comes from the rule and not from the fixture.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { configuredJava, validateJavaPolicy } from './engine/java-build.ts'
import { configuredKind } from './engine/rule-register.ts'
import { loadRepositoryConfig } from './repository-config.ts'
import { JAVA_ROOT, checkJava as checkRepositoryJava, javacFiles as repositoryJavacFiles } from './java-build-files.ts'

const repo = path.resolve(import.meta.dirname, '../..')
const contracts = path.join(repo, 'docs/architecture')
const { library } = loadRepositoryConfig(repo)
const checksum = (text: string) => createHash('sha256').update(text).digest('hex')

const MODULES: Record<string, string> = {
  'src/main/library.commons/module-info.java': 'module library.commons {\n}\n',
  'src/main/library.catalogue/module-info.java': 'module library.catalogue {\n    requires library.commons;\n}\n',
  'src/main/library.lending/module-info.java': 'module library.lending {\n    requires library.catalogue;\n    requires library.commons;\n}\n',
  'src/main/library.main/module-info.java':
    'module library.main {\n    requires library.catalogue;\n    requires library.commons;\n    requires library.lending;\n}\n',
}
const LIST = 'javac-sources.txt'
const listOf = (files: string[]) => [...files].sort().map(file => file + '\n').join('')

type Fixture = { root: string; pins: Record<string, string>; tests: Record<string, string> }

/** A Java tree of the four modules and its file list, every build file pinned, plus `extra` (unpinned). */
function fixture(extra: Record<string, string> = {}): Fixture {
  const root = mkdtempSync(path.join(tmpdir(), 'java-gate-'))
  const files: Record<string, string> = { ...MODULES, [LIST]: listOf(Object.keys(MODULES)), ...extra }
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    writeFileSync(path.join(root, file), text)
  }
  const pins: Record<string, string> = {}
  for (const file of [...Object.keys(MODULES), LIST]) pins[file] = checksum(files[file] ?? '')
  return { root, pins, tests: {} }
}

function gates(f: Fixture) {
  const policy = validateJavaPolicy({
    schemaVersion: 1, root: 'apps/java', mainSource: 'src/main', testSource: 'src/test', modulePrefix: 'library.', fileList: LIST,
    pins: Object.entries(f.pins).map(([file, sha256]) => ({ path: file, sha256 })),
    tests: Object.entries(f.tests).map(([file, sha256]) => ({ path: file, sha256 })),
    jdkModules: [{ module: 'lending', requires: ['java.sql'] }],
  }, library)
  return configuredJava(library, policy)
}

function findings(f: Fixture): string[] {
  return gates(f).checkJava(f.root, contracts).map(v => `${v.rule} ${v.file}:${v.line}: ${v.message}`)
}

function write(f: Fixture, file: string, text: string): void {
  mkdirSync(path.dirname(path.join(f.root, file)), { recursive: true })
  writeFileSync(path.join(f.root, file), text)
}

/** Write `text` to the pinned file and re-pin it, as the lead does. */
function repin(f: Fixture, file: string, text: string): void {
  write(f, file, text)
  f.pins[file] = checksum(text)
}

function withFixture(extra: Record<string, string>, body: (f: Fixture) => void): void {
  const f = fixture(extra)
  try { body(f) } finally { rmSync(f.root, { recursive: true, force: true }) }
}

const rules = (f: Fixture) => findings(f).map(line => line.slice(0, line.indexOf(' ')))

test('ADR 0009: the repository\'s apps/java passes every pre-JDK gate, and its javac file list is the generated one', () => {
  assert.equal(JAVA_ROOT, 'apps/java')
  const tree = path.join(repo, JAVA_ROOT)
  assert.deepEqual(checkRepositoryJava(tree, contracts), [])
  const generated = repositoryJavacFiles(tree)
  // The list holds every module's module-info.java and, since the first worker job, the modules' own sources.
  assert.deepEqual(generated.filter(file => file.endsWith('/module-info.java')), Object.keys(MODULES).sort())
  assert.ok(generated.every(file => file.startsWith('src/main/library.') && file.endsWith('.java')))
  assert.equal(readFileSync(path.join(tree, LIST), 'utf8'), listOf(generated))
})

test('JAVA control: a skeleton of pinned module-info files, its file list and Markdown passes', () => {
  withFixture({ 'README.md': '# Java\n', 'src/main/library.lending/library/lending/README.md': '# Lending\n' }, f => {
    assert.deepEqual(findings(f), [])
  })
})

test('JAVA-tree: a dotfile, an unsafe name, a link or a resource is refused; the same tree without it passes', () => {
  const dotfile = 'JAVA-tree .gitignore:1: no dotfiles are allowed in apps/java (D31)'
  const resource = (file: string) => `JAVA-tree ${file}:1: only the pinned build files, Java sources (.java) and Markdown (.md) may be in apps/java; a resource or a new build file is refused, a build file is the lead's, with its pin (ADR 0009)`
  const output = (file: string) => `JAVA-tree ${file}:1: no class file or jar in apps/java: build output and libraries stay out of the tree (ADR 0009)`
  const cases: Array<[string, string]> = [
    ['.gitignore', dotfile],
    ['src/main/library.commons/library/commons/Bad Name.java', 'JAVA-tree src/main/library.commons/library/commons/Bad Name.java:1: name not allowed: only A-Z a-z 0-9 _ . - (the VM refuses others, review R35)'],
    ['src/main/library.commons/library/commons/app.properties', resource('src/main/library.commons/library/commons/app.properties')],
    ['build.sh', resource('build.sh')],
    ['src/main/library.commons/library/commons/Version.class', output('src/main/library.commons/library/commons/Version.class')],
    ['lib.jar', output('lib.jar')],
  ]
  for (const [file, message] of cases) {
    withFixture({}, f => {
      assert.deepEqual(findings(f), [], 'control')
      write(f, file, 'x\n')
      assert.deepEqual(findings(f), [message], file)
      rmSync(path.join(f.root, file))
      assert.deepEqual(findings(f), [], 'restored')
    })
  }
  withFixture({}, f => {
    symlinkSync(path.join(f.root, LIST), path.join(f.root, 'linked.md'))
    assert.deepEqual(findings(f), ['JAVA-tree linked.md:1: not a regular file or directory'])
  })
})

test('JAVA-tree: a pinned dotfile passes and the refusal names it (D31)', () => {
  withFixture({ '.gitignore': 'out/\n' }, f => {
    assert.deepEqual(rules(f), ['JAVA-tree'])
    f.pins['.gitignore'] = checksum('out/\n')
    assert.deepEqual(findings(f), [])
    write(f, '.other', '')
    assert.deepEqual(findings(f), ['JAVA-tree .other:1: the only dotfile in apps/java is the pinned .gitignore (D31)'])
  })
})

test('JAVA-tree: only the listed directories: src/main\'s modules of the diagram, each with its own packages, and src/test', () => {
  const outside = (dir: string, module: string) => `JAVA-tree ${dir}:1: a package directory outside ${module}: a module holds only its own packages, ${module} and below, in lower-case names (ADR 0009)`
  const cases: Array<[string, string]> = [
    ['lib/README.md', 'JAVA-tree lib:1: directory not allowed: apps/java holds only src/main and src/test and the pinned build files (ADR 0009)'],
    ['src/resources/README.md', 'JAVA-tree src/resources:1: directory not allowed: apps/java holds only src/main and src/test and the pinned build files (ADR 0009)'],
    ['src/main/library.billing/module-info.java', 'JAVA-tree src/main/library.billing:1: library.billing is not a module of the modules diagram: apps/java/src/main holds only library.catalogue, library.commons, library.lending, and library.main (ADR 0009)'],
    ['src/main/library.lending/library/catalogue/Book.java', outside('src/main/library.lending/library/catalogue', 'library.lending')],
    ['src/main/library.lending/library/lending/Patron/Hold.java', outside('src/main/library.lending/library/lending/Patron', 'library.lending')],
    ['src/main/library.lending/META-INF/MANIFEST.MF', 'JAVA-tree src/main/library.lending/META-INF:1: no META-INF in apps/java: resources, services and manifests are refused (ADR 0009)'],
  ]
  for (const [file, message] of cases) {
    withFixture({}, f => {
      write(f, file, 'x\n')
      // The file list names every .java file under a module root, so it is regenerated: only JAVA-tree speaks.
      repin(f, LIST, listOf(gates(f).javacFiles(f.root)))
      assert.deepEqual(findings(f), [message], file)
    })
  }
  // The negative control: a package directory of the module's own package passes (with its file list).
  withFixture({}, f => {
    const source = 'src/main/library.lending/library/lending/patron/Hold.java'
    write(f, source, 'package library.lending.patron;\n')
    repin(f, LIST, listOf([...Object.keys(MODULES), source]))
    assert.deepEqual(findings(f), [])
  })
})

test('JAVA-tree: a Java source only in a package of its own module; module-info.java only at a module root', () => {
  const cases: Array<[string, string]> = [
    ['src/main/library.lending/Hold.java', 'a Java source belongs in a package of a module under apps/java/src/main (ADR 0009)'],
    ['src/main/library.lending/library/Hold.java', 'a Java source outside library.lending\'s own packages, library.lending and below (ADR 0009)'],
    ['src/main/Hold.java', 'a Java source belongs in a package of a module under apps/java/src/main (ADR 0009)'],
    ['src/main/module-info.java', 'a Java source belongs in a package of a module under apps/java/src/main (ADR 0009)'],
    ['Hold.java', 'a Java source belongs in a package of a module under apps/java/src/main (ADR 0009)'],
    ['src/main/library.lending/library/lending/module-info.java', 'module-info.java only at a module\'s root (ADR 0009)'],
  ]
  for (const [file, message] of cases) {
    withFixture({}, f => {
      write(f, file, 'x\n')
      // The file list follows the tree, so only JAVA-tree speaks.
      repin(f, LIST, listOf(gates(f).javacFiles(f.root)))
      assert.deepEqual(findings(f), [`JAVA-tree ${file}:1: ${message}`], file)
    })
  }
})

test('JAVA-pin: an edited or deleted build file fails and names ADR 0005; the pinned bytes pass', () => {
  withFixture({}, f => {
    assert.deepEqual(findings(f), [])
    const info = 'src/main/library.commons/module-info.java'
    write(f, info, 'module library.commons {\n\n}\n')
    assert.deepEqual(findings(f), [
      `JAVA-pin ${info}:1: a protected build file (ADR 0005) differs from its pinned SHA-256: only the lead changes it, with tools/verify/config/java-build.json and the VM pins`,
    ])
    write(f, info, MODULES[info] ?? '')
    assert.deepEqual(findings(f), [])
    rmSync(path.join(f.root, LIST))
    assert.deepEqual(findings(f), [`JAVA-pin ${LIST}:1: a pinned build file is missing`])
  })
})

test('JAVA-test-tree: src/test holds exactly the pinned tests: an edited, an added or a deleted test fails', () => {
  const test = 'src/test/library.lending/library/lending/HoldTest.java'
  const text = 'package library.lending;\n'
  withFixture({ [test]: text }, f => {
    // The pin list is empty in the repository, so any test file is refused.
    assert.deepEqual(findings(f), [`JAVA-test-tree ${test}:1: apps/java/src/test holds exactly the pinned test files: every Java test is the lead's, given with its pin (ADR 0009)`])
    f.tests[test] = checksum(text)
    assert.deepEqual(findings(f), [], 'pinned')
    write(f, test, text + '// edited\n')
    assert.deepEqual(findings(f), [`JAVA-test-tree ${test}:1: a pinned test differs from its SHA-256: every Java test is the lead's (ADR 0009)`])
    write(f, test, text)
    const added = 'src/test/library.lending/library/lending/ExtraTest.java'
    write(f, added, text)
    assert.deepEqual(rules(f), ['JAVA-test-tree'])
    assert.ok(findings(f)[0]?.startsWith(`JAVA-test-tree ${added}:1: `))
    rmSync(path.join(f.root, added))
    rmSync(path.join(f.root, test))
    assert.deepEqual(findings(f), [`JAVA-test-tree ${test}:1: a pinned test file is missing: every Java test is the lead's (ADR 0009)`])
  })
})

test('JAVA-test-tree: a test pin outside src/test, a build pin inside it and a missing module pin are configuration errors', () => {
  withFixture({}, f => {
    f.tests['src/main/library.commons/X.java'] = checksum('')
    assert.throws(() => gates(f), /test pin lies outside the test tree/)
    delete f.tests['src/main/library.commons/X.java']
    f.pins['src/test/X.java'] = checksum('')
    assert.throws(() => gates(f), /build pin lies in the test tree/)
    delete f.pins['src/test/X.java']
    delete f.pins['src/main/library.main/module-info.java']
    assert.throws(() => gates(f), /configured module is missing a build pin: src\/main\/library\.main\/module-info\.java/)
    f.pins['src/main/library.main/module-info.java'] = checksum('')
    delete f.pins[LIST]
    assert.throws(() => gates(f), /javac file list must have a protected file pin/)
  })
})

test('JAVA-module: the repository\'s module-info files hold exactly the modules diagram\'s edges', () => {
  withFixture({}, f => {
    const java = gates(f)
    const edges = new Set(['main -> catalogue', 'main -> lending', 'main -> commons', 'catalogue -> commons', 'lending -> catalogue', 'lending -> commons'])
    for (const [file, text] of Object.entries(MODULES)) {
      assert.deepEqual(java.checkModuleInfo(text, file.split('/')[2] ?? '', edges), [], file)
    }
    // The diagram, not the file, decides: without the lending --> catalogue edge the same file fails.
    edges.delete('lending -> catalogue')
    assert.deepEqual(java.checkModuleInfo(MODULES['src/main/library.lending/module-info.java'] ?? '', 'library.lending', edges), [
      { line: 2, message: 'requires library.catalogue is not an edge of the modules diagram (lending --> catalogue): requires are the diagram\'s edges (ADR 0009)' },
    ])
  })
})

test('JAVA-module: only module, plain requires and exports; requires equal the diagram\'s edges', () => {
  withFixture({}, f => {
    const java = gates(f)
    const edges = new Set(['lending -> catalogue', 'lending -> commons', 'main -> lending'])
    const check = (body: string) => java.checkModuleInfo(`module library.lending {\n${body}}\n`, 'library.lending', edges)
    const good = '    requires library.catalogue;\n    requires library.commons;\n'
    // Negative control: the good body passes, and each case below is the good body plus one change.
    assert.deepEqual(check(good), [])
    assert.deepEqual(check(good + '    requires java.sql;\n'), [])
    assert.deepEqual(check(good + '    exports library.lending;\n    exports library.lending.infrastructure to library.main;\n'), [])
    const FORM = 'the allowed form is module <name> { requires <module>; exports <package> [to <module>, ...]; }'
    const cases: Array<[string, { line: number; message: string }[]]> = [
      ['    requires library.catalogue;\n', [{ line: 3, message: 'missing requires library.commons: the modules diagram has lending --> commons, and requires are its edges (ADR 0009)' }]],
      [good + '    requires library.main;\n', [{ line: 4, message: 'requires library.main is not an edge of the modules diagram (lending --> main): requires are the diagram\'s edges (ADR 0009)' }]],
      // D32: a granted JDK module passes (lending may require java.sql); any other module outside the diagram fails.
      [good + '    requires java.desktop;\n', [{ line: 4, message: 'requires java.desktop is neither an edge of the modules diagram nor a JDK module granted to library.lending in tools/verify/config/java-build.json (ADR 0009, D32)' }]],
      [good + '    requires library.commons;\n', [{ line: 4, message: 'requires library.commons twice' }]],
      ['    requires transitive library.catalogue;\n    requires library.commons;\n', [
        { line: 2, message: 'no requires transitive or requires static: a plain requires for each edge of the diagram (ADR 0009)' },
        { line: 4, message: 'missing requires library.catalogue: the modules diagram has lending --> catalogue, and requires are its edges (ADR 0009)' },
      ]],
      ['    requires static library.catalogue;\n    requires library.commons;\n', [
        { line: 2, message: 'no requires transitive or requires static: a plain requires for each edge of the diagram (ADR 0009)' },
        { line: 4, message: 'missing requires library.catalogue: the modules diagram has lending --> catalogue, and requires are its edges (ADR 0009)' },
      ]],
      [good + '    opens library.lending;\n', [{ line: 4, message: 'no opens: a module-info.java holds only requires and exports (ADR 0009)' }]],
      [good + '    uses library.lending.Port;\n', [{ line: 4, message: 'no uses: a module-info.java holds only requires and exports (ADR 0009)' }]],
      [good + '    provides library.lending.Port with library.lending.Impl;\n', [{ line: 4, message: 'no provides: a module-info.java holds only requires and exports (ADR 0009)' }]],
      [good + '    exports library.catalogue;\n', [{ line: 4, message: 'exports library.catalogue: a module exports only its own packages, library.lending and below (ADR 0009)' }]],
      [good + '    exports library.lendingx;\n', [{ line: 4, message: 'exports library.lendingx: a module exports only its own packages, library.lending and below (ADR 0009)' }]],
      [good + '    exports library.lending to library.commons;\n', [{ line: 4, message: 'exports library.lending to library.commons: only to a module with an edge to library.lending in the modules diagram (ADR 0009)' }]],
      [good + '    exports library.lending;\n    exports library.lending;\n', [{ line: 5, message: 'exports library.lending twice' }]],
      [good + '    import library.lending;\n', [{ line: 4, message: FORM }]],
      [good + '    requires library.commons\n', [{ line: 5, message: FORM }]],
    ]
    for (const [body, expected] of cases) assert.deepEqual(check(body), expected, body)
    const stray = 'module-info.java holds only ASCII names, ; , { }, spaces and newlines: no comment, annotation, tab, carriage return or unicode escape (ADR 0009)'
    for (const body of [good + '    // a comment\n', good + '    /* a comment */\n', '@Deprecated\n' + good, good.replaceAll(';', '\\u003b'), '\t' + good, good.replaceAll('\n', '\r\n'), good + '    requires library.\u00e9;\n']) {
      assert.equal(check(body).at(0)?.message, stray, JSON.stringify(body))
    }
    const whole = (text: string) => java.checkModuleInfo(text, 'library.lending', edges)
    assert.deepEqual(whole('open module library.lending {\n' + good + '}\n'), [{ line: 1, message: 'no open module: a module opens nothing (ADR 0009)' }])
    assert.deepEqual(whole('module library.catalogue {\n' + good + '}\n'), [{ line: 1, message: 'module library.catalogue is declared in library.lending\'s directory' }])
    assert.deepEqual(whole('module library.lending {\n' + good + '}\n}\n'), [{ line: 5, message: FORM }])
  })
})

test('JAVA-module: a re-pinned module-info.java with a requires the diagram lacks still fails', () => {
  withFixture({}, f => {
    assert.deepEqual(findings(f), [])
    const info = 'src/main/library.commons/module-info.java'
    repin(f, info, 'module library.commons {\n    requires library.catalogue;\n}\n')
    assert.deepEqual(findings(f), [
      `JAVA-module ${info}:2: requires library.catalogue is not an edge of the modules diagram (commons --> catalogue): requires are the diagram's edges (ADR 0009)`,
    ])
  })
})

test('JAVA-files: the committed javac file list equals the generated one, every .java file under each module root, sorted', () => {
  withFixture({}, f => {
    assert.deepEqual(findings(f), [])
    const source = 'src/main/library.commons/library/commons/Version.java'
    write(f, source, 'package library.commons;\n')
    const regenerate = 'regenerate it with node tools/verify/java-build-files.ts --files and pin it (ADR 0009)'
    assert.deepEqual(findings(f), [
      `JAVA-files ${LIST}:2: the javac file list differs from the generated list of every .java file under each module root: expected "src/main/library.commons/library/commons/Version.java", found "src/main/library.commons/module-info.java"; ${regenerate}`,
    ])
    const files = [...Object.keys(MODULES), source]
    repin(f, LIST, listOf(files))
    assert.deepEqual(findings(f), [], 'regenerated and pinned')
    repin(f, LIST, [...files].sort().reverse().map(file => file + '\n').join(''))
    assert.deepEqual(rules(f), ['JAVA-files'])
    repin(f, LIST, listOf(files).trimEnd())
    assert.deepEqual(findings(f), [`JAVA-files ${LIST}:5: the javac file list must end with a newline; ${regenerate}`])
    repin(f, LIST, listOf(files) + 'src/main/library.commons/library/commons/Gone.java\n')
    assert.deepEqual(findings(f), [
      `JAVA-files ${LIST}:6: the javac file list differs from the generated list of every .java file under each module root: expected the end of the file, found "src/main/library.commons/library/commons/Gone.java"; ${regenerate}`,
    ])
  })
})

test('JAVA report: all.ts prints each finding under apps/java and a JAVA count; a missing or linked apps/java fails', () => {
  const classify = configuredKind('tools/verify')
  const root = mkdtempSync(path.join(tmpdir(), 'java-report-'))
  try {
    withFixture({}, f => {
      const java = gates(f)
      // A detached tree with no apps directory (a gate fixture) adds no lines.
      assert.deepEqual(java.javaReport(root, contracts, null, classify), { lines: [], exitCode: 0, dropped: 0 })
      mkdirSync(path.join(root, 'apps'))
      // P3-1: apps/java is configured, so a repository without it fails, as JAVA-pin.
      assert.deepEqual(java.javaReport(root, contracts, null, classify), {
        lines: ['JAVA apps/java:1: the configured Java root is missing: apps/java holds the pinned build files (ADR 0005, ADR 0009)', 'JAVA: 1 violation(s)'],
        exitCode: 1, dropped: 0,
      })
      // P3-2: a linked root is refused, even when the tree it points at passes.
      symlinkSync(f.root, path.join(root, 'apps/java'))
      assert.deepEqual(findings(f), [])
      assert.deepEqual(java.javaReport(root, contracts, null, classify), {
        lines: ['JAVA apps/java:1: apps/java must be a real directory, not a link or a file (ADR 0009)', 'JAVA: 1 violation(s)'],
        exitCode: 1, dropped: 0,
      })
      // The negative control: the same tree as a real directory passes.
      const real = path.join(root, 'real')
      cpSync(f.root, path.join(real, 'apps/java'), { recursive: true })
      assert.deepEqual(java.javaReport(real, contracts, null, classify), { lines: ['JAVA: 0 violation(s)'], exitCode: 0, dropped: 0 })
      writeFileSync(path.join(real, 'apps/java/build.gradle'), '')
      assert.deepEqual(java.javaReport(real, contracts, 'worker', classify), {
        lines: [
          'JAVA apps/java/build.gradle:1: only the pinned build files, Java sources (.java) and Markdown (.md) may be in apps/java; a resource or a new build file is refused, a build file is the lead\'s, with its pin (ADR 0009)',
          'JAVA: 1 violation(s)',
        ],
        exitCode: 1, dropped: 0,
      })
    })
  } finally { rmSync(root, { recursive: true, force: true }) }
})
