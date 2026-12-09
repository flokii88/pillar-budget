import { describe, it, expect } from 'vitest'
import { computeDashboard } from '../utils'
import { RECONCILIATION_TYPE } from '../constants'
import type { BudgetRules, Transaction } from '../types'

function makeTx(overrides: Partial<Transaction>): Transaction {
  return {
    id: 'tx-1',
    date: '15/11/2026',
    mois: '11/2026',
    libelle_simplifie: 'Opération',
    libelle_operation: 'OPERATION',
    categorie: 'Alimentation',
    type: 'Essentielle',
    debit: 0,
    credit: 0,
    ignore_dashboard: false,
    ...overrides,
  }
}

const BASE_RULES: BudgetRules = {
  revenus_theoriques: 3000,
  taux_essentielle: 0.55,
  taux_loisirs: 0.25,
  taux_epargne: 0.20,
  ventilation_epargne: [
    { id: 's-1', libelle: 'Livret A', mode: 'fixe', valeur: 200 },
    { id: 's-2', libelle: 'PEA', mode: 'pourcentage', valeur: 60 },
    { id: 's-3', libelle: 'Vacances', mode: 'pourcentage', valeur: 40 },
  ],
  devise: 'EUR',
}

describe('computeDashboard', () => {
  it('computes 55/25/20 budgets, actuals, variances and balance for the target month only', () => {
    const txs: Transaction[] = [
      makeTx({ id: '1', type: 'Revenu', credit: 3200 }),
      makeTx({ id: '2', type: 'Essentielle', debit: 1200.5 }),
      makeTx({ id: '3', type: 'Loisirs', debit: 350.25 }),
      makeTx({ id: '4', type: 'Epargne', debit: 500 }),
      // Different month — must be ignored
      makeTx({ id: '5', mois: '10/2026', type: 'Essentielle', debit: 999 }),
    ]

    const result = computeDashboard(txs, '11/2026', BASE_RULES)

    expect(result.total_revenus_reels).toBe(3200)
    expect(result.total_revenus_theoriques).toBe(3000)
    expect(result.total_depenses).toBe(2050.75)
    expect(result.solde_theorique).toBe(1149.25)

    expect(result.budget_essentielle).toBe(1650)
    expect(result.reel_essentielle).toBe(1200.5)
    expect(result.ecart_essentielle).toBe(449.5)

    expect(result.budget_loisirs).toBe(750)
    expect(result.reel_loisirs).toBe(350.25)
    expect(result.ecart_loisirs).toBe(399.75)

    expect(result.budget_epargne).toBe(600)
    expect(result.reel_epargne).toBe(500)
    expect(result.ecart_epargne).toBe(100)

    expect(result.savings?.montant_total).toBe(500)
    expect(result.savings?.total_fixe).toBe(200)
    expect(result.savings?.restant_pourcentage).toBe(300)
    expect(result.savings?.items.map(i => i.montantCalcule)).toEqual([200, 180, 120])
  })

  it('excludes transactions flagged ignore_dashboard and excludes RECONCILIATION_TYPE from expenses', () => {
    const txs: Transaction[] = [
      makeTx({ id: '1', type: 'Revenu', credit: 2000 }),
      makeTx({ id: '2', type: 'Essentielle', debit: 100 }),
      makeTx({ id: '3', type: 'Essentielle', debit: 500, ignore_dashboard: true }),
      makeTx({ id: '4', type: RECONCILIATION_TYPE, debit: 250 }),
    ]

    const result = computeDashboard(txs, '11/2026', BASE_RULES)
    expect(result.total_depenses).toBe(100)
    expect(result.reel_essentielle).toBe(100)
    expect(result.solde_theorique).toBe(1900)
  })

  it('avoids floating-point drift on sums and variances (0.10 + 0.20 === 0.30)', () => {
    const txs: Transaction[] = [
      makeTx({ id: '1', type: 'Revenu', credit: 0.3 }),
      makeTx({ id: '2', type: 'Essentielle', debit: 0.1 }),
      makeTx({ id: '3', type: 'Essentielle', debit: 0.2 }),
    ]

    const result = computeDashboard(txs, '11/2026', {
      ...BASE_RULES,
      revenus_theoriques: 1,
      taux_essentielle: 0.3,
      taux_loisirs: 0.5,
      taux_epargne: 0.2,
      ventilation_epargne: [],
    })

    expect(result.reel_essentielle).toBe(0.3)
    expect(result.total_depenses).toBe(0.3)
    expect(result.solde_theorique).toBe(0)
    expect(result.ecart_essentielle).toBe(0)
  })

  it('allocates fixed savings pro-rata without losing a cent when actual savings < total_fixe', () => {
    const rules: BudgetRules = {
      ...BASE_RULES,
      ventilation_epargne: [
        { id: 'f1', libelle: 'A', mode: 'fixe', valeur: 100 },
        { id: 'f2', libelle: 'B', mode: 'fixe', valeur: 100 },
        { id: 'f3', libelle: 'C', mode: 'fixe', valeur: 100 },
        { id: 'p1', libelle: 'Pct', mode: 'pourcentage', valeur: 100 },
      ],
    }

    const txs: Transaction[] = [
      makeTx({ id: '1', type: 'Epargne', debit: 1 }), // 100 cents split across 3 equal fixed rules
    ]

    const result = computeDashboard(txs, '11/2026', rules)
    expect(result.savings?.montant_total).toBe(1)
    expect(result.savings?.restant_pourcentage).toBe(0)
    expect(result.savings?.items.map(i => i.montantCalcule)).toEqual([0.34, 0.33, 0.33, 0])
  })

  it('handles empty transactions and zero theoretical income gracefully', () => {
    const result = computeDashboard([], '11/2026', {
      ...BASE_RULES,
      revenus_theoriques: 0,
      ventilation_epargne: [],
    })

    expect(result.total_revenus_reels).toBe(0)
    expect(result.total_depenses).toBe(0)
    expect(result.solde_theorique).toBe(0)
    expect(result.savings?.items).toEqual([])
  })
})
