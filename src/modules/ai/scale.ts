// A weighed total beats any guess about size: the model says how the plate is divided, the scale
// says how much there is. Done here and not in the prompt, because models that were told the total
// came out worse than their own estimates scaled afterwards (measured in #69).

/**
 * Scale the estimates so they add up to `total` grams. A food without an estimate stays unknown
 * (null), except when it is the only food: then the total is its weight. Null when there is
 * nothing to scale.
 */
export function scaleGrams(grams: (number | null)[], total: number): (number | null)[] | null {
  if (!(total > 0) || !grams.length) return null
  if (grams.length === 1) return [round(total)]
  const sum = grams.reduce<number>((a, g) => a + (g ?? 0), 0)
  if (!(sum > 0)) return null
  const out = grams.map((g) => (g === null ? null : Math.max(0.1, round((g * total) / sum))))
  // what rounding left over goes to the heaviest food, so the list adds up to the scale
  const rest = total - out.reduce<number>((a, g) => a + (g ?? 0), 0)
  const at = out.reduce<number>((best, g, i) => ((g ?? 0) > (out[best] ?? 0) ? i : best), 0)
  out[at] = Math.max(0.1, Math.round(((out[at] ?? 0) + rest) * 10) / 10)
  return out
}

/** whole grams, one decimal for a pinch of something */
const round = (g: number) => (g < 10 ? Math.round(g * 10) / 10 : Math.round(g))
