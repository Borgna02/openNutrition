'use client'
import type { NutrientMap } from '@/lib/nutrients/registry'
import type { NutrientCode } from '@/lib/nutrients/registry'
import type { Totals } from '@/lib/client/types'
import { useApp } from './AppProvider'

/**
 * Show "≥" only when a real share of the entries does not state the nutrient: one food without
 * fibre among twelve should not mark the whole day as incomplete.
 */
export function isPartial(totals: Totals, c: NutrientCode): boolean {
  if (totals.flags[c] !== 'partial') return false
  return (totals.missing[c] ?? 0) / Math.max(1, totals.count) >= 0.2
}

const M = [
  ['protein', 'macro.p', 'var(--protein)'],
  ['carbohydrate', 'macro.c', 'var(--carbs)'],
  ['fat', 'macro.f', 'var(--fat)'],
] as const

/**
 * Protein, carbs and fat in one short line ("P 24  C 60  F 2", grams), the same everywhere food is
 * listed. What nobody knows is a "?", never a zero. `lead` goes before them (the calories of a meal),
 * `after` behind them (a brand), which moves to a second line only when it has to. `of` is the sum of
 * several foods: a value some of them do not state is a lower bound (≥).
 */
export function Macros({ n, of, lead, after }: { n: NutrientMap; of?: Totals; lead?: React.ReactNode; after?: React.ReactNode }) {
  const { t, fmt } = useApp()
  return (
    <span className="macros num">
      {lead && <span>{lead}</span>}
      {M.map(([code, short, c]) => {
        const v = n[code]
        const least = v !== undefined && !!of && isPartial(of, code) ? '≥ ' : ''
        return (
          <span key={code}>
            <span className="sr-only">{`${t(`nutrient.${code}`)} ${v === undefined ? t('common.unknown') : least + fmt.nutrient(code, Math.round(v))}, `}</span>
            <span aria-hidden="true"><i style={{ background: c }} />{t(short)} {v === undefined ? <span className="miss">?</span> : least + fmt.num(Math.round(v), 0)}</span>
          </span>
        )
      })}
      {after && <span className="truncate">{after}</span>}
    </span>
  )
}
