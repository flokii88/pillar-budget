import type { SqliteDatabase } from './connection.js'
import { generateId } from './id.js'
import { validateSession } from '../auth/sessions.js'
import type {
  AuthenticatedUser,
  BankAccountRecord,
  BankConnectionRecord,
  PocketBaseServiceClient,
  UpsertConnectionInput,
} from '../pocketbaseClient.js'
import type { ConsentStatus, StoredTransactionRecord } from '../sync/transactionSync.js'
import type {
  BudgetCategoryLike,
  CategorizationRuleLike,
  FixedExpenseLike,
} from '../sync/reconciliation.js'

interface ConnectionRow {
  id: string
  owner: string
  provider: string
  institution_id: string
  institution_name: string
  session_ref: string
  secret_enc: string
  status: 'active' | 'expiring' | 'expired' | 'error' | 'revoked'
  consent_expires_at: string | null
  last_sync_at: string | null
  last_error: string
}

interface AccountRow {
  id: string
  connection: string
  identification_hash: string
  account_uid: string
  iban_masked: string
  label: string
  currency: string
  sync_enabled: number
  import_from: string | null
  balance: number | null
  balance_at: string | null
}

function mapAccount(row: AccountRow): BankAccountRecord {
  return {
    id: row.id,
    connection: row.connection,
    identification_hash: row.identification_hash,
    account_uid: row.account_uid,
    iban_masked: row.iban_masked,
    label: row.label,
    currency: row.currency,
    sync_enabled: row.sync_enabled !== 0,
    import_from: row.import_from ?? '',
    balance: row.balance ?? undefined,
    balance_at: row.balance_at ?? undefined,
  }
}

export class SqliteBankingRepository implements PocketBaseServiceClient {
  private readonly db: SqliteDatabase

  constructor(db: SqliteDatabase) {
    this.db = db
  }

  async verifyUserToken(token: string): Promise<AuthenticatedUser | null> {
    const user = validateSession(this.db, token)
    if (!user) return null
    return { id: user.id, email: user.email }
  }

