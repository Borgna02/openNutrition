'use client'
// Tags for a recipe or a saved meal: the chosen ones as chips (tap to remove), a field for a new
// one, and the tags used before one tap away.
import { useMemo } from 'react'
import { useApp } from './AppProvider'
import Icon from './Icon'
import { useApi } from '@/lib/client/api'
import { fold } from '@/lib/ownSearch'
import { addTags, hasTag, MAX_TAG_LENGTH, MAX_TAGS, tagsIn } from '@/lib/tags'

/** Every tag this person uses, on recipes and saved meals together. */
export function useKnownTags(on = true): string[] {
  const recipes = useApi<{ items: { tags?: string[] }[] }>(on ? '/api/v1/recipes' : null)
  const meals = useApi<{ items: { tags?: string[] }[] }>(on ? '/api/v1/saved-meals' : null)
  return useMemo(() => tagsIn([...(recipes.data?.items ?? []), ...(meals.data?.items ?? [])]), [recipes.data, meals.data])
}

/** `draft` is the text still in the field: the form owns it, so Save can take it along (addTags). */
export function TagField({ id, tags, draft, known, onTags, onDraft }: { id: string; tags: string[]; draft: string; known: string[]; onTags: (v: string[]) => void; onDraft: (v: string) => void }) {
  const { t } = useApp()
  const full = tags.length >= MAX_TAGS
  const add = (text: string) => {
    onTags(addTags(tags, text, known))
    onDraft('')
  }
  const offers = full ? [] : known.filter((k) => !hasTag({ tags }, k) && fold(k).includes(fold(draft))).slice(0, 12)
  return (
    <div>
      <label className="lbl" htmlFor={full ? undefined : id}>{t('tags.title')}</label>
      {tags.length > 0 && (
        <div className="chips !flex-wrap mb-2">
          {tags.map((x) => (
            <button key={x} type="button" className="chip on inline-flex items-center gap-1.5 max-w-full" aria-label={t('tags.remove', { tag: x })} onClick={() => onTags(tags.filter((y) => y !== x))}>
              <span className="truncate">{x}</span> <Icon name="xmark" />
            </button>
          ))}
        </div>
      )}
      {!full && (
        <div className="flex gap-2">
          <input
            id={id}
            className="field on2 flex-1 min-w-0"
            value={draft}
            maxLength={MAX_TAG_LENGTH}
            enterKeyHint="done"
            autoComplete="off"
            placeholder={t('tags.placeholder')}
            onChange={(e) => (/[,;，、]/.test(e.target.value) ? add(e.target.value) : onDraft(e.target.value))}
            onKeyDown={(e) => {
              // Enter also ends a word in a Chinese or Japanese keyboard: that one is not ours
              if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
              e.preventDefault()
              add(draft)
            }}
          />
          {draft.trim() && <button type="button" className="btn tinted !w-auto px-4" onClick={() => add(draft)}>{t('common.add')}</button>}
        </div>
      )}
      {offers.length > 0 && (
        <div className="chips mt-2.5" role="group" aria-label={t('tags.used')}>
          {/* the field keeps the focus, so the keyboard stays where it is */}
          {offers.map((x) => <button key={x} type="button" className="chip" onMouseDown={(e) => e.preventDefault()} onClick={() => add(x)}>{x}</button>)}
        </div>
      )}
      <p className="small muted mt-2">{t('tags.hint', { n: MAX_TAGS })}</p>
    </div>
  )
}
