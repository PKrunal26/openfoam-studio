import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { applyBoundaryType, applyField, deriveSetup, patchMatches, setupFiles, unwrittenPatches, validateField, type SetupField, type SetupItem } from '../../../renderer/lib/foam/deriveSetup'
import { getValue, parseFoam } from '../../../renderer/lib/foam/foamDict'

const CAVITY = path.join(__dirname, '..', '..', '..', 'demo', 'starters', 'cavity')

function walk(dir: string, prefix = ''): string[] {
  return readdirSync(dir).flatMap((name) => {
    const rel = prefix ? `${prefix}/${name}` : name
    return statSync(path.join(dir, name)).isDirectory() ? walk(path.join(dir, name), rel) : [rel]
  })
}

function cavity() {
  const paths = walk(CAVITY)
  const texts = Object.fromEntries(setupFiles(paths).map((rel) => [rel, readFileSync(path.join(CAVITY, rel), 'utf8')]))
  return { paths, texts, sections: deriveSetup(paths, texts) }
}

const item = (sections: ReturnType<typeof deriveSetup>, id: string): SetupItem => {
  const found = sections.flatMap((section) => section.items).find((candidate) => candidate.id === id)
  if (!found) throw new Error(`no item ${id}; have ${sections.flatMap((s) => s.items.map((i) => i.id)).join(', ')}`)
  return found
}
const field = (setupItem: SetupItem, group: string, label: string): SetupField => {
  const found = setupItem.groups.find((g) => g.label === group)?.fields.find((f) => f.label === label || f.path?.at(-1) === label)
  if (!found) throw new Error(`no field ${group}/${label}; groups ${setupItem.groups.map((g) => `${g.label}[${g.fields.map((f) => f.label).join(',')}]`).join(' ')}`)
  return found
}

describe('setupFiles', () => {
  it('picks case dictionaries and initial fields only', () => {
    const files = setupFiles([
      'system/controlDict', 'system/fvSchemes', 'constant/physicalProperties', 'constant/polyMesh/boundary',
      '0/U', '0/p', '0.5/U', 'VTK/cavity_0.vtk', 'processor0/0/U', 'Allrun', 'log.foamRun', 'constant/triSurface/body.stl',
    ])
    expect(files.sort()).toEqual(['0/U', '0/p', 'constant/physicalProperties', 'system/controlDict', 'system/fvSchemes'])
  })
})

describe('deriveSetup on the cavity starter', () => {
  it('orders sections the way a case is put together', () => {
    const { sections } = cavity()
    expect(sections.map((section) => section.node)).toEqual(['model', 'materials', 'initialConditions', 'boundaryConditions', 'numerics', 'simulationControl', 'mesh'])
  })

  it('reads the solver module and turbulence model', () => {
    const model = item(cavity().sections, 'model')
    expect(field(model, 'Solver', 'solver').value).toBe('incompressibleFluid')
    const simulationType = field(model, 'Turbulence', 'simulationType')
    expect(simulationType.value).toBe('laminar')
    expect(simulationType.control).toBe('enum')
    expect(simulationType.options).toEqual(expect.arrayContaining(['laminar', 'RAS', 'LES']))
  })

  it('shows viscosity as a number with its units kept aside', () => {
    const fluid = item(cavity().sections, 'material:constant/physicalProperties')
    expect(fluid.label).toBe('Fluid')
    const nu = field(fluid, 'Properties', 'nu')
    expect(nu.value).toBe('0.001')
    expect(nu.control).toBe('number')
    expect(nu.unit).toBe('m²/s')
  })

  it('makes one boundary item per patch, in blockMesh order, with every field on it', () => {
    const { sections } = cavity()
    const bc = sections.find((section) => section.node === 'boundaryConditions')!
    expect(bc.items.map((i) => i.label)).toEqual(['Moving wall', 'Fixed walls', 'Front and back'])
    expect(bc.items.map((i) => i.icon)).toEqual(['movingWall', 'wall', 'empty'])
    const moving = item(sections, 'bc:movingWall')
    expect(field(moving, 'Patch', 'type').value).toBe('wall')
    expect(field(moving, 'Patch', 'type').file).toBe('system/blockMeshDict')
    expect(field(moving, 'U', 'type').value).toBe('fixedValue')
    expect(field(moving, 'U', 'value').value).toBe('uniform (1 0 0)')
    expect(field(moving, 'p', 'type').value).toBe('zeroGradient')
  })

  it('lists initial values per field', () => {
    const initial = item(cavity().sections, 'initial')
    expect(field(initial, 'U', 'internalField').value).toBe('uniform (0 0 0)')
    expect(field(initial, 'p', 'internalField').value).toBe('uniform 0')
  })

  it('groups numerics by dictionary', () => {
    const numerics = item(cavity().sections, 'numerics')
    expect(field(numerics, 'PIMPLE', 'nCorrectors').value).toBe('2')
    expect(field(numerics, 'PIMPLE', 'nCorrectors').control).toBe('number')
    expect(field(numerics, 'Solver · p', 'tolerance').value).toBe('1e-06')
  })

  it('keeps run control apart from the solver choice', () => {
    const control = item(cavity().sections, 'control')
    const endTime = field(control, 'Time', 'endTime')
    expect(endTime.value).toBe('10')
    expect(endTime.unit).toBe('s')
    expect(field(control, 'Time', 'startFrom').control).toBe('enum')
    expect(control.groups.flatMap((g) => g.fields).some((f) => f.path?.at(-1) === 'solver')).toBe(false)
  })

  it('summarises the mesh and exposes block cell counts', () => {
    const mesh = item(cavity().sections, 'mesh')
    expect(field(mesh, 'Scale', 'convertToMeters').value).toBe('0.1')
    const cells = field(mesh, 'Blocks', 'Block 1 cells')
    expect(cells.value).toBe('20 20 1')
    expect(mesh.summary).toEqual(expect.arrayContaining([{ label: 'Cells', value: '400' }, { label: 'Patches', value: '3' }]))
  })

  it('counts the blockMesh defaultPatch as a patch and exposes its type', () => {
    // Generated 2D cases often leave the empty front/back faces to defaultPatch.
    const { paths, texts } = cavity()
    texts['system/blockMeshDict'] = `${texts['system/blockMeshDict']}\ndefaultPatch\n{\n    name sides;\n    type empty;\n}\n`
    const sections = deriveSetup(paths, texts)
    expect(item(sections, 'mesh').summary).toEqual(expect.arrayContaining([{ label: 'Patches', value: '4' }]))
    const type = field(item(sections, 'bc:sides'), 'Patch', 'type')
    expect(type.value).toBe('empty')
    expect(type.path).toEqual(['defaultPatch', 'type'])
  })
})

