import { describe, expect, it } from 'vitest'
import { estimatePrompt, parseEstimate } from '@/lib/aiText'

describe('estimate with AI (quick entry)', () => {
  it('puts the meal and the language in the prompt', () => {
    const p = estimatePrompt('Italian', ' pizza e birra ')
    expect(p).toContain('Write the name in Italian.')
    expect(p.endsWith('Meal: pizza e birra')).toBe(true)
  })
  it('reads the JSON the prompt asks for, fenced or not', () => {
    const json = '{"name":"Pizza e birra","kcal":1050,"protein_g":38,"carbs_g":140,"fat_g":35,"alcohol_g":13}'
    for (const text of [json, '```json\n' + json + '\n```', 'Ecco la stima:\n```json\n' + json + '\n```\nSpero sia utile']) {
      expect(parseEstimate(text)).toEqual({ name: 'Pizza e birra', grams: null, nutrients: { energy: 1050, protein: 38, carbohydrate: 140, fat: 35, alcohol: 13 } })
    }
  })
  it('adds up an answer that lists foods one by one', () => {
    const r = parseEstimate('- Pizza (350 g): 900 kcal, 30 g protein, 120 g carbs, 30 g fat\n- Birra (330 ml): 140 kcal, 1 g protein, 12 g carbs, 0 g fat, 13 g alcohol')
    expect(r?.nutrients).toEqual({ energy: 1040, protein: 31, carbohydrate: 132, fat: 30, alcohol: 13 })
    expect(r?.name).toBe('Pizza, Birra')
  })
  it('gives energy from the macros when the answer has none', () => {
    expect(parseEstimate('{"name":"x","protein_g":10,"carbs_g":10,"fat_g":10,"alcohol_g":10}')?.nutrients.energy).toBe(240)
  })
  it('is null for text that is not an estimate', () => {
    expect(parseEstimate('non so aiutarti')).toBeNull()
    expect(parseEstimate('')).toBeNull()
  })
})
