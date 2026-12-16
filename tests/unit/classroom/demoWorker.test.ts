import { describe, it, expect } from 'vitest'
import { demoState, handle } from '../../../classroom/deploy/aws-demo/worker/worker'

// Demo hours are 07:30–23:00 in India (UTC+5:30, no daylight saving).
const ist = (h: number, m = 0) => new Date(Date.UTC(2026, 11, 16, h, m) - 330 * 60_000)

const origin = (status: number) => async () => new Response('origin', { status })
const thrower = async () => { throw new Error('network') }

describe('demoState', () => {
  it('is asleep at night and awake during the day (IST)', () => {
    expect(demoState(ist(2))).toBe('asleep')
    expect(demoState(ist(7, 29))).toBe('asleep')
    expect(demoState(ist(7, 30))).toBe('awake')
    expect(demoState(ist(14))).toBe('awake')
    expect(demoState(ist(22, 59))).toBe('awake')
    expect(demoState(ist(23))).toBe('asleep')
  })
})

describe('handle', () => {
  it('passes a healthy origin response through untouched', async () => {
    const res = await handle(new Request('https://x.test/classroom'), origin(200), ist(14))
    expect(res.status).toBe(200)
    expect(await res.text()).toBe('origin')
  })

  it('passes ordinary app errors through (they are the app talking, not the tunnel)', async () => {
    const res = await handle(new Request('https://x.test/api/session/join', { method: 'POST' }), origin(403), ist(14))
    expect(res.status).toBe(403)
  })

  it('shows the sleeping page when the tunnel is down at night', async () => {
    const res = await handle(new Request('https://x.test/classroom'), origin(530), ist(2))
    expect(res.status).toBe(503)
    expect(res.headers.get('content-type')).toContain('text/html')
    const body = await res.text()
    expect(body).toContain('asleep')
    expect(body).toContain('7:30')
  })

  it('shows a starting-up page when the tunnel is down during demo hours', async () => {
    const res = await handle(new Request('https://x.test/'), origin(502), ist(14))
    expect(res.status).toBe(503)
    expect(res.headers.get('retry-after')).toBe('120')
    expect(await res.text()).toContain('starting')
  })

  it('answers API calls with JSON, not HTML', async () => {
    const res = await handle(new Request('https://x.test/api/session'), origin(530), ist(2))
    expect(res.status).toBe(503)
    expect(res.headers.get('content-type')).toContain('application/json')
    expect((await res.json()).error).toMatch(/asleep/i)
  })

  it('treats a network failure like a down tunnel', async () => {
    const res = await handle(new Request('https://x.test/'), thrower, ist(14))
    expect(res.status).toBe(503)
  })
})
