// Cloudflare Worker in front of the demo classroom (openfoamstudio.online).
//
// Every request goes straight to the origin (the Cloudflare Tunnel to the AWS
// demo server). Only when the tunnel itself is down (Cloudflare 530 / error
// 1033, or 502 while the server is still booting) does the Worker answer
// instead, with a friendly page: "asleep" at night, "starting up" in the day
// (morning boot or a spot replacement). Anything the app itself returns,
// errors included, passes through unchanged.

// Demo hours in India Standard Time (UTC+5:30, no daylight saving).
// Keep in step with StartCron / StopCron in template.yaml.
const IST_OFFSET_MIN = 330
const OPEN_MIN = 7 * 60 + 30   // 07:30
const CLOSE_MIN = 23 * 60      // 23:00
const OPEN_LABEL = '7:30 am'
const CLOSE_LABEL = '11 pm'

const TUNNEL_DOWN = new Set([502, 530])

type Fetcher = (request: Request) => Promise<Response>

export function demoState(now: Date): 'awake' | 'asleep' {
  const minutes = (now.getUTCHours() * 60 + now.getUTCMinutes() + IST_OFFSET_MIN) % (24 * 60)
  return minutes >= OPEN_MIN && minutes < CLOSE_MIN ? 'awake' : 'asleep'
}

export async function handle(request: Request, origin: Fetcher, now: Date): Promise<Response> {
  try {
    const response = await origin(request)
    if (!TUNNEL_DOWN.has(response.status)) return response
  } catch {
    // Network failure reaching the origin: same as a down tunnel.
  }
  return unavailable(request, demoState(now))
}

function unavailable(request: Request, state: 'awake' | 'asleep'): Response {
  const message = state === 'asleep'
    ? `The OpenFOAM Studio demo is asleep. It runs ${OPEN_LABEL} to ${CLOSE_LABEL} IST and is back at ${OPEN_LABEL}.`
    : 'The OpenFOAM Studio demo is starting up. Try again in two or three minutes.'
  const headers = { 'Cache-Control': 'no-store', 'Retry-After': '120' }
  if (new URL(request.url).pathname.startsWith('/api/')) {
    return Response.json({ error: message }, { status: 503, headers })
  }
  return new Response(page(state, message), {
    status: 503,
    headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' },
  })
}

function page(state: 'awake' | 'asleep', message: string): string {
  const refresh = state === 'awake' ? '<meta http-equiv="refresh" content="60">' : ''
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
${refresh}<title>OpenFOAM Studio demo</title>
<style>
  body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f6f5f1;color:#1f2328;
       font:16px/1.5 "IBM Plex Sans",system-ui,sans-serif}
  main{max-width:30rem;padding:2rem;text-align:center}
  h1{font-size:1.25rem;margin:0 0 .75rem}
  p{margin:0 0 1.25rem;color:#4b5058}
  a{color:#1f5fbf}
</style></head>
<body><main>
  <h1>${state === 'asleep' ? 'Demo is asleep' : 'Demo is starting'}</h1>
  <p>${message}</p>
  <p><a href="https://github.com/PKrunal26/openfoam-studio#readme">Get OpenFOAM Studio</a></p>
</main></body></html>`
}

export default {
  fetch(request: Request): Promise<Response> {
    return handle(request, (r) => fetch(r), new Date())
  },
}
