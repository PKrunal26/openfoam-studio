import { describe, it, expect } from 'vitest'
import { compactTracks, streamlineSpec, tracksJson } from '../../../classroom/server/derived'
import { tracksByTime, tracksRelPath, tracksTime } from '../../../renderer/lib/vtk/tracks'
import { assertAllowedCommandArgs } from '../../../core/docker/CommandRunner'
import { parseLegacyVtk } from '../../../renderer/lib/vtk/legacyVtkParser'

/** One legacy POLYDATA file in the shape the streamlines function object writes. */
function tracksVtk(tracks: { points: [number, number, number][]; velocity: [number, number, number][] }[]): string {
  const points = tracks.flatMap(track => track.points)
  const velocity = tracks.flatMap(track => track.velocity)
  const lines: string[] = []
  let next = 0
  for (const track of tracks) {
    lines.push([track.points.length, ...track.points.map((_, i) => next + i)].join(' '))
    next += track.points.length
  }
  const size = tracks.reduce((sum, track) => sum + track.points.length + 1, 0)
  return [
    '# vtk DataFile Version 2.0', 'tracks', 'ASCII', 'DATASET POLYDATA',
    `POINTS ${points.length} float`,
    ...points.map(point => point.join(' ')),
    `LINES ${tracks.length} ${size}`,
    ...lines,
    `POINT_DATA ${points.length}`,
    'FIELD attributes 1',
    `U 3 ${points.length} float`,
    ...velocity.map(vector => vector.join(' ')),
    '',
  ].join('\n')
}

/** Walks the stored cell array back into one id list per line. */
function readLines(cells: number[]): number[][] {
  const out: number[][] = []
  for (let cursor = 0; cursor < cells.length;) {
    const length = cells[cursor++]!
    out.push(cells.slice(cursor, cursor + length))
    cursor += length
  }
  return out
}

const straight = (count: number, speed = 2) => ({
  points: Array.from({ length: count }, (_, i) => [i * 0.1, 0, 0] as [number, number, number]),
  velocity: Array.from({ length: count }, () => [speed, 0, 0] as [number, number, number]),
})

describe('streamlineSpec', () => {
  it('builds a spec the docker allowlist accepts', () => {
    const spec = streamlineSpec({ start: [-4.8, -4.8, 0.25], end: [-4.8, 4.8, 0.25], nPoints: 28 })
    expect(spec).toContain('streamlinesLine(start=(-4.8 -4.8 0.25),end=(-4.8 4.8 0.25)')
    expect(() => assertAllowedCommandArgs('postProcess', ['-noFunctionObjects', '-func', spec])).not.toThrow()
  })

  it('carries the seed options through', () => {
    const spec = streamlineSpec({ start: [0, 0, 0], end: [1, 0, 0], nPoints: 4, direction: 'both', lifeTime: 50, nSubCycle: 3 })
    expect(spec).toContain('direction=both')
    expect(spec).toContain('lifeTime=50')
    expect(spec).toContain('nSubCycle=3')
    expect(() => assertAllowedCommandArgs('postProcess', ['-func', spec])).not.toThrow()
  })

  it('seeds a 3D case from its inlet patch instead of a line', () => {
    const spec = streamlineSpec({ from: 'patch', patch: 'inletMain', nPoints: 60 })
    expect(spec).toBe('streamlinesPatch(patch=inletMain,nPoints=60,fields=(U),'
      + 'direction=forward,lifeTime=400,nSubCycle=2)')
    expect(() => assertAllowedCommandArgs('postProcess', ['-func', spec])).not.toThrow()
  })

  it('leaves no room for a spec the pipeline did not build', () => {
    // -func takes a dictionary fragment, so the guard has to be exact.
    for (const spec of [
      'streamlinesLine(start=(0 0 0),end=(1 0 0),nPoints=4,fields=(U),direction=forward,lifeTime=5,nSubCycle=1) ; rm -rf /',
      'streamlinesLine(start=(0 0 0),end=(1 0 0),nPoints=4,fields=(U),direction=sideways,lifeTime=5,nSubCycle=1)',
      'surfaces(type=isoSurface)',
      '#include "/etc/passwd"',
      'streamlinesPatch(patch=inlet;touch /x,nPoints=4,fields=(U),direction=forward,lifeTime=5,nSubCycle=1)',
      'streamlinesPatch(nPoints=4,fields=(U),direction=forward,lifeTime=5,nSubCycle=1)',
    ]) {
      expect(() => assertAllowedCommandArgs('postProcess', ['-func', spec])).toThrow()
    }
  })

  it('still refuses the flags it always refused', () => {
    expect(() => assertAllowedCommandArgs('postProcess', ['-dict', 'system/anything'])).toThrow()
    expect(() => assertAllowedCommandArgs('postProcess', ['-lib', 'libevil.so'])).toThrow()
  })
})

