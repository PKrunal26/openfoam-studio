// Derive the Setup tree (Model, Materials, Initial conditions, Boundary
// conditions, Numerics, Simulation control, Mesh) from a case's dictionaries.
//
// The Classroom app reads this tree from a hand-written tutorial schema. Here
// the case is whatever the assistant generated, so the tree is inferred: known
// files map to known sections, every scalar entry becomes a form field, and
// friendly labels, units and choices come from a table of well-known keys.
// Anything unrecognised still appears, under its own key, so nothing in a
// dictionary is hidden from the form.

import { getNode, leafEntries, parseFoam, setEntry, type FoamDict, type FoamEntry } from './foamDict'

export type SectionNode = 'model' | 'materials' | 'initialConditions' | 'boundaryConditions' | 'numerics' | 'simulationControl' | 'mesh'

export const SECTION_ORDER: SectionNode[] = ['model', 'materials', 'initialConditions', 'boundaryConditions', 'numerics', 'simulationControl', 'mesh']

export const SECTION_LABELS: Record<SectionNode, string> = {
  model: 'Model',
  materials: 'Materials',
  initialConditions: 'Initial conditions',
  boundaryConditions: 'Boundary conditions',
  numerics: 'Numerics',
  simulationControl: 'Simulation control',
  mesh: 'Mesh',
}

export type ItemIcon = 'model' | 'fluid' | 'initial' | 'inlet' | 'outlet' | 'movingWall' | 'wall' | 'open' | 'empty' | 'symmetry' | 'numerics' | 'control' | 'mesh' | 'patch'

export type FieldControl = 'number' | 'enum' | 'text' | 'readonly'

export interface SetupField {
  /** Stable across edits: file plus key path (or a span tag for mesh blocks). */
  id: string
  file: string
  /** Key path inside the file. Either this or `span` locates the value. */
  path?: string[]
  /** Absolute offsets of the value in the file, for values inside a list. */
  span?: [number, number]
  label: string
  symbol?: string
  unit?: string
  /** The editable part of the value. */
  value: string
  /** Source text kept before/after the editable part (dimension sets, units). */
  prefix?: string
  suffix?: string
  control: FieldControl
  options?: string[]
  hint?: string
}

export interface SetupGroup {
  id: string
  label: string
  sublabel?: string
  fields: SetupField[]
}

export interface SetupItem {
  id: string
  section: SectionNode
  label: string
  icon: ItemIcon
  files: string[]
  groups: SetupGroup[]
  summary?: { label: string; value: string }[]
  notes?: string[]
}

export interface SetupSection {
  node: SectionNode
  items: SetupItem[]
}

// ── Which files feed the tree ────────────────────────────────────────────────

const SYSTEM_FILES = new Set(['controlDict', 'fvSchemes', 'fvSolution', 'blockMeshDict', 'setFieldsDict'])
const CONSTANT_RE = /^(physicalProperties|thermophysicalProperties|momentumTransport|turbulenceProperties|transportProperties|phaseProperties|g)(\.[\w.-]+)?$/

/** The case files deriveSetup reads, out of a case's full file list. */
export function setupFiles(paths: string[]): string[] {
  return paths.filter((rel) => {
    const parts = rel.split('/')
    if (parts.length !== 2) return false
    const [dir, name] = parts as [string, string]
    if (name.startsWith('.')) return false
    if (dir === 'system') return SYSTEM_FILES.has(name)
    if (dir === 'constant') return CONSTANT_RE.test(name)
    return dir === '0' && !name.endsWith('.orig')
  })
}

// ── Well-known keys ──────────────────────────────────────────────────────────

interface Known {
  label?: string
  symbol?: string
  unit?: string
  options?: string[]
  positive?: boolean
  nonNegative?: boolean
  integer?: boolean
}

const SWITCH = ['yes', 'no']

