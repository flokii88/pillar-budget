import { RECONCILIATION_TYPE } from '@/lib/constants'
import { centsToEuros, eurosToCents, parseDecimalToCents, sumCents } from '@/lib/money'
import type { BudgetCategory, Transaction } from '@/lib/types'
import { parseDateToTimestamp, resolveTypeForCategory } from '@/lib/utils'

export type SortKey = 'date' | 'libelle_simplifie' | 'type' | 'categorie' | 'debit' | 'credit' | null
export type SortOrder = 'asc' | 'desc'

export interface TransactionFilterSortOptions {
  search: string
  typeFilter: string
  catFilter: string
  sortKey: SortKey
  sortOrder: SortOrder
}

export interface TransactionTotals {
  debitCents: number
  creditCents: number
  debit: number
  credit: number
}

export interface PaginatedResult<T> {
  items: T[]
  totalItems: number
  totalPages: number
  currentPage: number
  startIndex: number
  endIndex: number
}

function compareTransactions(a: Transaction, b: Transaction, sortKey: Exclude<SortKey, null>): number {
  switch (sortKey) {
    case 'date':
      return parseDateToTimestamp(a.date) - parseDateToTimestamp(b.date)
    case 'debit':
      return eurosToCents(a.debit) - eurosToCents(b.debit)
    case 'credit':
      return eurosToCents(a.credit) - eurosToCents(b.credit)
    case 'libelle_simplifie':
      return (a.libelle_simplifie || '').toLowerCase().localeCompare((b.libelle_simplifie || '').toLowerCase())
    case 'type':
      return (a.type || '').toLowerCase().localeCompare((b.type || '').toLowerCase())
    case 'categorie':
      return (a.categorie || '').toLowerCase().localeCompare((b.categorie || '').toLowerCase())
  }
}

export function filterAndSortTransactions(
  transactions: readonly Transaction[],
  options: TransactionFilterSortOptions
): Transaction[] {
  const query = options.search.trim().toLowerCase()

  const filtered = transactions.filter(tx => {
    const matchSearch =
      !query ||
      tx.libelle_simplifie.toLowerCase().includes(query) ||
      tx.libelle_operation.toLowerCase().includes(query) ||
      tx.categorie.toLowerCase().includes(query) ||
      tx.type.toLowerCase().includes(query)
    const matchType = !options.typeFilter || tx.type === options.typeFilter
    const matchCat = !options.catFilter || tx.categorie === options.catFilter
    return matchSearch && matchType && matchCat
  })

  if (!options.sortKey) {
    return filtered
  }

  const key = options.sortKey
  const direction = options.sortOrder === 'asc' ? 1 : -1

  return [...filtered].sort((a, b) => compareTransactions(a, b, key) * direction)
}

export function computeTransactionTotals(transactions: readonly Transaction[]): TransactionTotals {
  const debitCents = sumCents(transactions.map(t => eurosToCents(t.debit)))
  const creditCents = sumCents(transactions.map(t => eurosToCents(t.credit)))
  return {
    debitCents,
    creditCents,
    debit: centsToEuros(debitCents),
    credit: centsToEuros(creditCents),
  }
}

export function paginateTransactions<T>(
  items: readonly T[],
  requestedPage: number,
  pageSize: number | null
): PaginatedResult<T> {
  const totalItems = items.length
  if (totalItems === 0) {
    return {
      items: [],
      totalItems: 0,
      totalPages: 1,
      currentPage: 1,
      startIndex: 0,
      endIndex: 0,
    }
  }

  if (pageSize === null || pageSize <= 0) {
    return {
      items: [...items],
      totalItems,
      totalPages: 1,
      currentPage: 1,
      startIndex: 1,
      endIndex: totalItems,
    }
  }

  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize))
  const currentPage = Math.min(Math.max(1, requestedPage), totalPages)
  const sliceStart = (currentPage - 1) * pageSize
  const sliceEnd = Math.min(sliceStart + pageSize, totalItems)

  return {
    items: items.slice(sliceStart, sliceEnd),
    totalItems,
    totalPages,
    currentPage,
    startIndex: sliceStart + 1,
    endIndex: sliceEnd,
  }
}

export function applyTypeChange(
  newType: string,
  currentCategory: string | undefined,
  categories: readonly BudgetCategory[]
): { type: string; categorie: string } {
  const allowed = categories.filter(c => c.types.includes(newType))
  const currentCatStillValid = Boolean(currentCategory) && allowed.some(c => c.nom === currentCategory)
  return {
    type: newType,
    categorie: currentCatStillValid ? (currentCategory ?? '') : (allowed[0]?.nom ?? ''),
  }
}

export function applyCategorySelect(
  selectedCategory: string,
  currentType: string | undefined,
  currentCreditCents: number,
  categories: readonly BudgetCategory[]
): { categorie: string; type: string } {
  const linkedType = resolveTypeForCategory([...categories], selectedCategory, currentType)
  return {
    categorie: selectedCategory,
    type: currentCreditCents > 0 ? 'Revenu' : (linkedType || currentType || 'Essentielle'),
  }
}

export function applyDebitInput(
  rawDebit: string,
  current: { type?: string; categorie?: string; credit?: number },
  categories: readonly BudgetCategory[]
): { debit: number; credit: number; type: string } {
  const debitCents = Math.max(0, parseDecimalToCents(rawDebit))
  const debit = centsToEuros(debitCents)
  const currentType = current.type || 'Essentielle'

  if (currentType === RECONCILIATION_TYPE) {
    return {
      debit,
      credit: debitCents > 0 ? 0 : (current.credit ?? 0),
      type: RECONCILIATION_TYPE,
    }
  }

  const linkedType = resolveTypeForCategory([...categories], current.categorie || 'Divers', currentType)
  return {
    debit,
    credit: debitCents > 0 ? 0 : (current.credit ?? 0),
    type: debitCents > 0 ? (linkedType || 'Essentielle') : currentType,
  }
}

export function applyCreditInput(
  rawCredit: string,
  current: { type?: string; categorie?: string; debit?: number },
  categories: readonly BudgetCategory[]
): { credit: number; debit: number; type: string } {
  const creditCents = Math.max(0, parseDecimalToCents(rawCredit))
  const credit = centsToEuros(creditCents)
  const currentType = current.type || 'Essentielle'

  if (currentType === RECONCILIATION_TYPE) {
    return {
      credit,
      debit: creditCents > 0 ? 0 : (current.debit ?? 0),
      type: RECONCILIATION_TYPE,
    }
  }

  return {
    credit,
    debit: creditCents > 0 ? 0 : (current.debit ?? 0),
    type:
      creditCents > 0
        ? 'Revenu'
        : currentType === 'Revenu'
          ? resolveTypeForCategory([...categories], current.categorie || '')
          : currentType,
  }
}
