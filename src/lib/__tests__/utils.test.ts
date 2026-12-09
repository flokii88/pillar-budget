import { describe, it, expect } from 'vitest'
import {
  autoCategorize,
  resolveCategoryTypes,
  resolveTypeForCategory,
  countDuplicateTransactions,
  parseCSVAmount,
  dateToMois,
  parseDateToTimestamp,
  getAvailableMonths,
  formatCurrency,
} from '../utils'
import type { BudgetCategory, CategorizationRule, Transaction } from '../types'

const CATEGORIES: BudgetCategory[] = [
  { id: '1', nom: 'Alimentation', types: ['Essentielle', 'Loisirs'] },
  { id: '2', nom: 'Salaire', types: ['Revenu'] },
]

const RULES: CategorizationRule[] = [
  { id: 'r1', pattern: 'LECLERC', categorie: 'Alimentation', type: 'Essentielle' },
  { id: 'r2', pattern: 'LECLERC DRIVE', categorie: 'Alimentation', type: 'Loisirs' },
]

describe('utils — category & autoCategorize', () => {
  it('resolves category types case-insensitively and preserves valid preferredType', () => {
    expect(resolveCategoryTypes(CATEGORIES, ' alimentation ')).toEqual(['Essentielle', 'Loisirs'])
    expect(resolveCategoryTypes(CATEGORIES, 'Unknown')).toEqual(['Essentielle'])
    expect(resolveTypeForCategory(CATEGORIES, 'Alimentation', 'Loisirs')).toBe('Loisirs')
    expect(resolveTypeForCategory(CATEGORIES, 'Alimentation', 'Revenu')).toBe('Essentielle')
  })

  it('autoCategorize matches first matching rule case-insensitively and falls back cleanly', () => {
    expect(autoCategorize('cb leclerc drive paris', RULES, CATEGORIES)).toEqual({
      categorie: 'Alimentation',
      libelle_simplifie: 'LECLERC',
      type: 'Essentielle',
    })

    expect(autoCategorize('BOULANGERIE DUPONT PARIS', RULES, CATEGORIES)).toEqual({
      categorie: 'Alimentation',
      libelle_simplifie: 'BOULANGERIE DUPONT',
      type: 'Essentielle',
    })
  })
})

describe('utils — parseCSVAmount & dates', () => {
  it('parses CSV amounts cleanly without parseFloat drift', () => {
    expect(parseCSVAmount('1 234,56 €')).toBe(1234.56)
    expect(parseCSVAmount('-42,10')).toBe(42.1)
    expect(parseCSVAmount('')).toBe(0)
    expect(parseCSVAmount('   ')).toBe(0)
  })

  it('converts DD/MM/YYYY to MM/YYYY and timestamps', () => {
    expect(dateToMois('05/11/2026')).toBe('11/2026')
    expect(parseDateToTimestamp('01/01/2026')).toBeLessThan(parseDateToTimestamp('02/01/2026'))
    expect(parseDateToTimestamp('')).toBe(0)
  })

  it('lists available months sorted newest first and always includes current month', () => {
    const txs = [
      { mois: '01/2025' },
      { mois: '12/2025' },
      { mois: '06/2025' },
    ] as Transaction[]

    const months = getAvailableMonths(txs)
    expect(months).toContain('01/2025')
    expect(months).toContain('12/2025')
    expect(months.indexOf('12/2025')).toBeLessThan(months.indexOf('06/2025'))
    expect(months.indexOf('06/2025')).toBeLessThan(months.indexOf('01/2025'))
  })
})

describe('utils — countDuplicateTransactions & formatCurrency', () => {
  it('counts exact duplicates ignoring case and surrounding spaces on label', () => {
    const txs = [
      { id: '1', date: '01/11/2026', debit: 10, credit: 0, libelle_operation: 'CB CAFE', libelle_simplifie: '' },
      { id: '2', date: '01/11/2026', debit: 10, credit: 0, libelle_operation: ' cb cafe ', libelle_simplifie: '' },
      { id: '3', date: '01/11/2026', debit: 12, credit: 0, libelle_operation: 'CB CAFE', libelle_simplifie: '' },
    ] as Transaction[]

    expect(countDuplicateTransactions(txs)).toBe(1)
  })

  it('formats supported currencies and falls back to EUR on invalid code', () => {
    expect(formatCurrency(12.5, 'USD')).toContain('$')
    expect(formatCurrency(12.5, 'INVALID')).toContain('€')
  })
})
