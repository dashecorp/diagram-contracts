// ADR 0009, class checks 1/2: the javap member and type check on compiled Java classes. It runs in CI's jdk job,
// never on the Mac (D24), and is not part of all.ts.
//   node tools/verify/java-classes.ts --javap <javap> --classes <dir> --work <dir outside the checkout> [--test-classes <dir>]
//   node tools/verify/java-classes.ts --javap <javap> --classes <dir> --work <dir> --facts
//   node tools/verify/java-classes.ts --javap-text <saved javap -v -p output> --facts
// --facts prints the parsed constant-pool facts instead of judging them (CI compares a real javap run with a sample).
import { readFileSync, realpathSync } from 'node:fs'
import path from 'node:path'
import { TextDecoder } from 'node:util'
import { checkClasses, classFiles, classLines, parseJavap, JAVAP_OUTPUT_LIMIT, JAVAP_TIMEOUT_MS, type ClassFacts } from './engine/java-classes.ts'
import { runCommand } from './engine/java-extraction.ts'
import { repositoryPolicy } from './repository-config.ts'

const repo = path.resolve(import.meta.dirname, '../..')
const { classes, layers, library, java } = repositoryPolicy()

function factLines(sections: ClassFacts[]): string[] {
  return sections.flatMap(facts => [...facts.classes.map(name => 'class ' + name), ...facts.members.map(name => 'member ' + name),
    ...facts.indy.map(name => 'indy ' + name), ...facts.types.map(name => 'type ' + name)])
}

function runJavaClasses(args: string[]): number {
  const facts = args.at(-1) === '--facts'
  const rest = facts ? args.slice(0, -1) : args
  const option = (name: string) => { const at = rest.indexOf(name); return at >= 0 && at % 2 === 0 ? rest[at + 1] : undefined }
  const text = option('--javap-text')
  if (text !== undefined && rest.length === 2 && facts) {
    for (const line of factLines(parseJavap(readFileSync(path.resolve(text), 'utf8')))) console.log(line)
    return 0
  }
  const javap = option('--javap')
  const dir = option('--classes')
  const work = option('--work')
  const tests = option('--test-classes')
  if (javap === undefined || dir === undefined || work === undefined || rest.length !== (tests === undefined ? 6 : 8) || (facts && tests !== undefined)) {
    console.log('usage: node tools/verify/java-classes.ts (--javap <javap> --classes <dir> --work <dir> [--test-classes <dir>] | --javap-text <file>) [--facts]')
    return 2
  }
  const cwd = path.resolve(work)
  if (cwd === repo || cwd.startsWith(repo + path.sep)) {
    console.log('java-classes: --work must be a directory outside the checkout (ADR 0009)')
    return 2
  }
  if (facts) {
    const files = classFiles(path.resolve(dir)).map(file => path.join(realpathSync(dir), file))
    const run = runCommand(path.resolve(javap), ['-J-XX:+DisableAttachMechanism', '-J-XX:-UsePerfData', '-v', '-p', ...files], cwd, JAVAP_TIMEOUT_MS, JAVAP_OUTPUT_LIMIT)
    if (run.status !== 0 || run.error !== null) { console.log('java-classes: javap failed: ' + run.stderr.trim()); return 1 }
    for (const line of factLines(parseJavap(new TextDecoder('utf-8', { fatal: true }).decode(run.stdout)))) console.log(line)
    return 0
  }
  // With the test output given, the classes are the app's main output: also its package roots, its layers' JDK
  // allow-lists and the names it shares with the tests (ADR 0009, "Names" and "Classes").
  const { composition, kernel, domains } = library.modules
  const app = tests === undefined ? null : { root: java.modulePrefix.replace(/\.$/, '').replaceAll('.', '/'),
    modules: [composition, kernel, ...domains].map(module => module.id), kernel: kernel.id, composition: composition.id, layers,
    components: Object.fromEntries(domains.flatMap(domain => 'components' in domain.layout ? [[domain.id, domain.layout.components.map(each => each.id)]] : [])) }
  const result = checkClasses(path.resolve(javap), path.resolve(dir), cwd, classes, app, tests === undefined ? null : path.resolve(tests))
  for (const line of classLines(result)) console.log(line)
  return result.violations.length > 0 ? 1 : 0
}

if (import.meta.main) process.exitCode = runJavaClasses(process.argv.slice(2))
