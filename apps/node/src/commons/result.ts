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
function isWhitespace(unit: number): boolean {
  return (
    (unit >= 0x0009 && unit <= 0x000d) ||
    unit === 0x0020 ||
    unit === 0x0085 ||
    unit === 0x00a0 ||
    unit === 0x1680 ||
    (unit >= 0x2000 && unit <= 0x200a) ||
    unit === 0x2028 ||
    unit === 0x2029 ||
    unit === 0x202f ||
    unit === 0x205f ||
    unit === 0x3000
  )
}

function withoutSurroundingWhitespace(text: string): string {
  let start = 0
  let end = text.length
  while (start < end && isWhitespace(text.charCodeAt(start))) start += 1
  while (end > start && isWhitespace(text.charCodeAt(end - 1))) end -= 1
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
