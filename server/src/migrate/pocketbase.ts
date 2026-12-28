import fs from 'node:fs'
import Database from 'better-sqlite3'
import type { SqliteDatabase } from '../db/connection.js'
import { hashSecret } from '../auth/password.js'

export interface PocketBaseMigrationCounts {
  users: number
  categories: number
  budgetTypes: number
  categorizationRules: number
  budgetRules: number
  fixedExpenses: number
  bankConnections: number
  bankAccounts: number
  transactions: number
}

export interface PocketBaseMigrationResult {
  counts: PocketBaseMigrationCounts
}

function tableExists(db: Database.Database, tableName: string): boolean {
  const row = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(tableName) as { name: string } | undefined
  return row !== undefined
}

function getTableColumns(db: Database.Database, tableName: string): Set<string> {
  const rows = db.prepare(`PRAGMA table_info(${tableName})`).all() as Array<{ name: string }>
  return new Set(rows.map((r) => r.name))
}

function str(val: unknown): string {
  return typeof val === 'string' ? val : val == null ? '' : String(val)
}

function num(val: unknown, fallback = 0): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val
  if (typeof val === 'string' && val.trim() !== '') {
    const n = Number(val)
    if (Number.isFinite(n)) return n
  }
  return fallback
}

function boolInt(val: unknown, fallback = 0): number {
  if (typeof val === 'boolean') return val ? 1 : 0
  if (typeof val === 'number') return val !== 0 ? 1 : 0
  if (typeof val === 'string') return val === '1' || val.toLowerCase() === 'true' ? 1 : 0
  return fallback
}

function jsonText(val: unknown, fallback: string): string {
  if (typeof val === 'string') {
    const trimmed = val.trim()
    return trimmed.length > 0 ? trimmed : fallback
  }
  if (val != null) {
    return JSON.stringify(val)
  }
  return fallback
}

