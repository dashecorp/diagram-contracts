import { isDate } from './review-dates.ts'

/** Record type names reserved by the kit. */
export const RECORD_TYPES = ['architecture', 'adr', 'proposal', 'guide', 'runbook', 'reference', 'use-case',
  'research', 'security', 'register', 'postmortem', 'contract', 'illustration', 'working-paper']
const MADR = ['proposed', 'accepted', 'rejected', 'deprecated', 'superseded']
const LIFECYCLES = ['draft', 'active', 'archived']
export type Field = { value: string; line: number; list?: boolean; items?: string[] }
type Fields = Map<string, Field>
type Problem = (line: number, message: string) => void

export function sidecarFields(keys: Record<string, unknown>, report: (message: string) => void): Fields {
  const fields: Fields = new Map()
  for (const [key, value] of Object.entries(keys)) {
    const text = Array.isArray(value) ? `[${value.map(String).join(', ')}]` : typeof value === 'string' ? value : ''
    if (!text) report(`${key} must be a string or a list of strings`)
    const list = Array.isArray(value) && value.every((item): item is string => typeof item === 'string')
    fields.set(key, { value: text, line: 1, list, ...(list && { items: value }) })
  }
  return fields
}

export function normalizeFields(fields: Fields, extra: readonly string[] = [], problem: Problem = () => {}): Fields {
  const keys = ['type', 'lifecycle', 'form', 'audience', 'maintenance', 'compliance_refs']
  // `kind` marks a v0.1 page, `lifecycle` a v0.2 one. A v0.1 page may carry other keys (an older `type` or
  // `audience`), so only `lifecycle` next to `kind` is a mix.
  const legacy = fields.get('kind')
  if (legacy) {
    if (fields.has('lifecycle')) problem(legacy.line, 'cannot mix v0.1 kind with v0.2 lifecycle')
    return fields
  }
  if (!keys.some(key => fields.has(key))) return fields
  const value = (key: string) => fields.get(key)?.value ?? ''
  const choice = (key: string, values: readonly string[], required = false) => {
    const field = fields.get(key)
    if ((required || field) && !values.includes(value(key))) {
      problem(field?.line ?? 1, `${key} must be one of ${values.join(', ')}`)
    }
  }
  for (const key of ['title', 'owner']) {
    const field = fields.get(key)
    if (field?.list) problem(field.line, `${key} must be text`)
  }
  const type = value('type')
  const lifecycle = value('lifecycle')
  const status = value('status')
  choice('type', [...RECORD_TYPES, ...extra], true)
  choice('lifecycle', LIFECYCLES, true)
  choice('form', ['tutorial', 'how-to', 'reference', 'explanation'])
  choice('audience', ['human', 'agent', 'both'])
  choice('maintenance', ['manual', 'generated'])
  if (lifecycle === 'active' && value('maintenance') === 'manual') {
    for (const key of ['checked_on', 'review_by']) {
      if (!isDate(value(key))) problem(fields.get(key)?.line ?? 1, `an active manual page needs a valid YYYY-MM-DD ${key}`)
    }
  }
  const decision = fields.get('status')
  if (type === 'adr') choice('status', MADR, true)
  else if (decision) problem(decision.line, 'v0.2 status is allowed only on an adr')
  const refs = fields.get('compliance_refs')
  if (refs && !refs.list) problem(refs.line, 'compliance_refs must be a list of register entry ids')
  const successor = fields.get('superseded_by')
  if (status === 'superseded' && !successor) problem(decision?.line ?? 1, 'a superseded ADR names its successor in superseded_by')
  if (successor && lifecycle !== 'archived' && status !== 'superseded') {
    problem(successor.line, 'superseded_by requires lifecycle archived or ADR status superseded')
  }
  if (successor && (!successor.value || /^\[\s*\]$/.test(successor.value))) problem(successor.line, 'superseded_by must name a successor')
  const kind = checkKind(type, fields.has('describes'))
  const archived = successor || status === 'superseded' ? 'superseded' : 'historical'
  const effective = lifecycle === 'archived' ? archived : lifecycle === 'active' ? 'current' : lifecycle
  const normalized = new Map(fields)
  normalized.set('kind', { value: kind, line: fields.get('type')?.line ?? 1 })
  normalized.set('status', { value: effective, line: fields.get('lifecycle')?.line ?? 1 })
  return normalized
}

function checkKind(type: string, describes: boolean): string {
  switch (type) {
    case 'adr': return 'decision'
    case 'runbook': return 'guide'
    case 'architecture': case 'use-case': case 'security': case 'register': return describes ? 'reference' : 'record'
    case 'proposal': case 'research': case 'postmortem': return 'working-paper'
    case 'contract': case 'reference': case 'guide': case 'illustration': case 'working-paper': return type
    default: return 'record'
  }
}

/** Top-level `key: value` lines of the front matter, with their line numbers; undefined without front matter. */
export function frontMatter(text: string, report: (rule: string, line: number, message: string) => void = () => {}): Map<string, Field> | undefined {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/)
  if (lines[0]?.trimEnd() !== '---') return undefined
  const close = lines.findIndex((line, index) => index > 0 && line.trimEnd() === '---')
  if (close < 0) return undefined
  const fields = new Map<string, Field>()
  for (let index = 1; index < close; index++) {
    const [, key, raw = ''] = /^([a-z][a-z0-9_-]*):(?:[ \t]+(.*))?$/.exec(lines[index] ?? '') ?? []
    if (!key) continue
    if (fields.has(key)) {
      report('DOCS-fields', index + 1, `duplicate key "${key}" (first on line ${fields.get(key)?.line})`)
      continue
    }
    const value = raw.trim().replace(/^(['"])(.*)\1$/, '$2').trim()
    if (!value && /^[ \t]+-(?:[ \t]|$)/.test(lines[index + 1] ?? '')) {
      report('DOCS-fields', index + 1, `"${key}" is a block list; write it on one line as [a, b]`)
    }
    fields.set(key, { value, line: index + 1, list: /^\[.*\]$/.test(raw.trim()) })
  }
  return fields
}