const KNOWN: Record<string, Known> = {
  solver: { label: 'Solver module', options: ['incompressibleFluid', 'incompressibleVoF', 'fluid', 'isothermalFluid', 'multicomponentFluid', 'compressibleVoF', 'incompressibleMultiphaseVoF', 'incompressibleDriftFlux', 'multiphaseEuler', 'shockFluid', 'XiFluid', 'solid', 'film', 'movingMesh', 'functions'] },
  application: { label: 'Application' },
  simulationType: { label: 'Simulation type', options: ['laminar', 'RAS', 'LES'] },
  viscosityModel: { label: 'Viscosity model', options: ['constant', 'BirdCarreau', 'CrossPowerLaw', 'HerschelBulkley', 'powerLaw', 'Casson', 'strainRateFunction'] },
  nu: { label: 'Kinematic viscosity', symbol: 'ν', unit: 'm²/s', positive: true },
  rho: { label: 'Density', symbol: 'ρ', unit: 'kg/m³', positive: true },
  mu: { label: 'Dynamic viscosity', symbol: 'μ', unit: 'Pa·s', positive: true },
  sigma: { label: 'Surface tension', symbol: 'σ', unit: 'N/m', nonNegative: true },
  Cp: { label: 'Specific heat', symbol: 'Cp', unit: 'J/(kg·K)', positive: true },
  Cv: { label: 'Specific heat (const. volume)', symbol: 'Cv', unit: 'J/(kg·K)', positive: true },
  Pr: { label: 'Prandtl number', symbol: 'Pr', positive: true },
  Prt: { label: 'Turbulent Prandtl number', symbol: 'Prt', positive: true },
  kappa: { label: 'Thermal conductivity', symbol: 'κ', unit: 'W/(m·K)', positive: true },
  beta: { label: 'Thermal expansion', symbol: 'β', unit: '1/K' },
  TRef: { label: 'Reference temperature', unit: 'K', positive: true },
  molWeight: { label: 'Molar mass', unit: 'g/mol', positive: true },
  Hf: { label: 'Heat of formation', unit: 'J/kg' },
  pRef: { label: 'Reference pressure', unit: 'Pa' },
  phases: { label: 'Phases' },
  startFrom: { label: 'Start from', options: ['startTime', 'firstTime', 'latestTime'] },
  startTime: { label: 'Start time', unit: 's', nonNegative: true },
  stopAt: { label: 'Stop at', options: ['endTime', 'writeNow', 'noWriteNow', 'nextWrite'] },
  endTime: { label: 'End time', unit: 's', nonNegative: true },
  deltaT: { label: 'Time step', symbol: 'Δt', unit: 's', positive: true },
  adjustTimeStep: { label: 'Adjust time step', options: SWITCH },
  maxCo: { label: 'Max Courant number', symbol: 'Co', positive: true },
  maxAlphaCo: { label: 'Max interface Courant', symbol: 'Coα', positive: true },
  maxDeltaT: { label: 'Max time step', unit: 's', positive: true },
  writeControl: { label: 'Write control', options: ['timeStep', 'runTime', 'adjustableRunTime', 'cpuTime', 'clockTime'] },
  writeInterval: { label: 'Write interval', positive: true },
  purgeWrite: { label: 'Keep last N writes', nonNegative: true, integer: true },
  writeFormat: { label: 'Write format', options: ['ascii', 'binary'] },
  writePrecision: { label: 'Write precision', positive: true, integer: true },
  writeCompression: { label: 'Write compression', options: ['off', 'on'] },
  timeFormat: { label: 'Time format', options: ['general', 'fixed', 'scientific'] },
  timePrecision: { label: 'Time precision', positive: true, integer: true },
  runTimeModifiable: { label: 'Runtime modifiable', options: ['true', 'false'] },
  nCorrectors: { label: 'Pressure correctors', nonNegative: true, integer: true },
  nOuterCorrectors: { label: 'Outer correctors', positive: true, integer: true },
  nNonOrthogonalCorrectors: { label: 'Non-orthogonal correctors', nonNegative: true, integer: true },
  nAlphaCorr: { label: 'Alpha correctors', positive: true, integer: true },
  nAlphaSubCycles: { label: 'Alpha sub-cycles', positive: true, integer: true },
  momentumPredictor: { label: 'Momentum predictor', options: SWITCH },
  consistent: { label: 'Consistent (SIMPLEC)', options: SWITCH },
  pRefCell: { label: 'Reference cell', nonNegative: true, integer: true },
  pRefValue: { label: 'Reference value' },
  tolerance: { label: 'Tolerance', nonNegative: true },
  relTol: { label: 'Relative tolerance', nonNegative: true },
  maxIter: { label: 'Max iterations', positive: true, integer: true },
  convertToMeters: { label: 'Convert to metres', unit: 'm', positive: true },
  scale: { label: 'Scale', unit: 'm', positive: true },
}

