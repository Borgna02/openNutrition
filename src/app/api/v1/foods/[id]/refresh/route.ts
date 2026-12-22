import { foodDto, getFood, refreshFood } from '@/modules/foods/service'
import { withUser, type Params } from '@/server/api'
import { json, limit, route } from '@/server/http'
import { LIMITS } from '@/server/ratelimit'

/** Read an Open Food Facts product again, for when someone corrected it there. */
export const POST = route<Params<{ id: string }>>(async (req, { params }) => {
  const { db, user } = await withUser(req)
  limit('barcode', user.id, LIMITS.externalLookup)
  const food = await getFood(db, user.id, (await params).id)
  const fresh = await refreshFood(db, user.id, food)
  return json({ food: foodDto(fresh ?? food), found: !!fresh })
})
