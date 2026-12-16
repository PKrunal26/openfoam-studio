/** Development probe: which VTK.wasm API shape works, and what it costs. */
import { wasmSession } from '@/lib/wasm/session'

const out = document.getElementById('out')!
const say = (text: string) => { out.textContent += `${text}\n`; console.log(`[probe] ${text}`) }
const ms = (from: number) => `${Math.round(performance.now() - from)}ms`

/** A cube of `n`³ points split into 5 tets per cell, with a radial scalar. */
function lattice(n: number) {
  const points = new Float32Array(n * n * n * 3)
  const scalar = new Float32Array(n * n * n)
  const at = (i: number, j: number, k: number) => (k * n + j) * n + i
  for (let k = 0; k < n; k++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const p = at(i, j, k)
    points[p * 3] = i; points[p * 3 + 1] = j; points[p * 3 + 2] = k
    scalar[p] = Math.hypot(i - n / 2, j - n / 2, k - n / 2)
  }
  const tets: number[] = []
  for (let k = 0; k < n - 1; k++) for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
    const a = at(i, j, k), b = at(i + 1, j, k), c = at(i + 1, j + 1, k), d = at(i, j + 1, k)
    const e = at(i, j, k + 1), f = at(i + 1, j, k + 1), g = at(i + 1, j + 1, k + 1), h = at(i, j + 1, k + 1)
    tets.push(a, b, d, e, b, c, d, g, b, d, e, g, b, e, f, g, d, e, g, h)
  }
  return { points, scalar, tets: new Uint32Array(tets) }
}

async function main() {
  const t0 = performance.now()
  const session = await wasmSession()
  if (!session) { say('FAIL: runtime did not load'); return }
  say(`runtime ready in ${ms(t0)}`)
  const { vtk, arrays } = session

  // 1. What does a proxy actually expose?
  const probeArray = arrays.toVTKAoSArray(new Float32Array([1, 2, 3, 4]), 1, 'probe') as Record<string, unknown>
  const names = new Set<string>()
  for (let o: object | null = probeArray; o; o = Object.getPrototypeOf(o)) {
    for (const key of Object.getOwnPropertyNames(o)) names.add(key)
  }
  const sample = [...names].filter((n) => /^(get|set)(DataType|NumberOfValues|Pointer|Name)/i.test(n)).sort()
  say(`array proxy methods matching get/set*: ${sample.join(', ') || '(none)'}`)
  say(`typeof probe.getDataType = ${typeof probeArray['getDataType']}, typeof probe.GetDataType = ${typeof probeArray['GetDataType']}`)

  // 2. The synchronous, lowercase read path the package's own helper uses.
  try {
    const type = (probeArray['getDataType'] as () => unknown)?.()
    say(`sync getDataType() -> ${String(type)}`)
    const view = (arrays as unknown as { toJSTypedArray: (a: unknown) => ArrayLike<number> }).toJSTypedArray(probeArray)
    say(`toJSTypedArray -> ${view.constructor.name}(${view.length}) = [${Array.from(view as ArrayLike<number>).join(', ')}]`)
  } catch (error) {
    say(`sync read FAILED: ${String(error)}`)
  }

  // 3. Can anything read a filter's output back out?
  const { buildGrid } = await import('@/lib/wasm/geometry')
  const n = Number(new URLSearchParams(location.search).get('n') ?? 12)
  const { points, scalar, tets } = lattice(n)
  const mesh = await buildGrid(session, points, tets, { arrays: { p: { values: scalar, numComponents: 1 } } })
  await mesh.useScalars('p', 0)
  const contour = vtk['vtkContourFilter']!() as Record<string, any>
  await contour['SetInputData'](mesh.grid)
  await contour['SetNumberOfContours'](3)
  for (let i = 0; i < 3; i++) await contour['SetValue'](i, i + 2)
  await contour['Update']()
  const output = session.wrap(await contour['GetOutput']())!
  const vtkPoints = session.wrap(await output['GetPoints']())!
  const data = session.wrap(await vtkPoints['GetData']())!
  say(`lattice n=${n}: ${tets.length / 4} tets`)
  const count = Number(await data['GetNumberOfValues']())
  say(`output holds ${count} values`)

  const attempt = async (label: string, run: () => Promise<unknown>) => {
    try { say(`${label} -> ${String(await run())}`) } catch (error) { say(`${label} FAILED: ${String(error)}`) }
  }
  await attempt('GetPointer(0)', () => data['GetPointer'](0))
  await attempt('GetVoidPointer(0)', () => data['GetVoidPointer']?.(0))
  await attempt('GetValue(0)', () => data['GetValue'](0))
  await attempt('GetTuple1(0)', () => data['GetTuple1']?.(0))
  const t4 = performance.now()
  try {
    const values = new Float32Array(Math.min(count, 3000))
    for (let i = 0; i < values.length; i++) values[i] = Number(await data['GetValue'](i))
    say(`read ${values.length} values one by one in ${ms(t4)} (first: ${values[0]}, ${values[1]}, ${values[2]})`)
  } catch (error) { say(`per-value read FAILED: ${String(error)}`) }
  say('PROBE DONE')
}

main().catch((error: unknown) => say(`THREW: ${String(error)}\n${(error as Error)?.stack ?? ''}`))
