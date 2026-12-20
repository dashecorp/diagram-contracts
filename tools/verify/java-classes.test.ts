// ADR 0009, class checks 1/2: the javap constant-pool reader and the refused members and types. No JDK runs here
// (D24). The javap text is hand-written in the JDK 25 `javap -v -p` format: fixtures/java-classes/Sample.javap.txt is
// a whole sample, which CI's jdk job compares, by its parsed facts, with real javap output for the same source; the
// small pools below are built from it. Every refusal has a negative control that passes.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { appRefusals, checkClasses, classFiles, judgeClasses, layerOf, parseJavap, refusals, sharedNames, validateJavaLayersPolicy } from './engine/java-classes.ts'

const fixtures = path.join(import.meta.dirname, 'fixtures/java-classes')
const sample = readFileSync(path.join(fixtures, 'Sample.javap.txt'), 'utf8')
const NO_GRANTS = { schemaVersion: 1 as const, grants: [] }

/** A javap section whose pool holds a Methodref per `owner.name:desc` and a Class per `type`. */
function pool(members: string[], types: string[] = [], utf8: string[] = []): string {
  const lines: string[] = []
  const add = (kind: string, rest: string) => { lines.push(`  #${lines.length + 1} = ${kind.padEnd(18)} ${rest}`); return lines.length }
  const text = (value: string) => add('Utf8', value)
  const klass = (name: string) => { const at = lines.length + 1; add('Class', `#${at + 1}`); text(name); return at }
  for (const member of members) {
    const [owner = '', rest = ''] = member.split('.')
    const [name = '', desc = ''] = rest.split(':')
    const at = lines.length + 1
    add('Methodref', `#${at + 1}.#${at + 3}          // ${member}`)
    klass(owner)
    add('NameAndType', `#${at + 4}:#${at + 5}`)
    text(name)
    text(desc)
  }
  for (const type of types) klass(type)
  for (const value of utf8) text(value)
  return ['Classfile /x/A.class', 'public final class A', 'Constant pool:', ...lines, '{', '}', 'SourceFile: "A.java"', ''].join('\n')
}
const found = (text: string) => parseJavap(text).flatMap(facts => refusals(facts).map(r => `${r.rule} ${r.name}`))

test('ADR 0009: the hand-written javap sample parses to its constant-pool facts, and its bootstraps pass', () => {
  const [facts] = parseJavap(sample)
  assert.ok(facts)
  assert.deepEqual(facts.classes, ['Sample', 'java/io/PrintStream', 'java/lang/Object', 'java/lang/System', 'java/lang/invoke/LambdaMetafactory',
    'java/lang/invoke/MethodHandles', 'java/lang/invoke/MethodHandles$Lookup', 'java/lang/invoke/StringConcatFactory'])
  assert.deepEqual(facts.indy, ['makeConcatWithConstants:(Ljava/lang/String;)Ljava/lang/String;', 'run:(Ljava/lang/String;)Ljava/lang/Runnable;'])
  assert.equal(facts.members.length, 6)
  assert.ok(facts.members.includes('java/lang/System.out:Ljava/io/PrintStream;'))
  assert.deepEqual(refusals(facts), [])
  // Negative control: the same bootstrap from a class outside the list is refused, member and type.
  assert.deepEqual(found(sample.replaceAll('java/lang/invoke/LambdaMetafactory', 'java/lang/invoke/ConstantBootstraps')),
    ['JAVA-member java/lang/invoke/ConstantBootstraps.metafactory', 'JAVA-type java/lang/invoke/CallSite', 'JAVA-type java/lang/invoke/ConstantBootstraps',
      'JAVA-type java/lang/invoke/MethodHandle', 'JAVA-type java/lang/invoke/MethodType'])
})

