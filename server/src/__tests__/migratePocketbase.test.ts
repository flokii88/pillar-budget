import { describe, it, expect, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'
import bcrypt from 'bcryptjs'
import { openDatabase } from '../db/connection.js'
import { runMigrations } from '../db/migrations.js'
import { parseConfig } from '../config.js'
import { buildServer } from '../server.js'
import { migrateFromPocketBaseFile } from '../migrate/pocketbase.js'

function createPocketBaseFixtureDb(filePath: string, bcryptHash: string): void {
  const pb = new Database(filePath)
  try {
    pb.exec(`
      CREATE TABLE users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL,
        password TEXT NOT NULL,
        name TEXT DEFAULT '',
        recovery_key TEXT DEFAULT '',
        must_change_password INTEGER DEFAULT 0,
        created TEXT DEFAULT '',
        updated TEXT DEFAULT ''
      );
      CREATE TABLE categories (
        id TEXT PRIMARY KEY,
        nom TEXT NOT NULL,
        types TEXT DEFAULT '[]',
        couleur TEXT DEFAULT '',
        created TEXT DEFAULT '',
        updated TEXT DEFAULT ''
      );
      CREATE TABLE budget_types (
        id TEXT PRIMARY KEY,
        nom TEXT NOT NULL,
        couleur TEXT DEFAULT '',
        isSystem INTEGER DEFAULT 0,
        created TEXT DEFAULT '',
        updated TEXT DEFAULT ''
      );
      CREATE TABLE categorization_rules (
        id TEXT PRIMARY KEY,
        pattern TEXT NOT NULL,
        categorie TEXT NOT NULL,
        type TEXT DEFAULT '',
        created TEXT DEFAULT '',
        updated TEXT DEFAULT ''
      );
      CREATE TABLE budget_rules (
        id TEXT PRIMARY KEY,
        revenus_theoriques REAL DEFAULT 0,
        taux_essentielle REAL DEFAULT 50,
        taux_loisirs REAL DEFAULT 30,
        taux_epargne REAL DEFAULT 20,
        ventilation_epargne TEXT DEFAULT '[]',
        fixed_match_tolerance REAL DEFAULT 5,
        devise TEXT DEFAULT 'EUR',
        created TEXT DEFAULT '',
        updated TEXT DEFAULT ''
      );
      CREATE TABLE fixed_expenses (
        id TEXT PRIMARY KEY,
        libelle TEXT NOT NULL,
        pattern TEXT DEFAULT '',
        categorie TEXT DEFAULT '',
        type TEXT DEFAULT '',
        montant REAL NOT NULL,
        actif INTEGER DEFAULT 1,
        ordre INTEGER DEFAULT 0,
        created TEXT DEFAULT '',
        updated TEXT DEFAULT ''
      );
      CREATE TABLE bank_connections (
        id TEXT PRIMARY KEY,
        owner TEXT NOT NULL,
        provider TEXT NOT NULL,
        institution_id TEXT NOT NULL,
        institution_name TEXT NOT NULL,
        session_ref TEXT NOT NULL,
        secret_enc TEXT NOT NULL,
        status TEXT NOT NULL,
        consent_expires_at TEXT DEFAULT '',
        last_sync_at TEXT DEFAULT '',
        last_error TEXT DEFAULT '',
        created TEXT DEFAULT '',
        updated TEXT DEFAULT ''
      );
      CREATE TABLE bank_accounts (
        id TEXT PRIMARY KEY,
        connection TEXT NOT NULL,
        identification_hash TEXT NOT NULL,
        account_uid TEXT NOT NULL,
        iban_masked TEXT DEFAULT '',
        label TEXT NOT NULL,
        currency TEXT NOT NULL,
        sync_enabled INTEGER DEFAULT 1,
        import_from TEXT DEFAULT '',
        balance REAL,
        balance_at TEXT DEFAULT '',
        created TEXT DEFAULT '',
        updated TEXT DEFAULT ''
      );
      CREATE TABLE transactions (
        id TEXT PRIMARY KEY,
        date TEXT NOT NULL,
        mois TEXT NOT NULL,
        libelle_simplifie TEXT DEFAULT '',
        libelle_operation TEXT DEFAULT '',
        categorie TEXT DEFAULT '',
        type TEXT DEFAULT '',
        debit REAL DEFAULT 0,
        credit REAL DEFAULT 0,
        ignore_dashboard INTEGER DEFAULT 0,
        fixed_expense_id TEXT DEFAULT '',
        source TEXT DEFAULT '',
        external_id TEXT DEFAULT '',
        bank_account TEXT DEFAULT '',
        booking_date TEXT DEFAULT '',
        status TEXT DEFAULT '',
        raw_hash TEXT DEFAULT '',
        dedup_state TEXT DEFAULT '',
        created TEXT DEFAULT '',
        updated TEXT DEFAULT ''
      );
    `)

    pb.prepare(
      `INSERT INTO users (id, email, password, name, recovery_key, must_change_password, created, updated)
       VALUES ('u12345678901234', 'alice@example.com', ?, 'Alice', 'ABCD-EFGH-2345-6789', 0, '2026-01-01', '2026-01-01')`,
    ).run(bcryptHash)
    pb.prepare(
      `INSERT INTO categories (id, nom, types, couleur) VALUES ('cat123456789012', 'Alimentation', '["Essentielle"]', '#22c55e')`,
    ).run()
    pb.prepare(
      `INSERT INTO budget_types (id, nom, couleur, isSystem) VALUES ('bt1234567890123', 'Essentielle', '#3b82f6', 1)`,
    ).run()
    pb.prepare(
      `INSERT INTO categorization_rules (id, pattern, categorie, type) VALUES ('cr1234567890123', 'CARREFOUR', 'Alimentation', 'Essentielle')`,
    ).run()
    pb.prepare(
      `INSERT INTO budget_rules (id, revenus_theoriques, devise) VALUES ('br1234567890123', 4200, 'EUR')`,
    ).run()
    pb.prepare(
      `INSERT INTO fixed_expenses (id, libelle, montant, actif, ordre) VALUES ('fe1234567890123', 'Loyer', 950, 1, 1)`,
    ).run()
    pb.prepare(
      `INSERT INTO bank_connections (id, owner, provider, institution_id, institution_name, session_ref, secret_enc, status)
       VALUES ('bc1234567890123', 'u12345678901234', 'enablebanking', 'inst1', 'Banque Test', 'ref1', 'v1:enc', 'active')`,
    ).run()
    pb.prepare(
      `INSERT INTO bank_accounts (id, connection, identification_hash, account_uid, iban_masked, label, currency, sync_enabled)
       VALUES ('ba1234567890123', 'bc1234567890123', 'hash1', 'uid1', 'FR76****9999', 'Compte Courant', 'EUR', 1)`,
    ).run()
    pb.prepare(
      `INSERT INTO transactions (id, date, mois, libelle_simplifie, debit, credit, source, external_id, bank_account, booking_date, status, dedup_state)
       VALUES ('tx1234567890123', '15/12/2026', '12/2026', 'CARREFOUR', 54.2, 0, 'bank', 'ext-1', 'ba1234567890123', '2026-12-15', 'booked', 'none')`,
    ).run()
  } finally {
    pb.close()
  }
}

describe('Phase 5 — PocketBase data.db migration engine', () => {
  const tempDirs: string[] = []

  afterEach(() => {
    for (const dir of tempDirs) {
      fs.rmSync(dir, { recursive: true, force: true })
    }
    tempDirs.length = 0
  })

  it('migrates all PocketBase collections atomically, preserves IDs, hashes recovery_key, and enables transparent bcrypt -> scrypt login', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pillar-pb-mig-'))
    tempDirs.push(tmpDir)
    const pbPath = path.join(tmpDir, 'data.db')
    const bcryptHash = await bcrypt.hash('PocketBaseSecret1!', 4)
    createPocketBaseFixtureDb(pbPath, bcryptHash)

    const targetDb = openDatabase(':memory:')
    runMigrations(targetDb)

    const app = buildServer(parseConfig({}), { db: targetDb })
    await app.ready()

    try {
      const result = await migrateFromPocketBaseFile(targetDb, pbPath)
      expect(result.counts).toEqual({
        users: 1,
        categories: 1,
        budgetTypes: 1,
        categorizationRules: 1,
        budgetRules: 1,
        fixedExpenses: 1,
        bankConnections: 1,
        bankAccounts: 1,
        transactions: 1,
      })

      // Recovery key was hashed (never stored plaintext) and still works via /api/auth/recover
      const userRow = targetDb
        .prepare('SELECT id, recovery_key_hash, password_hash FROM users WHERE id = ?')
        .get('u12345678901234') as { id: string; recovery_key_hash: string; password_hash: string }
      expect(userRow.recovery_key_hash.startsWith('scrypt$')).toBe(true)
      expect(userRow.recovery_key_hash).not.toContain('ABCD-EFGH')

      // Login with original PocketBase password succeeds and transparently upgrades bcrypt -> scrypt
      const loginRes = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: 'alice@example.com', password: 'PocketBaseSecret1!' },
      })
      expect(loginRes.statusCode).toBe(200)
      expect(loginRes.json().user.id).toBe('u12345678901234')

      const afterLogin = targetDb
        .prepare('SELECT password_hash FROM users WHERE id = ?')
        .get('u12345678901234') as { password_hash: string }
      expect(afterLogin.password_hash.startsWith('scrypt$')).toBe(true)

      // Recovery key BF-u12345678901234-ABCD-EFGH-2345-6789 works
      const recoverRes = await app.inject({
        method: 'POST',
        url: '/api/auth/recover',
        payload: {
          recoveryKey: 'BF-u12345678901234-ABCD-EFGH-2345-6789',
          newPassword: 'RecoveredPassword9!',
        },
      })
      expect(recoverRes.statusCode).toBe(200)

      // Re-running migration on a non-empty database is refused
      await expect(migrateFromPocketBaseFile(targetDb, pbPath)).rejects.toThrow(
        /TARGET_DB_NOT_EMPTY/,
      )
    } finally {
      await app.close()
      targetDb.close()
    }
  })

  it('rejects HTTP upload migration when database already has users (409)', async () => {
    const targetDb = openDatabase(':memory:')
    runMigrations(targetDb)
    targetDb
      .prepare('INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)')
      .run('existing1234567', 'a@b.com', 'hash')

    const app = buildServer(parseConfig({}), { db: targetDb })
    await app.ready()
    try {
      const res = await app.inject({
        method: 'POST',
        url: '/api/migrate/pocketbase',
      })
      expect(res.statusCode).toBe(409)
    } finally {
      await app.close()
      targetDb.close()
    }
  })
})
