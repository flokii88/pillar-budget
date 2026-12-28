import crypto from 'node:crypto'
import type { SqliteDatabase } from '../db/connection.js'

export interface PublicAuthUser {
  id: string
  email: string
  name: string
  must_change_password: boolean
  created: string
  updated: string
}

export const DEFAULT_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000 // 7 days

function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex')
}

export function createSession(
  db: SqliteDatabase,
  userId: string,
  ttlMs: number = DEFAULT_SESSION_TTL_MS,
): { token: string; expiresAt: string; maxAgeSeconds: number } {
  const token = crypto.randomBytes(32).toString('base64url')
  const tokenHash = hashSessionToken(token)
  const expiresAt = new Date(Date.now() + ttlMs).toISOString()

  db.prepare('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)').run(
    tokenHash,
    userId,
    expiresAt,
  )

  return {
    token,
    expiresAt,
    maxAgeSeconds: Math.floor(ttlMs / 1000),
  }
}

interface SessionUserRow {
  session_id: string
  expires_at: string
  id: string
  email: string
  name: string
  must_change_password: number
  created: string
  updated: string
}

export function validateSession(db: SqliteDatabase, rawToken: string): PublicAuthUser | null {
  if (!rawToken) return null
  const tokenHash = hashSessionToken(rawToken)
  const row = db
    .prepare(
      `SELECT s.id AS session_id, s.expires_at,
              u.id, u.email, u.name, u.must_change_password, u.created, u.updated
       FROM sessions s
       INNER JOIN users u ON u.id = s.user_id
       WHERE s.id = ?`,
    )
    .get(tokenHash) as SessionUserRow | undefined

  if (!row) return null

  if (Date.parse(row.expires_at) <= Date.now()) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(row.session_id)
    return null
  }

  return {
    id: row.id,
    email: row.email,
    name: row.name,
    must_change_password: row.must_change_password !== 0,
    created: row.created,
    updated: row.updated,
  }
}

export function revokeSession(db: SqliteDatabase, rawToken: string): void {
  if (!rawToken) return
  const tokenHash = hashSessionToken(rawToken)
  db.prepare('DELETE FROM sessions WHERE id = ?').run(tokenHash)
}

export function revokeAllUserSessions(db: SqliteDatabase, userId: string): void {
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId)
}

export function pruneExpiredSessions(db: SqliteDatabase): number {
  const result = db
    .prepare('DELETE FROM sessions WHERE expires_at <= ?')
    .run(new Date().toISOString())
  return result.changes
}
