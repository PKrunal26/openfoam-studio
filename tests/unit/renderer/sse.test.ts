import { describe, expect, it } from 'vitest'
import { iterateSSE } from '../../../renderer/lib/sse'

async function drain(res: Response) {
  const events: unknown[] = []
  for await (const event of iterateSSE(res)) events.push(event)
  return events
}

describe('iterateSSE', () => {
  it('reports the server reason when a stream request is refused', async () => {
    const refused = new Response(JSON.stringify({ error: 'No case results to convert' }), { status: 409, headers: { 'Content-Type': 'application/json' } })
    await expect(drain(refused)).rejects.toThrow('No case results to convert')
  })

  it('falls back to the status when the refusal has no JSON reason', async () => {
    await expect(drain(new Response('busy', { status: 503, statusText: 'Service Unavailable' }))).rejects.toThrow(/503/)
  })

  it('parses data frames', async () => {
    const ok = new Response('data: {"type":"log","line":"a"}\n\ndata: {"type":"done"}\n\n', { status: 200 })
    expect(await drain(ok)).toEqual([{ type: 'log', line: 'a' }, { type: 'done' }])
  })
})
