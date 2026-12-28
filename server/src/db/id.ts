import crypto from 'node:crypto'

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789'
const ID_LENGTH = 15
const MAX_UNBIASED_BYTE = 256 - (256 % ALPHABET.length) // 252
const ID_PATTERN = /^[a-z0-9]{15}$/

/**
 * Generates a cryptographically random 15-character lowercase alphanumeric ID,
 * matching PocketBase's ID format for full compatibility with existing relations
 * and BF-<userId>-... recovery keys.
 */
export function generateId(): string {
  const chars: string[] = []
  while (chars.length < ID_LENGTH) {
    const buf = crypto.randomBytes(32)
    for (let i = 0; i < buf.length && chars.length < ID_LENGTH; i++) {
      const byte = buf.at(i)
      if (byte !== undefined && byte < MAX_UNBIASED_BYTE) {
        const ch = ALPHABET.charAt(byte % ALPHABET.length)
        if (ch.length > 0) {
          chars.push(ch)
        }
      }
    }
  }
  return chars.join('')
}

export function isValidId(value: string): boolean {
  return ID_PATTERN.test(value)
}
