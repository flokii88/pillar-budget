import { describe, it, expect } from 'vitest'
import {
  parseDecimalToCents,
  centsToEuros,
  eurosToCents,
  addCents,
  sumCents,
  subCents,
  multiplyRateCents,
  allocateProRataCents,
  formatCents,
} from '../money'

describe('money — parseDecimalToCents', () => {
  it('parses French, English, signed and currency-decorated strings into exact integer cents', () => {
    expect(parseDecimalToCents('1 234,56 €')).toBe(123456)
    expect(parseDecimalToCents('-12,50')).toBe(-1250)
    expect(parseDecimalToCents('1,234.56')).toBe(123456)
    expect(parseDecimalToCents('1.234,56')).toBe(123456)
    expect(parseDecimalToCents('+42.5')).toBe(4250)
    expect(parseDecimalToCents('100')).toBe(10000)
    expect(parseDecimalToCents('0')).toBe(0)
    expect(parseDecimalToCents('-0.00')).toBe(0)
    expect(parseDecimalToCents('')).toBe(0)
    expect(parseDecimalToCents('   ')).toBe(0)
    expect(parseDecimalToCents('abc')).toBe(0)
  })

  it('rounds half-up beyond 2 decimal places deterministically', () => {
    expect(parseDecimalToCents('1.005')).toBe(101)
    expect(parseDecimalToCents('1.004')).toBe(100)
    expect(parseDecimalToCents('-1.005')).toBe(-101)
    expect(parseDecimalToCents('0.999')).toBe(100)
  })

  it('eliminates IEEE-754 floating-point drift on sums', () => {
    const a = parseDecimalToCents('0.10')
    const b = parseDecimalToCents('0.20')
    expect(addCents(a, b)).toBe(30)
    expect(centsToEuros(addCents(a, b))).toBe(0.3)

    const hundredPennies = Array.from({ length: 100 }, () => parseDecimalToCents('0,01'))
    expect(sumCents(hundredPennies)).toBe(100)
    expect(centsToEuros(sumCents(hundredPennies))).toBe(1)
  })
})

describe('money — eurosToCents & centsToEuros', () => {
  it('converts numbers, strings, null and undefined safely', () => {
    expect(eurosToCents(19.99)).toBe(1999)
    expect(eurosToCents(0.1 + 0.2)).toBe(30)
    expect(eurosToCents(-45.67)).toBe(-4567)
    expect(eurosToCents('12,34')).toBe(1234)
    expect(eurosToCents(0)).toBe(0)
    expect(eurosToCents(-0)).toBe(0)
    expect(eurosToCents(null)).toBe(0)
    expect(eurosToCents(undefined)).toBe(0)
    expect(eurosToCents(Number.NaN)).toBe(0)
    expect(eurosToCents(Number.POSITIVE_INFINITY)).toBe(0)
  })

  it('round-trips centsToEuros cleanly', () => {
    expect(centsToEuros(0)).toBe(0)
    expect(centsToEuros(5)).toBe(0.05)
    expect(centsToEuros(-1234)).toBe(-12.34)
  })
})

describe('money — arithmetic primitives', () => {
  it('adds, sums and subtracts exact integer cents', () => {
    expect(addCents(100, 250, -50)).toBe(300)
    expect(sumCents([10, 20, 30])).toBe(60)
    expect(sumCents([])).toBe(0)
    expect(subCents(500, 199)).toBe(301)
    expect(subCents(100, 250)).toBe(-150)
  })

  it('multiplies cents by a rate with integer rounding', () => {
    expect(multiplyRateCents(300000, 0.55)).toBe(165000)
    expect(multiplyRateCents(300000, 0.25)).toBe(75000)
    expect(multiplyRateCents(300000, 0.2)).toBe(60000)
    expect(multiplyRateCents(100, 0.3333)).toBe(33)
    expect(multiplyRateCents(0, 0.55)).toBe(0)
  })
})

describe('money — allocateProRataCents (largest remainder)', () => {
  it('distributes totalCents proportionally without losing a single cent', () => {
    const shares = allocateProRataCents(100, [1, 1, 1])
    expect(shares).toEqual([34, 33, 33])
    expect(sumCents(shares)).toBe(100)
  })

  it('handles exact splits and weighted percentages', () => {
    expect(allocateProRataCents(10000, [70, 30])).toEqual([7000, 3000])
    const weighted = allocateProRataCents(1000, [33.33, 33.33, 33.34])
    expect(sumCents(weighted)).toBe(1000)
    expect(weighted).toEqual([333, 333, 334])
  })

  it('returns zeros when total is 0 or all weights are 0', () => {
    expect(allocateProRataCents(0, [50, 50])).toEqual([0, 0])
    expect(allocateProRataCents(1000, [0, 0])).toEqual([0, 0])
    expect(allocateProRataCents(1000, [])).toEqual([])
  })
})

describe('money — formatCents', () => {
  it('formats cents using currency formatting', () => {
    const formatted = formatCents(123456, 'EUR')
    expect(formatted).toContain('234')
    expect(formatted).toContain('56')
    expect(formatted).toContain('€')
  })
})
