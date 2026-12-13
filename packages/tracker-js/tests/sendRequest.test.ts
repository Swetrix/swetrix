/// <reference types="jest" />

import { Lib } from '../src/Lib'
import { setLocation } from './testUtils'

const PROJECT_ID = 'test-project-id'

describe('sendRequest', () => {
  let fetchMock: jest.Mock

  beforeEach(() => {
    jest.clearAllMocks()
    setLocation({ hostname: 'example.com', pathname: '/test-page' })

    fetchMock = jest.fn().mockResolvedValue({ ok: true })
    Object.defineProperty(globalThis, 'fetch', {
      value: fetchMock,
      writable: true,
      configurable: true,
    })
  })

  test('track() sends events with keepalive so they survive page unloads', async () => {
    const lib = new Lib(PROJECT_ID, { devMode: true })

    await lib.track({ ev: 'outbound_link_click' })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [, options] = fetchMock.mock.calls[0]
    expect(options.keepalive).toBe(true)
  })

  test('oversized payloads fall back to a regular request', async () => {
    const lib = new Lib(PROJECT_ID, { devMode: true })

    await lib.track({
      ev: 'big_event',
      meta: { blob: 'x'.repeat(70_000) },
    })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [, options] = fetchMock.mock.calls[0]
    expect(options.keepalive).toBe(false)
  })

  test('blocked pageviews, errors and heartbeats do not cause unhandled rejections', async () => {
    jest.useFakeTimers()
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    const lib = new Lib(PROJECT_ID, { devMode: true })
    try {
      const pages = lib.trackPageViews({ heartbeatOnBackground: true })
      lib.captureError(new ErrorEvent('error', { message: 'Test error' }))
      await jest.advanceTimersByTimeAsync(3000)
      pages.stop()
      expect(fetchMock.mock.calls.map(([url]) => new URL(url).pathname)).toEqual(['/log/', '/log/error', '/log/hb'])
    } finally {
      jest.useRealTimers()
    }
  })

  test('awaited custom events still report network failures to the caller', async () => {
    const error = new TypeError('Failed to fetch')
    fetchMock.mockRejectedValueOnce(error)
    const lib = new Lib(PROJECT_ID, { devMode: true })
    await expect(lib.track({ ev: 'signup' })).rejects.toBe(error)
  })
})
