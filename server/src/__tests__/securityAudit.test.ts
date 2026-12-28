import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { openDatabase, type SqliteDatabase } from '../db/connection.js'
import { runMigrations } from '../db/migrations.js'
import { parseConfig } from '../config.js'
import { buildServer } from '../server.js'
import { REDACT_PATHS } from '../logger.js'

describe('Security Audit — CSRF, Cache-Control, Pino Redaction & TOCTOU hardening', () => {
  let db: SqliteDatabase

  beforeEach(() => {
    db = openDatabase(':memory:')
    runMigrations(db)
  })

  afterEach(() => {
    db.close()
  })

  it('blocks cross-site state-changing /api/* requests via Origin and Sec-Fetch-Site (CSRF)', async () => {
    const app = buildServer(parseConfig({}), { db })
    await app.ready()
    try {
      const badOrigin = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        headers: {
          host: 'budget.example.com',
          origin: 'https://evil.example.com',
        },
        payload: { email: 'a@b.com', password: 'Password123!' },
      })
      expect(badOrigin.statusCode).toBe(403)

      const crossSite = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        headers: {
          host: 'budget.example.com',
          'sec-fetch-site': 'cross-site',
        },
        payload: { email: 'a@b.com', password: 'Password123!' },
      })
      expect(crossSite.statusCode).toBe(403)

      // Same-origin request is allowed through CSRF check
      const sameOrigin = await app.inject({
        method: 'POST',
        url: '/api/auth/register',
        headers: {
          host: 'budget.example.com',
          origin: 'https://budget.example.com',
          'sec-fetch-site': 'same-origin',
        },
        payload: { email: 'owner@example.com', password: 'Password123!' },
      })
      expect(sameOrigin.statusCode).toBe(201)
    } finally {
      await app.close()
    }
  })

  it('sets Cache-Control: no-store, private and security headers on all /api/* responses', async () => {
    const app = buildServer(parseConfig({}), { db })
    await app.ready()
    try {
      const res = await app.inject({
        method: 'GET',
        url: '/api/auth/status',
        headers: { 'x-forwarded-proto': 'https' },
      })
      expect(res.statusCode).toBe(200)
      expect(res.headers['cache-control']).toBe('no-store, private')
      expect(res.headers['pragma']).toBe('no-cache')
      expect(res.headers['x-content-type-options']).toBe('nosniff')
      expect(res.headers['x-frame-options']).toBe('SAMEORIGIN')
      expect(res.headers['strict-transport-security']).toContain('max-age=31536000')
    } finally {
      await app.close()
    }
  })

  it('redacts Set-Cookie, cookies, passwords, recovery keys, and session_ref in Pino logger config', () => {
    expect(REDACT_PATHS).toContain('req.headers.cookie')
    expect(REDACT_PATHS).toContain('res.headers["set-cookie"]')
    expect(REDACT_PATHS).toContain('*.recoveryKey')
    expect(REDACT_PATHS).toContain('*.recovery_key_hash')
    expect(REDACT_PATHS).toContain('*.password_hash')
    expect(REDACT_PATHS).toContain('*.session_ref')
  })
})
