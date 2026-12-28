import fs from 'node:fs'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { SqliteDatabase } from '../db/connection.js'
import { generateId } from '../db/id.js'
import { createRequireAuth } from '../auth/middleware.js'
import { createTempBackupFile } from '../backup/backupService.js'

const TransactionCreateSchema = z.object({
  date: z.string().min(1).max(32),
  mois: z.string().min(1).max(16),
  libelle_simplifie: z.string().max(500).optional().default(''),
  libelle_operation: z.string().max(1000).optional().default(''),
  categorie: z.string().max(255).optional().default(''),
  type: z.string().max(255).optional().default(''),
  debit: z.number().finite().optional().default(0),
  credit: z.number().finite().optional().default(0),
  ignore_dashboard: z.boolean().optional().default(false),
  fixed_expense_id: z.string().max(64).optional().default(''),
  source: z.enum(['', 'csv', 'manual', 'bank']).optional().default(''),
  external_id: z.string().max(255).optional().default(''),
  bank_account: z.string().max(64).optional().default(''),
  booking_date: z.string().max(32).optional().default(''),
  status: z.enum(['', 'booked', 'pending']).optional().default(''),
  raw_hash: z.string().max(128).optional().default(''),
  dedup_state: z.enum(['', 'none', 'suggested', 'merged']).optional().default(''),
})

const TransactionPatchSchema = TransactionCreateSchema.partial()

const FixedExpenseCreateSchema = z.object({
  libelle: z.string().min(1).max(255),
  pattern: z.string().max(255).optional().default(''),
  categorie: z.string().max(255).optional().default(''),
  type: z.string().max(255).optional().default(''),
  montant: z.number().finite(),
  actif: z.boolean().optional().default(true),
  ordre: z.number().int().optional().default(0),
})

const FixedExpensePatchSchema = FixedExpenseCreateSchema.partial()

const BudgetRulesUpsertSchema = z.object({
  revenus_theoriques: z.number().finite().optional(),
  taux_essentielle: z.number().finite().optional(),
  taux_loisirs: z.number().finite().optional(),
  taux_epargne: z.number().finite().optional(),
  ventilation_epargne: z.unknown().optional(),
  fixed_match_tolerance: z.number().finite().min(0).optional(),
  devise: z.string().max(16).optional(),
})

const CategoryCreateSchema = z.object({
  nom: z.string().trim().min(1).max(255),
  types: z.array(z.string()).optional().default([]),
  couleur: z.string().max(64).optional().default(''),
})

const CategoryPatchSchema = CategoryCreateSchema.partial()

const BudgetTypeCreateSchema = z.object({
  nom: z.string().trim().min(1).max(255),
  couleur: z.string().max(64).optional().default(''),
  isSystem: z.boolean().optional().default(false),
})

const BudgetTypePatchSchema = BudgetTypeCreateSchema.partial()

const CategorizationRuleCreateSchema = z.object({
  pattern: z.string().trim().min(1).max(255),
  categorie: z.string().trim().min(1).max(255),
  type: z.string().max(255).optional().default(''),
})

const CategorizationRulePatchSchema = CategorizationRuleCreateSchema.partial()

const IdParamSchema = z.object({ id: z.string().min(1).max(64) })

function parseJsonSafe<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function isUniqueConstraintError(err: unknown): boolean {
  return err instanceof Error && err.message.includes('UNIQUE constraint failed')
}

interface TransactionRow {
  id: string
  date: string
  mois: string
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
  booking_date: string
  status: string
  raw_hash: string
  dedup_state: string
  created: string
  updated: string
}

function mapTransaction(row: TransactionRow) {
  return {
    id: row.id,
    date: row.date,
    mois: row.mois,
    libelle_simplifie: row.libelle_simplifie,
    libelle_operation: row.libelle_operation,
    categorie: row.categorie,
    type: row.type,
    debit: row.debit,
    credit: row.credit,
    ignore_dashboard: row.ignore_dashboard !== 0,
    fixed_expense_id: row.fixed_expense_id,
    ...(row.source ? { source: row.source } : {}),
    ...(row.external_id ? { external_id: row.external_id } : {}),
    ...(row.bank_account ? { bank_account: row.bank_account } : {}),
    ...(row.booking_date ? { booking_date: row.booking_date } : {}),
    ...(row.status ? { status: row.status } : {}),
    ...(row.raw_hash ? { raw_hash: row.raw_hash } : {}),
    ...(row.dedup_state ? { dedup_state: row.dedup_state } : {}),
    created: row.created,
    updated: row.updated,
  }
}