describe('legacy VTK polylines', () => {
  it('keeps LINES, which the tracks file carries its geometry in', () => {
    const dataset = parseLegacyVtk(tracksVtk([straight(3)]))
    expect(dataset.type).toBe('polydata')
    expect([...(dataset.lines ?? [])]).toEqual([3, 0, 1, 2])
  })
})

describe('compactTracks', () => {
  it('keeps one polyline per track, with speed at every point', () => {
    const tracks = compactTracks(parseLegacyVtk(tracksVtk([straight(3, 2), straight(4, 5)])))
    const lines = readLines(tracks.lines)
    expect(lines).toHaveLength(2)
    expect(lines.map(line => line.length)).toEqual([3, 4])
    expect(tracks.points).toHaveLength(7 * 3)
    expect(tracks.speed).toEqual([2, 2, 2, 5, 5, 5, 5])
  })

  it('indexes points in the order it stores them', () => {
    const tracks = compactTracks(parseLegacyVtk(tracksVtk([straight(3), straight(3)])))
    expect(readLines(tracks.lines)).toEqual([[0, 1, 2], [3, 4, 5]])
  })

  it('drops the repeats a stalled particle writes', () => {
    const stalled = {
      points: [[0, 0, 0], [1, 0, 0], [1, 0, 0], [1, 0, 0], [2, 0, 0]] as [number, number, number][],
      velocity: Array.from({ length: 5 }, () => [1, 0, 0] as [number, number, number]),
    }
    const tracks = compactTracks(parseLegacyVtk(tracksVtk([stalled])))
    expect(readLines(tracks.lines)[0]).toHaveLength(3)
    expect(tracks.points).toEqual([0, 0, 0, 1, 0, 0, 2, 0, 0])
  })

  it('thins a long track instead of storing every integration sub-step', () => {
    const tracks = compactTracks(parseLegacyVtk(tracksVtk([straight(2000)])))
    const line = readLines(tracks.lines)[0]!
    expect(line.length).toBeLessThanOrEqual(160)
    expect(line.length).toBeGreaterThan(100)
    // The ends are what the shape is read from, so they always survive.
    expect(tracks.points.slice(0, 3)).toEqual([0, 0, 0])
    expect(tracks.points.slice(-3)[0]).toBeCloseTo(199.9, 1)
  })

  it('leaves out a track that never moved', () => {
    const still = {
      points: [[1, 1, 1], [1, 1, 1]] as [number, number, number][],
      velocity: [[0, 0, 0], [0, 0, 0]] as [number, number, number][],
    }
    expect(compactTracks(parseLegacyVtk(tracksVtk([still])))).toEqual({ points: [], lines: [], speed: [] })
  })

  it('returns nothing for a file with no tracks in it', () => {
    const empty = '# vtk DataFile Version 2.0\ntracks\nASCII\nDATASET POLYDATA\nPOINTS 0 float\n'
    expect(compactTracks(parseLegacyVtk(empty))).toEqual({ points: [], lines: [], speed: [] })
  })

  it('stores JSON small enough to ship per time step', () => {
    const json = tracksJson(tracksVtk([straight(2000), straight(2000)]))
    const parsed = JSON.parse(json) as { points: number[] }
    expect(parsed.points.length).toBeLessThan(160 * 2 * 3 + 1)
    // Six significant digits, not seventeen.
    expect(json).not.toMatch(/\d\.\d{8}/)
  })
})

describe('stored track paths', () => {
  it('round-trips the time they belong to', () => {
    expect(tracksTime(tracksRelPath('1.5'))).toBe(1.5)
    expect(tracksTime(tracksRelPath('1e-05'))).toBe(1e-5)
  })

  it('ignores anything else in the result', () => {
    expect(tracksTime('cylinder_1.5/internal.vtu')).toBeNull()
    expect(tracksTime('derived/notes.json')).toBeNull()
  })

  it('indexes a result by the times it has tracks for', () => {
    const files = ['cylinder_1/internal.vtu', tracksRelPath('1'), tracksRelPath('2'), 'field-ranges.json']
    expect([...tracksByTime(files).keys()]).toEqual([1, 2])
    expect(tracksByTime(files).get(2)).toBe('derived/streamlines_2.json')
  })

  it('finds nothing in a result solved before tracing existed', () => {
    expect(tracksByTime(['cylinder_1/internal.vtu']).size).toBe(0)
  })
})
