// Tags on recipes and saved meals (#130): one set per person, spelled the way they typed it.
import { z } from 'zod'

export const MAX_TAGS = 8
export const MAX_TAG_LENGTH = 24

/** One tag as it is stored: no control characters, single spaces, no space around it. */
export const cleanTag = (s: string) => s.normalize('NFC').replace(/[\s\p{Cc}]+/gu, ' ').trim()
/** "Quick" and "quick" are the same tag. */
export const tagKey = (s: string) => cleanTag(s).toLowerCase()

/** Clean, without empty ones and repeats (the first spelling stays). */
export function cleanTags(list: string[]): string[] {
  const out = new Map<string, string>()
  for (const raw of list) {
    const tag = cleanTag(raw)
    if (tag && !out.has(tagKey(tag))) out.set(tagKey(tag), tag)
  }
  return [...out.values()]
}

export const tagsSchema = z
  .array(z.string().max(200).transform(cleanTag).pipe(z.string().max(MAX_TAG_LENGTH)))
  .max(40)
  .transform(cleanTags)
  .pipe(z.array(z.string()).max(MAX_TAGS))

/** The tags in use, most used first, each once however it is spelled. */
export function tagsIn(items: { tags?: string[] }[]): string[] {
  const seen = new Map<string, { tag: string; n: number }>()
  for (const i of items)
    for (const tag of i.tags ?? []) {
      const hit = seen.get(tagKey(tag))
      if (hit) hit.n++
      else seen.set(tagKey(tag), { tag, n: 1 })
    }
  return [...seen.values()].sort((a, b) => b.n - a.n || a.tag.localeCompare(b.tag)).map((x) => x.tag)
}

export const hasTag = (item: { tags?: string[] }, tag: string) => (item.tags ?? []).some((x) => tagKey(x) === tagKey(tag))

/** `tags` with what was typed added: split at commas, in the spelling already in use, up to the limit. */
export function addTags(tags: string[], typed: string, known: string[] = []): string[] {
  const more = typed.split(/[,;，、]/).map((s) => cleanTag(s.slice(0, 200)).slice(0, MAX_TAG_LENGTH))
  return cleanTags([...tags, ...more.map((m) => known.find((k) => tagKey(k) === tagKey(m)) ?? m)]).slice(0, MAX_TAGS)
}
