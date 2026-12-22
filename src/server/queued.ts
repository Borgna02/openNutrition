import { MAX_QUEUED_MS, QUEUED_HEADER } from '@/lib/client/queuedHeader'

/**
 * When a write was really made. The offline outbox sends how long it waited on the phone, so food
 * logged in the train at noon and sent at four counts as logged at noon. As an age and not as a time:
 * a phone with a wrong clock still gets it right. Without the header it is now.
 */
export function madeAt(req: Request, now = new Date()): Date {
  const age = Number(req.headers.get(QUEUED_HEADER))
  return Number.isFinite(age) && age > 0 && age <= MAX_QUEUED_MS ? new Date(now.getTime() - age) : now
}
