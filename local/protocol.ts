// What the page and the worker say to each other.
export interface LocalRequest {
  id: number
  method: string
  /** path and query, as the page would have asked a server: /api/v1/me?x=1 */
  url: string
  headers: [string, string][]
  body: ArrayBuffer | null
}

export interface LocalResponse {
  id: number
  status: number
  headers: [string, string][]
  body: ArrayBuffer | null
}

/** A web address the worker cannot read itself (no CORS for the iPhone app): the page asks through the app. */
export interface NativeGet {
  id: number
  url: string
  headers: Record<string, string>
}

export type FromWorker = { type: 'native-get'; get: NativeGet } | { type: 'response'; res: LocalResponse } | { type: 'boot'; step: string } | { type: 'boot-error'; message: string }
export type ToWorker = { type: 'native-got'; id: number; status: number; body: string } | { type: 'request'; req: LocalRequest } | { type: 'abort'; id: number }