interface FixedExpenseRow {
  id: string
  libelle: string
  pattern: string
  categorie: string
  type: string
  montant: number
  actif: number
  ordre: number
  created: string
  updated: string
}

function mapFixedExpense(row: FixedExpenseRow) {
  return {
    id: row.id,
    libelle: row.libelle,
    pattern: row.pattern,
    categorie: row.categorie,
    type: row.type,
    montant: row.montant,
    actif: row.actif !== 0,
    ordre: row.ordre,
    created: row.created,
    updated: row.updated,
  }
}

interface BudgetRulesRow {
  id: string
  revenus_theoriques: number
  taux_essentielle: number
  taux_loisirs: number
  taux_epargne: number
  ventilation_epargne: string
  fixed_match_tolerance: number
  devise: string
  created: string
  updated: string
}

function mapBudgetRules(row: BudgetRulesRow) {
  return {
    id: row.id,
    revenus_theoriques: row.revenus_theoriques,
    taux_essentielle: row.taux_essentielle,
    taux_loisirs: row.taux_loisirs,
    taux_epargne: row.taux_epargne,
    ventilation_epargne: parseJsonSafe<unknown[]>(row.ventilation_epargne, []),
    fixed_match_tolerance: row.fixed_match_tolerance,
    devise: row.devise,
    created: row.created,
    updated: row.updated,
  }
}

interface CategoryRow {
  id: string
  nom: string
  types: string
  couleur: string
  created: string
  updated: string
}

function mapCategory(row: CategoryRow) {
  return {
    id: row.id,
    nom: row.nom,
    types: parseJsonSafe<string[]>(row.types, []),
    couleur: row.couleur,
    created: row.created,
    updated: row.updated,
  }
}

interface BudgetTypeRow {
  id: string
  nom: string
  couleur: string
  isSystem: number
  created: string
  updated: string
}

function mapBudgetType(row: BudgetTypeRow) {
  return {
    id: row.id,
    nom: row.nom,
    couleur: row.couleur,
    isSystem: row.isSystem !== 0,
    created: row.created,
    updated: row.updated,
  }
}

export interface BudgetRoutesDeps {
  db: SqliteDatabase
}