const TURBULENCE_MODELS: Record<string, string[]> = {
  RAS: ['kEpsilon', 'realizableKE', 'RNGkEpsilon', 'kOmega', 'kOmegaSST', 'SpalartAllmaras', 'LaunderSharmaKE', 'v2f'],
  LES: ['Smagorinsky', 'WALE', 'kEqn', 'dynamicKEqn', 'SpalartAllmarasDES', 'kOmegaSSTDES'],
}

const PATCH_TYPES = ['patch', 'wall', 'empty', 'symmetryPlane', 'symmetry', 'wedge', 'cyclic']

const BC_TYPES = [
  'fixedValue', 'zeroGradient', 'noSlip', 'slip', 'movingWallVelocity', 'inletOutlet', 'outletInlet', 'totalPressure',
  'prghPressure', 'prghTotalPressure', 'fixedFluxPressure', 'pressureInletOutletVelocity', 'flowRateInletVelocity',
  'surfaceNormalFixedValue', 'uniformFixedValue', 'fixedGradient', 'calculated', 'symmetryPlane', 'symmetry', 'empty', 'wedge',
  'cyclic', 'kqRWallFunction', 'epsilonWallFunction', 'omegaWallFunction', 'nutkWallFunction', 'nutUWallFunction',
  'turbulentIntensityKineticEnergyInlet', 'turbulentMixingLengthDissipationRateInlet', 'turbulentMixingLengthFrequencyInlet',
  'variableHeightFlowRate', 'variableHeightFlowRateInletVelocity', 'constantAlphaContactAngle', 'codedFixedValue',
]

const FIELD_NAMES: Record<string, string> = {
  U: 'Velocity', p: 'Pressure', p_rgh: 'Pressure minus ρgh', T: 'Temperature', k: 'Turbulent kinetic energy',
  epsilon: 'Dissipation rate', omega: 'Specific dissipation', nut: 'Turbulent viscosity', nuTilda: 'Spalart–Allmaras variable',
  alphat: 'Turbulent thermal diffusivity',
}
const FIELD_ORDER = ['U', 'p', 'p_rgh', 'T', 'k', 'epsilon', 'omega', 'nut', 'nuTilda', 'alphat']

const SCHEME_LABELS: Record<string, string> = {
  ddtSchemes: 'Time derivative', gradSchemes: 'Gradient', divSchemes: 'Divergence', laplacianSchemes: 'Laplacian',
  interpolationSchemes: 'Interpolation', snGradSchemes: 'Surface-normal gradient', wallDist: 'Wall distance', fluxRequired: 'Flux required',
}

// ── Values ───────────────────────────────────────────────────────────────────

const NUMBER_RE = /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/

function isNumber(value: string): boolean {
  return NUMBER_RE.test(value.trim())
}

/** Split `[0 2 -1 0 0 0 0] 1e-06`, `nu [..] 1e-06` and `0.001 [m^2/s]` into kept text and a scalar. */
function splitDimensioned(raw: string): { value: string; prefix?: string; suffix?: string } {
  const leading = /^((?:[A-Za-z_]\w*\s+)?\[[^\]]*\]\s+)(\S+)$/.exec(raw)
  if (leading && isNumber(leading[2]!)) return { prefix: leading[1], value: leading[2]! }
  const trailing = /^(\S+)(\s+\[[^\]]*\])$/.exec(raw)
  if (trailing && isNumber(trailing[1]!)) return { value: trailing[1]!, suffix: trailing[2] }
  return { value: raw }
}

function summarise(raw: string): string {
  const list = /^nonuniform\s+(List<\w+>)\s+(\d+)/.exec(raw)
  if (list) return `nonuniform ${list[1]} (${list[2]} values)`
  const flat = raw.replace(/\s+/g, ' ')
  return flat.length > 64 ? `${flat.slice(0, 63)}…` : flat
}

function switchOptions(current: string): string[] {
  if (['true', 'false'].includes(current)) return ['true', 'false']
  if (['on', 'off'].includes(current)) return ['on', 'off']
  return SWITCH
}

function unquote(key: string): string {
  return key.startsWith('"') && key.endsWith('"') ? key.slice(1, -1) : key
}