test('ADR 0009: each refused member fails by owner and name; its neighbours pass', () => {
  const refused = ['java/lang/System.' + 'exit getenv getProperties setProperties setProperty clearProperty setOut setErr load loadLibrary'.split(' ').join(' java/lang/System.'),
    'java/lang/Runtime.' + 'exit halt addShutdownHook exec load loadLibrary'.split(' ').join(' java/lang/Runtime.'),
    'java/lang/Class.' + 'forName getMethod getField getConstructor getDeclaredConstructor getDeclaredMethod getDeclaredField newInstance'.split(' ').join(' java/lang/Class.'),
    'java/lang/reflect/Field.set java/lang/reflect/Field.setInt java/lang/reflect/Method.invoke java/lang/reflect/Constructor.newInstance',
    'java/lang/reflect/AccessibleObject.setAccessible java/lang/invoke/MethodHandle.invokeExact java/lang/invoke/MethodHandles.lookup',
    'java/util/stream/Stream.parallel java/util/List.parallelStream java/util/Arrays.parallelSort java/util/Arrays.parallelSetAll',
    'java/util/concurrent/CompletableFuture.runAsync java/util/concurrent/CompletableFuture.supplyAsync',
    // Review of dc#374, P1-1: async work through an interface or a subclass, and the timeout and executor members.
    'java/util/concurrent/CompletionStage.thenRunAsync Mine.supplyAsync java/util/concurrent/CompletableFuture.delayedExecutor',
    'java/util/concurrent/CompletableFuture.defaultExecutor java/util/concurrent/CompletableFuture.orTimeout Mine.completeOnTimeout',
    'com/sun/net/httpserver/HttpServer.setExecutor A$1.defineClass',
    // dc#375: dc#374's leftovers.
    'java/lang/System.getProperty java/lang/Integer.getInteger java/lang/Long.getLong java/lang/Boolean.getBoolean',
    'java/lang/Class.getResource java/lang/Class.getResourceAsStream java/lang/Module.getResourceAsStream',
    'java/lang/Math.random java/util/Collections.shuffle java/lang/Exception.printStackTrace'].join(' ').split(' ')
  for (const member of refused) {
    // A member of a refused type (reflection, java.lang.invoke) also brings its owner's type finding.
    const owner = member.slice(0, member.indexOf('.'))
    const typeToo = /^java\/lang\/(reflect|invoke)\//.test(owner) && owner !== 'java/lang/invoke/MethodHandles'
    assert.deepEqual(found(pool([member + ':()V'])), ['JAVA-member ' + member, ...typeToo ? ['JAVA-type ' + owner] : []], member)
  }
  const allowed = ['java/lang/System.currentTimeMillis', 'java/lang/Runtime.getRuntime', 'java/lang/Class.getName', 'java/util/List.stream',
    'java/util/Arrays.sort', 'java/util/concurrent/CompletableFuture.completedFuture', 'java/lang/invoke/LambdaMetafactory.metafactory',
    'java/lang/runtime/ObjectMethods.bootstrap', 'java/lang/runtime/SwitchBootstraps.typeSwitch']
  for (const member of allowed) assert.deepEqual(found(pool([member + ':()V'])), [], member)
  assert.deepEqual(found(pool([], [], ['finalize'])), ['JAVA-member finalize'])
  assert.deepEqual(found(pool(['java/lang/Object.finalize:()V'])), ['JAVA-member finalize'])
  assert.deepEqual(found(pool([], [], ['finalizer'])), [])
})