export async function registerBudgetRoutes(
  app: FastifyInstance,
  deps: BudgetRoutesDeps,
): Promise<void> {
  const { db } = deps
  const requireAuth = createRequireAuth(db)

  app.get('/api/health', async () => {
    const ok = db.prepare('SELECT 1 AS ok').get() as { ok: number }
    return { status: ok.ok === 1 ? 'ok' : 'error', db: 'ok' }
  })

  // ── Transactions ──────────────────────────────────────────────────────────

  app.get('/api/transactions', { preHandler: requireAuth }, async (req) => {
    const query = z.object({ mois: z.string().max(16).optional() }).safeParse(req.query)
    const mois = query.success ? query.data.mois : undefined
    const rows = mois
      ? (db
          .prepare('SELECT * FROM transactions WHERE mois = ? ORDER BY created DESC')
          .all(mois) as TransactionRow[])
      : (db.prepare('SELECT * FROM transactions ORDER BY created DESC').all() as TransactionRow[])
    return { items: rows.map(mapTransaction) }
  })

  app.get('/api/transactions/months', { preHandler: requireAuth }, async () => {
    const rows = db
      .prepare("SELECT DISTINCT mois FROM transactions WHERE mois != ''")
      .all() as Array<{ mois: string }>
    return { months: rows.map((r) => r.mois) }
  })

  app.post('/api/transactions', { preHandler: requireAuth }, async (req, reply) => {
    const parsed = TransactionCreateSchema.safeParse(req.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid transaction', details: parsed.error.flatten() })
    }
    const d = parsed.data
    const id = generateId()
    const now = new Date().toISOString()

    try {
      db.prepare(
        `INSERT INTO transactions (
          id, date, mois, libelle_simplifie, libelle_operation, categorie, type,
          debit, credit, ignore_dashboard, fixed_expense_id, source, external_id,
          bank_account, booking_date, status, raw_hash, dedup_state, created, updated
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        d.date,
        d.mois,
        d.libelle_simplifie,
        d.libelle_operation,
        d.categorie,
        d.type,
        d.debit,
        d.credit,
        d.ignore_dashboard ? 1 : 0,
        d.fixed_expense_id,
        d.source,
        d.external_id,
        d.bank_account,
        d.booking_date,
        d.status,
        d.raw_hash,
        d.dedup_state,
        now,
        now,
      )
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        return reply.code(409).send({ error: 'Duplicate transaction' })
      }
      throw err
    }

    const created = db.prepare('SELECT * FROM transactions WHERE id = ?').get(id) as TransactionRow
    return reply.code(201).send({ item: mapTransaction(created) })
  })

  app.post('/api/transactions/batch', { preHandler: requireAuth }, async (req, reply) => {
    const parsed = z
      .object({ items: z.array(TransactionCreateSchema).max(5000) })
      .safeParse(req.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid batch payload', details: parsed.error.flatten() })
    }

    const stmt = db.prepare(
      `INSERT INTO transactions (
        id, date, mois, libelle_simplifie, libelle_operation, categorie, type,
        debit, credit, ignore_dashboard, fixed_expense_id, source, external_id,
        bank_account, booking_date, status, raw_hash, dedup_state, created, updated
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    const selectStmt = db.prepare('SELECT * FROM transactions WHERE id = ?')

    const insertMany = db.transaction((items: Array<z.infer<typeof TransactionCreateSchema>>) => {
      const results: ReturnType<typeof mapTransaction>[] = []
      const now = new Date().toISOString()
      for (const d of items) {
        const id = generateId()
        stmt.run(
          id,
          d.date,
          d.mois,
          d.libelle_simplifie,
          d.libelle_operation,
          d.categorie,
          d.type,
          d.debit,
          d.credit,
          d.ignore_dashboard ? 1 : 0,
          d.fixed_expense_id,
          d.source,
          d.external_id,
          d.bank_account,
          d.booking_date,
          d.status,
          d.raw_hash,
          d.dedup_state,
          now,
          now,
        )
        const row = selectStmt.get(id) as TransactionRow
        results.push(mapTransaction(row))
      }
      return results
    })

    const created = insertMany(parsed.data.items)
    return reply.code(201).send({ items: created })
  })

  app.patch('/api/transactions/:id', { preHandler: requireAuth }, async (req, reply) => {
    const params = IdParamSchema.safeParse(req.params)
    const parsed = TransactionPatchSchema.safeParse(req.body)
    if (!params.success || !parsed.success) {
      return reply.code(400).send({ error: 'Invalid input' })
    }

    const existing = db
      .prepare('SELECT * FROM transactions WHERE id = ?')
      .get(params.data.id) as TransactionRow | undefined
    if (!existing) {
      return reply.code(404).send({ error: 'Transaction not found' })
    }

    const d = parsed.data
    const now = new Date().toISOString()
    db.prepare(
      `UPDATE transactions SET
        date = ?, mois = ?, libelle_simplifie = ?, libelle_operation = ?,
        categorie = ?, type = ?, debit = ?, credit = ?,
        ignore_dashboard = ?, fixed_expense_id = ?, source = ?, external_id = ?,
        bank_account = ?, booking_date = ?, status = ?, raw_hash = ?, dedup_state = ?,
        updated = ?
       WHERE id = ?`,
    ).run(
      d.date ?? existing.date,
      d.mois ?? existing.mois,
      d.libelle_simplifie ?? existing.libelle_simplifie,
      d.libelle_operation ?? existing.libelle_operation,
      d.categorie ?? existing.categorie,
      d.type ?? existing.type,
      d.debit ?? existing.debit,
      d.credit ?? existing.credit,
      d.ignore_dashboard !== undefined ? (d.ignore_dashboard ? 1 : 0) : existing.ignore_dashboard,
      d.fixed_expense_id ?? existing.fixed_expense_id,
      d.source ?? existing.source,
      d.external_id ?? existing.external_id,
      d.bank_account ?? existing.bank_account,
      d.booking_date ?? existing.booking_date,
      d.status ?? existing.status,
      d.raw_hash ?? existing.raw_hash,
      d.dedup_state ?? existing.dedup_state,
      now,
      existing.id,
    )

    const updated = db
      .prepare('SELECT * FROM transactions WHERE id = ?')
      .get(existing.id) as TransactionRow
    return reply.code(200).send({ item: mapTransaction(updated) })
  })

  app.delete('/api/transactions/:id', { preHandler: requireAuth }, async (req, reply) => {
    const params = IdParamSchema.safeParse(req.params)
    if (!params.success) return reply.code(400).send({ error: 'Invalid id' })
    db.prepare('DELETE FROM transactions WHERE id = ?').run(params.data.id)
    return { ok: true }
  })

  app.post('/api/transactions/delete-batch', { preHandler: requireAuth }, async (req, reply) => {
    const parsed = z.object({ ids: z.array(z.string().min(1)).max(5000) }).safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid ids' })

    const del = db.prepare('DELETE FROM transactions WHERE id = ?')
    const deleteMany = db.transaction((ids: string[]) => {
      let deleted = 0
      for (const id of ids) {
        deleted += del.run(id).changes
      }
      return deleted
    })

    const deleted = deleteMany(parsed.data.ids)
    return { deleted }
  })

  // ── Fixed Expenses ────────────────────────────────────────────────────────

  app.get('/api/fixed-expenses', { preHandler: requireAuth }, async () => {
    const rows = db
      .prepare('SELECT * FROM fixed_expenses ORDER BY ordre ASC, created ASC')
      .all() as FixedExpenseRow[]
    return { items: rows.map(mapFixedExpense) }
  })

  app.post('/api/fixed-expenses', { preHandler: requireAuth }, async (req, reply) => {
    const parsed = FixedExpenseCreateSchema.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid fixed expense' })
    const d = parsed.data
    const id = generateId()
    const now = new Date().toISOString()

    db.prepare(
      `INSERT INTO fixed_expenses (id, libelle, pattern, categorie, type, montant, actif, ordre, created, updated)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, d.libelle, d.pattern, d.categorie, d.type, d.montant, d.actif ? 1 : 0, d.ordre, now, now)

    const row = db.prepare('SELECT * FROM fixed_expenses WHERE id = ?').get(id) as FixedExpenseRow
    return reply.code(201).send({ item: mapFixedExpense(row) })
  })

  app.patch('/api/fixed-expenses/:id', { preHandler: requireAuth }, async (req, reply) => {
    const params = IdParamSchema.safeParse(req.params)
    const parsed = FixedExpensePatchSchema.safeParse(req.body)
    if (!params.success || !parsed.success) return reply.code(400).send({ error: 'Invalid input' })

    const existing = db
      .prepare('SELECT * FROM fixed_expenses WHERE id = ?')
      .get(params.data.id) as FixedExpenseRow | undefined
    if (!existing) return reply.code(404).send({ error: 'Fixed expense not found' })

    const d = parsed.data
    const now = new Date().toISOString()
    db.prepare(
      `UPDATE fixed_expenses SET
        libelle = ?, pattern = ?, categorie = ?, type = ?, montant = ?, actif = ?, ordre = ?, updated = ?
       WHERE id = ?`,
    ).run(
      d.libelle ?? existing.libelle,
      d.pattern ?? existing.pattern,
      d.categorie ?? existing.categorie,
      d.type ?? existing.type,
      d.montant ?? existing.montant,
      d.actif !== undefined ? (d.actif ? 1 : 0) : existing.actif,
      d.ordre ?? existing.ordre,
      now,
      existing.id,
    )

    const updated = db
      .prepare('SELECT * FROM fixed_expenses WHERE id = ?')
      .get(existing.id) as FixedExpenseRow
    return { item: mapFixedExpense(updated) }
  })

  app.delete('/api/fixed-expenses/:id', { preHandler: requireAuth }, async (req, reply) => {
    const params = IdParamSchema.safeParse(req.params)
    if (!params.success) return reply.code(400).send({ error: 'Invalid id' })
    db.prepare('DELETE FROM fixed_expenses WHERE id = ?').run(params.data.id)
    return { ok: true }
  })

  // ── Budget Rules (singleton) ──────────────────────────────────────────────

  app.get('/api/budget-rules', { preHandler: requireAuth }, async () => {
    const row = db.prepare('SELECT * FROM budget_rules ORDER BY created ASC LIMIT 1').get() as
      | BudgetRulesRow
      | undefined
    return { item: row ? mapBudgetRules(row) : null }
  })

  app.put('/api/budget-rules', { preHandler: requireAuth }, async (req, reply) => {
    const parsed = BudgetRulesUpsertSchema.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid budget rules' })

    const d = parsed.data
    const now = new Date().toISOString()
    const existing = db.prepare('SELECT * FROM budget_rules ORDER BY created ASC LIMIT 1').get() as
      | BudgetRulesRow
      | undefined

    if (!existing) {
      const id = generateId()
      db.prepare(
        `INSERT INTO budget_rules (
          id, revenus_theoriques, taux_essentielle, taux_loisirs, taux_epargne,
          ventilation_epargne, fixed_match_tolerance, devise, created, updated
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        d.revenus_theoriques ?? 0,
        d.taux_essentielle ?? 50,
        d.taux_loisirs ?? 30,
        d.taux_epargne ?? 20,
        JSON.stringify(d.ventilation_epargne ?? []),
        d.fixed_match_tolerance ?? 5,
        d.devise ?? 'EUR',
        now,
        now,
      )
      const created = db.prepare('SELECT * FROM budget_rules WHERE id = ?').get(id) as BudgetRulesRow
      return reply.code(200).send({ item: mapBudgetRules(created) })
    }

    db.prepare(
      `UPDATE budget_rules SET
        revenus_theoriques = ?, taux_essentielle = ?, taux_loisirs = ?, taux_epargne = ?,
        ventilation_epargne = ?, fixed_match_tolerance = ?, devise = ?, updated = ?
       WHERE id = ?`,
    ).run(
      d.revenus_theoriques ?? existing.revenus_theoriques,
      d.taux_essentielle ?? existing.taux_essentielle,
      d.taux_loisirs ?? existing.taux_loisirs,
      d.taux_epargne ?? existing.taux_epargne,
      d.ventilation_epargne !== undefined
        ? JSON.stringify(d.ventilation_epargne)
        : existing.ventilation_epargne,
      d.fixed_match_tolerance ?? existing.fixed_match_tolerance,
      d.devise ?? existing.devise,
      now,
      existing.id,
    )

    const updated = db
      .prepare('SELECT * FROM budget_rules WHERE id = ?')
      .get(existing.id) as BudgetRulesRow
    return reply.code(200).send({ item: mapBudgetRules(updated) })
  })

  // ── Categories ────────────────────────────────────────────────────────────

  app.get('/api/categories', { preHandler: requireAuth }, async () => {
    const rows = db.prepare('SELECT * FROM categories ORDER BY nom ASC').all() as CategoryRow[]
    return { items: rows.map(mapCategory) }
  })

  app.post('/api/categories', { preHandler: requireAuth }, async (req, reply) => {
    const parsed = CategoryCreateSchema.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid category' })
    const d = parsed.data
    const id = generateId()
    const now = new Date().toISOString()

    try {
      db.prepare(
        'INSERT INTO categories (id, nom, types, couleur, created, updated) VALUES (?, ?, ?, ?, ?, ?)',
      ).run(id, d.nom, JSON.stringify(d.types), d.couleur, now, now)
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        return reply.code(409).send({ error: 'Category already exists' })
      }
      throw err
    }

    const row = db.prepare('SELECT * FROM categories WHERE id = ?').get(id) as CategoryRow
    return reply.code(201).send({ item: mapCategory(row) })
  })

  app.patch('/api/categories/:id', { preHandler: requireAuth }, async (req, reply) => {
    const params = IdParamSchema.safeParse(req.params)
    const parsed = CategoryPatchSchema.safeParse(req.body)
    if (!params.success || !parsed.success) return reply.code(400).send({ error: 'Invalid input' })

    const existing = db
      .prepare('SELECT * FROM categories WHERE id = ?')
      .get(params.data.id) as CategoryRow | undefined
    if (!existing) return reply.code(404).send({ error: 'Category not found' })

    const d = parsed.data
    try {
      db.prepare('UPDATE categories SET nom = ?, types = ?, couleur = ?, updated = ? WHERE id = ?').run(
        d.nom ?? existing.nom,
        d.types !== undefined ? JSON.stringify(d.types) : existing.types,
        d.couleur ?? existing.couleur,
        new Date().toISOString(),
        existing.id,
      )
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        return reply.code(409).send({ error: 'Category name already exists' })
      }
      throw err
    }

    const updated = db.prepare('SELECT * FROM categories WHERE id = ?').get(existing.id) as CategoryRow
    return { item: mapCategory(updated) }
  })

  app.delete('/api/categories/:id', { preHandler: requireAuth }, async (req, reply) => {
    const params = IdParamSchema.safeParse(req.params)
    if (!params.success) return reply.code(400).send({ error: 'Invalid id' })
    db.prepare('DELETE FROM categories WHERE id = ?').run(params.data.id)
    return { ok: true }
  })

  // ── Budget Types ──────────────────────────────────────────────────────────

  app.get('/api/budget-types', { preHandler: requireAuth }, async () => {
    const rows = db.prepare('SELECT * FROM budget_types ORDER BY created ASC').all() as BudgetTypeRow[]
    return { items: rows.map(mapBudgetType) }
  })

  app.post('/api/budget-types', { preHandler: requireAuth }, async (req, reply) => {
    const parsed = BudgetTypeCreateSchema.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid budget type' })
    const d = parsed.data
    const id = generateId()
    const now = new Date().toISOString()

    try {
      db.prepare(
        'INSERT INTO budget_types (id, nom, couleur, isSystem, created, updated) VALUES (?, ?, ?, ?, ?, ?)',
      ).run(id, d.nom, d.couleur, d.isSystem ? 1 : 0, now, now)
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        return reply.code(409).send({ error: 'Budget type already exists' })
      }
      throw err
    }

    const row = db.prepare('SELECT * FROM budget_types WHERE id = ?').get(id) as BudgetTypeRow
    return reply.code(201).send({ item: mapBudgetType(row) })
  })

  app.patch('/api/budget-types/:id', { preHandler: requireAuth }, async (req, reply) => {
    const params = IdParamSchema.safeParse(req.params)
    const parsed = BudgetTypePatchSchema.safeParse(req.body)
    if (!params.success || !parsed.success) return reply.code(400).send({ error: 'Invalid input' })

    const existing = db
      .prepare('SELECT * FROM budget_types WHERE id = ?')
      .get(params.data.id) as BudgetTypeRow | undefined
    if (!existing) return reply.code(404).send({ error: 'Budget type not found' })

    const d = parsed.data
    try {
      db.prepare(
        'UPDATE budget_types SET nom = ?, couleur = ?, isSystem = ?, updated = ? WHERE id = ?',
      ).run(
        d.nom ?? existing.nom,
        d.couleur ?? existing.couleur,
        d.isSystem !== undefined ? (d.isSystem ? 1 : 0) : existing.isSystem,
        new Date().toISOString(),
        existing.id,
      )
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        return reply.code(409).send({ error: 'Budget type name already exists' })
      }
      throw err
    }

    const updated = db
      .prepare('SELECT * FROM budget_types WHERE id = ?')
      .get(existing.id) as BudgetTypeRow
    return { item: mapBudgetType(updated) }
  })

  app.delete('/api/budget-types/:id', { preHandler: requireAuth }, async (req, reply) => {
    const params = IdParamSchema.safeParse(req.params)
    if (!params.success) return reply.code(400).send({ error: 'Invalid id' })
    db.prepare('DELETE FROM budget_types WHERE id = ?').run(params.data.id)
    return { ok: true }
  })

  // ── Categorization Rules ──────────────────────────────────────────────────

  app.get('/api/categorization-rules', { preHandler: requireAuth }, async () => {
    const rows = db
      .prepare('SELECT * FROM categorization_rules ORDER BY created ASC')
      .all() as Array<Record<string, unknown>>
    return { items: rows }
  })

  app.post('/api/categorization-rules', { preHandler: requireAuth }, async (req, reply) => {
    const parsed = CategorizationRuleCreateSchema.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid categorization rule' })
    const d = parsed.data
    const id = generateId()
    const now = new Date().toISOString()

    try {
      db.prepare(
        'INSERT INTO categorization_rules (id, pattern, categorie, type, created, updated) VALUES (?, ?, ?, ?, ?, ?)',
      ).run(id, d.pattern, d.categorie, d.type, now, now)
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        return reply.code(409).send({ error: 'Pattern already exists' })
      }
      throw err
    }

    const row = db.prepare('SELECT * FROM categorization_rules WHERE id = ?').get(id)
    return reply.code(201).send({ item: row })
  })

  app.patch('/api/categorization-rules/:id', { preHandler: requireAuth }, async (req, reply) => {
    const params = IdParamSchema.safeParse(req.params)
    const parsed = CategorizationRulePatchSchema.safeParse(req.body)
    if (!params.success || !parsed.success) return reply.code(400).send({ error: 'Invalid input' })

    const existing = db
      .prepare('SELECT * FROM categorization_rules WHERE id = ?')
      .get(params.data.id) as
      | { id: string; pattern: string; categorie: string; type: string }
      | undefined
    if (!existing) return reply.code(404).send({ error: 'Rule not found' })

    const d = parsed.data
    try {
      db.prepare(
        'UPDATE categorization_rules SET pattern = ?, categorie = ?, type = ?, updated = ? WHERE id = ?',
      ).run(
        d.pattern ?? existing.pattern,
        d.categorie ?? existing.categorie,
        d.type ?? existing.type,
        new Date().toISOString(),
        existing.id,
      )
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        return reply.code(409).send({ error: 'Pattern already exists' })
      }
      throw err
    }

    const updated = db.prepare('SELECT * FROM categorization_rules WHERE id = ?').get(existing.id)
    return { item: updated }
  })

  app.delete('/api/categorization-rules/:id', { preHandler: requireAuth }, async (req, reply) => {
    const params = IdParamSchema.safeParse(req.params)
    if (!params.success) return reply.code(400).send({ error: 'Invalid id' })
    db.prepare('DELETE FROM categorization_rules WHERE id = ?').run(params.data.id)
    return { ok: true }
  })

  // ── Stats, Reset & Backup Download ────────────────────────────────────────

  app.get('/api/stats', { preHandler: requireAuth }, async () => {
    const count = (table: string): number => {
      const row = db.prepare(`SELECT COUNT(id) AS c FROM ${table}`).get() as { c: number }
      return row.c
    }
    return {
      counts: {
        transactions: count('transactions'),
        fixedExpenses: count('fixed_expenses'),
        categories: count('categories'),
        types: count('budget_types'),
        rules: count('categorization_rules'),
        budgetRules: count('budget_rules'),
      },
    }
  })

  app.post('/api/reset', { preHandler: requireAuth }, async (req, reply) => {
    const parsed = z
      .object({ scope: z.enum(['transactions', 'config', 'all']) })
      .safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid reset scope' })

    const clear = db.transaction((scope: 'transactions' | 'config' | 'all') => {
      if (scope === 'transactions' || scope === 'all') {
        db.prepare('DELETE FROM transactions').run()
      }
      if (scope === 'config' || scope === 'all') {
        db.prepare('DELETE FROM fixed_expenses').run()
        db.prepare('DELETE FROM categories').run()
        db.prepare('DELETE FROM budget_types').run()
        db.prepare('DELETE FROM categorization_rules').run()
        db.prepare('DELETE FROM budget_rules').run()
      }
    })

    clear(parsed.data.scope)
    return { ok: true }
  })

  app.get('/api/backup/download', { preHandler: requireAuth }, async (_req, reply) => {
    const tmpPath = await createTempBackupFile(db)
    const today = new Date().toISOString().slice(0, 10)
    try {
      // eslint-disable-next-line security/detect-non-literal-fs-filename
      const buffer = fs.readFileSync(tmpPath)
      return reply
        .header('Content-Type', 'application/x-sqlite3')
        .header('Content-Disposition', `attachment; filename="pillar-budget-${today}.db"`)
        .send(buffer)
    } finally {
      // eslint-disable-next-line security/detect-non-literal-fs-filename
      if (fs.existsSync(tmpPath)) {
        // eslint-disable-next-line security/detect-non-literal-fs-filename
        fs.unlinkSync(tmpPath)
      }
    }
  })
}
