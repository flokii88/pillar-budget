import crypto from 'node:crypto'
import bcrypt from 'bcryptjs'

const SCRYPT_N = 16384
const SCRYPT_R = 8
const SCRYPT_P = 1
const SCRYPT_KEYLEN = 64
const SALT_BYTES = 16

const RECOVERY_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
const MAX_UNBIASED_RECOVERY_BYTE = 256 - (256 % RECOVERY_ALPHABET.length) // 256 % 32 === 0 -> 256

function scryptAsync(
  plain: string,
  salt: Buffer,
  keylen: number,
  options: crypto.ScryptOptions,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(plain, salt, keylen, options, (err, derivedKey) => {
      if (err) {
        reject(err)
        return
      }
      resolve(derivedKey)
    })
  })
}

export async function hashSecret(plain: string): Promise<string> {
  const salt = crypto.randomBytes(SALT_BYTES)
  const derived = await scryptAsync(plain, salt, SCRYPT_KEYLEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  })
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('hex')}$${derived.toString('hex')}`
}

export async function verifySecret(
  plain: string,
  storedHash: string,
): Promise<{ valid: boolean; needsRehash: boolean }> {
  if (!storedHash) {
    return { valid: false, needsRehash: false }
  }

  if (storedHash.startsWith('scrypt$')) {
    const parts = storedHash.split('$')
    if (parts.length !== 6) {
      return { valid: false, needsRehash: false }
    }
    const n = Number(parts[1])
    const r = Number(parts[2])
    const p = Number(parts[3])
    const saltHex = parts[4]
    const hashHex = parts[5]
    if (!Number.isInteger(n) || !Number.isInteger(r) || !Number.isInteger(p) || !saltHex || !hashHex) {
      return { valid: false, needsRehash: false }
    }
    const salt = Buffer.from(saltHex, 'hex')
    const expected = Buffer.from(hashHex, 'hex')
    const derived = await scryptAsync(plain, salt, expected.length, { N: n, r, p })
    if (derived.length !== expected.length) {
      return { valid: false, needsRehash: false }
    }
    const valid = crypto.timingSafeEqual(derived, expected)
    return { valid, needsRehash: false }
  }

  // Legacy PocketBase bcrypt hashes ($2a$, $2b$, $2y$)
  if (storedHash.startsWith('$2a$') || storedHash.startsWith('$2b$') || storedHash.startsWith('$2y$')) {
    const normalized = storedHash.startsWith('$2y$') ? `$2a$${storedHash.slice(4)}` : storedHash
    const valid = await bcrypt.compare(plain, normalized)
    return { valid, needsRehash: valid }
  }

  return { valid: false, needsRehash: false }
}

export function generateRecoverySecret(): string {
  const chars: string[] = []
  while (chars.length < 16) {
    const buf = crypto.randomBytes(32)
    for (let i = 0; i < buf.length && chars.length < 16; i++) {
      const byte = buf.at(i)
      if (byte !== undefined && byte < MAX_UNBIASED_RECOVERY_BYTE) {
        const ch = RECOVERY_ALPHABET.charAt(byte % RECOVERY_ALPHABET.length)
        if (ch.length > 0) {
          chars.push(ch)
        }
      }
    }
  }
  const raw = chars.join('')
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}-${raw.slice(12, 16)}`
}

export function formatFullRecoveryKey(userId: string, secret: string): string {
  return `BF-${userId.toLowerCase()}-${secret.toUpperCase()}`
}

export function parseRecoveryKey(input: string): { userId: string; secret: string } | null {
  const cleaned = input.trim().replace(/\s+/g, '')
  const match =
    /^BF-([a-z0-9]{15})-([A-Za-z0-9]{4}-[A-Za-z0-9]{4}-[A-Za-z0-9]{4}-[A-Za-z0-9]{4})$/i.exec(
      cleaned,
    )
  if (!match || !match[1] || !match[2]) {
    return null
  }
  return {
    userId: match[1].toLowerCase(),
    secret: match[2].toUpperCase(),
  }
}
