import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { forEngine, loadCatalog, renderCase, resolveParams } from '../../../classroom/server/tutorials'
import { rustCaseGap } from '../../../classroom/server/pipeline'
import { translateFoundationCase } from '../../../core/engine/foundationToEsi'
import { rustCommandFor } from '../../../core/engine/rustEngine'

const catalog = loadCatalog(path.resolve(__dirname, '../../../classroom/tutorials'))
const reference = (id: string) => {
  const tutorial = catalog.get(id)!
  return renderCase(tutorial, resolveParams(tutorial, {}))
}

describe('engine choice', () => {
  it('keeps the OpenFOAM hash, so stored OpenFOAM results stay valid', () => {
    const rendered = reference('cavity')
    expect(forEngine(rendered, 'openfoam', 'abc').hash).toBe(rendered.hash)
    expect(rendered.engine).toBe('openfoam')
  })

  it('gives engine runs their own hash per engine build', () => {
    const rendered = reference('cavity')
    const a = forEngine(rendered, 'rust', 'build-a')
    const b = forEngine(rendered, 'rust', 'build-b')
    expect(a.engine).toBe('rust')
    expect(a.hash).not.toBe(rendered.hash)
    expect(a.hash).not.toBe(b.hash)
    expect(a.hash).toMatch(/^[0-9a-f]{40}$/)
  })

  it('refuses the engine when it is not installed', () => {
    expect(() => forEngine(reference('cavity'), 'rust', null)).toThrow(/not installed/)
  })

  it('names what the engine cannot run yet, per tutorial', () => {
    expect(rustCaseGap(reference('cavity'))).toBeNull()
    expect(rustCaseGap(reference('backward-step'))).toBeNull()
    expect(rustCaseGap(reference('t-junction'))).toBeNull()
    expect(rustCaseGap(reference('dam-break'))).toBeNull()
    expect(rustCaseGap(reference('cylinder'))).toMatch(/curved block edges/)
    expect(rustCaseGap(reference('heated-cavity'))).toMatch(/compressible/)
    expect(rustCaseGap(reference('city'))).toMatch(/snappyHexMesh/)
  })
})

describe('turbulence models on the engine', () => {
  const withModel = (id: string, model: string) => {
    const tutorial = catalog.get(id)!
    return renderCase(tutorial, resolveParams(tutorial, { model }))
  }

  it('refuses, before a run is spent, every model a form offers that the engine does not have', () => {
    for (const id of ['backward-step', 't-junction']) {
      const offered = catalog.get(id)!.def.params.find(param => param.id === 'model')!.options!.map(option => String(option.value))
      const refused = offered.filter(model => rustCaseGap(withModel(id, model)) !== null)
      expect(refused).toEqual(offered.filter(model => model !== 'kEpsilon' && model !== 'kOmegaSST'))
      expect(refused.length).toBeGreaterThan(0)
    }
    expect(rustCaseGap(withModel('t-junction', 'realizableKE'))).toMatch(/realizableKE turbulence model/)
  })

  it('refuses LES set in a hand-edited file', () => {
    const tutorial = catalog.get('t-junction')!
    const edited = renderCase(tutorial, resolveParams(tutorial, {})).files.get('constant/momentumTransport')!.replace(/simulationType\s+RAS/, 'simulationType  LES')
    expect(rustCaseGap(renderCase(tutorial, resolveParams(tutorial, {}), { 'constant/momentumTransport': edited }))).toMatch(/LES turbulence/)
  })
})

describe('Foundation to ESI translation of classroom cases', () => {
  const write = (id: string): string => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), `ofs-tr-${id}-`))
    for (const [rel, content] of reference(id).files) {
      fs.mkdirSync(path.join(dir, path.dirname(rel)), { recursive: true })
      fs.writeFileSync(path.join(dir, rel), content)
    }
    return dir
  }

  it('turns an OpenFOAM 13 foamRun case into the ESI application', () => {
    const dir = write('cavity')
    const result = translateFoundationCase(dir)
    expect(result).toMatchObject({ translated: true, application: 'pimpleFoam' })
    const control = fs.readFileSync(path.join(dir, 'system/controlDict'), 'utf8')
    expect(control).toMatch(/^application\s+pimpleFoam;/m)
    expect(control).not.toMatch(/foamRun|^\s*solver\s/m)
    expect(fs.existsSync(path.join(dir, 'constant/transportProperties'))).toBe(true)
  })

  it('translates the dam break: setFields zones, interface compression and the outlet pressure', () => {
    const dir = write('dam-break')
    const result = translateFoundationCase(dir)
    expect(result).toMatchObject({ translated: true, application: 'interFoam' })
    const setFields = fs.readFileSync(path.join(dir, 'system/setFieldsDict'), 'utf8')
    expect(setFields).toMatch(/defaultFieldValues\s*\(\s*volScalarFieldValue alpha\.water 0\s*\)/)
    expect(setFields).toMatch(/boxToCell\s*\{\s*box \(0 0 -1\) \([\d.]+ [\d.]+ 1\);/)
    expect(setFields).toMatch(/volScalarFieldValue alpha\.water 1/)
    const schemes = fs.readFileSync(path.join(dir, 'system/fvSchemes'), 'utf8')
    expect(schemes).toMatch(/div\(phi,alpha\)\s+Gauss vanLeer;/)
    expect(schemes).toMatch(/div\(phirb,alpha\) Gauss linear;/)
    const solution = fs.readFileSync(path.join(dir, 'system/fvSolution'), 'utf8')
    expect(solution).toMatch(/cAlpha\s+1;/)
    expect(solution).toMatch(/nAlphaCorr\s+2;/)
    expect(solution).toMatch(/nLimiterIter\s+10;/)
    expect(solution).not.toMatch(/MULES\s*\{/)
    expect(fs.readFileSync(path.join(dir, '0/p_rgh'), 'utf8')).toMatch(/type\s+totalPressure;/)
  })
})

describe('foamToVTK on the engine', () => {
  it('passes each selected time on to the engine', () => {
    expect(rustCommandFor('foamToVTK', ['-ascii', '-fields', '(U p)', '-time', '0.1,0.2'], '/c'))
      .toEqual(['vtk', '-case', '/c', '--json', '-fields', 'U,p', '-time', '0.1', '-time', '0.2'])
  })
})