function makeField(file: string, path: string[], entry: FoamEntry, overrides: Partial<SetupField> = {}, optionsOverride?: string[]): SetupField {
  const key = path[path.length - 1]!
  const known = KNOWN[key] ?? {}
  const base = { id: `${file}#${path.join('/')}`, file, path, label: known.label ?? unquote(key), symbol: known.symbol, unit: known.unit }
  if (entry.value.includes('\n') || entry.value.length > 160) {
    return { ...base, value: summarise(entry.value), control: 'readonly', ...overrides }
  }
  const split = splitDimensioned(entry.value)
  let options = optionsOverride ?? known.options
  if (options === SWITCH) options = switchOptions(split.value)
  if (options) {
    return { ...base, ...split, control: 'enum', options: options.includes(split.value) ? options : [split.value, ...options], ...overrides }
  }
  return { ...base, ...split, control: isNumber(split.value) ? 'number' : 'text', ...overrides }
}

/** Group a dictionary's leaves by their parent path. */
function groupLeaves(file: string, dict: FoamDict, label: (parent: string[]) => string, skip: (path: string[]) => boolean = () => false): SetupGroup[] {
  const groups = new Map<string, SetupGroup>()
  for (const { path, entry } of leafEntries(dict)) {
    if (skip(path)) continue
    const parent = path.slice(0, -1)
    const id = `${file}#${parent.join('/')}`
    let group = groups.get(id)
    if (!group) { group = { id, label: label(parent), fields: [] }; groups.set(id, group) }
    group.fields.push(makeField(file, path, entry))
  }
  return [...groups.values()].filter((group) => group.fields.length > 0)
}

// ── Sections ─────────────────────────────────────────────────────────────────

type Parsed = Map<string, FoamDict>

