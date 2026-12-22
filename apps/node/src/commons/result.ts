export type Result<T, E> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E }

export function ok<T>(value: T): Result<T, never> {
  return { ok: true, value }
}

export function err<E>(error: E): Result<never, E> {
  return { ok: false, error }
}

// D122: whitespace is exactly the 25 characters of Unicode's White_Space property, the same in every app.
// String.prototype.trim is not that set: it also removes U+FEFF and keeps U+0085. Each one is a single UTF-16 unit.
const WHITESPACE: ReadonlySet<number> = new Set([
  0x0009, 0x000a, 0x000b, 0x000c, 0x000d, 0x0020, 0x0085, 0x00a0, 0x1680,
  0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2007, 0x2008, 0x2009, 0x200a,
  0x2028, 0x2029, 0x202f, 0x205f, 0x3000,
])

function withoutSurroundingWhitespace(text: string): string {
  let start = 0
  let end = text.length
  while (start < end && WHITESPACE.has(text.charCodeAt(start))) start += 1
  while (end > start && WHITESPACE.has(text.charCodeAt(end - 1))) end -= 1
  return text.slice(start, end)
}

export function trimmedNonEmpty(
  field: string,
  input: string,
): Result<string, ValidationError> {
  const trimmed = withoutSurroundingWhitespace(input)
  if (trimmed.length === 0) {
    return err(new ValidationError(field, `${field} must not be empty`))
  }
  return ok(trimmed)
}

// For a value read back from storage: a stored value that fails its own check is corrupt data,
// not a rejection for the caller to handle.
export function valueOrThrow<T, E extends Error>(result: Result<T, E>): T {
  if (!result.ok) throw result.error
  return result.value
}

export class ValidationError extends Error {
  readonly field: string

  constructor(field: string, message: string) {
    super(message)
    this.name = 'ValidationError'
    this.field = field
  }
}
