import { describe, expect, it } from 'vitest'
import { fold, searchOwn } from '@/lib/ownSearch'
import { addTags, cleanTags, hasTag, tagsIn, tagsSchema } from '@/lib/tags'

const R = [
  { name: 'Poulet rôti', ing: ['Chicken', 'Butter'] },
  { name: 'Chicken curry', ing: ['Coconut milk', 'Rice'] },
  { name: 'Grüne Sosse', ing: ['Joghurt'] },
  { name: 'Spicy chicken', ing: [] },
  { name: 'Борщ', ing: ['Свёкла'] },
  { name: '番茄炒蛋', ing: [] },
]
const find = (q: string) => searchOwn(q, R, (r) => r.ing).map((r) => r.name)

describe('search in own recipes and meals', () => {
  it('ignores accents, case and punctuation, and puts name hits before ingredient hits', () => {
    expect(find('chicken')).toEqual(['Chicken curry', 'Spicy chicken', 'Poulet rôti'])
    expect(find('ROTI')).toEqual(['Poulet rôti'])
    expect(find('grune soße')).toEqual(['Grüne Sosse'])
    expect(fold('Đậu-phụ (100 g)')).toBe('dau phu 100 g')
  })
  it('needs every word, in the name or the ingredients', () => {
    expect(find('curry chicken')).toEqual(['Chicken curry'])
    expect(find('curry rice')).toEqual(['Chicken curry'])
    expect(find('curry butter')).toEqual([])
    expect(find(' ... ')).toEqual([])
  })
  it('works in every script', () => {
    expect(find('борщ')).toEqual(['Борщ'])
    expect(find('炒蛋')).toEqual(['番茄炒蛋'])
  })
})

describe('tags', () => {
  it('are trimmed, unique whatever the case, at most 8 of 24 characters', () => {
    expect(cleanTags(['  Meal   prep ', 'meal prep', '', 'Quick'])).toEqual(['Meal prep', 'Quick'])
    expect(tagsSchema.parse([' a ', 'A', 'b\u0000'])).toEqual(['a', 'b'])
    expect(tagsSchema.safeParse(['x'.repeat(25)]).success).toBe(false)
    expect(tagsSchema.safeParse(Array.from({ length: 9 }, (_, i) => `t${i}`)).success).toBe(false)
    expect(tagsSchema.safeParse('quick').success).toBe(false)
  })
  it('list what is in use, most used first, and tolerate answers from before there were tags', () => {
    expect(tagsIn([{ tags: ['b'] }, {}, { tags: ['Quick', 'a'] }, { tags: ['quick'] }])).toEqual(['Quick', 'a', 'b'])
    expect(hasTag({ tags: ['Quick'] }, 'quick')).toBe(true)
    expect(hasTag({}, 'quick')).toBe(false)
  })
  it('take typed text apart at commas and keep the spelling already in use', () => {
    expect(addTags(['Vegan'], 'quick, vegan,  ', ['Quick'])).toEqual(['Vegan', 'Quick'])
    expect(addTags([], '')).toEqual([])
    expect(addTags(Array.from({ length: 8 }, (_, i) => `t${i}`), 'more')).toHaveLength(8)
  })
})
