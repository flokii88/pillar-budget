import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { SqliteDatabase } from '../db/connection.js'
import { generateId } from '../db/id.js'
import {
  formatFullRecoveryKey,
  generateRecoverySecret,
  hashSecret,
  parseRecoveryKey,
  verifySecret,
} from '../auth/password.js'
import {
  createSession,
  revokeAllUserSessions,
  revokeSession,
  type PublicAuthUser,
} from '../auth/sessions.js'
import {
  clearSessionCookie,
  createRequireAuth,
  getOptionalAuthUser,
  SESSION_COOKIE_NAME,
  setSessionCookie,
} from '../auth/middleware.js'

const RegisterBodySchema = z.object({
  email: z.string().trim().email().max(255),
  password: z.string().min(8).max(128),
  name: z.string().trim().max(255).optional().default(''),
  mustChangePassword: z.boolean().optional().default(false),
  autoLogin: z.boolean().optional(),
})

const LoginBodySchema = z.object({
  email: z.string().trim().email().max(255),
  password: z.string().min(1).max(128),
})

const ChangePasswordBodySchema = z.object({
  oldPassword: z.string().min(1).max(128).optional(),
  newPassword: z.string().min(8).max(128),
  completeFirstLogin: z.boolean().optional().default(false),
})

const RecoverBodySchema = z.object({
  recoveryKey: z.string().trim().min(10).max(128),
  newPassword: z.string().min(8).max(128),
})

interface UserRow {
  id: string
  email: string
  password_hash: string
  name: string
  recovery_key_hash: string
  must_change_password: number
  created: string
  updated: string
}

function toPublicUser(row: UserRow): PublicAuthUser {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    must_change_password: row.must_change_password !== 0,
    created: row.created,
    updated: row.updated,
  }
}

// Constant dummy scrypt hash used to equalize timing when a user/email does not exist
const DUMMY_SCRYPT_HASH =
  'scrypt$16384$8$1$000102030405060708090a0b0c0d0e0f$' + '00'.repeat(64)

export interface AuthRoutesDeps {
  db: SqliteDatabase
}

