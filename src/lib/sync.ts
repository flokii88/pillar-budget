import { apiRequest, ApiError } from './api'
import { DEFAULT_BUDGET_TYPES, DEFAULT_CATEGORIES } from './constants'
import { getCurrentMois, resolveTypeForCategory } from './utils'
import {
  Transaction,
  FixedExpense,
  BudgetRules,
  BudgetCategory,
  BudgetType,
  CategorizationRule,
} from './types'

export interface SyncStatus {
  isOnline: boolean
  isSyncing: boolean
  lastSyncTime: Date | null
  error: string | null
}

let syncStatus: SyncStatus = {
  isOnline: false,
  isSyncing: false,
  lastSyncTime: null,
  error: null,
}

const listeners = new Set<(status: SyncStatus) => void>()

export function subscribeSyncStatus(listener: (status: SyncStatus) => void) {
  listeners.add(listener)
  listener(syncStatus)
  return () => {
    listeners.delete(listener)
  }
}

function updateStatus(updates: Partial<SyncStatus>) {
  syncStatus = { ...syncStatus, ...updates }
  listeners.forEach((fn) => fn(syncStatus))
}

export function formatPocketBaseError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 401 || err.status === 403) {
      return 'Session expirée ou accès non autorisé. Veuillez vous reconnecter.'
    }
    if (err.status === 0) {
      return 'Serveur Pillar Budget injoignable. Vérifiez que votre conteneur est démarré.'
    }
    return err.message
  }
  if (err instanceof Error) return err.message
  return 'Erreur lors de la communication avec le serveur.'
}

export async function checkPocketBaseHealth(): Promise<boolean> {
  updateStatus({ isSyncing: true })
  try {
    const res = await apiRequest<{ status: string }>('/api/health', {
      method: 'GET',
      timeoutMs: 4000,
      skipAuthClear: true,
    })
    const ok = res.status === 'ok'
    updateStatus({
      isSyncing: false,
      isOnline: ok,
      lastSyncTime: ok ? new Date() : syncStatus.lastSyncTime,
      error: ok ? null : 'Erreur santé serveur',
    })
    return ok
  } catch (err) {
    updateStatus({
      isSyncing: false,
      isOnline: false,
      error: formatPocketBaseError(err),
    })
    return false
  }
}

function isPersistedId(id: string | undefined): id is string {
  return typeof id === 'string' && id.length === 15
}

// ── Transactions ──────────────────────────────────────────────────────────────

export async function fetchTransactions(): Promise<Transaction[]> {
  updateStatus({ isSyncing: true })
  try {
    const data = await apiRequest<{ items: Transaction[] }>('/api/transactions')
    updateStatus({ isSyncing: false, isOnline: true, lastSyncTime: new Date(), error: null })
    return data.items
  } catch (err) {
    const msg = formatPocketBaseError(err)
    updateStatus({ isSyncing: false, isOnline: false, error: msg })
    throw new Error(msg)
  }
}

export async function fetchTransactionsByMonth(mois: string): Promise<Transaction[]> {
  updateStatus({ isSyncing: true })
  try {
    const data = await apiRequest<{ items: Transaction[] }>(
      `/api/transactions?mois=${encodeURIComponent(mois)}`,
    )
    updateStatus({ isSyncing: false, isOnline: true, lastSyncTime: new Date(), error: null })
    return data.items
  } catch (err) {
    const msg = formatPocketBaseError(err)
    updateStatus({ isSyncing: false, isOnline: false, error: msg })
    throw new Error(msg)
  }
}

export async function fetchAvailableMonthsPB(): Promise<string[]> {
  try {
    const data = await apiRequest<{ months: string[] }>('/api/transactions/months')
    const months = new Set<string>([getCurrentMois(), ...data.months.filter((m) => m.includes('/'))])
    return Array.from(months).sort((a, b) => {
      const [ma, ya] = a.split('/')
      const [mb, yb] = b.split('/')
      const da = new Date(Number.parseInt(ya || '0', 10), Number.parseInt(ma || '1', 10) - 1)
      const db = new Date(Number.parseInt(yb || '0', 10), Number.parseInt(mb || '1', 10) - 1)
      return db.getTime() - da.getTime()
    })
  } catch (err) {
    throw new Error(formatPocketBaseError(err))
  }
}

