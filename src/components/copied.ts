import type { T } from '@/i18n'
import { api, invalidate } from '@/lib/client/api'
import { errorText, toast } from './ui'

export type Copied = { entries?: { id: string }[]; queued?: boolean }

/** After copying a meal or a whole day: a copy in the wrong place or by accident goes away again with one tap. */
export function copiedToast(answers: Copied[], text: string, t: T) {
  const ids = answers.flatMap((r) => r.entries ?? []).map((e) => e.id)
  const undo = async () => {
    try {
      await Promise.all(ids.map((id) => api(`/api/v1/diary/entries/${id}`, { method: 'DELETE' })))
    } catch (e) {
      toast(errorText(e, t), true)
    } finally {
      invalidate('/api/v1/diary/', '/api/v1/analytics/')
    }
  }
  toast(answers.some((r) => r.queued) ? t('sync.pending') : text, false, ids.length ? { label: t('common.undo'), run: () => void undo() } : undefined)
}
