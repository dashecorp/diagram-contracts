import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { TextDecoder } from 'node:util'

import { entryKind, fieldPagesOf, kitConfig, readJsonFile, standardSettingsOf } from './config.ts'
import { docsPages } from './docs-check.ts'
import { readRulings, rulingReferences } from './rulings.ts'
import { frontMatter, normalizeFields, sidecarFields, type Field } from './schema.ts'
import { DOC_KINDS, standardPages } from './standard.ts'

const lifecycleOf = new Map([['current', 'active'], ['draft', 'draft'], ['superseded', 'archived'], ['historical', 'archived']])

function migration(fields: Map<string, Field>, calls: string[], rulingIds?: Set<string>) {
  const kind = fields.get('kind')?.value ?? ''
  const old = fields.get('status')?.value ?? ''
  const type = kind === 'decision' ? 'adr' : kind
  const lifecycle = lifecycleOf.get(old)
  const status = type !== 'adr' ? undefined : old === 'superseded' ? 'superseded' : old === 'draft' ? 'proposed' : 'accepted'
  if (!(DOC_KINDS as readonly string[]).includes(kind) || !lifecycle) calls.push('resolve unknown v0.1 kind or status')
  if (fields.has('type')) calls.push('existing type field would clash')
  if (fields.has('lifecycle')) calls.push('existing lifecycle field would clash')
  if (old === 'current' && (kind === 'decision' || kind === 'contract')) calls.push('identify claims for the inventory')
  if (kind === 'guide') calls.push('choose tutorial or how-to form')
  const target = { type, lifecycle: lifecycle ?? '', ...(status && { status }) }
  const candidate = new Map(fields)
  candidate.delete('kind')
  candidate.delete('status')
  for (const [key, value] of Object.entries(target)) candidate.set(key, { value, line: 1 })
  normalizeFields(candidate, [], (_line, message) => calls.push(message))
  if (rulingIds) rulingReferences(candidate, rulingIds, (_rule, _line, message) => calls.push(message))
  return target
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

export function fixPages(repo: string, write: boolean): string[] {
  const settings = standardSettingsOf(repo)
  if (!kitConfig(repo).pages.allowEmpty && !docsPages(repo).length) throw new Error('the configured page set matches no page')
  const rulingIds = settings.rulings ? readRulings(repo, settings.rulings, []) : undefined
  const external = new Set(fieldPagesOf(settings))
  const files = standardPages(repo, settings)
  const sidecar = files.some(file => external.has(file)) && entryKind(repo, settings.fields) !== 'missing'
    ? readJsonFile(repo, settings.fields) : undefined
  const pages = isObject(sidecar) && isObject(sidecar.pages) ? sidecar.pages : {}
  const lines: string[] = []
  let changedSidecar = false
  for (const file of files) {
    const calls: string[] = []
    if (entryKind(repo, file) !== 'file') throw new Error(`${file}: expected a regular file under real folders`)
    const at = path.join(repo, file)
    const entry = pages[file]
    const text = external.has(file) ? '' : readFileSync(at, 'utf8')
    const fields = external.has(file) && isObject(entry) ? sidecarFields(entry, message => calls.push(message))
      : frontMatter(text, (_rule, _line, message) => calls.push(message))
    if (!fields?.has('kind')) continue
    const target = migration(fields, calls, rulingIds)
    const plan = Object.entries(target).map(([key, value]) => `${key}: ${value}`).join(', ')
    const label = calls.length ? 'Skipped' : write ? 'Wrote' : 'Plan'
    lines.push(`${label} ${file}: ${plan}` + (calls.length ? '; ' + calls.join('; ') : ''))
    if (!write || calls.length) continue
    if (external.has(file) && isObject(entry)) {
      delete entry.kind
      delete entry.status
      Object.assign(entry, target)
      changedSidecar = true
    } else {
      // Retain every original line ending. Refuse invalid UTF-8 before a replacement character can change its bytes.
      if (text.includes('\uFFFD')) new TextDecoder('utf8', { fatal: true }).decode(readFileSync(at))
      const parts = text.split(/(\r?\n)/)
      const kindLine = 2 * ((fields.get('kind')?.line ?? 1) - 1)
      const statusLine = 2 * ((fields.get('status')?.line ?? 1) - 1)
      parts[kindLine] = 'type: ' + target.type
      parts[statusLine] = 'lifecycle: ' + target.lifecycle + (target.status ? parts[statusLine + 1] + 'status: ' + target.status : '')
      writeFileSync(at, parts.join(''))
    }
  }
  if (changedSidecar) writeFileSync(path.join(repo, settings.fields), JSON.stringify(sidecar, null, 2) + '\n')
  return lines
}
