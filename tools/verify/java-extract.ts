// The Java design-vs-code check (ADR 0009): run the compiled fact reader on apps/java with a time limit, or read its
// JSON from a file, and compare the modules' requires with the modules diagram. It runs in CI's jdk job, never on the
// Mac (D24), and is not part of all.ts, which stays free of any JDK.
//   node tools/verify/java-extract.ts --java <java> --reader <class dir> --work <dir outside the tree> [--root <java root>]
//   node tools/verify/java-extract.ts --facts <json file> [--root <java root>]
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { configuredJavaExtractor, factsOfRun, parseJavaFacts, runCommand, JAVA_READER_TIMEOUT_MS,
  type JavaFacts } from './engine/java-extraction.ts'
import { repositoryPolicy } from './repository-config.ts'

const repo = path.resolve(import.meta.dirname, '../..')
const { library, java } = repositoryPolicy()
export const { readerArgs, judgeOutput, reportLines } = configuredJavaExtractor(library, java)

const USAGE = 'usage: node ' + library.roots.verifier + '/java-extract.ts (--java <java> --reader <class dir> --work <dir> | --facts <file>) [--root <java root>]'

function options(args: string[]): Map<string, string> | null {
  const found = new Map<string, string>()
  for (let at = 0; at < args.length; at += 2) {
    const name = args[at] ?? ''
    const value = args[at + 1]
    if (!['--java', '--reader', '--work', '--facts', '--root'].includes(name) || value === undefined || value === '' || found.has(name)) return null
    found.set(name, value)
  }
  const run = ['--java', '--reader', '--work'].every(name => found.has(name))
  const file = found.has('--facts')
  if (run === file || (file && ['--java', '--reader', '--work'].some(name => found.has(name)))) return null
  return found
}

function runJavaExtract(args: string[]): number {
  const found = options(args)
  if (found === null) {
    console.log(USAGE)
    return 2
  }
  const root = path.resolve(found.get('--root') ?? path.join(repo, java.root))
  const shown = path.relative(repo, root) || '.'
  let facts: JavaFacts | string
  const file = found.get('--facts')
  if (file !== undefined) {
    try {
      facts = parseJavaFacts(readFileSync(path.resolve(file)))
    } catch (error) {
      facts = 'the facts file is refused: ' + (error instanceof Error ? error.message : String(error))
    }
  } else {
    const work = path.resolve(found.get('--work') ?? '')
    // The reader refuses a working directory in or above the tree too; this keeps the run from starting at all.
    if (work === root || work.startsWith(root + path.sep) || root.startsWith(work + path.sep) || repo.startsWith(work + path.sep)
      || work === repo || work.startsWith(repo + path.sep)) {
      console.log('java-extract: --work must be a directory outside the checkout (ADR 0009)')
      return 2
    }
    const run = runCommand(path.resolve(found.get('--java') ?? ''), readerArgs(path.resolve(found.get('--reader') ?? ''), root, work),
      work, JAVA_READER_TIMEOUT_MS)
    facts = factsOfRun(run, JAVA_READER_TIMEOUT_MS)
  }
  const result = judgeOutput(facts, root, path.join(repo, library.roots.contracts))
  for (const line of reportLines(shown, result)) console.log(line)
  return result.violations.length > 0 ? 1 : 0
}

if (import.meta.main) process.exitCode = runJavaExtract(process.argv.slice(2))
