import { deleteFast, editFast, editFastSchema } from '@/modules/fasting/service'
import { withUser, type Params } from '@/server/api'
import { body, json, route } from '@/server/http'

const tz = (req: Request) => new URL(req.url).searchParams.get('tz')

export const PATCH = route<Params<{ id: string }>>(async (req, { params }) => {
  const { db, user } = await withUser(req)
  return json({ fast: await editFast(db, user, (await params).id, await body(req, editFastSchema), { tz: tz(req) }) })
})

export const DELETE = route<Params<{ id: string }>>(async (req, { params }) => {
  const { db, user } = await withUser(req)
  await deleteFast(db, user, (await params).id, { tz: tz(req) })
  return json({ ok: true })
})
