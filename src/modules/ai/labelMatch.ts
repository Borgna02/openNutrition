// Judges a catalogue food by its name in the person's own language (#155). The model names a food in
// English for the catalogue and gives a `label` in the app's language; a record that only has a French
// or a German name can be told apart by that label's own words, never by the English ones.
//
// No word lists per language beyond a few small ones: which word names the food follows from how the
// language builds a name. In French, Italian, Spanish, Portuguese and Vietnamese it comes first
// ("lentilles vertes cuites"), in German it is the noun, so the capital letter ("gekochter Reis"),
// and in Chinese the end of the word (绿扁豆).

const set = (s: string) => new Set(s.split(' '))

/** joins two nouns: "jus d'orange" has to be juice, and orange */
const JOIN = set('de d du des di del della dello dei degli do da dos das au aux a al alla alle ai aus vom von')
/** the rest is a side dish or a topping: "riz avec légumes" */
const WITH = /\s(?:avec|con|com|mit|với|in|en|em|et|e|y|und|và)\s|[,(;/]/iu
const ARTICLE = set('la le les l el il lo i gli un une uno una um uma der die das ein eine')
/** how much, not what */
const PORTION = set('tranche tranches morceau morceaux fetta fette pezzo pezzi rebanada rebanadas trozo trozos fatia fatias pedaco pedacos scheibe scheiben stuck stucke portion')
/** what an inflected word may end in where the other form ends differently: vert/vertes, uovo/uova, Ei/Eier */
const ENDINGS = set('e s es n en er ern em r m a o i x as os is te tes ne nes ta to ti')

const COOKED = /(?<!\p{L})(cuit|bouilli|vapeur|r[oô]ti|grill|cott[oaie]|bollit|cocid|hervid|cozid|gekocht|gegart|gebraten|ged[aä]mpft|lu[oộ]c|ch[ií]n(?!\p{L}))|熟|煮|蒸|炒|饭|飯|粥/iu
const CANNED = /(?<!\p{L})(conserve|bo[iî]te|scatola|lata|dose|abgetropft|[eé]goutt|sgocciolat|escurrid)|罐/iu
export const cookedWords = (s: string) => COOKED.test(s) || CANNED.test(s)

const isVi = (locale?: string) => locale === 'vi'
const HAN = /\p{Script=Han}/u
const han = (s: string) => [...s].filter((c) => HAN.test(c)).join('')

/** Lower case without accents; Vietnamese keeps its accents, they are what tells its words apart. */
function fold(s: string, locale?: string) {
  const low = s.toLowerCase().replace(/ß/g, 'ss')
  return isVi(locale) ? low.normalize('NFC') : low.normalize('NFD').replace(/\p{M}/gu, '')
}
const wordsOf = (s: string, locale?: string) => fold(s, locale).split(/[^\p{L}\p{M}]+/u).filter(Boolean)
const content = (w: string) => w.length > 1 && !JOIN.has(w) && !ARTICLE.has(w) && !PORTION.has(w)

/** The same word, whatever its ending: singular or plural, masculine or feminine. */
function same(a: string, b: string, locale?: string): boolean {
  if (a === b) return true
  if (isVi(locale)) return false
  let n = 0
  while (n < a.length && n < b.length && a[n] === b[n]) n++
  const [x, y] = [a.slice(n), b.slice(n)]
  if (n < 3 && !(n === 2 && (!x || !y))) return false
  return (!x || ENDINGS.has(x)) && (!y || ENDINGS.has(y))
}
/** German writes compounds as one word: Lachs in Lachsfilet, Brot in Vollkornbrot. */
const compound = (a: string, b: string) => {
  const [short, long] = a.length < b.length ? [a, b] : [b, a]
  return short.length >= 4 && (long.startsWith(short) || long.endsWith(short))
}

/** The words an entry must have to be this food at all. */
function required(label: string, locale?: string): string[] {
  const main = label.split(WITH)[0]
  if (locale === 'de') {
    const raw = main.split(/[^\p{L}\p{M}]+/u).filter((w) => w && content(fold(w)))
    const nouns = raw.filter((w, i) => i > 0 && /^\p{Lu}/u.test(w))
    return (nouns.length ? nouns.slice(-1) : raw.slice(0, 1)).map((w) => fold(w))
  }
  const words = wordsOf(main, locale)
  const out: string[] = []
  let next = true
  for (const w of words) {
    if (!isVi(locale) && JOIN.has(w)) next = true
    else if (next && content(w)) {
      out.push(w)
      next = false
    }
  }
  return out
}

/**
 * How well a name fits the label, on the scale of rank.ts (`matchScore`): about 5 for the same food in
 * other words, less for every word the label does not have; null when it is not that food.
 */
export function labelScore(label: string, name: string, locale?: string): number | null {
  if (HAN.test(label)) {
    const l = han(label)
    const n = han(name)
    if (!n) return null
    const tail = l.slice(-2)
    if (!(l.length === 1 ? n.startsWith(l) : n.includes(tail) || (n.length > 1 && l.includes(n)))) return null
    const known = [...l].filter((c) => n.includes(c)).length / l.length
    return 3 + 2 * known - Math.max(0, n.length - l.length) * 0.15
  }
  const need = required(label, locale)
  const parts = name.replace(/\(.*?\)/g, ' ').split(',').map((p) => wordsOf(p, locale).filter(content)).filter((p) => p.length)
  if (!need.length || !parts.length) return null
  const all = parts.flat()
  const de = locale === 'de'
  let s = 3
  for (const w of need) {
    if (all.some((x) => same(w, x, locale))) continue
    if (!de || !all.some((x) => compound(w, x))) return null
    s -= 1
  }
  const mine = wordsOf(label, locale).filter(content)
  const has = (x: string) => mine.some((w) => same(w, x, locale) || (de && compound(w, x)))
  s += (2 * mine.filter((w) => all.some((x) => same(w, x, locale) || (de && compound(w, x)))).length) / mine.length
  // "salade de lentilles" is a salad: another word names it, or the food only comes after the comma
  if (!parts[0].some((x) => same(need[0], x, locale) || (de && compound(need[0], x)))) s -= 1.5
  else if (!de && !same(need[0], parts[0][0], locale)) s -= 2
  parts.forEach((p, i) => (s -= p.filter((x) => !has(x)).length * (i ? 0.15 : 0.8)))
  return s
}
