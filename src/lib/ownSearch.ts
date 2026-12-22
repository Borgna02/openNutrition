// Finding your own things by name on the device: recipes, saved meals, and foods while offline.

/** For comparing: no accents, no case, no punctuation. Every script stays (a recipe can be called борщ). */
export const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/đ/g, 'd')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim()

/**
 * The items in which every word of the query appears. Those with all of it in the name come first
 * (names that start with it before the others), then those that need `more`, such as the
 * ingredients of a recipe. Within a group the given order stays.
 */
export function searchOwn<T extends { name: string }>(q: string, items: T[], more?: (item: T) => string[]): T[] {
  const query = fold(q)
  if (!query) return []
  const words = query.split(' ')
  const groups: T[][] = [[], [], []]
  for (const item of items) {
    const name = fold(item.name)
    if (words.every((w) => name.includes(w))) groups[name.startsWith(query) ? 0 : 1].push(item)
    else if (more) {
      const all = `${name} ${more(item).map(fold).join(' ')}`
      if (words.every((w) => all.includes(w))) groups[2].push(item)
    }
  }
  return groups.flat()
}
