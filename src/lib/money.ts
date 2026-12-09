import { getActiveLanguage } from '@/i18n/locale'
import { DEFAULT_CURRENCY, SUPPORTED_CURRENCIES } from './constants'

function normalizeZero(value: number): number {
  return value === 0 ? 0 : value
}

function assertSafeCents(value: number, label: string): number {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${label} must be a safe integer number of cents`)
  }
  return normalizeZero(value)
}

/**
 * Parses a decimal string into exact integer cents without using parseFloat.
 * Supports French ("1 234,56 €", "-12,50"), English ("1,234.56", "-12.50"),
 * and API decimal strings ("1.23"). Rounds half-up beyond 2 decimal places.
 */
export function parseDecimalToCents(raw: string): number {
  if (!raw) return 0
  const trimmed = raw.trim()
  if (!trimmed) return 0

  const stripped = trimmed.replace(/[^0-9.,+-]/g, '')
  if (!stripped) return 0

  let sign = 1
  let body = stripped
  if (body.startsWith('-')) {
    sign = -1
    body = body.slice(1)
  } else if (body.startsWith('+')) {
    body = body.slice(1)
  }
  body = body.replace(/[+-]/g, '')
  if (!body) return 0

  const lastDot = body.lastIndexOf('.')
  const lastComma = body.lastIndexOf(',')

  let decimalSeparatorIndex = -1
  if (lastDot !== -1 && lastComma !== -1) {
    decimalSeparatorIndex = Math.max(lastDot, lastComma)
  } else if (lastComma !== -1) {
    decimalSeparatorIndex = lastComma
  } else if (lastDot !== -1) {
    decimalSeparatorIndex = lastDot
  }

  let integerPartStr: string
  let fractionalPartStr: string

  if (decimalSeparatorIndex === -1) {
    integerPartStr = body.replace(/[.,]/g, '')
    fractionalPartStr = ''
  } else {
    integerPartStr = body.slice(0, decimalSeparatorIndex).replace(/[.,]/g, '')
    fractionalPartStr = body.slice(decimalSeparatorIndex + 1).replace(/[.,]/g, '')
  }

  const integerPart = integerPartStr ? Number.parseInt(integerPartStr, 10) : 0
  if (!Number.isSafeInteger(integerPart)) return 0

  const firstTwo = fractionalPartStr.slice(0, 2).padEnd(2, '0')
  let centsPart = Number.parseInt(firstTwo, 10)
  const thirdDigitChar = fractionalPartStr.charAt(2)
  if (thirdDigitChar >= '5' && thirdDigitChar <= '9') {
    centsPart += 1
  }

  const totalCents = integerPart * 100 + centsPart
  return totalCents === 0 ? 0 : sign * totalCents
}

/**
 * Converts integer cents into a euro decimal number for legacy PocketBase fields.
 */
export function centsToEuros(cents: number): number {
  const safe = assertSafeCents(cents, 'cents')
  if (safe === 0) return 0
  return safe / 100
}

/**
 * Converts a legacy euro number (from PocketBase) or decimal string into exact integer cents.
 */
export function eurosToCents(amount: number | string | null | undefined): number {
  if (amount === null || amount === undefined) return 0
  if (typeof amount === 'string') {
    return parseDecimalToCents(amount)
  }
  if (!Number.isFinite(amount)) return 0
  const rounded = Math.round(amount * 100)
  return normalizeZero(rounded)
}

/**
 * Adds any number of integer cent amounts safely.
 */
export function addCents(...values: number[]): number {
  let total = 0
  for (const val of values) {
    total += assertSafeCents(val, 'addCents operand')
  }
  return assertSafeCents(total, 'addCents total')
}

/**
 * Sums an array of integer cent amounts safely.
 */
export function sumCents(values: readonly number[]): number {
  let total = 0
  for (const val of values) {
    total += assertSafeCents(val, 'sumCents element')
  }
  return assertSafeCents(total, 'sumCents total')
}

/**
 * Subtracts two integer cent amounts safely (a - b).
 */
export function subCents(a: number, b: number): number {
  const safeA = assertSafeCents(a, 'subCents minuend')
  const safeB = assertSafeCents(b, 'subCents subtrahend')
  return assertSafeCents(safeA - safeB, 'subCents result')
}

/**
 * Multiplies an integer cent amount by a ratio/rate (e.g. 0.55) and rounds to nearest cent.
 */
export function multiplyRateCents(amountCents: number, rate: number): number {
  const safeAmount = assertSafeCents(amountCents, 'multiplyRateCents amount')
  if (!Number.isFinite(rate) || safeAmount === 0 || rate === 0) return 0
  return normalizeZero(Math.round(safeAmount * rate))
}

/**
 * Allocates totalCents proportionally across positive weights using the largest-remainder method,
 * guaranteeing that the sum of returned integer cent shares equals totalCents exactly.
 */
export function allocateProRataCents(totalCents: number, weights: readonly number[]): number[] {
  const safeTotal = assertSafeCents(totalCents, 'allocateProRataCents total')
  if (weights.length === 0) return []

  const cleanWeights = weights.map(w => (Number.isFinite(w) && w > 0 ? w : 0))
  const weightSum = cleanWeights.reduce((acc, w) => acc + w, 0)
  if (safeTotal === 0 || weightSum === 0) {
    return weights.map(() => 0)
  }

  const sign = safeTotal < 0 ? -1 : 1
  const absTotal = Math.abs(safeTotal)

  const exactShares = cleanWeights.map((w, index) => {
    const exact = (absTotal * w) / weightSum
    const floored = Math.floor(exact)
    return { index, floored, remainder: exact - floored }
  })

  const allocated = exactShares.reduce((acc, item) => acc + item.floored, 0)
  let remaining = absTotal - allocated

  const byRemainder = [...exactShares].sort((a, b) => {
    if (b.remainder !== a.remainder) return b.remainder - a.remainder
    return a.index - b.index
  })

  const result = exactShares.map(item => item.floored)
  for (const item of byRemainder) {
    if (remaining <= 0) break
    const current = result[item.index] ?? 0
    result[item.index] = current + 1
    remaining -= 1
  }

  return result.map(val => normalizeZero(sign * val))
}

/**
 * Formats integer cents as a localized currency string.
 */
export function formatCents(cents: number, currencyCode?: string): string {
  const safeCents = assertSafeCents(cents, 'formatCents')
  const matched = currencyCode
    ? SUPPORTED_CURRENCIES.find(c => c.code === currencyCode)?.code
    : undefined
  const currency = matched ?? DEFAULT_CURRENCY
  const intlLocale = getActiveLanguage() === 'en' ? 'en-US' : 'fr-FR'

  try {
    return new Intl.NumberFormat(intlLocale, {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
    }).format(centsToEuros(safeCents))
  } catch {
    return new Intl.NumberFormat(intlLocale, {
      style: 'currency',
      currency: DEFAULT_CURRENCY,
      minimumFractionDigits: 2,
    }).format(centsToEuros(safeCents))
  }
}