describe('applyField', () => {
  it('rewrites a dimensioned value and keeps its units', () => {
    const { texts, sections } = cavity()
    const nu = field(item(sections, 'material:constant/physicalProperties'), 'Properties', 'nu')
    const next = applyField(texts['constant/physicalProperties']!, nu, '0.002')
    expect(getValue(parseFoam(next), ['nu'])).toBe('0.002 [m^2/s]')
  })

  it('rewrites block cell counts in place', () => {
    const { texts, sections } = cavity()
    const cells = field(item(sections, 'mesh'), 'Blocks', 'Block 1 cells')
    const next = applyField(texts['system/blockMeshDict']!, cells, '40 40 1')
    expect(next).toContain('hex (0 1 2 3 4 5 6 7) (40 40 1) simpleGrading (1 1 1)')
  })

  it('adds a value entry a boundary type needs', () => {
    const { texts, sections } = cavity()
    const pType = field(item(sections, 'bc:fixedWalls'), 'p', 'type')
    const next = applyField(texts['0/p']!, { ...pType, path: ['boundaryField', 'fixedWalls', 'value'] }, 'uniform 0')
    expect(getValue(parseFoam(next), ['boundaryField', 'fixedWalls', 'value'])).toBe('uniform 0')
  })
})

describe('applyBoundaryType', () => {
  it('adds the value entry a fixed type needs, shaped by the field class', () => {
    const { texts } = cavity()
    const p = parseFoam(applyBoundaryType(texts['0/p']!, 'fixedWalls', 'fixedValue'))
    expect(getValue(p, ['boundaryField', 'fixedWalls', 'type'])).toBe('fixedValue')
    expect(getValue(p, ['boundaryField', 'fixedWalls', 'value'])).toBe('uniform 0')
    const u = parseFoam(applyBoundaryType(texts['0/U']!, 'fixedWalls', 'fixedValue'))
    expect(getValue(u, ['boundaryField', 'fixedWalls', 'value'])).toBe('uniform (0 0 0)')
  })

  it('keeps an existing value and adds nothing for gradient types', () => {
    const { texts } = cavity()
    const moving = parseFoam(applyBoundaryType(texts['0/U']!, 'movingWall', 'movingWallVelocity'))
    expect(getValue(moving, ['boundaryField', 'movingWall', 'value'])).toBe('uniform (1 0 0)')
    const zero = parseFoam(applyBoundaryType(texts['0/p']!, 'movingWall', 'zeroGradient'))
    expect(getValue(zero, ['boundaryField', 'movingWall', 'value'])).toBeUndefined()
  })
})

