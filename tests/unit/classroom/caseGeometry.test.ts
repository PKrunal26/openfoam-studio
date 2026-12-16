import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { GEOMETRY_ASSET, assertCaseExecutionPolicy } from '../../../core/run/casePolicy.js'
import { loadCatalog } from '../../../classroom/server/tutorials.js'

const tutorialsDir = path.join(process.cwd(), 'classroom', 'tutorials')

describe('case geometry assets', () => {
  it('recognises surface geometry by directory and extension', () => {
    for (const rel of [
      'constant/geometry/buildings.obj.gz',
      'constant/geometry/buildings.obj',
      'constant/triSurface/wing.stl',
      'constant/geometry/buildings.eMesh',
      'constant/extendedFeatureEdgeMesh/buildings.extendedFeatureEdgeMesh',
    ]) expect(GEOMETRY_ASSET.test(rel), rel).toBe(true)

    for (const rel of [
      'system/blockMeshDict',
      'constant/physicalProperties',
      'constant/geometry/../../etc/passwd',
      'constant/geometry/buildings.sh',
      '0/U',
    ]) expect(GEOMETRY_ASSET.test(rel), rel).toBe(false)
  })

  it('carries a tutorial\'s geometry through the loader without templating it', () => {
    const city = loadCatalog(tutorialsDir).get('city')
    expect(city).toBeDefined()
    const geometry = city!.assets.get('constant/geometry/buildings.obj.gz')
    expect(geometry).toBeInstanceOf(Buffer)
    // Still a valid gzip stream, so nothing rewrote it as text.
    expect(zlib.gunzipSync(geometry!).subarray(0, 2).toString()).not.toBe('')
    expect(city!.templates.has('constant/geometry/buildings.obj.gz')).toBe(false)
    expect(city!.templates.has('system/snappyHexMeshDict')).toBe(true)
  })

  it('lets a case hold compressed geometry but still scans its dictionaries', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ofs-geom-'))
    try {
      fs.mkdirSync(path.join(dir, 'constant', 'geometry'), { recursive: true })
      fs.mkdirSync(path.join(dir, 'system'), { recursive: true })
      // Compressed bytes that would never survive a dictionary scan as text.
      fs.writeFileSync(path.join(dir, 'constant', 'geometry', 'buildings.obj.gz'),
        zlib.gzipSync(Buffer.from('v 0 0 0\nv 1 0 0\n#codeStream {}\n')))
      fs.writeFileSync(path.join(dir, 'system', 'blockMeshDict'), 'convertToMeters 1;\n')
      expect(() => assertCaseExecutionPolicy(dir)).not.toThrow()

      fs.writeFileSync(path.join(dir, 'system', 'controlDict'), 'functions { f { code #codeStream; } }\n')
      expect(() => assertCaseExecutionPolicy(dir)).toThrow(/Executable dictionary constructs/)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})
