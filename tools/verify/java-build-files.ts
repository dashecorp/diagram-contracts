// The Java gates that run before any JDK command (ADR 0009): JAVA-tree, JAVA-pin, JAVA-test-tree, JAVA-module and
// JAVA-files, bound to the reviewed tools/verify/config/java-build.json. all.ts runs them; this command runs them
// alone, with --files prints the javac file list the lead commits and pins, and with --tests the pinned test files
// CI compiles. It reads text only: no JDK runs.
import path from 'node:path'
import { configuredJava } from './engine/java-build.ts'
import { repositoryPolicy } from './repository-config.ts'

export type { JavaViolation } from './engine/java-build.ts'

const repo = path.resolve(import.meta.dirname, '../..')
const { library, java } = repositoryPolicy()
export const { root: JAVA_ROOT, PINNED_JAVA_FILES, PINNED_JAVA_TESTS, checkJava, checkJavaTree, checkModuleInfo, checkModules,
  checkFileList, checkJavaRepository, javacFiles } = configuredJava(library, java)

function runJavaGate(args: string[]): number {
  const tree = path.join(repo, JAVA_ROOT)
  if (args.length === 1 && args[0] === '--files') {
    for (const file of javacFiles(tree)) console.log(file)
    return 0
  }
  // The test sources CI compiles: exactly the pinned tests (JAVA-test-tree holds the tree to them), sorted.
  if (args.length === 1 && args[0] === '--tests') {
    for (const file of Object.keys(PINNED_JAVA_TESTS).sort()) console.log(file)
    return 0
  }
  if (args.length > 0) {
    console.log('usage: node ' + library.roots.verifier + '/java-build-files.ts [--files | --tests]')
    return 2
  }
  const violations = checkJavaRepository(repo, path.join(repo, library.roots.contracts))
  for (const violation of violations) console.log(`${violation.file}:${violation.line}: ${violation.message}`)
  console.log(`java build files: ${violations.length} violation(s)`)
  return violations.length > 0 ? 1 : 0
}

if (import.meta.main) process.exitCode = runJavaGate(process.argv.slice(2))