export async function registerAuthRoutes(
  app: FastifyInstance,
  deps: AuthRoutesDeps,
): Promise<void> {
  const { db } = deps
  const requireAuth = createRequireAuth(db)

  app.get('/api/auth/status', async () => {
    const row = db.prepare('SELECT COUNT(id) AS count FROM users').get() as { count: number }
    const userCount = row.count
    return {
      mode: userCount > 0 ? 'has_users' : 'no_users',
      userCount,
    }
  })

  app.post(
    '/api/auth/register',
    { config: { rateLimit: { max: 20, timeWindow: '15 minutes' } } },
    async (req, reply) => {
      const parsed = RegisterBodySchema.safeParse(req.body)
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Invalid input', details: parsed.error.flatten() })
      }

      const countRow = db.prepare('SELECT COUNT(id) AS count FROM users').get() as { count: number }
      const isBootstrap = countRow.count === 0
      const currentUser = getOptionalAuthUser(db, req)

      if (!isBootstrap && !currentUser) {
        return reply.code(403).send({ error: 'Registration requires an authenticated household user' })
      }

      const email = parsed.data.email.toLowerCase()
      const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email) as
        | { id: string }
        | undefined
      if (existing) {
        return reply.code(409).send({ error: 'Email already registered' })
      }

      const userId = generateId()
      const recoverySecret = generateRecoverySecret()
      const passwordHash = await hashSecret(parsed.data.password)
      const recoveryKeyHash = await hashSecret(recoverySecret)
      const now = new Date().toISOString()

      // Atomic TOCTOU-safe check + insert inside a single SQLite transaction
      const insertAtomic = db.transaction(() => {
        const currentCount = (
          db.prepare('SELECT COUNT(id) AS count FROM users').get() as { count: number }
        ).count
        if (currentCount > 0 && !currentUser) {
          return 'FORBIDDEN' as const
        }
        const dup = db.prepare('SELECT id FROM users WHERE email = ?').get(email) as
          | { id: string }
          | undefined
        if (dup) {
          return 'CONFLICT' as const
        }
        db.prepare(
          `INSERT INTO users (id, email, password_hash, name, recovery_key_hash, must_change_password, created, updated)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          userId,
          email,
          passwordHash,
          parsed.data.name,
          recoveryKeyHash,
          parsed.data.mustChangePassword ? 1 : 0,
          now,
          now,
        )
        return 'OK' as const
      })

      const insertStatus = insertAtomic()
      if (insertStatus === 'FORBIDDEN') {
        return reply.code(403).send({ error: 'Registration requires an authenticated household user' })
      }
      if (insertStatus === 'CONFLICT') {
        return reply.code(409).send({ error: 'Email already registered' })
      }

      const created = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow
      const shouldLogin = parsed.data.autoLogin ?? isBootstrap
      if (shouldLogin) {
        const session = createSession(db, userId)
        setSessionCookie(reply, req, session.token, session.maxAgeSeconds)
      }

      return reply.code(201).send({
        user: toPublicUser(created),
        recoveryKey: formatFullRecoveryKey(userId, recoverySecret),
      })
    },
  )

  app.post(
    '/api/auth/login',
    { config: { rateLimit: { max: 20, timeWindow: '15 minutes' } } },
    async (req, reply) => {
      const parsed = LoginBodySchema.safeParse(req.body)
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Invalid credentials format' })
      }

      const email = parsed.data.email.toLowerCase()
      const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email) as
        | UserRow
        | undefined
      if (!user) {
        await verifySecret(parsed.data.password, DUMMY_SCRYPT_HASH)
        return reply.code(401).send({ error: 'Invalid email or password' })
      }

      const check = await verifySecret(parsed.data.password, user.password_hash)
      if (!check.valid) {
        return reply.code(401).send({ error: 'Invalid email or password' })
      }

      if (check.needsRehash) {
        const upgradedHash = await hashSecret(parsed.data.password)
        db.prepare('UPDATE users SET password_hash = ?, updated = ? WHERE id = ?').run(
          upgradedHash,
          new Date().toISOString(),
          user.id,
        )
      }

      const session = createSession(db, user.id)
      setSessionCookie(reply, req, session.token, session.maxAgeSeconds)

      return reply.code(200).send({ user: toPublicUser(user) })
    },
  )

  app.post('/api/auth/logout', async (req, reply) => {
    const rawToken = req.cookies[SESSION_COOKIE_NAME]
    if (rawToken) {
      revokeSession(db, rawToken)
    }
    clearSessionCookie(reply, req)
    return reply.code(200).send({ ok: true })
  })

  app.get('/api/auth/me', { preHandler: requireAuth }, async (req) => {
    return { user: req.authUser }
  })

  app.post(
    '/api/auth/change-password',
    {
      preHandler: requireAuth,
      config: { rateLimit: { max: 15, timeWindow: '15 minutes' } },
    },
    async (req, reply) => {
    const parsed = ChangePasswordBodySchema.safeParse(req.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid input', details: parsed.error.flatten() })
    }

    const authUser = req.authUser!
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(authUser.id) as
      | UserRow
      | undefined
    if (!user) {
      return reply.code(401).send({ error: 'Unauthorized' })
    }

    const isFirstLoginCompletion = parsed.data.completeFirstLogin && user.must_change_password !== 0
    if (!isFirstLoginCompletion) {
      if (!parsed.data.oldPassword) {
        return reply.code(400).send({ error: 'Current password is required' })
      }
      const check = await verifySecret(parsed.data.oldPassword, user.password_hash)
      if (!check.valid) {
        return reply.code(401).send({ error: 'Current password is incorrect' })
      }
    } else if (parsed.data.oldPassword) {
      const check = await verifySecret(parsed.data.oldPassword, user.password_hash)
      if (!check.valid) {
        return reply.code(401).send({ error: 'Temporary password is incorrect' })
      }
    }

    const newPasswordHash = await hashSecret(parsed.data.newPassword)
    const now = new Date().toISOString()
    let recoveryKey: string | undefined

    if (isFirstLoginCompletion) {
      const newSecret = generateRecoverySecret()
      const recoveryHash = await hashSecret(newSecret)
      db.prepare(
        `UPDATE users
         SET password_hash = ?, recovery_key_hash = ?, must_change_password = 0, updated = ?
         WHERE id = ?`,
      ).run(newPasswordHash, recoveryHash, now, user.id)
      recoveryKey = formatFullRecoveryKey(user.id, newSecret)
    } else {
      db.prepare(
        'UPDATE users SET password_hash = ?, must_change_password = 0, updated = ? WHERE id = ?',
      ).run(newPasswordHash, now, user.id)
    }

    revokeAllUserSessions(db, user.id)
    const session = createSession(db, user.id)
    setSessionCookie(reply, req, session.token, session.maxAgeSeconds)

    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as UserRow
    return reply.code(200).send({
      user: toPublicUser(updated),
      ...(recoveryKey ? { recoveryKey } : {}),
    })
  })

  app.post('/api/auth/regenerate-recovery-key', { preHandler: requireAuth }, async (req, reply) => {
    const authUser = req.authUser!
    const newSecret = generateRecoverySecret()
    const recoveryHash = await hashSecret(newSecret)
    db.prepare('UPDATE users SET recovery_key_hash = ?, updated = ? WHERE id = ?').run(
      recoveryHash,
      new Date().toISOString(),
      authUser.id,
    )
    return reply.code(200).send({
      recoveryKey: formatFullRecoveryKey(authUser.id, newSecret),
    })
  })

  app.post(
    '/api/auth/recover',
    { config: { rateLimit: { max: 10, timeWindow: '15 minutes' } } },
    async (req, reply) => {
      const parsed = RecoverBodySchema.safeParse(req.body)
      if (!parsed.success) {
        return reply.code(400).send({ error: 'Invalid input' })
      }

      const keyParts = parseRecoveryKey(parsed.data.recoveryKey)
      if (!keyParts) {
        return reply.code(400).send({ error: 'INVALID_RECOVERY_KEY_FORMAT' })
      }

      const user = db.prepare('SELECT * FROM users WHERE id = ?').get(keyParts.userId) as
        | UserRow
        | undefined
      if (!user || !user.recovery_key_hash) {
        await verifySecret(keyParts.secret, DUMMY_SCRYPT_HASH)
        return reply.code(401).send({ error: 'Invalid recovery key' })
      }

      const check = await verifySecret(keyParts.secret, user.recovery_key_hash)
      if (!check.valid) {
        return reply.code(401).send({ error: 'Invalid recovery key' })
      }

      const newHash = await hashSecret(parsed.data.newPassword)
      db.prepare(
        'UPDATE users SET password_hash = ?, must_change_password = 0, updated = ? WHERE id = ?',
      ).run(newHash, new Date().toISOString(), user.id)
      revokeAllUserSessions(db, user.id)

      return reply.code(200).send({ ok: true })
    },
  )

  app.get('/api/auth/users', { preHandler: requireAuth }, async () => {
    const rows = db.prepare('SELECT * FROM users ORDER BY created ASC').all() as UserRow[]
    return { users: rows.map(toPublicUser) }
  })

  app.delete('/api/auth/users/:id', { preHandler: requireAuth }, async (req, reply) => {
    const params = z.object({ id: z.string().min(1) }).safeParse(req.params)
    if (!params.success) {
      return reply.code(400).send({ error: 'Invalid user id' })
    }
    if (params.data.id !== req.authUser!.id) {
      return reply.code(403).send({ error: 'Users can only delete their own account' })
    }

    db.prepare('DELETE FROM users WHERE id = ?').run(params.data.id)
    clearSessionCookie(reply, req)
    return reply.code(200).send({ ok: true })
  })
}
