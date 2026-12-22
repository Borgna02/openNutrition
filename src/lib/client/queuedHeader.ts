/** Sent by the outbox with a write that had to wait: for how many milliseconds (server/queued.ts). */
export const QUEUED_HEADER = 'x-outbox-age'
export const MAX_QUEUED_MS = 14 * 86_400_000