test('ADR 0009: each refused type fails, from a class entry, an array or a descriptor; its neighbours pass', () => {
  const refused = ['java/lang/Thread', 'java/lang/Thread$Builder', 'java/lang/ClassLoader', 'java/net/URLClassLoader', 'java/lang/ProcessBuilder',
    'java/util/ServiceLoader', 'java/util/Timer', 'java/lang/ref/Cleaner', 'java/util/concurrent/Executors', 'java/util/concurrent/ExecutorService',
    'java/util/concurrent/ForkJoinPool', 'java/lang/reflect/Method', 'java/lang/foreign/Arena', 'sun/misc/Unsafe', 'jdk/internal/misc/Unsafe',
    'java/lang/invoke/MethodHandle', 'java/lang/runtime/Carriers', 'java/util/concurrent/ForkJoinTask', 'java/util/concurrent/RecursiveTask',
    'java/util/concurrent/RecursiveAction', 'java/util/concurrent/CountedCompleter', 'java/util/concurrent/SubmissionPublisher',
    'java/util/concurrent/ConcurrentHashMap', 'java/util/stream/StreamSupport', 'java/nio/channels/AsynchronousSocketChannel',
    'java/nio/channels/AsynchronousFileChannel', 'java/nio/channels/AsynchronousChannelGroup', 'java/lang/ThreadGroup', 'java/lang/ProcessHandle',
    'java/lang/ProcessHandle$Info', 'java/io/ObjectInputStream', 'java/io/ObjectOutputStream', 'java/util/stream/Gatherers']
  for (const type of refused) {
    assert.deepEqual(found(pool([], [type])), ['JAVA-type ' + type], type)
    assert.deepEqual(found(pool([], ['[L' + type + ';'])), ['JAVA-type ' + type], type)
    assert.deepEqual(found(pool(['A.run:(L' + type + ';)V'])), ['JAVA-type ' + type], type)
  }
  for (const type of ['java/lang/ThreadLocal', 'java/lang/String', 'java/util/concurrent/CompletionStage', 'java/util/concurrent/CompletableFuture',
    'java/util/HashMap', 'java/util/stream/Stream', 'java/util/concurrent/Executor', 'java/lang/invoke/MethodHandles$Lookup', 'java/lang/Process',
    'java/nio/channels/SocketChannel', 'java/nio/channels/FileChannel', 'java/nio/channels/AsynchronousCloseException']) {
    assert.deepEqual(found(pool([], [type])), [], type)
  }
  // A member's own descriptor and generic signature, outside the pool, are read too.
  const declared = pool([], [], ['Ljava/util/List<Ljava/lang/Thread;>;']).replace('{\n}', '{\n  java.lang.Object x;\n    descriptor: Ljava/util/Timer;\n    Signature: #1                          // x\n}')
  assert.deepEqual(found(declared), ['JAVA-type java/lang/Thread', 'JAVA-type java/util/Timer'])
})

