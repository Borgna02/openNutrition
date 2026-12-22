import { addEntry, addEntrySchema, entryDto } from '@/modules/diary/service'
import { once } from '@/server/idempotency'
import { madeAt } from '@/server/queued'
import { withUser } from '@/server/api'
import { body, json, route } from '@/server/http'

export const POST = route(async (req) => {
  const { db, user } = await withUser(req)
  return once(req, db, user.id, async () => {
    const entry = await addEntry(db, user, await body(req, addEntrySchema), madeAt(req))
    return json({ entry: entryDto(entry) }, { status: 201 })
  })
})