describe('deriveSetup edge cases', () => {
  const paths = ['system/controlDict', 'constant/physicalProperties.water', 'constant/physicalProperties.air', 'constant/phaseProperties', '0/alpha.water', 'constant/g']
  const texts: Record<string, string> = {
    'system/controlDict': 'solver incompressibleVoF;\nendTime 1;\nadjustTimeStep yes;\nmaxCo 1;\n',
    'constant/physicalProperties.water': 'viscosityModel constant;\nnu [0 2 -1 0 0 0 0] 1e-06;\nrho [1 -3 0 0 0 0 0] 1000;\n',
    'constant/physicalProperties.air': 'viscosityModel constant;\nnu nu [0 2 -1 0 0 0 0] 1.48e-05;\nrho 1;\n',
    'constant/phaseProperties': 'phases (water air);\nsigma 0.07;\n',
    'constant/g': 'dimensions [0 1 -2 0 0 0 0];\nvalue (0 -9.81 0);\n',
    '0/alpha.water': `internalField nonuniform List<scalar> 4\n(\n0\n1\n1\n0\n)\n;\nboundaryField\n{\n    "(left|right)" { type zeroGradient; }\n}\n`,
  }
  const sections = deriveSetup(paths, texts)

  it('makes one material per phase and keeps dimension sets out of the input', () => {
    const water = item(sections, 'material:constant/physicalProperties.water')
    expect(water.label).toBe('Water')
    expect(field(water, 'Properties', 'nu').value).toBe('1e-06')
    expect(field(water, 'Properties', 'rho').value).toBe('1000')
    const next = applyField(texts['constant/physicalProperties.water']!, field(water, 'Properties', 'rho'), '998')
    expect(getValue(parseFoam(next), ['rho'])).toBe('[1 -3 0 0 0 0 0] 998')
    const air = item(sections, 'material:constant/physicalProperties.air')
    expect(field(air, 'Properties', 'nu').value).toBe('1.48e-05')
    expect(field(item(sections, 'material:constant/phaseProperties'), 'Properties', 'sigma').value).toBe('0.07')
  })

  it('puts gravity with the model', () => {
    expect(field(item(sections, 'model'), 'Gravity', 'value').value).toBe('(0 -9.81 0)')
  })

  it('shows a nonuniform field read-only and keeps pattern patch names readable', () => {
    const initial = field(item(sections, 'initial'), 'alpha.water', 'internalField')
    expect(initial.control).toBe('readonly')
    expect(initial.value).toBe('nonuniform List<scalar> (4 values)')
    expect(item(sections, 'bc:"(left|right)"').label).toBe('left | right')
  })

  it('omits sections with nothing in them', () => {
    expect(sections.some((section) => section.node === 'mesh')).toBe(false)
  })
})

describe('validateField', () => {
  const base = { id: 'x', file: 'f', label: 'x', value: '1', path: ['x'] }
  it('rejects delimiters and non-numbers', () => {
    expect(validateField({ ...base, control: 'text' }, 'a; b')).toMatch(/delimiter/i)
    expect(validateField({ ...base, control: 'number' }, 'abc')).toMatch(/number/i)
    expect(validateField({ ...base, control: 'number' }, '1e-3')).toBeNull()
  })
  it('enforces positive physical properties and known choices', () => {
    expect(validateField({ ...base, path: ['nu'], control: 'number' }, '0')).toMatch(/greater than zero/i)
    expect(validateField({ ...base, control: 'enum', options: ['a', 'b'] }, 'c')).toMatch(/choose/i)
  })
})

describe('patchMatches', () => {
  it('matches plain names exactly', () => {
    expect(patchMatches('movingWall', 'movingWall')).toBe(true)
    expect(patchMatches('movingWall', 'fixedWalls')).toBe(false)
  })
  it('matches quoted regex patch keys against mesh patch names', () => {
    expect(patchMatches('"(left|right)"', 'left')).toBe(true)
    expect(patchMatches('"(left|right)"', 'top')).toBe(false)
    expect(patchMatches('".*Wall"', 'movingWall')).toBe(true)
  })
  it('treats a malformed pattern as no match', () => {
    expect(patchMatches('"(left"', 'left')).toBe(false)
  })
})

describe('unwrittenPatches', () => {
  it('names the boundary keys no written patch file answers to', () => {
    expect(unwrittenPatches(['inlet', 'outlet', 'walls', 'frontAndBack'], ['inlet', 'outlet', 'walls'])).toEqual(['frontAndBack'])
  })
  it('counts a regex key as written when any patch file matches it', () => {
    expect(unwrittenPatches(['"(front|back)"', '".*Wall"'], ['movingWall'])).toEqual(['"(front|back)"'])
  })
  it('is empty when every key has a file', () => {
    expect(unwrittenPatches(['movingWall', 'fixedWalls'], ['movingWall', 'fixedWalls'])).toEqual([])
  })
})
