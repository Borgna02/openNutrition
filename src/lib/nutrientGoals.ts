// Own daily goals for any nutrient: at least, at most, or both (#101). They live in
// settings.nutrientGoals. Before 0.3.4 there was one number per vitamin or mineral
// (settings.nutrientRefs, set on the vitamins page): it still counts until a goal replaces it.
import type { T } from '@/i18n'
import { DRI_CODES, referenceFor } from './nutrients/dri'
import { NUTRIENTS, NUTRIENT_BY_CODE, type NutrientCode } from './nutrients/registry'

export interface NutrientGoal {
  min?: number
  max?: number
}
export type NutrientGoals = Partial<Record<NutrientCode, NutrientGoal>>

/** energy and water have their own targets; everything else can have a goal */
export const GOAL_CODES = NUTRIENTS.map((n) => n.code as NutrientCode).filter((c) => c !== 'energy' && c !== 'water')
const isGoalCode = (c: string): c is NutrientCode => c !== 'energy' && c !== 'water' && Object.hasOwn(NUTRIENT_BY_CODE, c)

/** What may be stored: known nutrients, positive numbers, and never a floor above the ceiling. */
export function cleanGoals(v: unknown): NutrientGoals {
  const out: NutrientGoals = {}
  if (!v || typeof v !== 'object') return out
  const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : undefined)
  for (const [c, g] of Object.entries(v as Record<string, NutrientGoal | undefined>)) {
    if (!isGoalCode(c) || !g || typeof g !== 'object') continue
    let min = num(g.min)
    let max = num(g.max)
    if (min !== undefined && max !== undefined && min > max) [min, max] = [max, min]
    if (min === undefined && max === undefined) continue
    out[c] = { ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}) }
  }
  return out
}

const isLimit = (c: NutrientCode) => (DRI_CODES.includes(c) ? !!referenceFor(c, 'other', 30)?.limit : false)

/** The goals that count for this person, old single numbers included. */
export function nutrientGoals(s: { nutrientGoals?: unknown; nutrientRefs?: Partial<Record<string, number>> } | null | undefined): NutrientGoals {
  const goals = cleanGoals(s?.nutrientGoals)
  for (const [c, v] of Object.entries(s?.nutrientRefs ?? {})) if (v && isGoalCode(c) && !goals[c]) goals[c] = isLimit(c) ? { max: v } : { min: v }
  return goals
}

/**
 * The settings to save for one changed goal; null removes it. The old single number goes too, or it
 * would come back when the goal is removed.
 */
export function withGoal(s: Parameters<typeof nutrientGoals>[0], code: NutrientCode, goal: NutrientGoal | null) {
  const next = nutrientGoals(s)
  delete next[code]
  return { nutrientGoals: cleanGoals(goal ? { ...next, [code]: goal } : next), nutrientRefs: {} }
}

/** 'over' past the ceiling, 'met' when the floor is reached (or only a ceiling is set and it holds: nothing to celebrate yet). */
export function goalState(v: number | undefined, g: NutrientGoal | undefined): 'over' | 'met' | null {
  if (!g || v === undefined) return null
  if (g.max !== undefined && v > g.max) return 'over'
  return g.min !== undefined && v >= g.min ? 'met' : null
}

/** "18", "max 45" or "18 to 45", without the unit. */
export function goalLabel(g: NutrientGoal, num: (v: number) => string, t: T): string {
  if (g.min !== undefined && g.max !== undefined) return t('ngoal.range', { min: num(g.min), max: num(g.max) })
  return g.max !== undefined ? t('ngoal.max', { max: num(g.max) }) : num(g.min!)
}
