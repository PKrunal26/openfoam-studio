// Read-only stand-in for the app's backend, used by the results artifact build.
// The real Results workspace asks for /api/... URLs; here they resolve to files
// published beside index.html: manifest.json and vtk/<relPath>. Everything else
// under /api answers 404, so nothing can write or run.

export type StaticRoute = { json: unknown } | { file: string } | 'passthrough' | null

export function staticRoute(url: string, method: string): StaticRoute {
  const parsed = new URL(url, 'http://static.invalid')
  if (parsed.origin !== 'http://static.invalid' || !parsed.pathname.startsWith('/api/')) return 'passthrough'
  if (method.toUpperCase() !== 'GET') return null
  if (parsed.pathname === '/api/session') return { json: { token: 'static' } }
  if (/^\/api\/projects\/[^/]+\/vtk\/manifest$/.test(parsed.pathname)) return { file: 'manifest.json' }
  if (/^\/api\/projects\/[^/]+\/vtk\/file$/.test(parsed.pathname)) {
    const rel = parsed.searchParams.get('path') ?? ''
    if (!rel || rel.startsWith('/') || rel.split(/[\\/]/).some((seg) => seg === '..' || seg === '')) return null
    return { file: `vtk/${rel}` }
  }
  return null
}

export function staticFetch(inner: typeof fetch, baseUrl: string): typeof fetch {
  return async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET')
    const route = staticRoute(url, method)
    if (route === 'passthrough') return inner(input, init)
    if (route === null) return new Response('Not available in this shared view', { status: 404 })
    if ('json' in route) return new Response(JSON.stringify(route.json), { headers: { 'Content-Type': 'application/json' } })
    return inner(new URL(route.file, baseUrl).href, { signal: init?.signal })
  }
}
