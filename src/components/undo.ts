import type { T } from '@/i18n'
import { api, invalidate } from '@/lib/client/api'
import { errorText, toast } from './ui'

/** What logging or copying answers: the new entries, or that it waits in the queue of this device. */
export type Logged = { entry?: { id: string }; entries?: { id: string }[]; queued?: boolean }

/** Food went into the diary or out of it: the day, the lists, and the last portion the search shows. */
export const foodChanged = () => invalidate('/api/v1/diary/', '/api/v1/foods/recent', '/api/v1/foods/frequent', '/api/v1/foods?', '/api/v1/favourites', '/api/v1/analytics/')

/** After anything that puts food into the diary: a tap by accident goes away again with one tap on Undo. */
export function undoToast(answers: Logged[], text: string, t: T) {
  const ids = answers.flatMap((r) => [...(r.entry ? [r.entry] : []), ...(r.entries ?? [])]).map((e) => e.id)
  const undo = async () => {
    try {
      await Promise.all(ids.map((id) => api(`/api/v1/diary/entries/${encodeURIComponent(id)}`, { method: 'DELETE' })))
    } catch (e) {
      toast(errorText(e, t), true)
    } finally {
      foodChanged()
    }
  }
  toast(text, false, ids.length ? { label: t('common.undo'), run: () => void undo() } : undefined)
}
