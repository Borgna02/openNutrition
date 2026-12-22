// Reading a number the way people type it: "1.5" and "1,5" are both one and a half, "1.234,5",
// "1,234.5" and "1'234.5" are all the same number, and "2.000" depends on the language.

/** Languages that write a dot between thousands. Someone who reads the app in one of them means 2000 with "2.000". */
const DOT_GROUPS = new Set(['de', 'es', 'fr', 'it', 'pt', 'pt-BR', 'pl', 'vi'])
const COMMA_GROUPS = new Set(['en', 'zh-Hans', 'zh-Hant'])

/** The number, null for an empty field, undefined when the text is not (the beginning of) a number. */
export function parseDecimal(text: string, locale: string): number | null | undefined {
  // spaces and apostrophes only ever group (12 000, 12'000)
  const s = text.trim().replace(/[\s\u00a0\u202f'\u2019]/g, '')
  if (s === '' || s === '.' || s === ',') return null
  if (!/^[\d.,]+$/.test(s)) return undefined
  const dots = s.split('.').length - 1
  const commas = s.split(',').length - 1
  if (!dots && !commas) return Number(s)
  if (dots && commas) {
    // whichever comes last is the decimal sign, and it comes once
    const dec = s.lastIndexOf('.') > s.lastIndexOf(',') ? '.' : ','
    if ((dec === '.' ? dots : commas) > 1) return undefined
    const [whole, frac] = s.split(dec)
    if (!/^\d{1,3}([.,]\d{3})*$/.test(whole) && !/^\d+$/.test(whole)) return undefined
    return Number(whole.replace(/[.,]/g, '') + '.' + frac)
  }
  const sep = dots ? '.' : ','
  // more than one of the same sign can only group: 1.234.567, the last group maybe still being typed.
  // Anything else is a slip ("72.5."), and the field keeps what it had
  if (dots + commas > 1) return /^\d{1,3}([.,]\d{3})+[.,]\d{0,3}$/.test(s) ? Number(s.split(sep).join('')) : undefined
  // one sign with exactly three digits behind it: thousands, where this language groups with it (never "0.125")
  if (/^[1-9]\d{0,2}[.,]\d{3}$/.test(s) && (sep === '.' ? DOT_GROUPS : COMMA_GROUPS).has(locale)) return Number(s.replace(sep, ''))
  return Number(s.replace(',', '.'))
}
