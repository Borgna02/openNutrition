import { expect, it } from 'vitest'
import { stackUpdateSchema } from '@/modules/supplements/service'

it('a stack update carries only what was sent (#164)', () => {
  expect(stackUpdateSchema.parse({ active: false })).toEqual({ active: false })
  expect(stackUpdateSchema.parse({ favourite: true })).toEqual({ favourite: true })
})
