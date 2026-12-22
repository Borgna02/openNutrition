// Open Food Facts' search service lets browsers and the Android app read its answers, but not pages
// from capacitor://localhost, which is the iPhone app. There the worker hands the request to the page,
// and the page makes it with the app's own HTTP client. Only for this one host, only GET, and only
// when the plain request failed: everything else stays an ordinary fetch.
import type { FromWorker, ToWorker } from '../protocol'

const HOSTS = new Set(['search.openfoodfacts.org'])
const waiting = new Map<number, (r: { status: number; body: string }) => void>()
let nextId = 1

const plain = globalThis.fetch.bind(globalThis)

/** The page's answer; true when the message was one. */
export function takeNativeAnswer(m: ToWorker): boolean {
  if (m.type !== 'native-got') return false
  waiting.get(m.id)?.(m)
  waiting.delete(m.id)
  return true
}

function viaPage(url: string, headers: Record<string, string>, signal?: AbortSignal | null): Promise<Response> {
  const id = nextId++
  return new Promise((resolve, reject) => {
    waiting.set(id, (r) => (r.status >= 200 && r.status <= 599 ? resolve(new Response(r.status === 204 || r.status === 304 ? null : r.body, { status: r.status })) : reject(new TypeError('Load failed'))))
    signal?.addEventListener(
      'abort',
      () => {
        if (waiting.delete(id)) reject(signal.reason)
      },
      { once: true },
    )
    ;(self as unknown as Worker).postMessage({ type: 'native-get', get: { id, url, headers } } satisfies FromWorker)
  })
}

globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  try {
    return await plain(input, init)
  } catch (e) {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (init?.signal?.aborted || (init?.method ?? 'GET') !== 'GET' || !HOSTS.has(new URL(url, self.location.href).hostname)) throw e
    return viaPage(url, Object.fromEntries(new Headers(init?.headers).entries()), init?.signal)
  }
}
