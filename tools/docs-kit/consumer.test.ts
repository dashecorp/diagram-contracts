// Docs kit 0.1.1 part 1 (issue #312): what a consumer such as the Brain Standard's source repository needs to bring
// its README and spec to `current`. verified-by markers on guide pages; markers naming a Python unittest test, checked
// as text and proven by the JUnit report its own runner writes; fields for nested pages in the fields file; and several
// exact argument sets for one allowlisted script. Each new path with its refusals.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { CONFIG_FILE, DEFAULT_STANDARD, fieldPagesOf, kitConfig } from './config.ts'
import { evidenceProblems, junitOutcomes, markerTests } from './evidence.ts'
import { NO_PLUGIN } from './plugin.ts'
import { pythonCode, pythonTarget, pythonTestProblem } from './python-tests.ts'
import { baseView } from './scope.ts'
import { checkDocsStandard, guideSteps, readReference, referenceTests, runPlan, standardPages } from './standard.ts'

function withFolder(files: Record<string, string>, use: (root: string) => void): void {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'docs-kit-consumer-')))
  try {
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
      writeFileSync(path.join(root, file), text)
    }
    use(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

/** The message kitConfig throws for the folder's config file; empty when it throws none. */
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

const STANDARD = {
  fields: 'docs-fields.json', rootPages: ['README.md'], workflow: '.github/workflows/docs.yml', pathRoots: ['kit'],
  testRoots: ['checks'], run: [{ program: 'node', script: 'bin/hello.mjs' }], guideRunner: 'checks/guides.test.ts',
}
const PYTHON = { roots: ['kit'], files: ['test_*.py'] }
const configText = (standard: Record<string, unknown>, include = ['docs/**/*.md', 'README.md']) =>
  JSON.stringify({ version: 1, pages: { include }, standard: { ...STANDARD, ...standard } })

/** A unittest module as the Brain Standard's source repository writes one, with the forms the reader must tell apart. */
const PYTHON_TESTS = [
  'import unittest',
  '',
  '',
  'class BrainCase(unittest.TestCase):',
  '    def helper(self):',
  '        pass',
  '',
  '',
  'class BrainTest(BrainCase):',
  '    """class Ghost(unittest.TestCase):',
  '    def test_in_docstring(self):"""',
  '    # def test_commented(self):',
  "    pattern = 'def test_in_string(self):'",
  '',
  '    def test_kept(self):',
  '        self.assertTrue(True)',
  '',
  '    async def test_async(self):',
  '        pass',
  '',
  '    @unittest.skip("later")',
  '    def test_skipped(self):',
  '        pass',
  '',
  '    @unittest.expectedFailure',
  '    def test_expected_to_fail(self):',
  '        pass',
  '',
  '    def nested(self):',
  '        def test_inner():',
  '            pass',
  '',
  '',
  '@unittest.skipIf(True, "never")',
  'class Skipped(unittest.TestCase):',
  '    def test_x(self):',
  '        pass',
  '',
  '',
  'class Twice(unittest.TestCase):',
  '    def test_a(self):',
  '        pass',
  '',
  '',
  'class Twice(unittest.TestCase):',
  '    def test_a(self):',
  '        pass',
  '',
].join('\n')

/** A repository with a draft guide (its README) and a Python test file. */
const GUIDE_REPOSITORY: Record<string, string> = {
  [CONFIG_FILE]: configText({ pythonTests: PYTHON }),
  'docs-fields.json': JSON.stringify({
    pages: { 'README.md': { title: 'Read me', kind: 'guide', status: 'draft', owner: 'lead', describes: ['kit/brain.py'] } },
    generators: {},
  }),
  'README.md': [
    '# Read me',
    '',
    'It holds. <!-- verified-by: checks/kept.test.ts > it holds -->',
    '',
    '- the kit refuses a future date; <!-- verified-by: kit/test_brain.py > BrainTest.test_kept -->',
    '- and an async test counts. <!-- verified-by: kit/test_brain.py > BrainTest.test_async -->',
    '',
    'A guide need not mark this paragraph.',
    '',
  ].join('\n'),
  'kit/brain.py': '',
  'kit/test_brain.py': PYTHON_TESTS,
  'bin/hello.mjs': '',
  'checks/kept.test.ts': "import test from 'node:test'\ntest('it holds', () => {})\n",
  '.github/workflows/docs.yml': 'on:\n  pull_request:\njobs:\n  docs:\n    steps:\n      - run: node bin/hello.mjs\n',
}

const findings = (root: string, rule: string) => checkDocsStandard(root, NO_PLUGIN).violations
  .filter(violation => violation.rule === rule).map(({ file, line, message }) => `${file}:${line}: ${message}`)

test('issue #312: a guide\'s verified-by markers are read, held and proven, and a guide need not mark every block', () => {
  withFolder(GUIDE_REPOSITORY, root => {
    assert.deepEqual(findings(root, 'DOCS-verified'), [])
    const proven = ['checks/kept.test.ts > it holds', 'kit/test_brain.py > BrainTest.test_kept', 'kit/test_brain.py > BrainTest.test_async']
    assert.deepEqual(referenceTests(root, NO_PLUGIN).map(({ doc, file, title }) => `${doc}: ${file} > ${title}`), proven.map(name => `README.md: ${name}`))
    assert.deepEqual(markerTests(root, NO_PLUGIN).map(({ marker }) => marker), [true, true, true])
    // The evidence step requires each guide marker's test passed in this run's report.
    const report = '<testcase name="it holds" classname="test" file="checks/kept.test.ts"/>' +
      '<testcase name="test_kept" classname="BrainTest" file="kit/test_brain.py"/>'
    assert.deepEqual(evidenceProblems(markerTests(root, NO_PLUGIN), junitOutcomes(report, root)).map(({ rule, file, line, message }) =>
      `${rule} ${file}:${line}: ${message}`), ['DOCS-verified README.md:6: a verified-by marker names a test this run\'s report does not hold ' +
      '(not run, renamed, or a test with subtests): kit/test_brain.py > BrainTest.test_async'])
    // A current guide is held the same way, and still need not mark its unmarked paragraph.
    const current = { ...GUIDE_REPOSITORY,
      'docs-fields.json': GUIDE_REPOSITORY['docs-fields.json']?.replace('"draft"', '"current"') ?? '',
      'README.md': `${GUIDE_REPOSITORY['README.md']}\n\`\`\`sh doc:run\nnode bin/hello.mjs\n\`\`\`\n` }
    withFolder(current, currentRoot => {
      assert.deepEqual(checkDocsStandard(currentRoot, NO_PLUGIN).violations, [])
      assert.equal(referenceTests(currentRoot, NO_PLUGIN).length, 3)
    })
    // A marker on a guide naming no test that runs, a malformed one and a misplaced one fail, as on a reference.
    writeFileSync(path.join(root, 'README.md'), [
      '# Read me',
      '',
      'It does not. <!-- verified-by: checks/kept.test.ts > gone -->',
      '',
      'Malformed. <!--verified-by: checks/kept.test.ts > it holds -->',
      '',
      '<!-- verified-by: checks/kept.test.ts > it holds --> Misplaced.',
      '',
    ].join('\n'))
    assert.deepEqual(findings(root, 'DOCS-verified'), [
      'README.md:3: a verified-by marker names no test that runs (a test( or it( with this exact title, not skipped, outside fixtures): checks/kept.test.ts > gone',
      'README.md:5: a verified-by marker is <!-- verified-by: <test file> > <title> --> on one line, the test file a .test.ts or .test.mjs under checks/, or a Python test <file> > <Class>.<method> under kit/',
      'README.md:7: a verified-by marker ends its paragraph, list item or table row',
    ])
    assert.deepEqual(markerTests(root, NO_PLUGIN), [])
  })
})

test('issue #312: a guide that is a record (superseded) has its markers left unread, as a reference\'s are', () => {
  withFolder({ ...GUIDE_REPOSITORY, 'docs-fields.json': GUIDE_REPOSITORY['docs-fields.json']?.replace('"draft"', '"historical"') ?? '' }, root => {
    assert.deepEqual(referenceTests(root, NO_PLUGIN), [])
    assert.deepEqual(findings(root, 'DOCS-verified'), [])
  })
})

test('issue #312: a Python test marker names a file under a configured root and pattern, in normal form, never a never-entered folder', () => {
  assert.equal(pythonTarget('checks/kept.test.ts > it holds', PYTHON), undefined)
  assert.equal(pythonTarget('kit/brain.py', PYTHON), undefined)
  assert.deepEqual(pythonTarget('kit/test_brain.py > BrainTest.test_kept', PYTHON), { file: 'kit/test_brain.py', className: 'BrainTest', method: 'test_kept' })
  assert.deepEqual(pythonTarget('kit/sub/test_brain.py > BrainTest.test_kept', PYTHON), { file: 'kit/sub/test_brain.py', className: 'BrainTest', method: 'test_kept' })
  const normal = (file: string) => `a Python test file is a relative path in normal form, each segment a plain name: ${file}`
  const never = (file: string) => `a Python test file is never under node_modules, .git, .github: ${file}`
  for (const [target, problem] of [
    ['kit/test_brain.py > BrainTest.test_kept', undefined],
    ['kit/../kit/test_brain.py > BrainTest.test_kept', normal('kit/../kit/test_brain.py')],
    ['../kit/test_brain.py > BrainTest.test_kept', normal('../kit/test_brain.py')],
    ['./kit/test_brain.py > BrainTest.test_kept', normal('./kit/test_brain.py')],
    ['kit//test_brain.py > BrainTest.test_kept', normal('kit//test_brain.py')],
    ['/kit/test_brain.py > BrainTest.test_kept', normal('/kit/test_brain.py')],
    ['kit./test_brain.py > BrainTest.test_kept', normal('kit./test_brain.py')],
    ['kit/a b/test_brain.py > BrainTest.test_kept', undefined],
    ['kit/node_modules/test_brain.py > BrainTest.test_kept', never('kit/node_modules/test_brain.py')],
    ['kit/Node_Modules/test_brain.py > BrainTest.test_kept', never('kit/Node_Modules/test_brain.py')],
    ['kit/.GIT/test_brain.py > BrainTest.test_kept', never('kit/.GIT/test_brain.py')],
    ['kit/.github/test_brain.py > BrainTest.test_kept', never('kit/.github/test_brain.py')],
    ['kit/Fixtures/test_brain.py > BrainTest.test_kept', 'a Python test file is never under a fixtures folder: kit/Fixtures/test_brain.py'],
    ['tools/test_brain.py > BrainTest.test_kept', 'a Python test file lies under kit/ (standard.pythonTests.roots): tools/test_brain.py'],
    ['test_brain.py > BrainTest.test_kept', 'a Python test file lies under kit/ (standard.pythonTests.roots): test_brain.py'],
    ['Kit/test_brain.py > BrainTest.test_kept', 'a Python test file lies under kit/ (standard.pythonTests.roots): Kit/test_brain.py'],
    ['kit/brain_test.py > BrainTest.test_kept', "a Python test file's name matches test_*.py (standard.pythonTests.files): kit/brain_test.py"],
    ['kit/test_brain.py > BrainTest', 'a Python test is named <Class>.<method>, the method starting with test: kit/test_brain.py > BrainTest'],
    ['kit/test_brain.py > BrainTest.helper', 'a Python test is named <Class>.<method>, the method starting with test: kit/test_brain.py > BrainTest.helper'],
    ['kit/test_brain.py > BrainTest.test_kept()', 'a Python test is named <Class>.<method>, the method starting with test: kit/test_brain.py > BrainTest.test_kept()'],
    ['kit/test_brain.py > a.b.test_c', 'a Python test is named <Class>.<method>, the method starting with test: kit/test_brain.py > a.b.test_c'],
  ] as const) {
    const read = pythonTarget(target, PYTHON)
    // A space inside a path is not a path the marker form reads: the target is not a Python test at all.
    if (target.includes('a b/')) assert.equal(read, undefined, target)
    else if (problem === undefined) assert.ok(read && !('problem' in read), target)
    else assert.deepEqual(read, { problem }, target)
  }
  // Without standard.pythonTests no marker names a Python test: the kit adds no default root or pattern.
  assert.deepEqual(pythonTarget('kit/test_brain.py > BrainTest.test_kept', undefined),
    { problem: 'a verified-by marker names a Python test, which needs standard.pythonTests in docs-kit.config.json: kit/test_brain.py > BrainTest.test_kept' })
})

test('issue #312: the kit reads a Python test file as text: the class at the top level, the method in its own body, neither skipped', () => {
  // Strings and comments are blanked, line breaks kept.
  assert.equal(pythonCode("x = 'a # b' # c\ny = \"\"\"d\ne\"\"\"\n"), "x = '     '    \ny = \"\"\" \n \"\"\"\n")
  assert.equal(pythonCode("r'\\'' + 'x'"), "r'  ' + ' '")
  for (const [className, method, problem] of [
    ['BrainTest', 'test_kept', undefined],
    ['BrainTest', 'test_async', undefined],
    ['BrainTest', 'test_skipped', 'BrainTest.test_skipped is marked skipped or expected to fail'],
    ['BrainTest', 'test_expected_to_fail', 'BrainTest.test_expected_to_fail is marked skipped or expected to fail'],
    ['BrainTest', 'test_missing', 'class BrainTest defines no method test_missing in its own body'],
    ['BrainTest', 'test_commented', 'class BrainTest defines no method test_commented in its own body'],
    ['BrainTest', 'test_in_docstring', 'class BrainTest defines no method test_in_docstring in its own body'],
    ['BrainTest', 'test_in_string', 'class BrainTest defines no method test_in_string in its own body'],
    ['BrainTest', 'test_inner', 'class BrainTest defines no method test_inner in its own body'],
    ['BrainTest', 'test_kep', 'class BrainTest defines no method test_kep in its own body'],
    ['BrainCase', 'test_kept', 'class BrainCase defines no method test_kept in its own body'],
    ['Ghost', 'test_in_docstring', 'defines no top-level class Ghost'],
    ['Brain', 'test_kept', 'defines no top-level class Brain'],
    ['Skipped', 'test_x', 'class Skipped is marked skipped or expected to fail'],
    ['Twice', 'test_a', 'defines class Twice more than once'],
  ] as const) {
    assert.equal(pythonTestProblem(PYTHON_TESTS, className, method), problem, `${className}.${method}`)
  }
  // A skip decorator over several lines counts, with the brackets read from its @ line down; the method above it does not
  // pass on its own decorator, and an unrelated multi-line decorator is no skip.
  const multi = [
    'class M(unittest.TestCase):',
    '    @unittest.skip(',
    '        "later, (once"',
    '    )',
    '    def test_multi(self):',
    '        pass',
    '    @unittest.skipIf(True,',
    '                     "x")',
    '    @other(',
    '        1,',
    '    )',
    '    def test_stacked(self):',
    '        pass',
    '    @unittest.skip("x")',
    '    def test_prev(self):',
    '        pass',
    '    @other(',
    '        2)',
    '    def test_after(self):',
    '        pass',
    '',
  ].join('\n')
  assert.equal(pythonTestProblem(multi, 'M', 'test_multi'), 'M.test_multi is marked skipped or expected to fail')
  assert.equal(pythonTestProblem(multi, 'M', 'test_stacked'), 'M.test_stacked is marked skipped or expected to fail')
  assert.equal(pythonTestProblem(multi, 'M', 'test_after'), undefined)
  // Known static limits, left to the evidence step: a skip through a name, or the method removed after it is defined.
  assert.equal(pythonTestProblem('S = unittest.skip("x")\nclass A:\n    @S\n    def test_b(self):\n        pass\n', 'A', 'test_b'), undefined)
  assert.equal(pythonTestProblem('class A:\n    def test_b(self):\n        pass\n    test_b = None\n', 'A', 'test_b'), undefined)
  // A byte order mark and CRLF line endings read the same.
  assert.equal(pythonTestProblem('\uFEFFclass A(object):\r\n    def test_b(self):\r\n        pass\r\n', 'A', 'test_b'), undefined)
  assert.equal(pythonTestProblem('class A:\n\tdef test_b(self):\n\t\tpass\n', 'A', 'test_b'), undefined)
  assert.equal(pythonTestProblem('class A:\n    pass\n    def test_b(self): pass\nx = 1\n    \n', 'A', 'test_b'), undefined)
  assert.equal(pythonTestProblem('class A:\n', 'A', 'test_b'), 'class A has no body')
  assert.equal(pythonTestProblem('class A:\n    pass\ndef test_b(self):\n    pass\n', 'A', 'test_b'), 'class A defines no method test_b in its own body')
})

test('issue #312: a Python marker on a page names a test the file defines; the check never runs Python', () => {
  withFolder(GUIDE_REPOSITORY, root => {
    const marker = (target: string) => `# Read me\n\nA claim. <!-- verified-by: ${target} -->\n`
    const read = (target: string) => readReference(root, NO_PLUGIN, 'README.md', marker(target), false)
    assert.deepEqual(read('kit/test_brain.py > BrainTest.test_kept').markers,
      [{ doc: 'README.md', line: 3, file: 'kit/test_brain.py', title: 'BrainTest.test_kept' }])
    for (const [target, message] of [
      ['kit/test_brain.py > BrainTest.test_missing',
        'a verified-by marker names a Python test the file does not define (kit/test_brain.py class BrainTest defines no method test_missing in its own body): kit/test_brain.py > BrainTest.test_missing'],
      ['kit/test_gone.py > BrainTest.test_kept',
        'a verified-by marker names a Python test file that is not a regular file of the repository: kit/test_gone.py > BrainTest.test_kept'],
      ['kit/../kit/test_brain.py > BrainTest.test_kept',
        'a Python test file is a relative path in normal form, each segment a plain name: kit/../kit/test_brain.py'],
    ] as const) {
      assert.deepEqual(read(target), { markers: [], attempted: 1, findings: [{ line: 3, message }] }, target)
    }
    // A folder named like a test file is not one.
    mkdirSync(path.join(root, 'kit', 'test_dir.py'))
    assert.deepEqual(read('kit/test_dir.py > A.test_b').findings.map(finding => finding.message),
      ['a verified-by marker names a Python test file that is not a regular file of the repository: kit/test_dir.py > A.test_b'])
    // Without pythonTests in the config the same marker is refused.
    writeFileSync(path.join(root, CONFIG_FILE), configText({}))
    assert.deepEqual(read('kit/test_brain.py > BrainTest.test_kept').findings.map(finding => finding.message),
      ['a verified-by marker names a Python test, which needs standard.pythonTests in docs-kit.config.json: kit/test_brain.py > BrainTest.test_kept'])
  })
})

test('issue #312: evidence matches a Python test by file, class and method in the report its unittest runner writes', () => {
  // The dialect of the Brain Standard's source repository's tools/python_junit.py: name is the method, classname the
  // class, file the module.
  const report = [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<testsuites>',
    '  <testcase name="test_kept" time="0.001000" classname="BrainTest" file="kit/test_brain.py"/>',
    '  <testcase name="test_async" time="0.000000" classname="BrainTest" file="kit/test_brain.py">',
    '    <skipped message="later"/>',
    '  </testcase>',
    '  <testcase name="test_kept" time="0.001000" classname="OtherTest" file="kit/test_brain.py">',
    '    <failure type="failure" message="failure">Traceback</failure>',
    '  </testcase>',
    '  <testcase name="it holds" time="0.1" classname="test" file="/repo/checks/kept.test.ts"/>',
    '</testsuites>',
  ].join('\n')
  const outcomes = junitOutcomes(report, '/repo')
  assert.deepEqual([...outcomes], [
    ['kit/test_brain.py > BrainTest.test_kept', ['passed']],
    ['kit/test_brain.py > BrainTest.test_async', ['skipped']],
    ['kit/test_brain.py > OtherTest.test_kept', ['failed']],
    ['checks/kept.test.ts > it holds', ['passed']],
  ])
  const named = (title: string) => ({ doc: 'README.md', line: 5, file: 'kit/test_brain.py', title, marker: true as const })
  assert.deepEqual(evidenceProblems([named('BrainTest.test_kept')], outcomes), [])
  assert.deepEqual(evidenceProblems([named('BrainTest.test_async'), named('BrainTest.test_gone')], outcomes).map(problem => problem.message), [
    'a verified-by marker names a test this run reports as skipped, not passed: kit/test_brain.py > BrainTest.test_async',
    'a verified-by marker names a test this run\'s report does not hold (not run, renamed, or a test with subtests): kit/test_brain.py > BrainTest.test_gone',
  ])
  // A test case of a `.py` file reported without its class is keyed by its name alone, so a marker never matches it.
  assert.deepEqual([...junitOutcomes('<testcase name="test_kept" file="kit/test_brain.py"/>', '/repo').keys()], ['kit/test_brain.py > test_kept'])
})

test('issue #312: standard.pythonTests is optional, and given, both lists are given and held', () => {
  withFolder({}, root => {
    writeFileSync(path.join(root, CONFIG_FILE), configText({}))
    assert.equal(kitConfig(root).standard?.pythonTests, undefined)
    writeFileSync(path.join(root, CONFIG_FILE), configText({ pythonTests: { roots: ['kit', 'tests'], files: ['test_*.py', '*_test.py'] } }))
    assert.deepEqual(kitConfig(root).standard?.pythonTests, { roots: ['kit', 'tests'], files: ['test_*.py', '*_test.py'] })
    const roots = 'standard.pythonTests.roots must be a list of one or more names at the root'
    const files = 'standard.pythonTests.files must be a list of one or more file name patterns ending in .py, with at most one * and more than *.py, such as test_*.py'
    for (const [pythonTests, message] of [
      [[], 'standard.pythonTests must be an object'],
      [{ roots: ['kit'] }, files],
      [{ files: ['test_*.py'] }, roots],
      [{ roots: [], files: ['test_*.py'] }, roots],
      [{ roots: ['kit/sub'], files: ['test_*.py'] }, roots],
      [{ roots: ['..'], files: ['test_*.py'] }, roots],
      [{ roots: ['kit.'], files: ['test_*.py'] }, roots],
      [{ roots: ['Node_Modules'], files: ['test_*.py'] }, 'standard.pythonTests.roots may not name node_modules, .git, .github'],
      [{ roots: ['.GIT'], files: ['test_*.py'] }, 'standard.pythonTests.roots may not name node_modules, .git, .github'],
      [{ roots: ['kit'], files: [] }, files],
      [{ roots: ['kit'], files: ['*.py'] }, files],
      [{ roots: ['kit'], files: ['**/test_*.py'] }, files],
      [{ roots: ['kit'], files: ['sub/test_*.py'] }, files],
      [{ roots: ['kit'], files: ['test_*_*.py'] }, files],
      [{ roots: ['kit'], files: ['test_*.ts'] }, files],
      [{ roots: ['kit'], files: ['test_*.py'], program: 'python3' }, 'unknown key(s) in standard.pythonTests: program'],
    ] as const) {
      writeFileSync(path.join(root, CONFIG_FILE), configText({ pythonTests }))
      assert.equal(configError(root), `${CONFIG_FILE}: ${message}`, JSON.stringify(pythonTests))
    }
    // Python test markers start no program: a python3 run entry still needs an interpreter entry (part 2, issue #315).
    writeFileSync(path.join(root, CONFIG_FILE), configText({ pythonTests: PYTHON, run: [{ program: 'python3', script: 'kit/brain.py' }] }))
    assert.match(configError(root), /standard\.run names python3, which runs only through an interpreter entry/)
  })
})

/** A repository whose spec page, below the root and outside the page set, holds its fields in the fields file. */
const NESTED_REPOSITORY: Record<string, string> = {
  [CONFIG_FILE]: configText({ nestedPages: ['spec/v0.1/standard.md'] }, ['docs/**/*.md']),
  'docs-fields.json': JSON.stringify({
    pages: { 'spec/v0.1/standard.md': { title: 'Spec', kind: 'reference', status: 'draft', owner: 'lead', describes: ['kit/brain.py'] } },
    generators: {},
  }),
  'spec/v0.1/standard.md': '# Spec\n\nA claim.\n',
  'kit/brain.py': '',
  'docs/page.md': page({ title: 'Page', kind: 'working-paper', status: 'draft', owner: 'lead' }, '# Page'),
}

test('issue #312 (#306): a nested page takes its fields from the fields file, and is covered even outside the page set', () => {
  withFolder(NESTED_REPOSITORY, root => {
    assert.deepEqual(kitConfig(root).standard?.nestedPages, ['spec/v0.1/standard.md'])
    assert.deepEqual(standardPages(root), ['docs/page.md', 'spec/v0.1/standard.md'])
    assert.deepEqual(checkDocsStandard(root, NO_PLUGIN).violations, [])
    // Its fields are the entry's: a reference with describes, so a missing path there is found.
    writeFileSync(path.join(root, 'docs-fields.json'), NESTED_REPOSITORY['docs-fields.json']?.replace('kit/brain.py', 'kit/gone.py') ?? '')
    assert.deepEqual(findings(root, 'DOCS-scope'), ['spec/v0.1/standard.md:1: describes a missing path: kit/gone.py'])
    // Front matter and an entry: the page's fields live in one place.
    writeFileSync(path.join(root, 'docs-fields.json'), NESTED_REPOSITORY['docs-fields.json'] ?? '')
    writeFileSync(path.join(root, 'spec/v0.1/standard.md'), page({ title: 'Spec', kind: 'reference', status: 'draft', owner: 'lead' }, '# Spec'))
    assert.deepEqual(findings(root, 'DOCS-fields'),
      ['spec/v0.1/standard.md:1: this page has front matter and an entry in docs-fields.json; its fields live in one place: remove the front matter'])
    // Front matter and no entry: the config says the fields are in the fields file.
    writeFileSync(path.join(root, 'docs-fields.json'), JSON.stringify({ pages: {}, generators: {} }))
    assert.deepEqual(findings(root, 'DOCS-fields'), [
      'spec/v0.1/standard.md:1: standard.nestedPages names this page, so its fields live in docs-fields.json: move its front matter there',
      'spec/v0.1/standard.md:1: no entry in docs-fields.json: add title, kind, status and owner there',
    ])
    // Neither: no entry.
    writeFileSync(path.join(root, 'spec/v0.1/standard.md'), '# Spec\n')
    assert.deepEqual(findings(root, 'DOCS-fields'), ['spec/v0.1/standard.md:1: no entry in docs-fields.json: add title, kind, status and owner there'])
    // An entry for a nested page the config does not list is refused, as for a root page.
    writeFileSync(path.join(root, CONFIG_FILE), configText({}, ['docs/**/*.md']))
    writeFileSync(path.join(root, 'docs-fields.json'), NESTED_REPOSITORY['docs-fields.json'] ?? '')
    assert.deepEqual(findings(root, 'DOCS-fields'), ['docs-fields.json:1: only README.md take their keys from here, not spec/v0.1/standard.md'])
    assert.deepEqual(standardPages(root), ['docs/page.md'])
  })
})

test('issue #312 (#306): standard.nestedPages is held as rootPages is, each a file path below the root', () => {
  withFolder({ 'docs/folder.md/x': '' }, root => {
    for (const [nestedPages, message] of [
      ['spec/a.md', 'standard.nestedPages must be a list of relative file paths'],
      [['spec/../a.md'], 'standard.nestedPages must be a list of relative file paths'],
      [['/spec/a.md'], 'standard.nestedPages must be a list of relative file paths'],
      [['spec/*.md'], 'standard.nestedPages must be a list of relative file paths'],
      [['spec./a.md'], 'standard.nestedPages must be a list of relative file paths'],
      [['README.md'], 'standard.nestedPages holds pages below the root; README.md is at the root, so list it in rootPages'],
      [['Node_Modules/a.md'], 'standard.nestedPages may not name a page under node_modules, .git, .github: Node_Modules/a.md'],
      [['docs/.GIT/a.md'], 'standard.nestedPages may not name a page under node_modules, .git, .github: docs/.GIT/a.md'],
      [['.github/a.md'], 'standard.nestedPages may not name a page under node_modules, .git, .github: .github/a.md'],
      [['spec/a.md', 'spec/a.md'], 'standard.nestedPages lists spec/a.md twice'],
      [['spec/a.md', 'Spec/A.MD'], 'standard.nestedPages lists Spec/A.MD twice'],
      [['spec/a.txt'], 'standard.nestedPages holds Markdown pages (.md): spec/a.txt'],
      [['spec/a.mdx'], 'standard.nestedPages holds Markdown pages (.md): spec/a.mdx'],
      [['spec/md'], 'standard.nestedPages holds Markdown pages (.md): spec/md'],
      [['docs/folder.md'], 'a standard.nestedPages page must be a regular file, not a folder or a link: docs/folder.md'],
    ] as const) {
      writeFileSync(path.join(root, CONFIG_FILE), configText({ nestedPages }))
      assert.equal(configError(root), `${CONFIG_FILE}: ${message}`, JSON.stringify(nestedPages))
    }
    // Absent, the settings are as before (no key added); empty, none.
    writeFileSync(path.join(root, CONFIG_FILE), configText({}))
    assert.equal('nestedPages' in (kitConfig(root).standard ?? {}), false)
    writeFileSync(path.join(root, CONFIG_FILE), configText({ nestedPages: [] }))
    assert.deepEqual(kitConfig(root).standard?.nestedPages, [])
    // The pilot's own settings hold neither new key.
    assert.deepEqual(Object.keys(DEFAULT_STANDARD), ['fields', 'rootPages', 'workflow', 'pathRoots', 'testRoots', 'run', 'guideRunner'])
  })
})

test('issue #312 (#306): on a pull request a nested page counts as changed when its entry changes, as a root page does', () => {
  const settings = { fields: 'docs-fields.json', rootPages: ['README.md'], nestedPages: ['spec/a.md'] }
  assert.deepEqual(fieldPagesOf(settings), ['README.md', 'spec/a.md'])
  const entry = (status: string, title: string) => ({ title, kind: 'reference', status, owner: 'lead', describes: ['kit'] })
  const before = JSON.stringify({ pages: { 'spec/a.md': entry('current', 'A') } })
  const now = JSON.stringify({ pages: { 'spec/a.md': entry('draft', 'B') } })
  const view = baseView(['docs-fields.json'], file => file === 'docs-fields.json' ? before : '', now, () => '',
    { fields: settings.fields, rootPages: fieldPagesOf(settings) })
  assert.deepEqual(view.edited, ['spec/a.md'])
  assert.equal(view.status('spec/a.md'), 'current')
})

test('issue #312: one script may have several exact argument sets, each with its own directory', () => {
  withFolder({ 'bin/brain.mjs': '', 'docs/.keep': '' }, root => {
    const flag = '--disallow-code-generation-from-strings'
    const run = [
      { program: 'node' as const, script: 'bin/brain.mjs', args: ['check', 'brain'], cwd: '.' },
      { program: 'node' as const, script: 'bin/brain.mjs', args: ['check', 'examples/night-garden'], cwd: '.' },
      { program: 'node' as const, script: 'bin/brain.mjs', args: [], cwd: 'bin' },
    ]
    writeFileSync(path.join(root, CONFIG_FILE), configText({ run }))
    assert.deepEqual(kitConfig(root).standard?.run, run)
    assert.deepEqual(runPlan(root, '.', 'node bin/brain.mjs check brain', {}, run), { args: [flag, 'bin/brain.mjs', 'check', 'brain'] })
    assert.deepEqual(runPlan(root, '.', 'node bin/brain.mjs check examples/night-garden', {}, run),
      { args: [flag, 'bin/brain.mjs', 'check', 'examples/night-garden'] })
    assert.deepEqual(runPlan(root, 'bin', 'node brain.mjs', {}, run), { args: [flag, 'brain.mjs'] })
    const refused = 'standard.run allows bin/brain.mjs only with the arguments ["check","brain"] from the repository root or ' +
      '["check","examples/night-garden"] from the repository root or [] from bin, not '
    for (const [cwd, line, shown] of [
      ['.', 'node bin/brain.mjs map brain', '["map","brain"] from the repository root'],
      ['.', 'node bin/brain.mjs check brain --write', '["check","brain","--write"] from the repository root'],
      ['.', 'node bin/brain.mjs check', '["check"] from the repository root'],
      ['.', 'node bin/brain.mjs brain check', '["brain","check"] from the repository root'],
      ['.', 'node bin/brain.mjs', '[] from the repository root'],
      ['bin', 'node brain.mjs check brain', '["check","brain"] from bin'],
    ] as const) {
      assert.deepEqual(runPlan(root, cwd, line, {}, run), { problem: refused + shown }, line)
    }
    // Pinned args with no cwd allow any directory; matching stays exact on the arguments.
    const anywhere = [run[0], { program: 'node' as const, script: 'bin/brain.mjs', args: ['map', 'brain'] }].flatMap(entry => entry ? [entry] : [])
    assert.deepEqual(runPlan(root, 'bin', 'node brain.mjs map brain', {}, anywhere), { args: [flag, 'brain.mjs', 'map', 'brain'] })
    assert.ok('problem' in runPlan(root, 'bin', 'node brain.mjs check brain', {}, anywhere))
  })
})

test('issue #312: a script listed more than once pins args on every entry, and no two entries allow the same line', () => {
  withFolder({ 'bin/brain.mjs': '' }, root => {
    const entry = (args?: string[], cwd?: string) => ({ program: 'node', script: 'bin/brain.mjs', ...args ? { args } : {}, ...cwd ? { cwd } : {} })
    const unpinned = 'standard.run lists bin/brain.mjs twice; a script listed more than once pins args on every entry'
    for (const [run, message] of [
      [[entry(), entry(['check'])], unpinned],
      [[entry(['check']), entry()], unpinned],
      [[entry(['check']), entry(['check'])], 'standard.run lists bin/brain.mjs twice with the arguments ["check"]'],
      [[entry(['check'], '.'), entry(['check'], '.')], 'standard.run lists bin/brain.mjs twice with the arguments ["check"]'],
      [[entry(['check'], '.'), entry(['check'])], 'standard.run lists bin/brain.mjs twice with the arguments ["check"]'],
      [[entry([]), entry([])], 'standard.run lists bin/brain.mjs twice with the arguments []'],
    ] as const) {
      writeFileSync(path.join(root, CONFIG_FILE), configText({ run }))
      assert.equal(configError(root), `${CONFIG_FILE}: ${message}`, JSON.stringify(run))
    }
    // The same arguments from two named directories are two entries.
    writeFileSync(path.join(root, CONFIG_FILE), configText({ run: [entry(['check'], '.'), entry(['check'], 'bin')] }))
    assert.equal(configError(root), '')
  })
})

test('issue #312: a guide line with an arg set no entry of a repeated script allows is a DOCS-guide finding and no runnable step', () => {
  const run = [
    { program: 'node', script: 'bin/hello.mjs', args: ['a'] },
    { program: 'node', script: 'bin/hello.mjs', args: ['b'] },
  ]
  withFolder({ ...GUIDE_REPOSITORY, [CONFIG_FILE]: configText({ run, pythonTests: PYTHON }),
    'README.md': '# Read me\n\n```sh doc:run\nnode bin/hello.mjs a\nnode bin/hello.mjs b\nnode bin/hello.mjs c\n```\n' }, root => {
    assert.deepEqual(findings(root, 'DOCS-guide'),
      ['README.md:6: standard.run allows bin/hello.mjs only with the arguments ["a"] or ["b"], not ["c"] from the repository root'])
    assert.equal(guideSteps(root, NO_PLUGIN).length, 1)
  })
})
