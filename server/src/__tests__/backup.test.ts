import { describe, it, expect, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Fastify from 'fastify'
import cookie from '@fastify/cookie'
import rateLimit from '@fastify/rate-limit'
import { openDatabase } from '../db/connection.js'
import { runMigrations } from '../db/migrations.js'
import { generateId } from '../db/id.js'
import { createBackupSnapshot, restoreBackupFile } from '../backup/backupService.js'
import { registerAuthRoutes } from '../routes/auth.js'
import { registerBudgetRoutes } from '../routes/budget.js'

describe('Phase 3 — SQLite Backups (7-day retention, download, restore)', () => {
  const tempDirs: string[] = []

  afterEach(() => {
    for (const dir of tempDirs) {
      fs.rmSync(dir, { recursive: true, force: true })
    }
    tempDirs.length = 0
  })

  it('creates an integral SQLite snapshot and prunes snapshots older than 7 days', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pillar-backup-'))
    tempDirs.push(tmpDir)
    const dbPath = path.join(tmpDir, 'pillar.db')
    const backupDir = path.join(tmpDir, 'backups')

    const db = openDatabase(dbPath)
    try {
      runMigrations(db)
      db.prepare('INSERT INTO categories (id, nom) VALUES (?, ?)').run(generateId(), 'Logement')

      // Create 9 daily snapshots — retention=7 should keep only the 7 most recent
      for (let day = 1; day <= 9; day++) {
        const date = new Date(Date.UTC(2026, 11, day, 3, 0, 0))
        await createBackupSnapshot(db, backupDir, { retentionDays: 7, now: date })
      }

      const files = fs.readdirSync(backupDir).filter((f) => f.endsWith('.db')).sort()
      expect(files).toHaveLength(7)
      expect(files[0]).toBe('pillar-2026-12-03.db')
      expect(files[6]).toBe('pillar-2026-12-09.db')

      // Verify latest snapshot integrity and data
      const snapDb = openDatabase(path.join(backupDir, files[6]!), { readonly: true })
      try {
        const integrity = snapDb.pragma('integrity_check', { simple: true })
        expect(integrity).toBe('ok')
        const row = snapDb.prepare('SELECT nom FROM categories').get() as { nom: string }
        expect(row.nom).toBe('Logement')
      } finally {
        snapDb.close()
      }
    } finally {
      db.close()
    }
  })

  it('downloads a valid .db snapshot from GET /api/backup/download when authenticated', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pillar-dl-'))
    tempDirs.push(tmpDir)
    const dbPath = path.join(tmpDir, 'pillar.db')
    const db = openDatabase(dbPath)
    runMigrations(db)

    const app = Fastify({ logger: false, trustProxy: true })
    await app.register(cookie)
    await app.register(rateLimit, { global: false })
    await app.register(async (instance) => {
      await registerAuthRoutes(instance, { db })
      await registerBudgetRoutes(instance, { db })
    })
    await app.ready()

    try {
      const unauth = await app.inject({ method: 'GET', url: '/api/backup/download' })
      expect(unauth.statusCode).toBe(401)

      const reg = await app.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: { email: 'dl@example.com', password: 'Password123!' },
      })
      const cookieHeader = String(reg.headers['set-cookie']).split(';')[0] ?? ''

      const dl = await app.inject({
        method: 'GET',
        url: '/api/backup/download',
        headers: { cookie: cookieHeader },
      })
      expect(dl.statusCode).toBe(200)
      expect(dl.headers['content-type']).toContain('application/x-sqlite3')
      expect(String(dl.headers['content-disposition'])).toContain('pillar-budget-')

      const outPath = path.join(tmpDir, 'downloaded.db')
      fs.writeFileSync(outPath, dl.rawPayload)
      const checkDb = openDatabase(outPath, { readonly: true })
      try {
        expect(checkDb.pragma('integrity_check', { simple: true })).toBe('ok')
        const u = checkDb.prepare('SELECT email FROM users').get() as { email: string }
        expect(u.email).toBe('dl@example.com')
      } finally {
        checkDb.close()
      }
    } finally {
      await app.close()
      db.close()
    }
  })

  it('restores a valid backup file cleanly and rejects corrupted files', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pillar-restore-'))
    tempDirs.push(tmpDir)
    const dbPath = path.join(tmpDir, 'pillar.db')
    const backupDir = path.join(tmpDir, 'backups')

    const db = openDatabase(dbPath)
    runMigrations(db)
    db.prepare('INSERT INTO categories (id, nom) VALUES (?, ?)').run(generateId(), 'Original')
    const snap = await createBackupSnapshot(db, backupDir)
    db.prepare('DELETE FROM categories').run()
    db.close()

    // Corrupt file is rejected
    const corruptPath = path.join(tmpDir, 'corrupt.db')
    fs.writeFileSync(corruptPath, 'not a sqlite database')
    expect(() => restoreBackupFile(corruptPath, dbPath)).toThrow()

    // Valid snapshot restores data
    restoreBackupFile(snap.filePath, dbPath)
    const restoredDb = openDatabase(dbPath, { readonly: true })
    try {
      const row = restoredDb.prepare('SELECT nom FROM categories').get() as { nom: string }
      expect(row.nom).toBe('Original')
    } finally {
      restoredDb.close()
    }
  })
})
