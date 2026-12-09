import type { BudgetCategory, CategorizationRule, Transaction } from './types'
import { autoCategorize, dateToMois, resolveTypeForCategory } from './utils'
import { parseDecimalToCents, centsToEuros } from './money'

export { parseDecimalToCents, centsToEuros }

export interface NormalizedDate {
  /** ISO date-only string YYYY-MM-DD (empty string if input cannot be parsed) */
  booking_date: string
  /** Legacy Pillar Budget format DD/MM/YYYY */
  date: string
  /** Legacy Pillar Budget month format MM/YYYY */
  mois: string
}

export interface DebitCreditCents {
  debitCents: number
  creditCents: number
}

export type CreditDebitIndicator = 'CRDT' | 'DBIT'

export interface RawTransactionInput {
  rawDate: string
  libelle_operation: string
  libelle_simplifie?: string
  /** Single signed amount string (e.g. "-12,50" or "120.00") */
  signedAmount?: string
  /** Separate debit/credit strings (CSV with 2 columns) */
  debitRaw?: string
  creditRaw?: string
  /** Enable Banking style unsigned decimal string + CRDT/DBIT indicator */
  amount?: string
  creditDebitIndicator?: CreditDebitIndicator
  /** Explicit category provided by source (e.g. CSV category column) */
  categoryOverride?: string | null
}

export interface NormalizedTransaction
  extends Omit<Transaction, 'id' | 'created' | 'updated'> {
  booking_date: string
  debitCents: number
  creditCents: number
}

/**
 * Normalizes a raw date string (ISO YYYY-MM-DD, ISO datetime, or DD/MM/YYYY)
 * into booking_date (YYYY-MM-DD), date (DD/MM/YYYY), and mois (MM/YYYY).
 */
export function normalizeDate(rawDate: string): NormalizedDate {
  const trimmed = (rawDate || '').trim()

  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed)
  if (isoMatch) {
    const year = isoMatch[1] ?? ''
    const month = isoMatch[2] ?? ''
    const day = isoMatch[3] ?? ''
    const date = `${day}/${month}/${year}`
    return {
      booking_date: `${year}-${month}-${day}`,
      date,
      mois: `${month}/${year}`,
    }
  }

  const frMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(trimmed)
  if (frMatch) {
    const day = (frMatch[1] ?? '').padStart(2, '0')
    const month = (frMatch[2] ?? '').padStart(2, '0')
    const year = frMatch[3] ?? ''
    const date = `${day}/${month}/${year}`
    return {
      booking_date: `${year}-${month}-${day}`,
      date,
      mois: `${month}/${year}`,
    }
  }

  return {
    booking_date: '',
    date: trimmed,
    mois: dateToMois(trimmed),
  }
}

/**
 * Maps a signed amount in integer cents into unsigned debitCents / creditCents.
 */
export function normalizeSignedAmountToDebitCreditCents(
  signedCents: number,
): DebitCreditCents {
  if (signedCents < 0) {
    return { debitCents: Math.abs(signedCents), creditCents: 0 }
  }
  if (signedCents > 0) {
    return { debitCents: 0, creditCents: signedCents }
  }
  return { debitCents: 0, creditCents: 0 }
}

/**
 * Pure normalization of a raw transaction (CSV or Open Banking) into Pillar Budget's
 * Transaction shape, with integer-cent amounts and autoCategorize applied.
 * Returns null if both debit and credit are 0.
 */
export function normalizeRawTransaction(
  input: RawTransactionInput,
  rules: CategorizationRule[] = [],
  categories: BudgetCategory[] = [],
): NormalizedTransaction | null {
  let debitCents = 0
  let creditCents = 0

  if (input.amount !== undefined && input.creditDebitIndicator !== undefined) {
    const absCents = Math.abs(parseDecimalToCents(input.amount))
    if (input.creditDebitIndicator === 'DBIT') {
      debitCents = absCents
    } else {
      creditCents = absCents
    }
  } else if (input.signedAmount !== undefined) {
    const signedCents = parseDecimalToCents(input.signedAmount)
    const split = normalizeSignedAmountToDebitCreditCents(signedCents)
    debitCents = split.debitCents
    creditCents = split.creditCents
  } else {
    debitCents = Math.abs(parseDecimalToCents(input.debitRaw ?? ''))
    creditCents = Math.abs(parseDecimalToCents(input.creditRaw ?? ''))
  }

  if (debitCents === 0 && creditCents === 0) {
    return null
  }

  const normalizedDate = normalizeDate(input.rawDate)
  const libelleOp = input.libelle_operation || ''
  const libelleSimplifie = input.libelle_simplifie || libelleOp

  const isCredit = creditCents > 0
  const auto = autoCategorize(libelleSimplifie || libelleOp, rules, categories)
  const catFromSource = input.categoryOverride || null

  const finalCategory = isCredit
    ? catFromSource || 'Revenus'
    : catFromSource || auto.categorie
  const finalType = isCredit
    ? 'Revenu'
    : resolveTypeForCategory(categories, finalCategory) || auto.type

  return {
    date: normalizedDate.date,
    booking_date: normalizedDate.booking_date,
    mois: normalizedDate.mois,
    libelle_simplifie: libelleSimplifie,
    libelle_operation: libelleOp,
    categorie: finalCategory,
    type: finalType,
    debitCents: isCredit ? 0 : debitCents,
    creditCents: isCredit ? creditCents : 0,
    debit: isCredit ? 0 : centsToEuros(debitCents),
    credit: isCredit ? centsToEuros(creditCents) : 0,
  }
}
