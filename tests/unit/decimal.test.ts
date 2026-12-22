import { describe, expect, it } from 'vitest'
import { parseDecimal } from '@/lib/decimal'

describe('parseDecimal', () => {
  it.each([
    ['1.5', 1.5], ['1,5', 1.5], ['80', 80], ['', null], ['.', null], ['5.', 5], ['.5', 0.5], ['0,125', 0.125], ['0.125', 0.125], ['2.0005', 2.0005],
    ['1.234,5', 1234.5], ['1,234.5', 1234.5], ["12'000", 12000], ['12 000', 12000], ['1.234.567', 1234567], ['1500.25', 1500.25], ['1500.250', 1500.25],
  ])('reads %j the same in every language', (text, n) => {
    for (const l of ['en', 'de', 'zh-Hans', 'pt']) expect(parseDecimal(text, l)).toBe(n)
  })
  it('takes "2.000" as two thousand where a dot groups (#154)', () => {
    expect(parseDecimal('2.000', 'de')).toBe(2000)
    expect(parseDecimal('2.000', 'pt')).toBe(2000)
    expect(parseDecimal('2.000', 'en')).toBe(2)
    expect(parseDecimal('2,000', 'en')).toBe(2000)
    expect(parseDecimal('2,000', 'de')).toBe(2)
  })
  it('refuses a doubled or stray sign, so a slip never makes the number ten times bigger', () => {
    for (const t of ['1..5', '1.5.', '72.5.', '1.5,', '1,,5', '1.2.3', '1.23.456']) for (const l of ['en', 'de']) expect(parseDecimal(t, l), t).toBeUndefined()
    // still being typed: 1.234.567
    for (const [t, n] of [['1.234.', 1234], ['1.234.5', 12345], ['1.234.56', 123456]] as const) expect(parseDecimal(t, 'de')).toBe(n)
  })
  it('refuses what is no number', () => {
    for (const t of ['abc', '1.2.3,4,5', '-3', '1e5']) expect(parseDecimal(t, 'de')).toBeUndefined()
  })
})
