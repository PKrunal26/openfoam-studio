import { describe, expect, it } from 'vitest'
import { staticFetch, staticRoute } from '../../../renderer/artifact/staticBackend'

describe('static results backend (artifact build)', () => {
  it('answers the session request with a fixed token', () => {
    expect(staticRoute('/api/session', 'GET')).toEqual({ json: { token: 'static' } })
  })

  it('maps the VTK manifest to manifest.json, with or without a run id', () => {
    expect(staticRoute('/api/projects/p1/vtk/manifest', 'GET')).toEqual({ file: 'manifest.json' })
    expect(staticRoute('/api/projects/p1/vtk/manifest?runId=r9', 'GET')).toEqual({ file: 'manifest.json' })
  })

  it('maps VTK files into the vtk/ folder, decoding the path', () => {
    expect(staticRoute('/api/projects/p1/vtk/file?path=inlet%2Finlet_100.vtk&runId=r9', 'GET')).toEqual({ file: 'vtk/inlet/inlet_100.vtk' })
  })

  it('refuses paths that climb out of the vtk folder', () => {
    expect(staticRoute('/api/projects/p1/vtk/file?path=..%2Fsecret', 'GET')).toBeNull()
    expect(staticRoute('/api/projects/p1/vtk/file?path=%2Fetc%2Fpasswd', 'GET')).toBeNull()
  })

  it('refuses writes and every other API route', () => {
    expect(staticRoute('/api/projects/p1/thumbnail', 'PUT')).toBeNull()
    expect(staticRoute('/api/projects/p1/vtk/manifest', 'POST')).toBeNull()
    expect(staticRoute('/api/projects/p1/postprocess', 'POST')).toBeNull()
  })

  it('leaves non-API requests alone', () => {
    expect(staticRoute('/assets/index.js', 'GET')).toBe('passthrough')
    expect(staticRoute('https://cdn.example/x.js', 'GET')).toBe('passthrough')
  })

  it('fetch wrapper serves JSON, resolves files against the base, and 404s the rest', async () => {
    const seen: string[] = []
    const inner = async (input: RequestInfo | URL) => { seen.push(String(input)); return new Response('file body') }
    const f = staticFetch(inner as typeof fetch, 'https://host/a/index.html')

    const session = await f('/api/session')
    expect(await session.json()).toEqual({ token: 'static' })

    const vtk = await f('/api/projects/p1/vtk/file?path=c_1.vtk', { headers: { 'X-OFS-Token': 'static' } })
    expect(await vtk.text()).toBe('file body')
    expect(seen).toEqual(['https://host/a/vtk/c_1.vtk'])

    const put = await f('/api/projects/p1/thumbnail', { method: 'PUT', body: 'x' })
    expect(put.status).toBe(404)

    await f('/assets/app.js')
    expect(seen.at(-1)).toBe('/assets/app.js')
  })
})
