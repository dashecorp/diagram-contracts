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
  'java-layers.json': 'b38a3c6184d504017fa1b1fbd5bd5efae11e4580bfc4b3b290b2f25dcd5b39a6',
  'java-classes.json': 'eb34016113243d4672a3c5964a68b86ea9c719d262c48f6372c5b5765340f603',
  'java-build.json': '1ae5ecd3d8a78e77806144a40a193a4d7937a3c7f6015f8866a73d2bf142f76c',
  'parity-exceptions.json': '40d540e99f3a2e8e5c28fd53c10919ba11a571c6609db6c0dc5667ce7784c0dd',
  'rule-notes.json': '135766d8d1c7774f259e91e64d29b03236b3f76ad938bae09f4036d300da48f0',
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