test('ADR 0009: javap output the reader does not know fails closed', () => {
  const good = pool(['java/lang/String.length:()I'])
  assert.equal(parseJavap(good).length, 1)
  for (const [text, error] of [
    [good.replace('= Methodref', '= Dynamite '), /unknown constant kind Dynamite/],
    [good.replace('#2.#4', '#2-#4'), /bad Methodref entry/],
    [good.replace('#3 = Utf8', '#4 = Utf8'), /out of order/],
    [good.replace('#2.#4', '#3.#4'), /#3 is not Class/],
    [good.replace('Constant pool:', 'Constant pools:'), /no constant pool/],
    ['Warning: something\n' + good, /unexpected line/],
    // Review of dc#374, P2-2: a pool that stops early, or an entry after it, fails instead of being read silently.
    [pool(['java/lang/String.length:()I', 'java/lang/System.exit:(I)V']).replace('\n  #7 = Methodref', '\n\n  #7 = Methodref'), /does not end at the \{ line/],
    [good.replace('{\n}', '{\n  #9 = Utf8               x\n}'), /entry after the pool/],
    [good + 'Error: class not found: B\n', /unexpected line/],
  ] as const) assert.throws(() => parseJavap(text), error)
  // Negative control: without the blank line the same pool is read whole, and its System.exit is found.
  assert.deepEqual(found(pool(['java/lang/String.length:()I', 'java/lang/System.exit:(I)V'])), ['JAVA-member java/lang/System.exit'])
})

test('ADR 0009: a module-info pool reads; Unknown is read as Module only in a module-info, and a bad class is its own finding', () => {
  const module = ['Classfile /x/m/module-info.class', 'module library.commons', 'Constant pool:',
    '   #1 = Utf8               module-info', '   #2 = Class              #1             // "module-info"',
    '   #3 = Utf8               library.commons', '   #4 = Module             #3             // library.commons',
    '   #5 = Utf8               library/commons', '   #6 = Package            #5             // library/commons',
    '   #7 = Unknown            #3             // library.commons', '{', '}', ''].join('\n')
  assert.deepEqual(found(module), [])
  assert.throws(() => parseJavap(module.replace('/x/m/module-info.class', '/x/m/A.class')), /unknown constant kind Unknown/)
  assert.throws(() => parseJavap(module.replace('Unknown            #3', 'Unknown            12')), /unknown constant kind Unknown/)
  assert.throws(() => parseJavap(module.replace('Unknown            #3', 'Unknown            #1').replace('module-info\n', 'Module-Info\n')), /does not name a module: Module-Info/)
  const root = mkdtempSync(path.join(tmpdir(), 'java-classes-bad-'))
  try {
    writeFileSync(path.join(root, 'A.class'), '')
    writeFileSync(path.join(root, 'B.class'), '')
    const real = realpathSync(root)
    const exit = pool(['java/lang/System.exit:(I)V'])
    const output = exit.replace('/x/A.class', path.join(real, 'A.class')).replace('= Methodref', '= Mystery  ') + exit.replace('/x/A.class', path.join(real, 'B.class'))
    assert.deepEqual(judgeClasses(output, root, ['A.class', 'B.class'], NO_GRANTS).map(v => `${v.file} ${v.rule} ${v.name}`),
      ['A.class JAVA-javap unknown constant kind Mystery', 'B.class JAVA-member java/lang/System.exit'])
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('ADR 0009: classes are judged in javap order by their real path; a grant lifts only its own findings', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'java-classes-'))
  try {
    mkdirSync(path.join(root, 'p'))
    writeFileSync(path.join(root, 'p/A.class'), '')
    writeFileSync(path.join(root, 'B.class'), '')
    const files = classFiles(root)
    assert.deepEqual(files, ['B.class', 'p/A.class'])
    const real = realpathSync(root)
    const exit = pool(['java/lang/System.exit:(I)V'])
    const output = exit.replace('/x/A.class', path.join(real, 'B.class')) + exit.replace('/x/A.class', path.join(real, 'p/A.class'))
    assert.deepEqual(judgeClasses(output, root, files, NO_GRANTS).map(v => `${v.file} ${v.name}`), ['B.class java/lang/System.exit', 'p/A.class java/lang/System.exit'])
    const grants = { schemaVersion: 1 as const, grants: [{ file: 'p/A.class', names: ['java/lang/System.exit'] }] }
    assert.deepEqual(judgeClasses(output, root, files, grants).map(v => v.file), ['B.class'])
    assert.throws(() => judgeClasses(output, root, [...files].reverse(), NO_GRANTS), /where p\/A.class was expected/)
    assert.throws(() => judgeClasses(exit, root, files, NO_GRANTS), /1 class file\(s\) for 2/)
    // A link or a file that is not a class is refused, and a javap that fails is a JAVA-javap finding.
    symlinkSync(path.join(root, 'B.class'), path.join(root, 'C.class'))
    assert.throws(() => classFiles(root), /not a regular .class file or a directory: C.class/)
    rmSync(path.join(root, 'C.class'))
    assert.deepEqual(checkClasses('/usr/bin/false', root, root, NO_GRANTS).violations.map(v => v.rule), ['JAVA-javap'])
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('ADR 0009: each class may name only its layer\'s JDK types, from its module packages; main and test share no type name', () => {
  const layers = validateJavaLayersPolicy(JSON.parse(readFileSync(path.join(import.meta.dirname, 'config/java-layers.json'), 'utf8')))
  const app = { root: 'library', modules: ['main', 'commons', 'catalogue', 'lending'], kernel: 'commons', composition: 'main', layers,
    components: { lending: ['patron', 'book'] } }
  assert.deepEqual(['library/lending/patron/domain/P', 'library/catalogue/infrastructure/Rows', 'library/lending/patron/Patrons',
    'library/main/Main', 'library/commons/Bus', 'library/other/X', 'outside/Y', 'library/Z', 'library/lending/L', 'library/catalogue/domain/x/B']
    .map(type => layerOf(type, app)), ['domain', 'infrastructure', 'face', 'main', 'commons', null, null, null, 'face', 'domain'])
  // Review of dc#376, P2-2: a layer only at its fixed depth, under a configured component.
  assert.deepEqual(['library/lending/patron/web/infrastructure/X', 'library/lending/nocomp/infrastructure/Z', 'library/lending/patron/util/Q',
    'library/catalogue/domain/web/Q', 'library/catalogue/util/Q', 'library/lending/infrastructure/Q'].map(type => layerOf(type, app)), [null, null, null, null, null, null])
  const names = (file: string, text: string) => parseJavap(text).flatMap(facts => appRefusals(file, facts, app).map(r => `${r.rule} ${r.name}`))
  const types = pool(['java/util/List.of:()Ljava/util/List;'], ['java/sql/Connection', 'java/util/Map$Entry', 'library/lending/patron/domain/Q'], ['Ljava/lang/Deprecated;'])
  assert.deepEqual(names('library.lending/library/lending/patron/domain/P.class', types),
    ['JAVA-layer-jdk java/lang/Deprecated (domain)', 'JAVA-layer-jdk java/sql/Connection (domain)'])
  // Negative controls: infrastructure is granted java.sql; the annotation is an annotation-only type, seen only through
  // its descriptor; a module-info and the app's own types are never judged by layer.
  assert.deepEqual(names('library/lending/patron/infrastructure/R.class', types), ['JAVA-layer-jdk java/lang/Deprecated (infrastructure)'])
  assert.deepEqual(names('library/lending/patron/infrastructure/R.class', types.replace('Ljava/lang/Deprecated;', 'Ljava/lang/String;')), [])
  assert.deepEqual(names('library.commons/module-info.class', types), [])
  assert.deepEqual(names('outside/Y.class', types), ['JAVA-class-root outside/Y'])
  assert.deepEqual(sharedNames(['library.lending/library/lending/A.class', 'library.lending/library/lending/B.class', 'library.lending/module-info.class'],
    ['library/lending/A.class', 'module-info.class']).map(v => `${v.file} ${v.name}`), ['library.lending/library/lending/A.class library/lending/A'])
  assert.deepEqual(sharedNames(['library/lending/B.class'], ['library/lending/A.class']), [])
  // D50 (review of dc#376, P2-3): the file types only for the named flow-log writer; now() only where the Clock is.
  const files = pool(['java/nio/file/Files.writeString:(Ljava/nio/file/Path;)V', 'java/time/Instant.now:()Ljava/time/Instant;'])
  assert.deepEqual(names('library/main/FlowLog.class', files), [])
  assert.deepEqual(names('library/main/Other.class', files), ['JAVA-layer-jdk java/nio/file/Files (main)', 'JAVA-layer-jdk java/nio/file/Path (main)'])
  assert.deepEqual(names('library/commons/Ids.class', files), ['JAVA-layer-jdk java/nio/file/Files (commons)', 'JAVA-layer-jdk java/nio/file/Path (commons)'])
  assert.deepEqual(names('library/lending/patron/domain/P.class', files).slice(-1), ['JAVA-layer-jdk java/time/Instant.now (domain)'])
  // P2-5: an enum's generated valueOf passes; the same call outside an enum names java/lang/Class.
  const valueOf = pool(['java/lang/Enum.valueOf:(Ljava/lang/Class;Ljava/lang/String;)Ljava/lang/Enum;'], ['java/lang/Enum'])
  const enumClass = valueOf.replace('Constant pool:', '  super_class: #7                          // java/lang/Enum\nConstant pool:')
  assert.deepEqual(names('library/lending/patron/domain/Kind.class', enumClass), [])
  assert.deepEqual(names('library/lending/patron/domain/Kind.class', valueOf), ['JAVA-layer-jdk java/lang/Class (domain)'])
})

test('ADR 0009: a test names only JUnit\'s Test, Assertions, DisplayName and function types (JAVA-test-api)', () => {
  const allowed = pool(['org/junit/jupiter/api/Assertions.assertEquals:(II)V', 'org/junit/jupiter/api/Assertions.assertThrows:(Ljava/lang/Class;Lorg/junit/jupiter/api/function/Executable;)Ljava/lang/Throwable;'],
    [], ['Lorg/junit/jupiter/api/Test;', 'Lorg/junit/jupiter/api/DisplayName;'])
  assert.deepEqual(found(allowed), [])
  const refused = pool(['org/junit/jupiter/api/Assumptions.assumeTrue:(Z)V', 'org/opentest4j/TestAbortedException.getMessage:()Ljava/lang/String;'],
    ['org/junit/platform/launcher/LauncherSession', 'org/junit/jupiter/api/Assertions$TimeoutFailureFactory'],
    ['Lorg/junit/jupiter/api/Disabled;', 'Lorg/junit/jupiter/api/condition/EnabledIf;', 'Lorg/junit/jupiter/api/extension/ExtendWith;', 'Lorg/apiguardian/api/API;'])
  assert.deepEqual(found(refused).sort(), ['org/apiguardian/api/API', 'org/junit/jupiter/api/Assertions$TimeoutFailureFactory', 'org/junit/jupiter/api/Assumptions',
    'org/junit/jupiter/api/Disabled', 'org/junit/jupiter/api/condition/EnabledIf', 'org/junit/jupiter/api/extension/ExtendWith',
    'org/junit/platform/launcher/LauncherSession', 'org/opentest4j/TestAbortedException'].map(name => 'JAVA-test-api ' + name))
})

test('ADR 0009: assertTimeoutPreemptively and SQLite constants beyond the reviewed URLs are refused (review of dc#380)', () => {
  assert.deepEqual(found(pool(['org/junit/jupiter/api/Assertions.assertTimeoutPreemptively:(Ljava/time/Duration;Lorg/junit/jupiter/api/function/Executable;)V',
    'org/junit/jupiter/api/Assertions.assertTimeout:(Ljava/time/Duration;Lorg/junit/jupiter/api/function/Executable;)V'])),
  ['JAVA-test-api org/junit/jupiter/api/Assertions.assertTimeoutPreemptively'])
  const refused = ['jdbc:sqlite::memory:?enable_load_extension=true', 'jdbc:sqlite::resource:http://x/db', 'jdbc:h2:mem:', 'JDBC:SQLITE:/tmp/a.db',
    'select load_extension(1)', 'enableLoadExtension', 'org.sqlite.lib.path', 'Lorg/sqlite/SQLiteConfig;', 'jdbc:sqlite:\\u0001?x']
  assert.deepEqual(found(pool([], [], refused)).filter(line => line.startsWith('JAVA-sqlite')),
    refused.map(text => 'JAVA-sqlite ' + JSON.stringify(text)))
  // The reviewed forms pass: the in-memory URL, the bare prefix and javac's one-argument concatenation recipe.
  assert.deepEqual(found(pool([], [], ['jdbc:sqlite::memory:', 'jdbc:sqlite:', 'jdbc:sqlite:\\u0001', 'org.xerial.sqlitejdbc', 'select sqlite_version()'])), [])
})
