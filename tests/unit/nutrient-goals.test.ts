import { describe, expect, it } from 'vitest'
import { cleanGoals, goalState, nutrientGoals, withGoal } from '@/lib/nutrientGoals'

describe('own nutrient goals (#101)', () => {
  it('keeps known nutrients with sensible numbers', () => {
    expect(cleanGoals({ iron: { min: 18 }, energy: { min: 1 }, nonsense: { min: 1 }, zinc: { min: -2 }, vitamin_c: {}, iodine: { min: 300, max: 100 } })).toEqual({ iron: { min: 18 }, iodine: { min: 100, max: 300 } })
    expect(cleanGoals(null)).toEqual({})
  })
  it('counts the single numbers from before, as a floor or a ceiling', () => {
    expect(nutrientGoals({ nutrientRefs: { iron: 25, sodium: 1500 } })).toEqual({ iron: { min: 25 }, sodium: { max: 1500 } })
    expect(nutrientGoals({ nutrientRefs: { iron: 25 }, nutrientGoals: { iron: { max: 45 } } })).toEqual({ iron: { max: 45 } })
  })
  it('a removed goal does not come back from the old number, and the others stay', () => {
    const s = withGoal({ nutrientRefs: { iron: 25, zinc: 12 } }, 'iron', null)
    expect(nutrientGoals(s)).toEqual({ zinc: { min: 12 } })
  })
  it('says met and over', () => {
    expect(goalState(18, { min: 18 })).toBe('met')
    expect(goalState(50, { min: 18, max: 45 })).toBe('over')
    expect(goalState(10, { min: 18 })).toBeNull()
    expect(goalState(10, { max: 45 })).toBeNull()
    expect(goalState(undefined, { max: 45 })).toBeNull()
  })
})
