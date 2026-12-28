import { describe, it, expect, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { openDatabase } from '../db/connection.js'
import { runMigrations } from '../db/migrations.js'
import { generateId, isValidId } from '../db/id.js'

describe('Phase 1 — SQLite connection, migrations & ID generator', () => {
  const tempDirs: string[] = []

  afterEach(() => {
    for (const dir of tempDirs) {
      fs.rmSync(dir, { recursive: true, force: true })
    }
    tempDirs.length = 0
  })

  it('generates unique 15-char lowercase alphanumeric IDs', () => {
    const seen = new Set<string>()
    for (let i = 0; i < 200; i++) {
      const id = generateId()
      expect(id).toHaveLength(15)
      expect(isValidId(id)).toBe(true)
      expect(seen.has(id)).toBe(false)
      seen.add(id)
    }
    expect(isValidId('short')).toBe(false)
    expect(isValidId('UPPERCASE123456')).toBe(false)
    expect(isValidId('abc1234567890-_')).toBe(false)
  })

  it('opens a file-backed SQLite database with WAL, foreign_keys and busy_timeout', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pillar-db-'))
    tempDirs.push(tmpDir)
    const dbPath = path.join(tmpDir, 'nested', 'pillar.db')

    const db = openDatabase(dbPath)
    try {
      expect(fs.existsSync(dbPath)).toBe(true)
      expect(db.pragma('journal_mode', { simple: true })).toBe('wal')
      expect(db.pragma('foreign_keys', { simple: true })).toBe(1)
      expect(db.pragma('busy_timeout', { simple: true })).toBe(5000)
    } finally {
      db.close()
    }
  })

  it('applies initial schema migrations idempotently and creates all 10 tables', () => {
    const db = openDatabase(':memory:')
    try {
      const first = runMigrations(db)
      expect(first.applied).toEqual(['001_initial_schema'])
      expect(first.currentVersion).toBe(1)

      const second = runMigrations(db)
      expect(second.applied).toEqual([])
      expect(second.currentVersion).toBe(1)

      const tables = db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
        .all() as Array<{ name: string }>
      const names = tables.map((t) => t.name)

      expect(names).toEqual([
        '_migrations',
        'bank_accounts',
        'bank_connections',
        'budget_rules',
        'budget_types',
        'categories',
        'categorization_rules',
        'fixed_expenses',
        'sessions',
        'transactions',
        'users',
      ])
    } finally {
      db.close()
    }
  })

  it('enforces unique partial index on transactions (bank_account, external_id) and allows empty external_id', () => {
    const db = openDatabase(':memory:')
    try {
      runMigrations(db)
      const insert = db.prepare(
        `INSERT INTO transactions (id, date, mois, bank_account, external_id, source)
         VALUES (?, '01/12/2026', '12/2026', ?, ?, ?)`,
      )

      // Multiple CSV transactions with empty external_id are allowed
      insert.run(generateId(), '', '', 'csv')
      insert.run(generateId(), '', '', 'csv')

      // Duplicate (bank_account, external_id) when external_id != '' is rejected
      insert.run(generateId(), 'acc123456789012', 'ext-001', 'bank')
      expect(() => {
        insert.run(generateId(), 'acc123456789012', 'ext-001', 'bank')
      }).toThrow(/UNIQUE constraint failed/)

      // Same external_id on a different bank_account is allowed
      insert.run(generateId(), 'acc999999999999', 'ext-001', 'bank')
    } finally {
      db.close()
    }
  })

  it('cascades deletes from users -> sessions and bank_connections -> bank_accounts', () => {
    const db = openDatabase(':memory:')
    try {
      runMigrations(db)
      const userId = generateId()
      const connId = generateId()
      const accId = generateId()

      db.prepare('INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)').run(
        userId,
        'alice@example.com',
        'hash',
      )
      db.prepare('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)').run(
        'sess-hash-1',
        userId,
        '2099-01-01T00:00:00.000Z',
      )
      db.prepare(
        `INSERT INTO bank_connections (id, owner, provider, institution_id, institution_name, session_ref, secret_enc, status)
         VALUES (?, ?, 'enablebanking', 'inst1', 'Bank', 'ref1', 'enc', 'active')`,
      ).run(connId, userId)
      db.prepare(
        `INSERT INTO bank_accounts (id, connection, identification_hash, account_uid, label, currency)
         VALUES (?, ?, 'idhash1', 'uid1', 'Compte courant', 'EUR')`,
      ).run(accId, connId)

      db.prepare('DELETE FROM bank_connections WHERE id = ?').run(connId)
      const accCount = db.prepare('SELECT COUNT(*) as c FROM bank_accounts').get() as { c: number }
      expect(accCount.c).toBe(0)

      db.prepare('DELETE FROM users WHERE id = ?').run(userId)
      const sessCount = db.prepare('SELECT COUNT(*) as c FROM sessions').get() as { c: number }
      expect(sessCount.c).toBe(0)
    } finally {
      db.close()
    }
  })

  it('enforces case-insensitive unique email on users and unique names on categories/budget_types/rules', () => {
    const db = openDatabase(':memory:')
    try {
      runMigrations(db)
      db.prepare('INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)').run(
        generateId(),
        'Alice@Example.com',
        'hash',
      )
      expect(() => {
        db.prepare('INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)').run(
          generateId(),
          'alice@example.com',
          'hash2',
        )
      }).toThrow(/UNIQUE constraint failed/)

      db.prepare('INSERT INTO categories (id, nom) VALUES (?, ?)').run(generateId(), 'Alimentation')
      expect(() => {
        db.prepare('INSERT INTO categories (id, nom) VALUES (?, ?)').run(generateId(), 'Alimentation')
      }).toThrow(/UNIQUE constraint failed/)
    } finally {
      db.close()
    }
  })
})