function basename(rel: string): string {
  return rel.slice(rel.lastIndexOf('/') + 1)
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** `movingWall` → `Moving wall`, `"(left|right)"` → `left | right`. */
export function patchLabel(name: string): string {
  const bare = unquote(name)
  if (bare !== name || /[|()*]/.test(bare)) return bare.replace(/^\(|\)$/g, '').split('|').join(' | ')
  const words = bare.replace(/_/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase()
  return capitalise(words.trim())
}

/** Whether a boundary key from a field file (plain name or quoted regex) covers a mesh patch. */
export function patchMatches(key: string, patch: string): boolean {
  const bare = unquote(key)
  if (bare === key && !/[|()*]/.test(bare)) return bare === patch
  try {
    return new RegExp(`^(?:${bare})$`).test(patch)
  } catch {
    return false
  }
}

/** Boundary keys no written patch file answers to (foamToVTK skips `empty` patches). */
export function unwrittenPatches(keys: string[], written: string[]): string[] {
  return keys.filter((key) => !written.some((patch) => patchMatches(key, patch)))
}

function modelItem(parsed: Parsed): SetupItem | null {
  const groups: SetupGroup[] = []
  const files: string[] = []
  const control = parsed.get('system/controlDict')
  if (control) {
    const fields = ['solver', 'application'].flatMap((key) => {
      const node = getNode(control, [key])
      return node?.kind === 'entry' ? [makeField('system/controlDict', [key], node)] : []
    })
    if (fields.length) { groups.push({ id: 'model:solver', label: 'Solver', fields }); files.push('system/controlDict') }
  }
  for (const [file, dict] of parsed) {
    const name = basename(file)
    if (!file.startsWith('constant/') || !/^(momentumTransport|turbulenceProperties)/.test(name)) continue
    const phase = name.includes('.') ? name.slice(name.indexOf('.') + 1) : null
    const simulationType = getNode(dict, ['simulationType'])
    const kind = simulationType?.kind === 'entry' ? simulationType.value : null
    const fields: SetupField[] = []
    for (const { path, entry } of leafEntries(dict)) {
      const key = path[path.length - 1]!
      const options = key === 'model' && path.length === 2 ? TURBULENCE_MODELS[path[0]!] : undefined
      const label = key === 'model' && path.length === 2 ? `${path[0]} model` : undefined
      // Only the active model block is interesting; others are leftovers.
      if (path.length > 1 && kind && path[0] !== kind && (path[0] === 'RAS' || path[0] === 'LES')) continue
      fields.push(makeField(file, path, entry, label ? { label } : {}, options))
    }
    if (fields.length) { groups.push({ id: `model:${file}`, label: phase ? `Turbulence · ${phase}` : 'Turbulence', fields }); files.push(file) }
  }
  const g = parsed.get('constant/g')
  const gValue = g ? getNode(g, ['value']) : undefined
  if (gValue?.kind === 'entry') {
    groups.push({ id: 'model:g', label: 'Gravity', fields: [makeField('constant/g', ['value'], gValue, { label: 'value', symbol: 'g', unit: 'm/s²' })] })
    files.push('constant/g')
  }
  return groups.length ? { id: 'model', section: 'model', label: 'Model', icon: 'model', files, groups } : null
}

function materialItems(parsed: Parsed): SetupItem[] {
  const items: SetupItem[] = []
  for (const [file, dict] of parsed) {
    const name = basename(file)
    if (!file.startsWith('constant/') || !/^(physicalProperties|thermophysicalProperties|transportProperties|phaseProperties)/.test(name)) continue
    const suffix = name.includes('.') ? name.slice(name.indexOf('.') + 1) : null
    const label = suffix ? capitalise(suffix) : name === 'phaseProperties' ? 'Phases' : 'Fluid'
    const groups = groupLeaves(file, dict, (parent) => parent.length ? parent.join(' · ') : 'Properties')
    if (groups.length) items.push({ id: `material:${file}`, section: 'materials', label, icon: 'fluid', files: [file], groups })
  }
  return items
}

function fieldFiles(parsed: Parsed): string[] {
  const files = [...parsed.keys()].filter((file) => file.startsWith('0/'))
  const rank = (file: string) => {
    const name = basename(file)
    const index = FIELD_ORDER.indexOf(name)
    return index >= 0 ? index : name.startsWith('alpha') ? FIELD_ORDER.length : FIELD_ORDER.length + 1
  }
  return files.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
}

function initialItem(parsed: Parsed): SetupItem | null {
  const groups: SetupGroup[] = []
  const files = fieldFiles(parsed)
  for (const file of files) {
    const node = getNode(parsed.get(file)!, ['internalField'])
    if (node?.kind !== 'entry') continue
    const name = basename(file)
    groups.push({ id: `initial:${file}`, label: name, sublabel: FIELD_NAMES[name], fields: [makeField(file, ['internalField'], node, { label: 'internalField' })] })
  }
  if (!groups.length) return null
  const notes = parsed.has('system/setFieldsDict') ? ['system/setFieldsDict overwrites parts of these fields after meshing.'] : undefined
  return { id: 'initial', section: 'initialConditions', label: 'Initial conditions', icon: 'initial', files: parsed.has('system/setFieldsDict') ? [...files, 'system/setFieldsDict'] : files, groups, notes }
}

function boundaryEntries(dict: FoamDict): FoamDict[] {
  const node = getNode(dict, ['boundaryField'])
  return node?.kind === 'dict' ? node.children.filter((child): child is FoamDict => child.kind === 'dict') : []
}

function patchIcon(name: string, meshType: string | undefined, velocityType: string | undefined): ItemIcon {
  if (meshType === 'empty' || velocityType === 'empty') return 'empty'
  if (meshType === 'symmetryPlane' || meshType === 'symmetry' || meshType === 'wedge') return 'symmetry'
  if (/inlet|inflow/i.test(name)) return 'inlet'
  if (/outlet|outflow/i.test(name)) return 'outlet'
  if (/moving|lid/i.test(name) || velocityType === 'movingWallVelocity') return 'movingWall'
  if (meshType === 'wall' || velocityType === 'noSlip' || /wall/i.test(name)) return 'wall'
  if (/atmosphere|top|open|far/i.test(name)) return 'open'
  return 'patch'
}

/**
 * blockMesh's `defaultPatch { name …; type …; }` collects every face no
 * boundary entry claims (generated 2D cases often put the empty sides there).
 */
function defaultPatchOf(mesh: FoamDict | undefined, meshPatches: FoamDict[]): { name: string; type?: FoamEntry } | undefined {
  const name = mesh ? getNode(mesh, ['defaultPatch', 'name']) : undefined
  if (name?.kind !== 'entry' || !name.value || meshPatches.some((patch) => patch.key === name.value)) return undefined
  const type = getNode(mesh!, ['defaultPatch', 'type'])
  return { name: name.value, type: type?.kind === 'entry' ? type : undefined }
}

function boundaryItems(parsed: Parsed): SetupItem[] {
  const mesh = parsed.get('system/blockMeshDict')
  const meshBoundary = mesh ? getNode(mesh, ['boundary']) : undefined
  const meshPatches = meshBoundary?.kind === 'entry' ? meshBoundary.listDicts ?? [] : []
  const defaultPatch = defaultPatchOf(mesh, meshPatches)
  const names: string[] = [...meshPatches.map((patch) => patch.key), ...(defaultPatch ? [defaultPatch.name] : [])]
  const fields = fieldFiles(parsed)
  for (const file of fields) for (const patch of boundaryEntries(parsed.get(file)!)) if (!names.includes(patch.key)) names.push(patch.key)

  return names.map((name) => {
    const groups: SetupGroup[] = []
    const files: string[] = []
    const meshPatch = meshPatches.find((patch) => patch.key === name)
    const meshTypeNode = meshPatch ? getNode(meshPatch, ['type']) : undefined
    if (meshTypeNode?.kind === 'entry') {
      groups.push({ id: `bc:${name}:mesh`, label: 'Patch', sublabel: 'Mesh type', fields: [makeField('system/blockMeshDict', ['boundary', name, 'type'], meshTypeNode, { label: 'type' }, PATCH_TYPES)] })
      files.push('system/blockMeshDict')
    } else if (defaultPatch?.name === name && defaultPatch.type) {
      groups.push({ id: `bc:${name}:mesh`, label: 'Patch', sublabel: 'Mesh type (defaultPatch)', fields: [makeField('system/blockMeshDict', ['defaultPatch', 'type'], defaultPatch.type, { label: 'type' }, PATCH_TYPES)] })
      files.push('system/blockMeshDict')
    }
    let velocityType: string | undefined
    for (const file of fields) {
      const patch = boundaryEntries(parsed.get(file)!).find((candidate) => candidate.key === name)
      if (!patch) continue
      const fieldName = basename(file)
      const leaves = leafEntries(patch).sort((a, b) => (a.path[0] === 'type' ? -1 : b.path[0] === 'type' ? 1 : 0))
      const groupFields = leaves.map(({ path, entry }) => {
        const fullPath = ['boundaryField', name, ...path]
        return path.length === 1 && path[0] === 'type'
          ? makeField(file, fullPath, entry, { label: 'type' }, BC_TYPES)
          : makeField(file, fullPath, entry, { label: path.join(' · ') })
      })
      if (fieldName === 'U') velocityType = groupFields.find((field) => field.label === 'type')?.value
      if (groupFields.length) { groups.push({ id: `bc:${name}:${file}`, label: fieldName, sublabel: FIELD_NAMES[fieldName], fields: groupFields }); files.push(file) }
    }
    const meshType = meshTypeNode?.kind === 'entry' ? meshTypeNode.value : undefined
    return { id: `bc:${name}`, section: 'boundaryConditions' as const, label: patchLabel(name), icon: patchIcon(unquote(name), meshType, velocityType), files, groups }
  })
}

function numericsItem(parsed: Parsed): SetupItem | null {
  const groups: SetupGroup[] = []
  const files: string[] = []
  const schemes = parsed.get('system/fvSchemes')
  if (schemes) {
    const found = groupLeaves('system/fvSchemes', schemes, (parent) => parent.length ? SCHEME_LABELS[parent[0]!] ?? parent.join(' · ') : 'Schemes')
    for (const group of found) group.fields = group.fields.map((field) => ({ ...field, label: unquote(field.path!.at(-1)!) }))
    if (found.length) { groups.push(...found); files.push('system/fvSchemes') }
  }
  const solution = parsed.get('system/fvSolution')
  if (solution) {
    const found = groupLeaves('system/fvSolution', solution, (parent) => {
      if (parent[0] === 'solvers' && parent.length >= 2) return `Solver · ${unquote(parent[1]!)}`
      return parent.length ? parent.map(unquote).join(' · ') : 'Solution'
    })
    if (found.length) { groups.push(...found); files.push('system/fvSolution') }
  }
  return groups.length ? { id: 'numerics', section: 'numerics', label: 'Numerics', icon: 'numerics', files, groups } : null
}

const TIME_KEYS = ['startFrom', 'startTime', 'stopAt', 'endTime', 'deltaT', 'adjustTimeStep', 'maxCo', 'maxAlphaCo', 'maxDeltaT']
const OUTPUT_KEYS = ['writeControl', 'writeInterval', 'purgeWrite', 'writeFormat', 'writePrecision', 'writeCompression', 'timeFormat', 'timePrecision']

function controlItem(parsed: Parsed): SetupItem | null {
  const file = 'system/controlDict'
  const dict = parsed.get(file)
  if (!dict) return null
  const time: SetupField[] = []
  const output: SetupField[] = []
  const other: SetupField[] = []
  let functions = 0
  for (const child of dict.children) {
    if (child.key === 'FoamFile') continue
    if (child.kind === 'dict') { if (child.key === 'functions') functions = child.children.length; continue }
    if (['solver', 'application', 'libs'].includes(child.key)) continue
    const field = makeField(file, [child.key], child)
    if (TIME_KEYS.includes(child.key)) time.push(field)
    else if (OUTPUT_KEYS.includes(child.key)) output.push(field)
    else other.push(field)
  }
  const order = (keys: string[]) => (a: SetupField, b: SetupField) => keys.indexOf(a.path![0]!) - keys.indexOf(b.path![0]!)
  const groups: SetupGroup[] = [
    { id: 'control:time', label: 'Time', fields: time.sort(order(TIME_KEYS)) },
    { id: 'control:output', label: 'Output', fields: output.sort(order(OUTPUT_KEYS)) },
    { id: 'control:other', label: 'Other', fields: other },
  ].filter((group) => group.fields.length > 0)
  if (!groups.length) return null
  const notes = functions ? [`${functions} function object${functions === 1 ? '' : 's'} defined. Edit them in the file.`] : undefined
  return { id: 'control', section: 'simulationControl', label: 'Simulation control', icon: 'control', files: [file], groups, notes }
}

function meshItem(parsed: Parsed, texts: Record<string, string>): SetupItem | null {
  const file = 'system/blockMeshDict'
  const dict = parsed.get(file)
  if (!dict) return null
  const groups: SetupGroup[] = []
  const scale = ['convertToMeters', 'scale'].map((key) => [key, getNode(dict, [key])] as const).find(([, node]) => node?.kind === 'entry')
  if (scale && scale[1]?.kind === 'entry') groups.push({ id: 'mesh:scale', label: 'Scale', fields: [makeField(file, [scale[0]], scale[1])] })

  const text = texts[file] ?? ''
  const blocks = getNode(dict, ['blocks'])
  const blockFields: SetupField[] = []
  let cells = 0
  if (blocks?.kind === 'entry') {
    const re = /hex\s*\([^)]*\)\s*(?:[A-Za-z_]\w*\s*)?\(([\d\s]+)\)/g
    for (let match = re.exec(blocks.value); match; match = re.exec(blocks.value)) {
      const open = blocks.start + match.index + match[0].lastIndexOf('(') + 1
      const raw = match[1]!
      const lead = raw.length - raw.trimStart().length
      const value = raw.trim()
      const start = open + lead
      if (text.slice(start, start + value.length) !== value) continue
      const counts = value.split(/\s+/).map(Number)
      cells += counts.reduce((product, n) => product * n, 1)
      blockFields.push({ id: `${file}@cells:${blockFields.length}`, file, span: [start, start + value.length], label: `Block ${blockFields.length + 1} cells`, value, control: 'text', hint: 'Cells along x, y and z' })
    }
  }
  if (blockFields.length) groups.push({ id: 'mesh:blocks', label: 'Blocks', fields: blockFields })

  const boundary = getNode(dict, ['boundary'])
  const vertices = getNode(dict, ['vertices'])
  const listed = boundary?.kind === 'entry' ? boundary.listDicts ?? [] : []
  const patchCount = listed.length + (defaultPatchOf(dict, listed) ? 1 : 0)
  const summary = [
    ...(blockFields.length ? [{ label: 'Cells', value: cells.toLocaleString('en-US') }, { label: 'Blocks', value: String(blockFields.length) }] : []),
    ...(boundary?.kind === 'entry' ? [{ label: 'Patches', value: String(patchCount) }] : []),
    ...(vertices?.kind === 'entry' ? [{ label: 'Vertices', value: String((vertices.value.match(/\(\s*[-+\d.eE]+\s+[-+\d.eE]+\s+[-+\d.eE]+\s*\)/g) ?? []).length) }] : []),
  ]
  return { id: 'mesh', section: 'mesh', label: 'Mesh', icon: 'mesh', files: [file], groups, summary }
}

/** Build the Setup tree. `texts` holds the contents of `setupFiles(paths)`. */
export function deriveSetup(paths: string[], texts: Record<string, string>): SetupSection[] {
  const parsed: Parsed = new Map()
  for (const file of setupFiles(paths)) {
    const text = texts[file]
    if (text != null) parsed.set(file, parseFoam(text))
  }
  const byNode: Record<SectionNode, SetupItem[]> = {
    model: [modelItem(parsed)].filter((item): item is SetupItem => !!item),
    materials: materialItems(parsed),
    initialConditions: [initialItem(parsed)].filter((item): item is SetupItem => !!item),
    boundaryConditions: boundaryItems(parsed),
    numerics: [numericsItem(parsed)].filter((item): item is SetupItem => !!item),
    simulationControl: [controlItem(parsed)].filter((item): item is SetupItem => !!item),
    mesh: [meshItem(parsed, texts)].filter((item): item is SetupItem => !!item),
  }
  return SECTION_ORDER.map((node) => ({ node, items: byNode[node] })).filter((section) => section.items.length > 0)
}

/** Every field in the tree by id, for comparing saved against edited values. */
export function fieldValues(sections: SetupSection[]): Map<string, string> {
  const out = new Map<string, string>()
  for (const section of sections) for (const item of section.items) for (const group of item.groups) for (const field of group.fields) out.set(field.id, field.value)
  return out
}

// ── Editing ──────────────────────────────────────────────────────────────────

/** Write `value` into `text` at the field's location, keeping its prefix and suffix. */
export function applyField(text: string, field: SetupField, value: string): string {
  if (field.span) return text.slice(0, field.span[0]) + value + text.slice(field.span[1])
  if (!field.path) return text
  return setEntry(text, field.path, `${field.prefix ?? ''}${value}${field.suffix ?? ''}`)
}

/** Why `value` cannot be written into `field`, or null when it can. */
export function validateField(field: SetupField, value: string): string | null {
  if (field.control === 'readonly') return 'This value is read-only here. Edit it in the file.'
  if (!value.trim() || /[;{}\n\r]/.test(value)) return 'Enter one value without delimiters (; { }).'
  if (field.id.includes('@cells:')) {
    const counts = value.trim().split(/\s+/)
    return counts.length === 3 && counts.every((n) => /^\d+$/.test(n) && Number(n) > 0) ? null : 'Enter three whole numbers, like 20 20 1.'
  }
  if (field.control === 'enum' && field.options && !field.options.includes(value)) return `Choose one of ${field.options.join(', ')}.`
  const known = KNOWN[field.path?.at(-1) ?? ''] ?? {}
  if (field.control === 'number') {
    if (!isNumber(value)) return 'Enter a number.'
    const number = Number(value)
    if (known.positive && number <= 0) return 'Must be greater than zero.'
    if (known.nonNegative && number < 0) return 'Must be zero or greater.'
    if (known.integer && !Number.isInteger(number)) return 'Enter a whole number.'
  }
  return null
}

/** Boundary types that read a `value` entry when the case starts. */
const NEEDS_VALUE = new Set([
  'fixedValue', 'movingWallVelocity', 'inletOutlet', 'outletInlet', 'calculated', 'totalPressure', 'prghPressure',
  'prghTotalPressure', 'fixedFluxPressure', 'pressureInletOutletVelocity', 'flowRateInletVelocity', 'surfaceNormalFixedValue',
  'nutkWallFunction', 'nutUWallFunction', 'kqRWallFunction', 'epsilonWallFunction', 'omegaWallFunction',
])

/** Zero of the field's class: `uniform 0`, `uniform (0 0 0)`, and so on. */
function zeroValue(text: string): string {
  const cls = getNode(parseFoam(text), ['FoamFile', 'class'])
  const name = cls?.kind === 'entry' ? cls.value : ''
  if (/SymmTensor/.test(name)) return 'uniform (0 0 0 0 0 0)'
  if (/Tensor/.test(name)) return 'uniform (0 0 0 0 0 0 0 0 0)'
  if (/Vector/.test(name)) return 'uniform (0 0 0)'
  return 'uniform 0'
}

/** Set a patch's boundary type, adding the `value` entry the new type needs. */
export function applyBoundaryType(text: string, patch: string, type: string): string {
  let next = setEntry(text, ['boundaryField', patch, 'type'], type)
  if (NEEDS_VALUE.has(type) && !getNode(parseFoam(next), ['boundaryField', patch, 'value'])) {
    next = setEntry(next, ['boundaryField', patch, 'value'], zeroValue(next))
  }
  return next
}
