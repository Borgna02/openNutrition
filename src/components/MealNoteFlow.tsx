'use client'
// Logging the foods of a meal that has a note: the note stays in sight on the way (NoteStrip), and on
// leaving, if foods were logged into that meal, the person is asked whether the note can go.
import { usePathname, useSearchParams } from 'next/navigation'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useApp } from './AppProvider'
import { defaultMeal } from './AddSheet'
import { putMealNote } from './MealNote'
import Icon from './Icon'
import { Sheet, toast } from './ui'
import { api, useApi } from '@/lib/client/api'
import { localISO } from '@/lib/client/format'
import { MealNoteContext } from '@/lib/client/mealNoteContext'
import type { Day } from '@/lib/client/types'

/** The screens one passes through from a meal's "+" to logged food. */
const FLOW = ['/add', '/scan', '/photo', '/contribute']

type Done = { date: string; meal: string; name: string; note: string }

export function MealNoteFlow({ children }: { children: ReactNode }) {
  const { t, user } = useApp()
  const pathname = usePathname()
  const sp = useSearchParams()
  const inFlow = FLOW.includes(pathname.replace(/\/$/, ''))
  // which meal is being logged; a screen on the way that does not say keeps the last one
  const [at, setAt] = useState<{ date: string; meal: string } | null>(null)
  const named = inFlow && (pathname.startsWith('/add') || (sp.has('date') && sp.has('meal')))
  const date = named ? (sp.get('date') ?? localISO()) : at?.date
  const meal = named ? (sp.get('meal') ?? defaultMeal(user.settings.mealSlots)) : at?.meal
  if (named && date && meal && (at?.date !== date || at.meal !== meal)) setAt({ date, meal })
  if (!inFlow && at) setAt(null)

  const day = useApi<Day>(inFlow && date ? `/api/v1/diary/${date}` : null)
  const note = inFlow && day.data?.date === date ? (day.data?.meals.find((m) => m.id === meal)?.note ?? null) : null

  // the entries each day already had when the logging started
  const before = useRef(new Map<string, Set<string>>())
  const [done, setDone] = useState<Done[]>([])
  useEffect(() => {
    const d = day.data
    if (inFlow && d && !before.current.has(d.date)) before.current.set(d.date, new Set(d.meals.flatMap((m) => m.entries.map((e) => e.id))))
  }, [inFlow, day.data])
  useEffect(() => {
    if (inFlow || !before.current.size) return
    const seen = before.current
    before.current = new Map()
    for (const [d, ids] of seen) {
      // no answer (offline, signed out): the note simply stays
      api<Day>(`/api/v1/diary/${d}`)
        .then((now) => {
          const found = now.meals.flatMap((m) => (m.note && m.entries.some((e) => !ids.has(e.id)) ? [{ date: d, meal: m.id, name: m.name, note: m.note }] : []))
          if (found.length) setDone((q) => [...q, ...found])
        })
        .catch(() => {})
    }
  }, [inFlow])

  const ask = inFlow ? null : (done[0] ?? null)
  const next = () => setDone((q) => q.slice(1))
  async function remove(x: Done) {
    next()
    if (await putMealNote(x.date, x.meal, '', t)) toast(t('common.deleted'), false, { label: t('common.undo'), run: () => void putMealNote(x.date, x.meal, x.note, t) })
  }
  return (
    <MealNoteContext.Provider value={note}>
      {children}
      <Sheet open={!!ask} onClose={next} title={ask?.name}>
        <p className="mb-2">{t('mealNote.logged')}</p>
        <p className="card muted whitespace-pre-line mb-3">{ask?.note}</p>
        <div className="flex gap-2">
          <button className="btn flex-1" onClick={next}>{t('mealNote.keep')}</button>
          <button className="btn danger flex-1" onClick={() => ask && void remove(ask)}><Icon name="trash" /> {t('common.delete')}</button>
        </div>
      </Sheet>
    </MealNoteContext.Provider>
  )
}
