import { describe, it, expect, vi } from 'vitest'
import { TrackStore, tracksRelPath } from '../../../renderer/lib/vtk/tracks'

const geometry = (x: number) => JSON.stringify({ points: [x, 0, 0, x + 1, 0, 0], lines: [2, 0, 1], speed: [1, 1] })

describe('TrackStore', () => {
  it('knows which times a result has tracks for', () => {
    const store = new TrackStore(['cylinder_1/internal.vtu', tracksRelPath('1'), tracksRelPath('2')], async () => '')
    expect(store.any).toBe(true)
    expect(store.has(1)).toBe(true)
    expect(store.has(3)).toBe(false)
  })

  it('reports nothing for a result solved before tracing existed', () => {
    const store = new TrackStore(['cylinder_1/internal.vtu'], async () => '')
    expect(store.any).toBe(false)
    expect(store.has(1)).toBe(false)
  })

  it('fetches a step once and serves it from memory after', async () => {
    const fetchText = vi.fn(async () => geometry(0))
    const store = new TrackStore([tracksRelPath('1')], fetchText)
    expect(store.cached(1)).toBeNull()
    const first = await store.load(1)
    expect(first?.lines).toEqual([2, 0, 1])
    expect(store.cached(1)).toBe(first)
    await store.load(1)
    expect(fetchText).toHaveBeenCalledTimes(1)
  })

  it('shares one request between callers that ask at the same time', async () => {
    const fetchText = vi.fn(async () => geometry(0))
    const store = new TrackStore([tracksRelPath('1')], fetchText)
    const [a, b] = await Promise.all([store.load(1), store.load(1)])
    expect(a).toBe(b)
    expect(fetchText).toHaveBeenCalledTimes(1)
  })

  it('asks for the right file per time', async () => {
    const asked: string[] = []
    const store = new TrackStore([tracksRelPath('1'), tracksRelPath('2.5')], async (relPath) => {
      asked.push(relPath)
      return geometry(0)
    })
    await store.load(2.5)
    expect(asked).toEqual(['derived/streamlines_2.5.json'])
  })

  it('returns null for a time the result has no tracks for', async () => {
    const fetchText = vi.fn(async () => geometry(0))
    expect(await new TrackStore([tracksRelPath('1')], fetchText).load(9)).toBeNull()
    expect(fetchText).not.toHaveBeenCalled()
  })

  it('survives a failed fetch without poisoning the step', async () => {
    let attempt = 0
    const store = new TrackStore([tracksRelPath('1')], async () => {
      if (++attempt === 1) throw new Error('offline')
      return geometry(7)
    })
    expect(await store.load(1)).toBeNull()
    expect(await store.load(1)).toEqual({ points: [7, 0, 0, 8, 0, 0], lines: [2, 0, 1], speed: [1, 1] })
  })

  it('refuses a file that is not track geometry', async () => {
    const store = new TrackStore([tracksRelPath('1')], async () => '{"unexpected":true}')
    expect(await store.load(1)).toBeNull()
  })

  it('warms the steps playback is about to reach', async () => {
    const fetchText = vi.fn(async () => geometry(0))
    const store = new TrackStore([tracksRelPath('1'), tracksRelPath('2')], fetchText)
    store.prefetch([1, 2, 3])
    await vi.waitFor(() => expect(store.cached(2)).not.toBeNull())
    // Time 3 has no file, so it costs no request.
    expect(fetchText).toHaveBeenCalledTimes(2)
  })
})
