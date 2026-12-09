import { describe, it, expect } from 'vitest'
import {
  filterAndSortTransactions,
  computeTransactionTotals,
  paginateTransactions,
  applyTypeChange,
  applyCategorySelect,
  applyDebitInput,
  applyCreditInput,
} from '../transactionTableLogic'
import { RECONCILIATION_TYPE } from '@/lib/constants'
import type { BudgetCategory, Transaction } from '@/lib/types'

const CATEGORIES: BudgetCategory[] = [
  { id: 'c1', nom: 'Alimentation', types: ['Essentielle'] },
  { id: 'c2', nom: 'Restaurant', types: ['Loisirs'] },
  { id: 'c3', nom: 'Courses Mix', types: ['Essentielle', 'Loisirs'] },
  { id: 'c4', nom: 'Salaire', types: ['Revenu'] },
]

function makeTx(overrides: Partial<Transaction>): Transaction {
  return {
    id: 'tx-1',
    date: '15/11/2026',
    mois: '11/2026',
    libelle_simplifie: 'Leclerc',
    libelle_operation: 'CB E.LECLERC PARIS',
    categorie: 'Alimentation',
    type: 'Essentielle',
    debit: 0,
    credit: 0,
    ignore_dashboard: false,
    ...overrides,
  }
}

describe('transactionTableLogic — filterAndSortTransactions', () => {
  const list: Transaction[] = [
    makeTx({ id: '1', date: '05/11/2026', libelle_simplifie: 'Boulangerie', categorie: 'Alimentation', type: 'Essentielle', debit: 4.5 }),
    makeTx({ id: '2', date: '12/11/2026', libelle_simplifie: 'Cinéma', categorie: 'Restaurant', type: 'Loisirs', debit: 24 }),
    makeTx({ id: '3', date: '01/11/2026', libelle_simplifie: 'Salaire ACME', categorie: 'Salaire', type: 'Revenu', credit: 2800 }),
  ]

  it('filters by search query (across label, raw op, category and type), typeFilter and catFilter', () => {
    expect(filterAndSortTransactions(list, { search: 'acme', typeFilter: '', catFilter: '', sortKey: 'date', sortOrder: 'desc' }).map(t => t.id)).toEqual(['3'])
    expect(filterAndSortTransactions(list, { search: '', typeFilter: 'Loisirs', catFilter: '', sortKey: 'date', sortOrder: 'desc' }).map(t => t.id)).toEqual(['2'])
    expect(filterAndSortTransactions(list, { search: '', typeFilter: 'Essentielle', catFilter: 'Alimentation', sortKey: 'date', sortOrder: 'desc' }).map(t => t.id)).toEqual(['1'])
  })

  it('sorts deterministically by date, debit, credit, and text columns', () => {
    expect(filterAndSortTransactions(list, { search: '', typeFilter: '', catFilter: '', sortKey: 'date', sortOrder: 'desc' }).map(t => t.id)).toEqual(['2', '1', '3'])
    expect(filterAndSortTransactions(list, { search: '', typeFilter: '', catFilter: '', sortKey: 'date', sortOrder: 'asc' }).map(t => t.id)).toEqual(['3', '1', '2'])
    expect(filterAndSortTransactions(list, { search: '', typeFilter: '', catFilter: '', sortKey: 'debit', sortOrder: 'desc' }).map(t => t.id)).toEqual(['2', '1', '3'])
    expect(filterAndSortTransactions(list, { search: '', typeFilter: '', catFilter: '', sortKey: 'credit', sortOrder: 'desc' }).map(t => t.id)).toEqual(['3', '1', '2'])
    expect(filterAndSortTransactions(list, { search: '', typeFilter: '', catFilter: '', sortKey: 'libelle_simplifie', sortOrder: 'asc' }).map(t => t.id)).toEqual(['1', '2', '3'])
  })
})

describe('transactionTableLogic — computeTransactionTotals', () => {
  it('computes debit and credit totals in exact integer cents without floating-point drift', () => {
    const txs = [
      makeTx({ id: '1', debit: 0.1, credit: 0 }),
      makeTx({ id: '2', debit: 0.2, credit: 0 }),
      makeTx({ id: '3', debit: 0, credit: 0.1 }),
      makeTx({ id: '4', debit: 0, credit: 0.2 }),
    ]

    expect(computeTransactionTotals(txs)).toEqual({
      debitCents: 30,
      creditCents: 30,
      debit: 0.3,
      credit: 0.3,
    })
  })
})

describe('transactionTableLogic — paginateTransactions', () => {
  const items = Array.from({ length: 120 }, (_, i) => makeTx({ id: `tx-${i + 1}` }))

  it('paginates properly and clamps out-of-range page numbers', () => {
    const page1 = paginateTransactions(items, 1, 50)
    expect(page1.items).toHaveLength(50)
    expect(page1.totalPages).toBe(3)
    expect(page1.currentPage).toBe(1)
    expect(page1.startIndex).toBe(1)
    expect(page1.endIndex).toBe(50)

    const page3 = paginateTransactions(items, 99, 50)
    expect(page3.currentPage).toBe(3)
    expect(page3.items).toHaveLength(20)
    expect(page3.startIndex).toBe(101)
    expect(page3.endIndex).toBe(120)
  })

  it('returns all items when pageSize is null (show all)', () => {
    const all = paginateTransactions(items, 1, null)
    expect(all.items).toHaveLength(120)
    expect(all.totalPages).toBe(1)
  })
})

describe('transactionTableLogic — row state transitions', () => {
  it('resets category when switching to a type incompatible with the current category', () => {
    expect(applyTypeChange('Loisirs', 'Alimentation', CATEGORIES)).toEqual({
      type: 'Loisirs',
      categorie: 'Restaurant',
    })
    expect(applyTypeChange('Loisirs', 'Courses Mix', CATEGORIES)).toEqual({
      type: 'Loisirs',
      categorie: 'Courses Mix',
    })
  })

  it('keeps type as Revenu when selecting a category while credit > 0', () => {
    expect(applyCategorySelect('Alimentation', 'Revenu', 1000, CATEGORIES)).toEqual({
      categorie: 'Alimentation',
      type: 'Revenu',
    })
    expect(applyCategorySelect('Restaurant', 'Essentielle', 0, CATEGORIES)).toEqual({
      categorie: 'Restaurant',
      type: 'Loisirs',
    })
  })

  it('clears debit and forces Revenu when credit > 0 (except RECONCILIATION_TYPE)', () => {
    expect(applyCreditInput('250,50', { type: 'Essentielle', categorie: 'Alimentation', debit: 10 }, CATEGORIES)).toEqual({
      credit: 250.5,
      debit: 0,
      type: 'Revenu',
    })

    expect(applyCreditInput('10', { type: RECONCILIATION_TYPE, categorie: 'Réconciliation', debit: 5 }, CATEGORIES)).toEqual({
      credit: 10,
      debit: 0,
      type: RECONCILIATION_TYPE,
    })
  })

  it('clears credit and resolves linked category type when debit > 0', () => {
    expect(applyDebitInput('42,90', { type: 'Revenu', categorie: 'Restaurant', credit: 100 }, CATEGORIES)).toEqual({
      debit: 42.9,
      credit: 0,
      type: 'Loisirs',
    })
  })
})
