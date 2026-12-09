import { describe, it, expect } from 'vitest'
import { computeFixedExpensesStatus } from '../fixedExpensesMatching'
import { RECONCILIATION_TYPE } from '../constants'
import type { FixedExpense, Transaction } from '../types'

function makeExpense(overrides: Partial<FixedExpense>): FixedExpense {
  return {
    id: 'exp-1',
    libelle: 'Loyer',
    pattern: 'LOYER',
    categorie: 'Logement',
    type: 'Essentielle',
    montant: 850,
    actif: true,
    ordre: 1,
    ...overrides,
  }
}

function makeTx(overrides: Partial<Transaction>): Transaction {
  return {
    id: 'tx-1',
    date: '05/11/2026',
    mois: '11/2026',
    libelle_simplifie: 'Loyer',
    libelle_operation: 'VIR LOYER NOVEMBRE',
    categorie: 'Logement',
    type: 'Essentielle',
    debit: 850,
    credit: 0,
    ignore_dashboard: false,
    ...overrides,
  }
}

describe('computeFixedExpensesStatus', () => {
  it('prioritizes manual match (fixed_expense_id) over automatic match', () => {
    const expenses = [makeExpense({ id: 'exp-1', pattern: 'LOYER', montant: 850 })]
    const txs = [
      makeTx({ id: 'tx-auto', debit: 850, libelle_operation: 'VIR LOYER AUTO' }),
      makeTx({ id: 'tx-manual', debit: 860, libelle_operation: 'AUTRE LIBELLE', fixed_expense_id: 'exp-1' }),
    ]

    const summary = computeFixedExpensesStatus(expenses, txs, '11/2026', 0)
    expect(summary.paidCount).toBe(1)
    expect(summary.items[0]?.matchType).toBe('manual')
    expect(summary.items[0]?.matchedTransaction?.id).toBe('tx-manual')
  })

  it('matches automatically with exact amount (tolerance = 0) and rejects 1-cent difference', () => {
    const expenses = [
      makeExpense({ id: 'e1', libelle: 'Netflix', pattern: 'NETFLIX', montant: 15.99, ordre: 1 }),
      makeExpense({ id: 'e2', libelle: 'Spotify', pattern: 'SPOTIFY', montant: 10.99, ordre: 2 }),
    ]
    const txs = [
      makeTx({ id: 't1', libelle_operation: 'CB NETFLIX.COM', debit: 15.99 }),
      makeTx({ id: 't2', libelle_operation: 'CB SPOTIFY', debit: 11.0 }), // 1 cent off
    ]

    const summary = computeFixedExpensesStatus(expenses, txs, '11/2026', 0)
    expect(summary.items[0]?.status).toBe('paid')
    expect(summary.items[0]?.matchType).toBe('auto')
    expect(summary.items[1]?.status).toBe('pending')
    expect(summary.items[1]?.matchType).toBe('none')
  })

  it('matches within toleranceEuro and selects the closest candidate amount', () => {
    const expenses = [makeExpense({ id: 'e1', libelle: 'EDF', pattern: 'EDF', montant: 100.0 })]
    const txs = [
      makeTx({ id: 't-far', libelle_operation: 'PRLV EDF', debit: 100.45 }),
      makeTx({ id: 't-close', libelle_operation: 'PRLV EDF', debit: 100.1 }),
    ]

    const summary = computeFixedExpensesStatus(expenses, txs, '11/2026', 0.5)
    expect(summary.items[0]?.status).toBe('paid')
    expect(summary.items[0]?.matchedTransaction?.id).toBe('t-close')
  })

  it('never assigns the same transaction to two different fixed expenses', () => {
    const expenses = [
      makeExpense({ id: 'e1', libelle: 'Abo 1', pattern: 'FREE', montant: 19.99, ordre: 1 }),
      makeExpense({ id: 'e2', libelle: 'Abo 2', pattern: 'FREE', montant: 19.99, ordre: 2 }),
    ]
    const txs = [makeTx({ id: 't1', libelle_operation: 'PRLV FREE MOBILE', debit: 19.99 })]

    const summary = computeFixedExpensesStatus(expenses, txs, '11/2026', 0)
    expect(summary.paidCount).toBe(1)
    expect(summary.pendingCount).toBe(1)
    expect(summary.items[0]?.status).toBe('paid')
    expect(summary.items[1]?.status).toBe('pending')
  })

  it('ignores inactive expenses, ignore_dashboard transactions, and RECONCILIATION_TYPE', () => {
    const expenses = [
      makeExpense({ id: 'e-inactive', actif: false, pattern: 'LOYER', montant: 500 }),
      makeExpense({ id: 'e-active', actif: true, pattern: 'LOYER', montant: 850 }),
    ]
    const txs = [
      makeTx({ id: 't1', debit: 850, ignore_dashboard: true }),
      makeTx({ id: 't2', debit: 850, type: RECONCILIATION_TYPE }),
    ]

    const summary = computeFixedExpensesStatus(expenses, txs, '11/2026', 0)
    expect(summary.items).toHaveLength(1)
    expect(summary.paidCount).toBe(0)
    expect(summary.pendingCount).toBe(1)
    expect(summary.totalExpected).toBe(850)
    expect(summary.totalPaid).toBe(0)
    expect(summary.totalPending).toBe(850)
  })

  it('computes totals accurately without floating-point drift', () => {
    const expenses = [
      makeExpense({ id: 'e1', pattern: 'A', montant: 0.1, ordre: 1 }),
      makeExpense({ id: 'e2', pattern: 'B', montant: 0.2, ordre: 2 }),
    ]
    const txs = [makeTx({ id: 't1', libelle_operation: 'A', debit: 0.1 })]

    const summary = computeFixedExpensesStatus(expenses, txs, '11/2026', 0)
    expect(summary.totalExpected).toBe(0.3)
    expect(summary.totalPaid).toBe(0.1)
    expect(summary.totalPending).toBe(0.2)
  })
})