export async function createTransaction(
  data: Omit<Transaction, 'id' | 'created' | 'updated'>,
): Promise<Transaction> {
  updateStatus({ isSyncing: true })
  try {
    const res = await apiRequest<{ item: Transaction }>('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        date: data.date,
        mois: data.mois,
        libelle_simplifie: data.libelle_simplifie || '',
        libelle_operation: data.libelle_operation || '',
        categorie: data.categorie || '',
        type: data.type || '',
        debit: data.debit || 0,
        credit: data.credit || 0,
        ignore_dashboard: !!data.ignore_dashboard,
        fixed_expense_id: data.fixed_expense_id || '',
        source: data.source || 'manual',
      }),
    })
    updateStatus({ isSyncing: false, isOnline: true })
    return res.item
  } catch (err) {
    const msg = formatPocketBaseError(err)
    updateStatus({ isSyncing: false, isOnline: false, error: msg })
    throw new Error(msg)
  }
}

export async function updateTransactionPB(
  id: string,
  updates: Partial<Transaction>,
): Promise<Transaction> {
  updateStatus({ isSyncing: true })
  try {
    const res = await apiRequest<{ item: Transaction }>(
      `/api/transactions/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(updates),
      },
    )
    updateStatus({ isSyncing: false, isOnline: true })
    return res.item
  } catch (err) {
    const msg = formatPocketBaseError(err)
    updateStatus({ isSyncing: false, isOnline: false, error: msg })
    throw new Error(msg)
  }
}

export async function deleteTransactionPB(id: string): Promise<void> {
  updateStatus({ isSyncing: true })
  try {
    await apiRequest(`/api/transactions/${encodeURIComponent(id)}`, { method: 'DELETE' })
    updateStatus({ isSyncing: false, isOnline: true })
  } catch (err) {
    const msg = formatPocketBaseError(err)
    updateStatus({ isSyncing: false, isOnline: false, error: msg })
    throw new Error(msg)
  }
}

export async function addTransactionsBatch(
  txs: Omit<Transaction, 'id' | 'created' | 'updated'>[],
): Promise<Transaction[]> {
  updateStatus({ isSyncing: true })
  try {
    const res = await apiRequest<{ items: Transaction[] }>('/api/transactions/batch', {
      method: 'POST',
      body: JSON.stringify({
        items: txs.map((tx) => ({
          date: tx.date,
          mois: tx.mois,
          libelle_simplifie: tx.libelle_simplifie || '',
          libelle_operation: tx.libelle_operation || '',
          categorie: tx.categorie || '',
          type: tx.type || '',
          debit: tx.debit || 0,
          credit: tx.credit || 0,
          ignore_dashboard: !!tx.ignore_dashboard,
          fixed_expense_id: tx.fixed_expense_id || '',
          source: tx.source || 'csv',
          booking_date: tx.booking_date || '',
        })),
      }),
      timeoutMs: 30_000,
    })
    updateStatus({ isSyncing: false, isOnline: true })
    return res.items
  } catch (err) {
    const msg = formatPocketBaseError(err)
    updateStatus({ isSyncing: false, isOnline: false, error: msg })
    throw new Error(msg)
  }
}

// ── Fixed Expenses ────────────────────────────────────────────────────────────

export async function fetchFixedExpenses(): Promise<FixedExpense[]> {
  updateStatus({ isSyncing: true })
  try {
    const data = await apiRequest<{ items: FixedExpense[] }>('/api/fixed-expenses')
    updateStatus({ isSyncing: false, isOnline: true })
    return data.items
  } catch (err) {
    const msg = formatPocketBaseError(err)
    updateStatus({ isSyncing: false, isOnline: false, error: msg })
    throw new Error(msg)
  }
}

export async function saveFixedExpensePB(expense: FixedExpense): Promise<FixedExpense> {
  updateStatus({ isSyncing: true })
  try {
    const payload = {
      libelle: expense.libelle,
      pattern: expense.pattern || '',
      categorie: expense.categorie || '',
      type: expense.type || '',
      montant: Number(expense.montant) || 0,
      actif: expense.actif !== false,
      ordre: expense.ordre ?? 0,
    }
    const res = isPersistedId(expense.id)
      ? await apiRequest<{ item: FixedExpense }>(
          `/api/fixed-expenses/${encodeURIComponent(expense.id)}`,
          { method: 'PATCH', body: JSON.stringify(payload) },
        )
      : await apiRequest<{ item: FixedExpense }>('/api/fixed-expenses', {
          method: 'POST',
          body: JSON.stringify(payload),
        })
    updateStatus({ isSyncing: false, isOnline: true })
    return res.item
  } catch (err) {
    const msg = formatPocketBaseError(err)
    updateStatus({ isSyncing: false, isOnline: false, error: msg })
    throw new Error(msg)
  }
}

export async function deleteFixedExpensePB(id: string): Promise<void> {
  updateStatus({ isSyncing: true })
  try {
    await apiRequest(`/api/fixed-expenses/${encodeURIComponent(id)}`, { method: 'DELETE' })
    updateStatus({ isSyncing: false, isOnline: true })
  } catch (err) {
    const msg = formatPocketBaseError(err)
    updateStatus({ isSyncing: false, isOnline: false, error: msg })
    throw new Error(msg)
  }
}

// ── Categories ────────────────────────────────────────────────────────────────

export async function fetchCategories(): Promise<BudgetCategory[]> {
  updateStatus({ isSyncing: true })
  try {
    const data = await apiRequest<{ items: BudgetCategory[] }>('/api/categories')
    updateStatus({ isSyncing: false, isOnline: true })
    return data.items
  } catch (err) {
    const msg = formatPocketBaseError(err)
    updateStatus({ isSyncing: false, isOnline: false, error: msg })
    throw new Error(msg)
  }
}

export async function saveCategoryPB(cat: BudgetCategory): Promise<BudgetCategory> {
  updateStatus({ isSyncing: true })
  try {
    const payload = {
      nom: cat.nom,
      types: Array.isArray(cat.types) ? cat.types : [],
      couleur: cat.couleur || '',
    }
    const res = isPersistedId(cat.id)
      ? await apiRequest<{ item: BudgetCategory }>(
          `/api/categories/${encodeURIComponent(cat.id)}`,
          { method: 'PATCH', body: JSON.stringify(payload) },
        )
      : await apiRequest<{ item: BudgetCategory }>('/api/categories', {
          method: 'POST',
          body: JSON.stringify(payload),
        })
    updateStatus({ isSyncing: false, isOnline: true })
    return res.item
  } catch (err) {
    const msg = formatPocketBaseError(err)
    updateStatus({ isSyncing: false, isOnline: false, error: msg })
    throw new Error(msg)
  }
}

export async function deleteCategoryPB(id: string): Promise<void> {
  updateStatus({ isSyncing: true })
  try {
    await apiRequest(`/api/categories/${encodeURIComponent(id)}`, { method: 'DELETE' })
    updateStatus({ isSyncing: false, isOnline: true })
  } catch (err) {
    const msg = formatPocketBaseError(err)
    updateStatus({ isSyncing: false, isOnline: false, error: msg })
    throw new Error(msg)
  }
}

// ── Budget Types ──────────────────────────────────────────────────────────────

export async function fetchBudgetTypes(): Promise<BudgetType[]> {
  updateStatus({ isSyncing: true })
  try {
    const data = await apiRequest<{ items: BudgetType[] }>('/api/budget-types')
    updateStatus({ isSyncing: false, isOnline: true })
    return data.items
  } catch (err) {
    const msg = formatPocketBaseError(err)
    updateStatus({ isSyncing: false, isOnline: false, error: msg })
    throw new Error(msg)
  }
}

export async function saveBudgetTypePB(bt: BudgetType): Promise<BudgetType> {
  updateStatus({ isSyncing: true })
  try {
    const payload = {
      nom: bt.nom,
      couleur: bt.couleur || '',
      isSystem: !!bt.isSystem,
    }
    const res = isPersistedId(bt.id)
      ? await apiRequest<{ item: BudgetType }>(
          `/api/budget-types/${encodeURIComponent(bt.id)}`,
          { method: 'PATCH', body: JSON.stringify(payload) },
        )
      : await apiRequest<{ item: BudgetType }>('/api/budget-types', {
          method: 'POST',
          body: JSON.stringify(payload),
        })
    updateStatus({ isSyncing: false, isOnline: true })
    return res.item
  } catch (err) {
    const msg = formatPocketBaseError(err)
    updateStatus({ isSyncing: false, isOnline: false, error: msg })
    throw new Error(msg)
  }
}

export async function deleteBudgetTypePB(id: string): Promise<void> {
  updateStatus({ isSyncing: true })
  try {
    await apiRequest(`/api/budget-types/${encodeURIComponent(id)}`, { method: 'DELETE' })
    updateStatus({ isSyncing: false, isOnline: true })
  } catch (err) {
    const msg = formatPocketBaseError(err)
    updateStatus({ isSyncing: false, isOnline: false, error: msg })
    throw new Error(msg)
  }
}

// ── Categorization Rules ──────────────────────────────────────────────────────

export async function fetchCategorizationRules(): Promise<CategorizationRule[]> {
  updateStatus({ isSyncing: true })
  try {
    const data = await apiRequest<{ items: CategorizationRule[] }>('/api/categorization-rules')
    updateStatus({ isSyncing: false, isOnline: true })
    return data.items
  } catch (err) {
    const msg = formatPocketBaseError(err)
    updateStatus({ isSyncing: false, isOnline: false, error: msg })
    throw new Error(msg)
  }
}

export async function saveCategorizationRulePB(
  rule: CategorizationRule,
): Promise<CategorizationRule> {
  updateStatus({ isSyncing: true })
  try {
    const payload = {
      pattern: rule.pattern,
      categorie: rule.categorie,
      type: rule.type || '',
    }
    const res = isPersistedId(rule.id)
      ? await apiRequest<{ item: CategorizationRule }>(
          `/api/categorization-rules/${encodeURIComponent(rule.id)}`,
          { method: 'PATCH', body: JSON.stringify(payload) },
        )
      : await apiRequest<{ item: CategorizationRule }>('/api/categorization-rules', {
          method: 'POST',
          body: JSON.stringify(payload),
        })
    updateStatus({ isSyncing: false, isOnline: true })
    return res.item
  } catch (err) {
    const msg = formatPocketBaseError(err)
    updateStatus({ isSyncing: false, isOnline: false, error: msg })
    throw new Error(msg)
  }
}

export async function deleteCategorizationRulePB(id: string): Promise<void> {
  updateStatus({ isSyncing: true })
  try {
    await apiRequest(`/api/categorization-rules/${encodeURIComponent(id)}`, { method: 'DELETE' })
    updateStatus({ isSyncing: false, isOnline: true })
  } catch (err) {
    const msg = formatPocketBaseError(err)
    updateStatus({ isSyncing: false, isOnline: false, error: msg })
    throw new Error(msg)
  }
}

// ── Budget Rules ──────────────────────────────────────────────────────────────

export async function fetchBudgetRulesPB(): Promise<BudgetRules | null> {
  updateStatus({ isSyncing: true })
  try {
    const data = await apiRequest<{ item: BudgetRules | null }>('/api/budget-rules')
    updateStatus({ isSyncing: false, isOnline: true })
    return data.item
  } catch (err) {
    const msg = formatPocketBaseError(err)
    updateStatus({ isSyncing: false, isOnline: false, error: msg })
    throw new Error(msg)
  }
}

export async function saveBudgetRulesPB(rules: BudgetRules): Promise<void> {
  updateStatus({ isSyncing: true })
  try {
    await apiRequest('/api/budget-rules', {
      method: 'PUT',
      body: JSON.stringify({
        revenus_theoriques: Number(rules.revenus_theoriques) || 0,
        taux_essentielle: Number(rules.taux_essentielle) || 50,
        taux_loisirs: Number(rules.taux_loisirs) || 30,
        taux_epargne: Number(rules.taux_epargne) || 20,
        ventilation_epargne: rules.ventilation_epargne || [],
        fixed_match_tolerance:
          rules.fixed_match_tolerance !== undefined ? Number(rules.fixed_match_tolerance) : 5,
        devise: rules.devise || 'EUR',
      }),
    })
    updateStatus({ isSyncing: false, isOnline: true })
  } catch (err) {
    const msg = formatPocketBaseError(err)
    updateStatus({ isSyncing: false, isOnline: false, error: msg })
    throw new Error(msg)
  }
}

// ── Helpers (On-the-fly creation, Rules, Dedup, Onboarding, Seed) ─────────────

export async function addCategoryPB(
  nom: string,
  types?: string[] | string,
): Promise<BudgetCategory> {
  const existing = await fetchCategories()
  const found = existing.find((c) => c.nom.toLowerCase() === nom.trim().toLowerCase())
  if (found) return found
  const typesArr = Array.isArray(types) ? types : types ? [types] : []
  return saveCategoryPB({ id: '', nom: nom.trim(), types: typesArr, couleur: '' })
}

export async function addCategorizationRulePB(
  pattern: string,
  categorie: string,
  type?: string,
): Promise<CategorizationRule> {
  const cleanPattern = pattern.trim()
  const existing = await fetchCategorizationRules()
  const found = existing.find((r) => r.pattern.toLowerCase() === cleanPattern.toLowerCase())
  if (found) {
    return saveCategorizationRulePB({ ...found, categorie, type: type || '' })
  }
  return saveCategorizationRulePB({ id: '', pattern: cleanPattern, categorie, type: type || '' })
}

export async function applyCategorizationRulesToAllTransactionsPB(): Promise<number> {
  const [transactions, rules, categories] = await Promise.all([
    fetchTransactions(),
    fetchCategorizationRules(),
    fetchCategories(),
  ])
  if (rules.length === 0 || transactions.length === 0) return 0

  let updatedCount = 0
  for (const tx of transactions) {
    const haystack = `${tx.libelle_simplifie || ''} ${tx.libelle_operation || ''}`.toLowerCase()
    for (const rule of rules) {
      if (rule.pattern && haystack.includes(rule.pattern.toLowerCase())) {
        const resolvedType = rule.type || resolveTypeForCategory(categories, rule.categorie)
        if (tx.categorie !== rule.categorie || tx.type !== resolvedType) {
          await updateTransactionPB(tx.id, { categorie: rule.categorie, type: resolvedType })
          updatedCount++
        }
        break
      }
    }
  }
  return updatedCount
}

export async function deduplicateTransactionsPB(transactions: Transaction[]): Promise<number> {
  const seen = new Set<string>()
  const duplicateIds: string[] = []
  for (const tx of transactions) {
    const key = [
      tx.date,
      (tx.libelle_simplifie || '').trim().toLowerCase(),
      (tx.libelle_operation || '').trim().toLowerCase(),
      Number(tx.debit || 0).toFixed(2),
      Number(tx.credit || 0).toFixed(2),
    ].join('|')
    if (seen.has(key)) {
      duplicateIds.push(tx.id)
    } else {
      seen.add(key)
    }
  }
  if (duplicateIds.length === 0) return 0
  const res = await apiRequest<{ deleted: number }>('/api/transactions/delete-batch', {
    method: 'POST',
    body: JSON.stringify({ ids: duplicateIds }),
  })
  return res.deleted
}

export async function checkOnboardingCompletedPB(): Promise<boolean> {
  try {
    const data = await apiRequest<{
      counts: { transactions: number; fixedExpenses: number; budgetRules: number }
    }>('/api/stats')
    return (
      data.counts.budgetRules > 0 ||
      data.counts.transactions > 0 ||
      data.counts.fixedExpenses > 0
    )
  } catch {
    return true
  }
}

export async function seedDefaultCategoriesAndTypesPB(): Promise<void> {
  try {
    const [existingTypes, existingCats] = await Promise.all([
      fetchBudgetTypes(),
      fetchCategories(),
    ])

    if (existingTypes.length === 0) {
      for (const bt of DEFAULT_BUDGET_TYPES) {
        await saveBudgetTypePB({ ...bt, id: '' }).catch(() => {})
      }
    }

    if (existingCats.length === 0) {
      for (const cat of DEFAULT_CATEGORIES) {
        await saveCategoryPB({ ...cat, id: '' }).catch(() => {})
      }
    }
  } catch (err) {
    console.warn('Erreur seed défaut:', err)
  }
}

// ── Stats & Reset ─────────────────────────────────────────────────────────────

export async function getPocketBaseStats(): Promise<{
  isOnline: boolean
  counts: {
    transactions: number
    fixedExpenses: number
    categories: number
    types: number
    rules: number
    budgetRules: number
  }
}> {
  const empty = {
    isOnline: false,
    counts: {
      transactions: 0,
      fixedExpenses: 0,
      categories: 0,
      types: 0,
      rules: 0,
      budgetRules: 0,
    },
  }
  try {
    const data = await apiRequest<{ counts: typeof empty.counts }>('/api/stats')
    return { isOnline: true, counts: data.counts }
  } catch {
    return empty
  }
}

export async function clearPocketBaseTransactions(
  onProgress?: (msg: string) => void,
): Promise<{ success: boolean; deletedCount: number; error?: string }> {
  try {
    onProgress?.('Suppression des transactions...')
    const stats = await getPocketBaseStats()
    await apiRequest('/api/reset', {
      method: 'POST',
      body: JSON.stringify({ scope: 'transactions' }),
    })
    return { success: true, deletedCount: stats.counts.transactions }
  } catch (err) {
    return { success: false, deletedCount: 0, error: formatPocketBaseError(err) }
  }
}

export async function clearPocketBaseConfigurations(
  onProgress?: (msg: string) => void,
): Promise<{ success: boolean; error?: string }> {
  try {
    onProgress?.('Réinitialisation des configurations...')
    await apiRequest('/api/reset', {
      method: 'POST',
      body: JSON.stringify({ scope: 'config' }),
    })
    return { success: true }
  } catch (err) {
    return { success: false, error: formatPocketBaseError(err) }
  }
}

export async function resetPocketBaseAllData(
  onProgress?: (msg: string, pct: number) => void,
): Promise<{ success: boolean; totalDeleted: number; error?: string }> {
  try {
    onProgress?.('Nettoyage complet de la base de données...', 30)
    const stats = await getPocketBaseStats()
    const total =
      stats.counts.transactions +
      stats.counts.fixedExpenses +
      stats.counts.categories +
      stats.counts.types +
      stats.counts.rules +
      stats.counts.budgetRules
    await apiRequest('/api/reset', {
      method: 'POST',
      body: JSON.stringify({ scope: 'all' }),
    })
    onProgress?.('Nettoyage complet terminé.', 100)
    return { success: true, totalDeleted: total }
  } catch (err) {
    return { success: false, totalDeleted: 0, error: formatPocketBaseError(err) }
  }
}
