import path from 'node:path'
import { readConfigFile } from './engine/config-data.ts'
import { reviewedConfig, withConfigDirectory } from './engine/config-snapshot.ts'
import { validateParityPolicy, validateRuleNotes } from './engine/policy-data.ts'
import { validateJavaPolicy } from './engine/java-build.ts'
import { validateJavaClassesPolicy, validateJavaLayersPolicy } from './engine/java-classes.ts'
import { bindBuildTarget, readReviewedBuildTarget } from './repository-build-target.ts'
import { ruleIds } from './engine/rule-register.ts'

export { BUILD_TARGET } from './repository-build-target.ts'

function bindPolicy(target: ReturnType<typeof bindBuildTarget>, data: (file: string) => unknown) {
  if (target.library.roots.verifier !== 'tools/verify') throw new Error('configured verifier root differs from the shipped test facades')
  const parity = validateParityPolicy(data('parity-exceptions.json'))
  const notes = validateRuleNotes(data('rule-notes.json'), ruleIds)
  const java = validateJavaPolicy(data('java-build.json'), target.library)
  const classes = validateJavaClassesPolicy(data('java-classes.json'))
  const layers = validateJavaLayersPolicy(data('java-layers.json'))
  return { ...target, parity, notes, java, classes, layers }
}

/** Read a caller-supplied policy from a stable input tree for validation and comparison. */
export function loadRepositoryConfig(repo: string) {
  const data = (file: string) => readConfigFile(repo, 'tools/verify/config/' + file)
  return bindPolicy(bindBuildTarget(data('library.json'), () => data('dotnet-build.json')), data)
}

const reviewedNotes: Readonly<Record<string, string>> = {
  'java-layers.json': 'e9b3ee09f31b50ec4ff568d71d1a6e99082c676006a896ad7e19d0f2a6ed2bc9',
  'java-classes.json': 'eb34016113243d4672a3c5964a68b86ea9c719d262c48f6372c5b5765340f603',
  'java-build.json': '6818973a0a4943cc4a3fb04fee61adf4285522ae67f629e30362f9ce60f1be07',
  'parity-exceptions.json': '40d540e99f3a2e8e5c28fd53c10919ba11a571c6609db6c0dc5667ce7784c0dd',
  'rule-notes.json': '245dcf4a47eadcd5a8804c6c4c73520ebe6a3a04a6f7769166d0fc98c7ce68df',
}

/** All production gate settings come from reviewed bytes in the verifier's own checkout. */
export function repositoryPolicy() {
  const repo = path.resolve(import.meta.dirname, '../..')
  return withConfigDirectory(repo, 'tools/verify/config', directory =>
    bindPolicy(readReviewedBuildTarget(directory), file => {
      const digest = reviewedNotes[file]
      if (!digest) throw new Error('unreviewed configuration document: ' + file)
      return reviewedConfig(directory, file, digest)
    }))
}
