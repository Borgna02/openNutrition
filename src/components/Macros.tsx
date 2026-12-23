'use client'
import type { NutrientMap } from '@/lib/nutrients/registry'
import { useApp } from './AppProvider'

const M = [
  ['protein', 'macro.p', 'var(--protein)'],
  ['carbohydrate', 'macro.c', 'var(--carbs)'],
  ['fat', 'macro.f', 'var(--fat)'],
] as const

/**
 * Protein, carbs and fat in one short line ("P 24  C 60  F 2", grams), the same everywhere food is
 * listed. What nobody knows is a "?", never a zero. `lead` goes before them (the calories of a meal),
 * `after` behind them (a brand), which moves to a second line only when it has to.
 */
export function Macros({ n, lead, after }: { n: NutrientMap; lead?: React.ReactNode; after?: React.ReactNode }) {
  const { t, fmt } = useApp()
  return (
    <span className="macros num">
      {lead && <span>{lead}</span>}
      {M.map(([code, short, c]) => {
        const v = n[code]
        return (
          <span key={code}>
            <span className="sr-only">{`${t(`nutrient.${code}`)} ${v === undefined ? t('common.unknown') : fmt.nutrient(code, Math.round(v))}, `}</span>
            <span aria-hidden="true"><i style={{ background: c }} />{t(short)} {v === undefined ? <span className="miss">?</span> : fmt.num(Math.round(v), 0)}</span>
          </span>
        )
      })}
      {after && <span className="truncate">{after}</span>}
    </span>
  )
}
