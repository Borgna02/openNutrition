import { estimateSchema, estimateWithAi } from '@/modules/ai/describe'
import { withUser } from '@/server/api'
import { body, json, limit, route } from '@/server/http'
import { LIMITS } from '@/server/ratelimit'

/** Foods with their grams in, the AI's own estimate for each out (null where it had none). Nothing saved. */
export const POST = route(async (req) => {
  const { db, user } = await withUser(req)
  limit('describe', user.id, LIMITS.externalLookup)
  return json({ estimates: await estimateWithAi(db, user, await body(req, estimateSchema)) })
})
