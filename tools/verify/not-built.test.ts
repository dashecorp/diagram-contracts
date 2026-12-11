import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'

import { compare, summaryLine } from './engine/model-format.ts'
import { countLine, notBuiltLines, repositoryNotBuilt } from './not-built.ts'
import { repositoryPolicy } from './repository-config.ts'
import { configuredVerification } from './configured-verification.ts'

const repo = path.resolve(import.meta.dirname, '../..')

test('not built: one line per designed edge the code lacks, never one for an edge outside the design', () => {
  const comparison = compare(new Set(['a --> b', 'a --> c', 'b --> c']), new Set(['a --> b', 'c --> a']))
  assert.deepEqual(notBuiltLines('node', [{ name: 'modules', comparison }]), [
    'design vs code: modules not built: a --> c',
    'design vs code: modules not built: b --> c',
  ])
  assert.deepEqual(notBuiltLines('dotnet', [{ name: 'data', comparison }, { name: 'events', comparison: compare(new Set(['x --> y']), new Set(['x --> y'])) }]), [
    'design vs code: dotnet data not built: a --> c',
    'design vs code: dotnet data not built: b --> c',
  ])
  // The count line all.ts prints for the same comparison: 1 of 3 built, so two named here.
  assert.equal(summaryLine('modules', comparison), 'design vs code: modules 1/3 edges built (1 not designed)')
  assert.equal(countLine(notBuiltLines('node', [{ name: 'modules', comparison }])), 'design vs code: 2 designed edge(s) not built')
  assert.equal(countLine([]), 'design vs code: 0 designed edge(s) not built')
})

test('not built: the repository lines name exactly the edges each count line leaves unbuilt', () => {
  const policy = repositoryPolicy()
  const { roots } = policy.library
  const verifier = configuredVerification(policy)
  const contracts = path.join(repo, roots.contracts)
  const node = verifier.node.extractDiagrams(path.join(repo, roots.nodeSource), contracts)
  const dotnet = verifier.dotnet.extractDiagrams(path.join(repo, roots.dotnet, roots.dotnetSource), contracts).diagrams
  const lines = repositoryNotBuilt(repo)
  for (const [prefix, diagrams] of [['', node], ['dotnet ', dotnet]] as const) {
    for (const { name, comparison } of diagrams) {
      const named = lines.filter((line) => line.startsWith(`design vs code: ${prefix}${name} not built: `))
      assert.equal(named.length, comparison.designed - comparison.built.length, `${prefix}${name}`)
    }
  }
  assert.equal(lines.length, [...node, ...dotnet].reduce((n, { comparison }) => n + comparison.notBuilt.length, 0))
})
