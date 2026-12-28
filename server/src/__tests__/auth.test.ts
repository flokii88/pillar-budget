import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import Fastify, { type FastifyInstance } from 'fastify'
import cookie from '@fastify/cookie'
import rateLimit from '@fastify/rate-limit'
import bcrypt from 'bcryptjs'
import { openDatabase, type SqliteDatabase } from '../db/connection.js'
import { runMigrations } from '../db/migrations.js'
import { generateId } from '../db/id.js'
import { hashSecret, verifySecret, parseRecoveryKey } from '../auth/password.js'
import { registerAuthRoutes } from '../routes/auth.js'
import { resetUserPasswordCli } from '../cli.js'

function extractSessionCookie(setCookieHeader: string | string[] | undefined): string {
  const list = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : setCookieHeader
      ? [setCookieHeader]
      : []
  const match = list.find((c) => c.startsWith('pillar_session='))
  if (!match) return ''
  return match.split(';')[0] ?? ''
}

describe('Phase 2 — Auth, Sessions SQLite & CLI reset-password', () => {
  let db: SqliteDatabase
  let app: FastifyInstance

  beforeEach(async () => {
    db = openDatabase(':memory:')
    runMigrations(db)
    app = Fastify({ logger: false, trustProxy: true })
    await app.register(cookie)
    await app.register(rateLimit, { global: false })
    await app.register(async (instance) => {
      await registerAuthRoutes(instance, { db })
    })
    await app.ready()
  })

  afterEach(async () => {
    await app.close()
    db.close()
  })

  it('hashes with scrypt and transparently detects legacy bcrypt hashes for rehash', async () => {
    const scryptHash = await hashSecret('MyStrongPass123!')
    expect(scryptHash.startsWith('scrypt$')).toBe(true)
    expect(await verifySecret('MyStrongPass123!', scryptHash)).toEqual({
      valid: true,
      needsRehash: false,
    })
    expect(await verifySecret('WrongPass', scryptHash)).toEqual({
      valid: false,
      needsRehash: false,
    })

    const bcryptHash = await bcrypt.hash('LegacyPass123!', 4)
    expect(await verifySecret('LegacyPass123!', bcryptHash)).toEqual({
      valid: true,
      needsRehash: true,
    })
    expect(await verifySecret('WrongLegacy', bcryptHash)).toEqual({
      valid: false,
      needsRehash: false,
    })
  })

  it('bootstraps first user, sets HttpOnly cookie, and blocks unauthenticated second registration', async () => {
    const status0 = await app.inject({ method: 'GET', url: '/api/auth/status' })
    expect(status0.statusCode).toBe(200)
    expect(status0.json()).toEqual({ mode: 'no_users', userCount: 0 })

    const reg1 = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { email: 'Alice@Example.com', password: 'Password123!', name: 'Alice' },
    })
    expect(reg1.statusCode).toBe(201)
    const body1 = reg1.json() as { user: { id: string; email: string; name: string }; recoveryKey: string }
    expect(body1.user.email).toBe('alice@example.com')
    expect(parseRecoveryKey(body1.recoveryKey)?.userId).toBe(body1.user.id)

    const rawSetCookie = String(reg1.headers['set-cookie'])
    expect(rawSetCookie).toContain('HttpOnly')
    expect(rawSetCookie).toContain('SameSite=Lax')
    expect(rawSetCookie).not.toContain('Secure') // HTTP LAN request

    // Verify recovery key is stored hashed, not plaintext
    const row = db
      .prepare('SELECT password_hash, recovery_key_hash FROM users WHERE id = ?')
      .get(body1.user.id) as { password_hash: string; recovery_key_hash: string }
    expect(row.password_hash.startsWith('scrypt$')).toBe(true)
    expect(row.recovery_key_hash.startsWith('scrypt$')).toBe(true)
    expect(row.recovery_key_hash).not.toContain(body1.recoveryKey)

    const status1 = await app.inject({ method: 'GET', url: '/api/auth/status' })
    expect(status1.json()).toEqual({ mode: 'has_users', userCount: 1 })

    // Unauthenticated second registration is forbidden
    const regUnauth = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { email: 'intruder@example.com', password: 'Password123!' },
    })
    expect(regUnauth.statusCode).toBe(403)

    // Authenticated user can invite a household member
    const sessionCookie = extractSessionCookie(reg1.headers['set-cookie'])
    const invite = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      headers: { cookie: sessionCookie },
      payload: {
        email: 'bob@example.com',
        password: 'TempPassword123!',
        name: 'Bob',
        mustChangePassword: true,
        autoLogin: false,
      },
    })
    expect(invite.statusCode).toBe(201)
    expect(invite.json().user.must_change_password).toBe(true)

    // /api/auth/users never exposes hashes
    const usersRes = await app.inject({
      method: 'GET',
      url: '/api/auth/users',
      headers: { cookie: sessionCookie },
    })
    expect(usersRes.statusCode).toBe(200)
    const users = usersRes.json().users as Array<Record<string, unknown>>
    expect(users).toHaveLength(2)
    for (const u of users) {
      expect(u).not.toHaveProperty('password_hash')
      expect(u).not.toHaveProperty('recovery_key_hash')
    }
  })

  it('sets Secure cookie automatically when X-Forwarded-Proto is https', async () => {
    const reg = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      headers: { 'x-forwarded-proto': 'https' },
      payload: { email: 'https@example.com', password: 'Password123!' },
    })
    expect(reg.statusCode).toBe(201)
    expect(String(reg.headers['set-cookie'])).toContain('Secure')
  })

  it('supports login, logout, session revocation, and transparent bcrypt -> scrypt upgrade', async () => {
    const userId = generateId()
    const bcryptHash = await bcrypt.hash('OldPocketBasePwd!', 4)
    db.prepare('INSERT INTO users (id, email, password_hash, name) VALUES (?, ?, ?, ?)').run(
      userId,
      'migrated@example.com',
      bcryptHash,
      'Migrated',
    )

    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'migrated@example.com', password: 'OldPocketBasePwd!' },
    })
    expect(loginRes.statusCode).toBe(200)
    const sessionCookie = extractSessionCookie(loginRes.headers['set-cookie'])
    expect(sessionCookie).toContain('pillar_session=')

    // Password hash was transparently upgraded to scrypt
    const updatedRow = db
      .prepare('SELECT password_hash FROM users WHERE id = ?')
      .get(userId) as { password_hash: string }
    expect(updatedRow.password_hash.startsWith('scrypt$')).toBe(true)

    // /api/auth/me works with cookie and fails without
    const meOk = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: sessionCookie },
    })
    expect(meOk.statusCode).toBe(200)
    expect(meOk.json().user.id).toBe(userId)

    const meNoCookie = await app.inject({ method: 'GET', url: '/api/auth/me' })
    expect(meNoCookie.statusCode).toBe(401)

    // Logout revokes the session immediately
    const logoutRes = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { cookie: sessionCookie },
    })
    expect(logoutRes.statusCode).toBe(200)

    const meAfterLogout = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: sessionCookie },
    })
    expect(meAfterLogout.statusCode).toBe(401)
  })

  it('recovers password using BF-... recovery key and revokes existing sessions', async () => {
    const reg = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { email: 'recover@example.com', password: 'InitialPassword1!' },
    })
    const { recoveryKey } = reg.json() as { recoveryKey: string }
    const oldCookie = extractSessionCookie(reg.headers['set-cookie'])

    // Wrong key is rejected
    const badRecover = await app.inject({
      method: 'POST',
      url: '/api/auth/recover',
      payload: {
        recoveryKey: recoveryKey.slice(0, -4) + 'ZZZZ',
        newPassword: 'NewPassword999!',
      },
    })
    expect(badRecover.statusCode).toBe(401)

    // Valid key resets password and revokes old session
    const okRecover = await app.inject({
      method: 'POST',
      url: '/api/auth/recover',
      payload: { recoveryKey, newPassword: 'NewPassword999!' },
    })
    expect(okRecover.statusCode).toBe(200)

    const meOld = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: oldCookie },
    })
    expect(meOld.statusCode).toBe(401)

    const loginNew = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'recover@example.com', password: 'NewPassword999!' },
    })
    expect(loginNew.statusCode).toBe(200)
  })

  it('resets password and revokes all sessions via CLI helper', async () => {
    const reg = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { email: 'cli@example.com', password: 'InitialPassword1!' },
    })
    const oldCookie = extractSessionCookie(reg.headers['set-cookie'])

    await resetUserPasswordCli(db, 'cli@example.com', 'CliResetPass123!')

    const meOld = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: oldCookie },
    })
    expect(meOld.statusCode).toBe(401)

    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'cli@example.com', password: 'CliResetPass123!' },
    })
    expect(loginRes.statusCode).toBe(200)
    expect(loginRes.json().user.must_change_password).toBe(true)
  })
})
