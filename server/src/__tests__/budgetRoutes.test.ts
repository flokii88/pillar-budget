import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import Fastify, { type FastifyInstance } from 'fastify'
import cookie from '@fastify/cookie'
import rateLimit from '@fastify/rate-limit'
import { openDatabase, type SqliteDatabase } from '../db/connection.js'
import { runMigrations } from '../db/migrations.js'
import { registerAuthRoutes } from '../routes/auth.js'
import { registerBudgetRoutes } from '../routes/budget.js'

function extractCookie(header: string | string[] | undefined): string {
  const list = Array.isArray(header) ? header : header ? [header] : []
  const match = list.find((c) => c.startsWith('pillar_session='))
  return match ? (match.split(';')[0] ?? '') : ''
}

describe('Phase 3 — Budget CRUD REST API', () => {
  let db: SqliteDatabase
  let app: FastifyInstance
  let authCookie: string

  beforeEach(async () => {
    db = openDatabase(':memory:')
    runMigrations(db)
    app = Fastify({ logger: false, trustProxy: true })
    await app.register(cookie)
    await app.register(rateLimit, { global: false })
    await app.register(async (instance) => {
      await registerAuthRoutes(instance, { db })
      await registerBudgetRoutes(instance, { db })
    })
    await app.ready()

    const reg = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { email: 'user@example.com', password: 'Password123!' },
    })
    authCookie = extractCookie(reg.headers['set-cookie'])
  })

  afterEach(async () => {
    await app.close()
    db.close()
  })

  it('rejects unauthenticated access to budget routes with 401 while keeping /api/health public', async () => {
    const health = await app.inject({ method: 'GET', url: '/api/health' })
    expect(health.statusCode).toBe(200)
    expect(health.json().status).toBe('ok')

    const routes = [
      { method: 'GET' as const, url: '/api/transactions' },
      { method: 'GET' as const, url: '/api/fixed-expenses' },
      { method: 'GET' as const, url: '/api/budget-rules' },
      { method: 'GET' as const, url: '/api/categories' },
      { method: 'GET' as const, url: '/api/budget-types' },
      { method: 'GET' as const, url: '/api/categorization-rules' },
      { method: 'GET' as const, url: '/api/stats' },
    ]
    for (const r of routes) {
      const res = await app.inject({ method: r.method, url: r.url })
      expect(res.statusCode).toBe(401)
    }
  })

  it('performs full CRUD + batch + month filter on transactions', async () => {
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/transactions',
      headers: { cookie: authCookie },
      payload: {
        date: '15/12/2026',
        mois: '12/2026',
        libelle_simplifie: 'Boulangerie',
        categorie: 'Alimentation',
        type: 'Essentielle',
        debit: 12.5,
        credit: 0,
        source: 'manual',
      },
    })
    expect(createRes.statusCode).toBe(201)
    const created = createRes.json().item as { id: string; debit: number }
    expect(created.id).toHaveLength(15)
    expect(created.debit).toBe(12.5)

    // Batch insert
    const batchRes = await app.inject({
      method: 'POST',
      url: '/api/transactions/batch',
      headers: { cookie: authCookie },
      payload: {
        items: [
          { date: '01/11/2026', mois: '11/2026', libelle_simplifie: 'Loyer', debit: 900, source: 'csv' },
          { date: '20/12/2026', mois: '12/2026', libelle_simplifie: 'Salaire', credit: 2500, source: 'csv' },
        ],
      },
    })
    expect(batchRes.statusCode).toBe(201)
    expect(batchRes.json().items).toHaveLength(2)

    // Filter by month
    const decRes = await app.inject({
      method: 'GET',
      url: '/api/transactions?mois=12/2026',
      headers: { cookie: authCookie },
    })
    expect(decRes.statusCode).toBe(200)
    expect(decRes.json().items).toHaveLength(2)

    // Months list
    const monthsRes = await app.inject({
      method: 'GET',
      url: '/api/transactions/months',
      headers: { cookie: authCookie },
    })
    expect(monthsRes.statusCode).toBe(200)
    expect(monthsRes.json().months).toContain('12/2026')
    expect(monthsRes.json().months).toContain('11/2026')

    // Patch
    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/transactions/${created.id}`,
      headers: { cookie: authCookie },
      payload: { ignore_dashboard: true, categorie: 'Loisirs' },
    })
    expect(patchRes.statusCode).toBe(200)
    expect(patchRes.json().item.ignore_dashboard).toBe(true)
    expect(patchRes.json().item.categorie).toBe('Loisirs')

    // Delete
    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/transactions/${created.id}`,
      headers: { cookie: authCookie },
    })
    expect(delRes.statusCode).toBe(200)

    const allAfter = await app.inject({
      method: 'GET',
      url: '/api/transactions',
      headers: { cookie: authCookie },
    })
    expect(allAfter.json().items).toHaveLength(2)
  })

  it('manages categories, budget_types, categorization_rules, fixed_expenses, budget_rules, stats and reset', async () => {
    const catRes = await app.inject({
      method: 'POST',
      url: '/api/categories',
      headers: { cookie: authCookie },
      payload: { nom: 'Alimentation', types: ['Essentielle'], couleur: '#22c55e' },
    })
    expect(catRes.statusCode).toBe(201)
    expect(catRes.json().item.types).toEqual(['Essentielle'])

    // Duplicate category -> 409
    const dupCat = await app.inject({
      method: 'POST',
      url: '/api/categories',
      headers: { cookie: authCookie },
      payload: { nom: 'Alimentation', types: ['Essentielle'], couleur: '#22c55e' },
    })
    expect(dupCat.statusCode).toBe(409)

    // Budget type
    const btRes = await app.inject({
      method: 'POST',
      url: '/api/budget-types',
      headers: { cookie: authCookie },
      payload: { nom: 'Essentielle', couleur: '#3b82f6', isSystem: true },
    })
    expect(btRes.statusCode).toBe(201)
    expect(btRes.json().item.isSystem).toBe(true)

    // Categorization rule
    const ruleRes = await app.inject({
      method: 'POST',
      url: '/api/categorization-rules',
      headers: { cookie: authCookie },
      payload: { pattern: 'CARREFOUR', categorie: 'Alimentation', type: 'Essentielle' },
    })
    expect(ruleRes.statusCode).toBe(201)

    // Fixed expense
    const feRes = await app.inject({
      method: 'POST',
      url: '/api/fixed-expenses',
      headers: { cookie: authCookie },
      payload: { libelle: 'Internet', montant: 39.99, actif: true, ordre: 1 },
    })
    expect(feRes.statusCode).toBe(201)

    // Budget rules singleton upsert
    const brRes1 = await app.inject({
      method: 'PUT',
      url: '/api/budget-rules',
      headers: { cookie: authCookie },
      payload: {
        revenus_theoriques: 4000,
        taux_essentielle: 50,
        taux_loisirs: 30,
        taux_epargne: 20,
        ventilation_epargne: [{ nom: 'Livret A', pourcentage: 100 }],
        fixed_match_tolerance: 5,
        devise: 'EUR',
      },
    })
    expect(brRes1.statusCode).toBe(200)
    const brId = brRes1.json().item.id as string

    const brRes2 = await app.inject({
      method: 'PUT',
      url: '/api/budget-rules',
      headers: { cookie: authCookie },
      payload: { revenus_theoriques: 4500 },
    })
    expect(brRes2.statusCode).toBe(200)
    expect(brRes2.json().item.id).toBe(brId)
    expect(brRes2.json().item.revenus_theoriques).toBe(4500)

    // Stats
    const statsRes = await app.inject({
      method: 'GET',
      url: '/api/stats',
      headers: { cookie: authCookie },
    })
    expect(statsRes.statusCode).toBe(200)
    expect(statsRes.json().counts).toEqual({
      transactions: 0,
      fixedExpenses: 1,
      categories: 1,
      types: 1,
      rules: 1,
      budgetRules: 1,
    })

    // Reset config
    const resetRes = await app.inject({
      method: 'POST',
      url: '/api/reset',
      headers: { cookie: authCookie },
      payload: { scope: 'config' },
    })
    expect(resetRes.statusCode).toBe(200)

    const statsAfter = await app.inject({
      method: 'GET',
      url: '/api/stats',
      headers: { cookie: authCookie },
    })
    expect(statsAfter.json().counts.categories).toBe(0)
    expect(statsAfter.json().counts.fixedExpenses).toBe(0)
  })
})