export async function migrateFromPocketBaseFile(
  targetDb: SqliteDatabase,
  pbDataDbPath: string,
): Promise<PocketBaseMigrationResult> {
  // Refuse to overwrite a database that already has users
  const existingUsers = targetDb.prepare('SELECT COUNT(id) AS c FROM users').get() as { c: number }
  if (existingUsers.c > 0) {
    throw new Error('TARGET_DB_NOT_EMPTY: Target database already contains users')
  }

  // eslint-disable-next-line security/detect-non-literal-fs-filename
  if (!fs.existsSync(pbDataDbPath)) {
    throw new Error(`PocketBase database file not found: ${pbDataDbPath}`)
  }

  const pb = new Database(pbDataDbPath, { readonly: true, fileMustExist: true })
  try {
    const integrity = pb.pragma('integrity_check', { simple: true })
    if (integrity !== 'ok') {
      throw new Error(`PocketBase database failed integrity check: ${String(integrity)}`)
    }
    if (!tableExists(pb, 'users')) {
      throw new Error('INVALID_POCKETBASE_DB: Missing users table')
    }

    const rawUsers = pb.prepare('SELECT * FROM users').all() as Array<Record<string, unknown>>
    const preparedUsers: Array<{
      id: string
      email: string
      password_hash: string
      name: string
      recovery_key_hash: string
      must_change_password: number
      created: string
      updated: string
    }> = []

    const now = new Date().toISOString()
    for (const u of rawUsers) {
      const id = str(u['id'])
      const email = str(u['email']).trim().toLowerCase()
      const passwordHash = str(u['password'])
      if (!id || !email || !passwordHash) continue
      const rawRecovery = str(u['recovery_key']).trim().toUpperCase()
      const recoveryHash = rawRecovery ? await hashSecret(rawRecovery) : ''
      preparedUsers.push({
        id,
        email,
        password_hash: passwordHash,
        name: str(u['name']),
        recovery_key_hash: recoveryHash,
        must_change_password: boolInt(u['must_change_password'], 0),
        created: str(u['created']) || now,
        updated: str(u['updated']) || now,
      })
    }

    const readAll = (table: string): Array<Record<string, unknown>> =>
      tableExists(pb, table)
        ? (pb.prepare(`SELECT * FROM ${table}`).all() as Array<Record<string, unknown>>)
        : []

    const rawCategories = readAll('categories')
    const rawBudgetTypes = readAll('budget_types')
    const rawRules = readAll('categorization_rules')
    const rawBudgetRules = readAll('budget_rules')
    const rawFixedExpenses = readAll('fixed_expenses')
    const rawBankConnections = readAll('bank_connections')
    const rawBankAccounts = readAll('bank_accounts')
    const rawTransactions = readAll('transactions')
    const txCols = tableExists(pb, 'transactions') ? getTableColumns(pb, 'transactions') : new Set<string>()

    const counts: PocketBaseMigrationCounts = {
      users: 0,
      categories: 0,
      budgetTypes: 0,
      categorizationRules: 0,
      budgetRules: 0,
      fixedExpenses: 0,
      bankConnections: 0,
      bankAccounts: 0,
      transactions: 0,
    }

    const applyAll = targetDb.transaction(() => {
      // Atomic TOCTOU-safe re-check inside transaction
      const countInsideTx = targetDb.prepare('SELECT COUNT(id) AS c FROM users').get() as {
        c: number
      }
      if (countInsideTx.c > 0) {
        throw new Error('TARGET_DB_NOT_EMPTY: Target database already contains users')
      }

      const insertUser = targetDb.prepare(
        `INSERT INTO users (id, email, password_hash, name, recovery_key_hash, must_change_password, created, updated)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      for (const u of preparedUsers) {
        insertUser.run(
          u.id,
          u.email,
          u.password_hash,
          u.name,
          u.recovery_key_hash,
          u.must_change_password,
          u.created,
          u.updated,
        )
        counts.users++
      }

      const insertCategory = targetDb.prepare(
        `INSERT OR IGNORE INTO categories (id, nom, types, couleur, created, updated)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      for (const c of rawCategories) {
        const res = insertCategory.run(
          str(c['id']),
          str(c['nom']),
          jsonText(c['types'], '[]'),
          str(c['couleur']),
          str(c['created']) || now,
          str(c['updated']) || now,
        )
        counts.categories += res.changes
      }

      const insertBudgetType = targetDb.prepare(
        `INSERT OR IGNORE INTO budget_types (id, nom, couleur, isSystem, created, updated)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      for (const bt of rawBudgetTypes) {
        const res = insertBudgetType.run(
          str(bt['id']),
          str(bt['nom']),
          str(bt['couleur']),
          boolInt(bt['isSystem'], 0),
          str(bt['created']) || now,
          str(bt['updated']) || now,
        )
        counts.budgetTypes += res.changes
      }

      const insertRule = targetDb.prepare(
        `INSERT OR IGNORE INTO categorization_rules (id, pattern, categorie, type, created, updated)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      for (const r of rawRules) {
        const res = insertRule.run(
          str(r['id']),
          str(r['pattern']),
          str(r['categorie']),
          str(r['type']),
          str(r['created']) || now,
          str(r['updated']) || now,
        )
        counts.categorizationRules += res.changes
      }

      const insertBudgetRules = targetDb.prepare(
        `INSERT OR IGNORE INTO budget_rules (
          id, revenus_theoriques, taux_essentielle, taux_loisirs, taux_epargne,
          ventilation_epargne, fixed_match_tolerance, devise, created, updated
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      for (const br of rawBudgetRules) {
        const res = insertBudgetRules.run(
          str(br['id']),
          num(br['revenus_theoriques'], 0),
          num(br['taux_essentielle'], 50),
          num(br['taux_loisirs'], 30),
          num(br['taux_epargne'], 20),
          jsonText(br['ventilation_epargne'], '[]'),
          num(br['fixed_match_tolerance'], 5),
          str(br['devise']) || 'EUR',
          str(br['created']) || now,
          str(br['updated']) || now,
        )
        counts.budgetRules += res.changes
      }

      const insertFixed = targetDb.prepare(
        `INSERT OR IGNORE INTO fixed_expenses (
          id, libelle, pattern, categorie, type, montant, actif, ordre, created, updated
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      for (const fe of rawFixedExpenses) {
        const res = insertFixed.run(
          str(fe['id']),
          str(fe['libelle']),
          str(fe['pattern']),
          str(fe['categorie']),
          str(fe['type']),
          num(fe['montant'], 0),
          boolInt(fe['actif'], 1),
          Math.trunc(num(fe['ordre'], 0)),
          str(fe['created']) || now,
          str(fe['updated']) || now,
        )
        counts.fixedExpenses += res.changes
      }

      const validUserIds = new Set(preparedUsers.map((u) => u.id))
      const insertConn = targetDb.prepare(
        `INSERT OR IGNORE INTO bank_connections (
          id, owner, provider, institution_id, institution_name, session_ref,
          secret_enc, status, consent_expires_at, last_sync_at, last_error, created, updated
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      const migratedConnIds = new Set<string>()
      for (const bc of rawBankConnections) {
        const owner = str(bc['owner'])
        if (!validUserIds.has(owner)) continue
        const connId = str(bc['id'])
        const res = insertConn.run(
          connId,
          owner,
          str(bc['provider']) || 'enablebanking',
          str(bc['institution_id']),
          str(bc['institution_name']),
          str(bc['session_ref']),
          str(bc['secret_enc']),
          str(bc['status']) || 'active',
          str(bc['consent_expires_at']) || null,
          str(bc['last_sync_at']) || null,
          str(bc['last_error']),
          str(bc['created']) || now,
          str(bc['updated']) || now,
        )
        if (res.changes > 0) {
          migratedConnIds.add(connId)
          counts.bankConnections += res.changes
        }
      }

      const insertAcc = targetDb.prepare(
        `INSERT OR IGNORE INTO bank_accounts (
          id, connection, identification_hash, account_uid, iban_masked, label,
          currency, sync_enabled, import_from, balance, balance_at, created, updated
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      for (const ba of rawBankAccounts) {
        const connId = str(ba['connection'])
        if (!migratedConnIds.has(connId)) continue
        const balanceRaw = ba['balance']
        const balance =
          balanceRaw === null || balanceRaw === undefined || balanceRaw === ''
            ? null
            : num(balanceRaw, 0)
        const res = insertAcc.run(
          str(ba['id']),
          connId,
          str(ba['identification_hash']),
          str(ba['account_uid']),
          str(ba['iban_masked']),
          str(ba['label']),
          str(ba['currency']) || 'EUR',
          boolInt(ba['sync_enabled'], 1),
          str(ba['import_from']) || null,
          balance,
          str(ba['balance_at']) || null,
          str(ba['created']) || now,
          str(ba['updated']) || now,
        )
        counts.bankAccounts += res.changes
      }

      const insertTx = targetDb.prepare(
        `INSERT OR IGNORE INTO transactions (
          id, date, mois, libelle_simplifie, libelle_operation, categorie, type,
          debit, credit, ignore_dashboard, fixed_expense_id, source, external_id,
          bank_account, booking_date, status, raw_hash, dedup_state, created, updated
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      for (const tx of rawTransactions) {
        const rawSource = txCols.has('source') ? str(tx['source']) : ''
        const source =
          rawSource === 'csv' || rawSource === 'manual' || rawSource === 'bank' ? rawSource : ''
        const rawStatus = txCols.has('status') ? str(tx['status']) : ''
        const status = rawStatus === 'booked' || rawStatus === 'pending' ? rawStatus : ''
        const rawDedup = txCols.has('dedup_state') ? str(tx['dedup_state']) : ''
        const dedupState =
          rawDedup === 'none' || rawDedup === 'suggested' || rawDedup === 'merged' ? rawDedup : ''

        const res = insertTx.run(
          str(tx['id']),
          str(tx['date']),
          str(tx['mois']),
          str(tx['libelle_simplifie']),
          str(tx['libelle_operation']),
          str(tx['categorie']),
          str(tx['type']),
          num(tx['debit'], 0),
          num(tx['credit'], 0),
          boolInt(tx['ignore_dashboard'], 0),
          str(tx['fixed_expense_id']),
          source,
          txCols.has('external_id') ? str(tx['external_id']) : '',
          txCols.has('bank_account') ? str(tx['bank_account']) : '',
          txCols.has('booking_date') ? str(tx['booking_date']) : '',
          status,
          txCols.has('raw_hash') ? str(tx['raw_hash']) : '',
          dedupState,
          str(tx['created']) || now,
          str(tx['updated']) || now,
        )
        counts.transactions += res.changes
      }
    })

    applyAll()
    return { counts }
  } finally {
    pb.close()
  }
}