  async upsertConnectionAndAccounts(
    input: UpsertConnectionInput,
  ): Promise<{ connectionId: string }> {
    const now = new Date().toISOString()

    const run = this.db.transaction(() => {
      const existing = this.db
        .prepare(
          `SELECT id FROM bank_connections
           WHERE session_ref = ? OR (owner = ? AND institution_id = ?)
           LIMIT 1`,
        )
        .get(input.sessionRef, input.ownerId, input.institutionId) as { id: string } | undefined

      let connectionId: string
      if (existing) {
        connectionId = existing.id
        this.db
          .prepare(
            `UPDATE bank_connections
             SET session_ref = ?, secret_enc = ?, consent_expires_at = ?,
                 institution_name = ?, status = 'active', last_error = '', updated = ?
             WHERE id = ?`,
          )
          .run(
            input.sessionRef,
            input.secretEnc,
            input.consentExpiresAt,
            input.institutionName,
            now,
            connectionId,
          )
      } else {
        connectionId = generateId()
        this.db
          .prepare(
            `INSERT INTO bank_connections (
              id, owner, provider, institution_id, institution_name,
              session_ref, secret_enc, status, consent_expires_at, last_error, created, updated
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, '', ?, ?)`,
          )
          .run(
            connectionId,
            input.ownerId,
            input.provider,
            input.institutionId,
            input.institutionName,
            input.sessionRef,
            input.secretEnc,
            input.consentExpiresAt,
            now,
            now,
          )
      }

      const findAccount = this.db.prepare(
        'SELECT id FROM bank_accounts WHERE connection = ? AND identification_hash = ?',
      )
      const updateAccount = this.db.prepare(
        `UPDATE bank_accounts
         SET account_uid = ?, iban_masked = ?, label = ?, currency = ?, updated = ?
         WHERE id = ?`,
      )
      const insertAccount = this.db.prepare(
        `INSERT INTO bank_accounts (
          id, connection, identification_hash, account_uid, iban_masked,
          label, currency, sync_enabled, created, updated
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      )

      for (const acc of input.accounts) {
        const existingAcc = findAccount.get(connectionId, acc.identificationHash) as
          | { id: string }
          | undefined
        if (existingAcc) {
          updateAccount.run(
            acc.accountUid,
            acc.ibanMasked ?? '',
            acc.label,
            acc.currency,
            now,
            existingAcc.id,
          )
        } else {
          insertAccount.run(
            generateId(),
            connectionId,
            acc.identificationHash,
            acc.accountUid,
            acc.ibanMasked ?? '',
            acc.label,
            acc.currency,
            now,
            now,
          )
        }
      }

      return connectionId
    })

    return { connectionId: run() }
  }

  async listConnectionsWithAccounts(): Promise<BankConnectionRecord[]> {
    const connRows = this.db
      .prepare('SELECT * FROM bank_connections ORDER BY created ASC')
      .all() as ConnectionRow[]
    const accRows = this.db
      .prepare('SELECT * FROM bank_accounts ORDER BY created ASC')
      .all() as AccountRow[]

    const accountsByConn = new Map<string, BankAccountRecord[]>()
    for (const acc of accRows) {
      const list = accountsByConn.get(acc.connection) ?? []
      list.push(mapAccount(acc))
      accountsByConn.set(acc.connection, list)
    }

    return connRows.map((c) => ({
      id: c.id,
      owner: c.owner,
      provider: c.provider,
      institution_id: c.institution_id,
      institution_name: c.institution_name,
      session_ref: c.session_ref,
      secret_enc: c.secret_enc,
      status: c.status,
      consent_expires_at: c.consent_expires_at ?? '',
      last_sync_at: c.last_sync_at ?? '',
      last_error: c.last_error,
      accounts: accountsByConn.get(c.id) ?? [],
    }))
  }

  async getConnectionById(connectionId: string): Promise<BankConnectionRecord | null> {
    const conn = this.db
      .prepare('SELECT * FROM bank_connections WHERE id = ?')
      .get(connectionId) as ConnectionRow | undefined
    if (!conn) return null

    const accRows = this.db
      .prepare('SELECT * FROM bank_accounts WHERE connection = ? ORDER BY created ASC')
      .all(connectionId) as AccountRow[]

    return {
      id: conn.id,
      owner: conn.owner,
      provider: conn.provider,
      institution_id: conn.institution_id,
      institution_name: conn.institution_name,
      session_ref: conn.session_ref,
      secret_enc: conn.secret_enc,
      status: conn.status,
      consent_expires_at: conn.consent_expires_at ?? '',
      last_sync_at: conn.last_sync_at ?? '',
      last_error: conn.last_error,
      accounts: accRows.map(mapAccount),
    }
  }

  async listExistingTransactions(): Promise<StoredTransactionRecord[]> {
    const rows = this.db.prepare('SELECT * FROM transactions').all() as Array<{
      id: string
      date: string
      mois: string
      booking_date: string
      libelle_simplifie: string
      libelle_operation: string
      categorie: string
      type: string
      debit: number
      credit: number
      ignore_dashboard: number
      fixed_expense_id: string
      source: string
      external_id: string
      bank_account: string
      status: string
      raw_hash: string
      dedup_state: string
    }>

    return rows.map((r) => ({
      id: r.id,
      date: r.date,
      mois: r.mois,
      booking_date: r.booking_date,
      libelle_simplifie: r.libelle_simplifie,
      libelle_operation: r.libelle_operation,
      categorie: r.categorie,
      type: r.type,
      debit: r.debit,
      credit: r.credit,
      debitCents: Math.round(r.debit * 100),
      creditCents: Math.round(r.credit * 100),
      fixed_expense_id: r.fixed_expense_id,
      source: (r.source === 'csv' || r.source === 'manual' || r.source === 'bank'
        ? r.source
        : 'csv') as 'csv' | 'manual' | 'bank',
      external_id: r.external_id,
      bank_account: r.bank_account,
      status: (r.status === 'pending' ? 'pending' : 'booked') as 'booked' | 'pending',
      raw_hash: r.raw_hash,
      dedup_state: (r.dedup_state === 'suggested' || r.dedup_state === 'merged'
        ? r.dedup_state
        : 'none') as 'none' | 'suggested' | 'merged',
    }))
  }

  async listCategorizationContext(): Promise<{
    rules: CategorizationRuleLike[]
    categories: BudgetCategoryLike[]
    fixedExpenses: FixedExpenseLike[]
  }> {
    const rules = this.db
      .prepare('SELECT pattern, categorie, type FROM categorization_rules')
      .all() as CategorizationRuleLike[]

    const catRows = this.db.prepare('SELECT nom, types FROM categories').all() as Array<{
      nom: string
      types: string
    }>
    const categories: BudgetCategoryLike[] = catRows.map((c) => {
      let parsed: string[] = []
      try {
        const raw = JSON.parse(c.types) as unknown
        if (Array.isArray(raw)) {
          parsed = raw.filter((v): v is string => typeof v === 'string')
        }
      } catch {
        parsed = []
      }
      return { nom: c.nom, types: parsed }
    })

    const feRows = this.db
      .prepare('SELECT id, libelle, pattern, categorie, type, montant, actif FROM fixed_expenses')
      .all() as Array<{
      id: string
      libelle: string
      pattern: string
      categorie: string
      type: string
      montant: number
      actif: number
    }>
    const fixedExpenses: FixedExpenseLike[] = feRows.map((f) => ({
      id: f.id,
      libelle: f.libelle,
      pattern: f.pattern,
      categorie: f.categorie,
      type: f.type,
      montant: f.montant,
      actif: f.actif !== 0,
    }))

    return { rules, categories, fixedExpenses }
  }

  async insertTransactionsBatch(records: readonly StoredTransactionRecord[]): Promise<number> {
    const stmt = this.db.prepare(
      `INSERT OR IGNORE INTO transactions (
        id, date, mois, booking_date, libelle_simplifie, libelle_operation,
        categorie, type, debit, credit, ignore_dashboard, fixed_expense_id,
        source, external_id, bank_account, status, raw_hash, dedup_state, created, updated
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )

    const run = this.db.transaction((items: readonly StoredTransactionRecord[]) => {
      const now = new Date().toISOString()
      let inserted = 0
      for (const rec of items) {
        const res = stmt.run(
          rec.id ?? generateId(),
          rec.date,
          rec.mois,
          rec.booking_date ?? '',
          rec.libelle_simplifie,
          rec.libelle_operation,
          rec.categorie,
          rec.type,
          rec.debit,
          rec.credit,
          0,
          rec.fixed_expense_id ?? '',
          rec.source,
          rec.external_id,
          rec.bank_account,
          rec.status,
          rec.raw_hash,
          rec.dedup_state,
          now,
          now,
        )
        inserted += res.changes
      }
      return inserted
    })

    return run(records)
  }

  async updateConnectionSyncMeta(
    connectionId: string,
    patch: { status?: ConsentStatus | 'error' | 'revoked'; last_sync_at?: string; last_error?: string },
  ): Promise<void> {
    const existing = this.db
      .prepare('SELECT status, last_sync_at, last_error FROM bank_connections WHERE id = ?')
      .get(connectionId) as
      | { status: string; last_sync_at: string | null; last_error: string }
      | undefined
    if (!existing) return

    this.db
      .prepare(
        'UPDATE bank_connections SET status = ?, last_sync_at = ?, last_error = ?, updated = ? WHERE id = ?',
      )
      .run(
        patch.status ?? existing.status,
        patch.last_sync_at ?? existing.last_sync_at,
        patch.last_error ?? existing.last_error,
        new Date().toISOString(),
        connectionId,
      )
  }

  async updateAccountSettings(
    accountId: string,
    patch: { sync_enabled?: boolean; import_from?: string },
  ): Promise<void> {
    const existing = this.db
      .prepare('SELECT sync_enabled, import_from FROM bank_accounts WHERE id = ?')
      .get(accountId) as { sync_enabled: number; import_from: string | null } | undefined
    if (!existing) return

    this.db
      .prepare(
        'UPDATE bank_accounts SET sync_enabled = ?, import_from = ?, updated = ? WHERE id = ?',
      )
      .run(
        patch.sync_enabled !== undefined ? (patch.sync_enabled ? 1 : 0) : existing.sync_enabled,
        patch.import_from !== undefined ? patch.import_from : existing.import_from,
        new Date().toISOString(),
        accountId,
      )
  }

  async deleteConnectionAndPurge(
    connectionId: string,
    options: { purgeTransactions: boolean },
  ): Promise<{ deletedTransactions: number }> {
    const run = this.db.transaction(() => {
      let deletedTransactions = 0
      if (options.purgeTransactions) {
        const res = this.db
          .prepare(
            `DELETE FROM transactions
             WHERE bank_account IN (SELECT id FROM bank_accounts WHERE connection = ?)`,
          )
          .run(connectionId)
        deletedTransactions = res.changes
      }
      this.db.prepare('DELETE FROM bank_connections WHERE id = ?').run(connectionId)
      return deletedTransactions
    })

    return { deletedTransactions: run() }
  }

  async resolveDedupSuggestion(
    transactionId: string,
    action: 'merge' | 'keep_both',
  ): Promise<void> {
    if (action === 'merge') {
      this.db.prepare('DELETE FROM transactions WHERE id = ?').run(transactionId)
      return
    }
    this.db
      .prepare("UPDATE transactions SET dedup_state = 'none', updated = ? WHERE id = ?")
      .run(new Date().toISOString(), transactionId)
  }

  async ensureBankingSchema(): Promise<void> {
    // Handled by SQLite versioned migrations on startup
  }
}
