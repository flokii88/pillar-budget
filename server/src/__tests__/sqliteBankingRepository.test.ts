import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { openDatabase, type SqliteDatabase } from '../db/connection.js'
import { runMigrations } from '../db/migrations.js'
import { generateId } from '../db/id.js'
import { createSession } from '../auth/sessions.js'
import { SqliteBankingRepository } from '../db/sqliteBankingRepository.js'
import { buildServer } from '../server.js'
import { parseConfig } from '../config.js'
import type { BankProvider } from '../providers/bankProvider.js'

const VALID_HEX_KEY = 'b'.repeat(64)

function createMockProvider(): BankProvider {
  return {
    providerId: 'enablebanking',
    listInstitutions: async () => [
      { id: 'inst-1', name: 'Mock Bank', country: 'FR', maximumConsentValiditySeconds: 7776000 },
    ],
    startAuthorization: async () => ({
      url: 'https://bank.example.com/sca',
      authorizationId: 'auth-1',
    }),
    createSession: async () => ({
      sessionId: 'sess-ref-1',
      institutionName: 'Mock Bank',
      country: 'FR',
      consentExpiresAt: '2027-03-01T00:00:00.000Z',
      accounts: [
        {
          identificationHash: 'idhash-1',
          accountUid: 'uid-1',
          ibanMasked: 'FR76****1234',
          label: 'Compte Courant',
          currency: 'EUR',
        },
      ],
    }),
    closeSession: async () => {},
    fetchTransactions: async () => ({ transactions: [] }),
    verifyApplicationEnvironment: async () => {},
  }
}

describe('Phase 4 — SqliteBankingRepository & unified Fastify banking integration', () => {
  let db: SqliteDatabase
  let repo: SqliteBankingRepository
  let userId: string

  beforeEach(() => {
    db = openDatabase(':memory:')
    runMigrations(db)
    repo = new SqliteBankingRepository(db)
    userId = generateId()
    db.prepare('INSERT INTO users (id, email, password_hash, name) VALUES (?, ?, ?, ?)').run(
      userId,
      'owner@example.com',
      'hash',
      'Owner',
    )
  })

  afterEach(() => {
    db.close()
  })

  it('verifies opaque SQLite session tokens via verifyUserToken', async () => {
    const session = createSession(db, userId)
    const verified = await repo.verifyUserToken(session.token)
    expect(verified).toEqual({ id: userId, email: 'owner@example.com' })
    expect(await repo.verifyUserToken('invalid-token')).toBeNull()
  })

  it('upserts connection & accounts, renews consent updating account_uid, inserts transactions idempotently, and purges on delete', async () => {
    const first = await repo.upsertConnectionAndAccounts({
      ownerId: userId,
      provider: 'enablebanking',
      institutionId: 'inst-1',
      institutionName: 'Mock Bank',
      sessionRef: 'sess-1',
      secretEnc: 'v1:encrypted-secret',
      consentExpiresAt: '2027-01-01T00:00:00.000Z',
      accounts: [
        {
          identificationHash: 'hash-a',
          accountUid: 'uid-old',
          ibanMasked: 'FR76****1111',
          label: 'Compte Principal',
          currency: 'EUR',
        },
      ],
    })

    // Renewal with same owner + institution_id updates session_ref and account_uid without duplicating account
    const renewed = await repo.upsertConnectionAndAccounts({
      ownerId: userId,
      provider: 'enablebanking',
      institutionId: 'inst-1',
      institutionName: 'Mock Bank',
      sessionRef: 'sess-2',
      secretEnc: 'v1:encrypted-secret-2',
      consentExpiresAt: '2027-06-01T00:00:00.000Z',
      accounts: [
        {
          identificationHash: 'hash-a',
          accountUid: 'uid-new',
          ibanMasked: 'FR76****1111',
          label: 'Compte Principal',
          currency: 'EUR',
        },
      ],
    })
    expect(renewed.connectionId).toBe(first.connectionId)

    const connections = await repo.listConnectionsWithAccounts()
    expect(connections).toHaveLength(1)
    expect(connections[0]?.accounts).toHaveLength(1)
    expect(connections[0]?.accounts[0]?.account_uid).toBe('uid-new')
    const accountId = connections[0]!.accounts[0]!.id

    // Idempotent batch insert
    const txRecord = {
      date: '15/12/2026',
      mois: '12/2026',
      booking_date: '2026-12-15',
      libelle_simplifie: 'CB CARREFOUR',
      libelle_operation: 'CB CARREFOUR PARIS',
      categorie: 'Alimentation',
      type: 'Essentielle',
      debit: 42.5,
      credit: 0,
      debitCents: 4250,
      creditCents: 0,
      fixed_expense_id: '',
      source: 'bank' as const,
      external_id: 'entry-ref-001',
      bank_account: accountId,
      status: 'booked' as const,
      raw_hash: 'hash-tx-1',
      dedup_state: 'suggested' as const,
    }
    const inserted1 = await repo.insertTransactionsBatch([txRecord])
    const inserted2 = await repo.insertTransactionsBatch([txRecord])
    expect(inserted1).toBe(1)
    expect(inserted2).toBe(0)

    // Resolve dedup suggestion (keep_both)
    const existingTxs = await repo.listExistingTransactions()
    expect(existingTxs).toHaveLength(1)
    await repo.resolveDedupSuggestion(existingTxs[0]!.id!, 'keep_both')
    const afterKeep = await repo.listExistingTransactions()
    expect(afterKeep[0]?.dedup_state).toBe('none')

    // Delete connection with purgeTransactions=true removes bank transactions & accounts
    const purgeResult = await repo.deleteConnectionAndPurge(first.connectionId, {
      purgeTransactions: true,
    })
    expect(purgeResult.deletedTransactions).toBe(1)
    expect(await repo.listConnectionsWithAccounts()).toHaveLength(0)
    expect(await repo.listExistingTransactions()).toHaveLength(0)
  })

  it('authenticates /api/banking/* routes using HttpOnly pillar_session cookie and never exposes secret_enc', async () => {
    const config = parseConfig({
      BANKING_ENABLED: 'true',
      PUBLIC_BASE_URL: 'https://budget.example.com',
      BANKING_ENCRYPTION_KEY: VALID_HEX_KEY,
      ENABLE_BANKING_ENV: 'SANDBOX',
      ENABLE_BANKING_APP_ID: 'app-123',
      ENABLE_BANKING_PRIVATE_KEY_PATH: '/tmp/key.pem',
    })

    const app = buildServer(config, {
      db,
      provider: createMockProvider(),
    })
    await app.ready()

    try {
      // Unauthenticated -> 401
      const unauth = await app.inject({ method: 'GET', url: '/api/banking/connections' })
      expect(unauth.statusCode).toBe(401)

      // Seed a connection with secret_enc
      await repo.upsertConnectionAndAccounts({
        ownerId: userId,
        provider: 'enablebanking',
        institutionId: 'inst-1',
        institutionName: 'Mock Bank',
        sessionRef: 'super-secret-session-ref',
        secretEnc: 'super-secret-ciphertext',
        consentExpiresAt: '2027-06-01T00:00:00.000Z',
        accounts: [],
      })

      const session = createSession(db, userId)
      const res = await app.inject({
        method: 'GET',
        url: '/api/banking/connections',
        headers: { cookie: `pillar_session=${session.token}` },
      })
      expect(res.statusCode).toBe(200)
      const raw = res.body
      expect(raw).not.toContain('super-secret-ciphertext')
      expect(raw).not.toContain('super-secret-session-ref')
      expect(res.json().connections).toHaveLength(1)
    } finally {
      await app.close()
    }
  })
})
