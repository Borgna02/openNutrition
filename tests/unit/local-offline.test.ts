// "Use on this phone only": the diary is on the phone, so airplane mode must not hold anything back.
import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.resetModules()
})

describe('serverReachable', () => {
  it.each([
    ['1', false, true],
    ['', false, false],
    ['', true, true],
  ])('on the phone %j, connection %j: %j', async (local, onLine, want) => {
    vi.stubEnv('NEXT_PUBLIC_ON_LOCAL', local)
    vi.stubGlobal('navigator', { onLine })
    const { serverReachable } = await import('@/lib/client/local')
    expect(serverReachable()).toBe(want)
  })
})
