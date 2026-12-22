import assert from 'node:assert/strict'
import test from 'node:test'

import { err, ok, trimmedNonEmpty, valueOrThrow, ValidationError } from '../../src/commons/index.ts'

test('valueOrThrow returns the value of an ok result', () => {
  assert.equal(valueOrThrow(ok('book-1')), 'book-1')
})

test('valueOrThrow throws the error of a failed result, so a corrupt stored value is loud', () => {
  const error = new ValidationError('bookId', 'bookId must not be empty')
  assert.throws(() => valueOrThrow(err(error)), (thrown: unknown) => thrown === error)
})

// D122: the 25 characters of Unicode's White_Space property; a platform's own trim is not this set.
const WHITE_SPACE = [
  0x0009, 0x000a, 0x000b, 0x000c, 0x000d, 0x0020, 0x0085, 0x00a0, 0x1680,
  0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2007, 0x2008, 0x2009, 0x200a,
  0x2028, 0x2029, 0x202f, 0x205f, 0x3000,
]

test("trimmedNonEmpty removes exactly the characters of Unicode's White_Space set", () => {
  const whitespace = new Set(WHITE_SPACE)
  assert.equal(whitespace.size, 25)
  // Every UTF-16 unit but the surrogates, which are not characters on their own.
  for (let unit = 0; unit <= 0xffff; unit += 1) {
    if (unit >= 0xd800 && unit <= 0xdfff) continue
    const character = String.fromCharCode(unit)
    // The list above is the property itself, as this engine's Unicode tables have it.
    assert.equal(whitespace.has(unit), /^\p{White_Space}$/u.test(character), `U+${unit.toString(16)}`)
    const around = trimmedNonEmpty('bookId', character + 'book-1' + character)
    const alone = trimmedNonEmpty('bookId', character)
    const isWhitespace = whitespace.has(unit)
    assert.ok(around.ok)
    // Whitespace is trimmed and a text of only it is blank; any other character stays and is a text.
    assert.equal(around.value, isWhitespace ? 'book-1' : character + 'book-1' + character, `U+${unit.toString(16)}`)
    assert.equal(alone.ok, !isWhitespace, `a text of only U+${unit.toString(16)}`)
  }
  // Named, because each platform's own trim gets at least one of them wrong.
  for (const kept of [0x001c, 0x001f, 0x180e, 0x200b, 0x2060, 0xfeff]) {
    const text = String.fromCharCode(kept) + 'book-1' + String.fromCharCode(kept)
    assert.deepEqual(trimmedNonEmpty('bookId', text), { ok: true, value: text }, `U+${kept.toString(16)} stays`)
  }
  for (const trimmed of [0x0085, 0x00a0, 0x2007, 0x202f]) {
    const text = String.fromCharCode(trimmed) + 'book-1' + String.fromCharCode(trimmed)
    assert.deepEqual(trimmedNonEmpty('bookId', text), { ok: true, value: 'book-1' }, `U+${trimmed.toString(16)} is trimmed`)
  }

  const inside = trimmedNonEmpty('title', '\u00a0 The\u00a0Hobbit \u0085')
  assert.ok(inside.ok)
  assert.equal(inside.value, 'The\u00a0Hobbit')
})
