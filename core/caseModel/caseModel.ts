/**
 * The Case Model: one JSON description of a whole simulation.
 *
 * Every studio (geometry, setup, run, results) reads and edits this; a case
 * compiler (phase 3) turns it into OpenFOAM files. People and the AI never
 * write OpenFOAM dictionaries directly. Stored per project as project.json.
 */

export type ScenarioId = 'external-aero' | 'pipe-flow' | 'teaching-cavity' | 'dam-break'
export type Turbulence = 'laminar' | 'kOmegaSST'
export type TimeMode = 'steady' | 'transient'
export type Domain = 'wind-tunnel' | 'pipe-interior' | 'box'
export type MeshFineness = 'coarse' | 'medium' | 'fine'
export type FaceTag = 'inlet' | 'outlet' | 'wall' | 'symmetry'
/** A passive scalar carried by the flow (phase 5): heat from a warm body, or dye released by it. No buoyancy. */
export interface ScalarSetup {
  kind: 'heat' | 'dye'
  /** Incoming air or water: °C for heat, concentration for dye. */
  ambient: number
  /** Value held on the parts' surfaces. */
  source: number
}

export interface GeometryPart {
  id: string
  kind: 'box' | 'cylinder' | 'sphere' | 'wedge' | 'stl'
  name: string
  /** Position of the part's centre, metres. */
  position: [number, number, number]
  /** Size along x, y, z, metres. */
  size: [number, number, number]
  /** A hole is subtracted from the solid parts it overlaps. */
  hole: boolean
  /** Turn about x, then y, then z, in degrees (three.js 'XYZ' order). Missing means none. */
  rotation?: [number, number, number]
}

export interface CaseModel {
  version: 1
  name: string
  scenario: ScenarioId
  fluid: { name: string; density: number; kinematicViscosity: number }
  flow: { speed: number; referenceLength: number }
  physics: { turbulence: Turbulence; timeMode: TimeMode; scalar?: ScalarSetup }
  geometry: { domain: Domain; parts: GeometryPart[]; faceTags: Record<string, FaceTag> }
  mesh: { fineness: MeshFineness }
  run: { endTime: number; writeInterval: number }
}

export interface Scenario {
  id: ScenarioId
  title: string
  summary: string
  example: string
  defaults: Omit<CaseModel, 'version' | 'name' | 'scenario'>
}

export const AIR = { name: 'Air (20 °C)', density: 1.2, kinematicViscosity: 1.5e-5 }
export const WATER = { name: 'Water (20 °C)', density: 998, kinematicViscosity: 1.0e-6 }

export const SCENARIOS: readonly Scenario[] = [
  {
    id: 'external-aero',
    title: 'Air around an object',
    summary: 'Drag, lift and the wake behind a part in a wind tunnel.',
    example: 'A car, a drone arm, a cyclist, a building',
    defaults: {
      fluid: AIR,
      flow: { speed: 10, referenceLength: 1 },
      physics: { turbulence: 'kOmegaSST', timeMode: 'steady' },
      geometry: { domain: 'wind-tunnel', parts: [], faceTags: {} },
      mesh: { fineness: 'medium' },
      run: { endTime: 500, writeInterval: 100 },
    },
  },
  {
    id: 'pipe-flow',
    title: 'Flow through pipes and ducts',
    summary: 'Pressure drop and velocity through bends, valves and nozzles.',
    example: 'A pipe bend, a manifold, an air duct',
    defaults: {
      fluid: WATER,
      flow: { speed: 1, referenceLength: 0.05 },
      physics: { turbulence: 'kOmegaSST', timeMode: 'steady' },
      geometry: { domain: 'pipe-interior', parts: [], faceTags: {} },
      mesh: { fineness: 'medium' },
      run: { endTime: 500, writeInterval: 100 },
    },
  },
  {
    id: 'teaching-cavity',
    title: 'Lid-driven cavity',
    summary: 'The classic first CFD case: a box of fluid stirred by its moving lid.',
    example: 'Learning the basics, checking against published data',
    defaults: {
      fluid: { name: 'Test fluid', density: 1, kinematicViscosity: 0.001 },
      flow: { speed: 1, referenceLength: 0.1 },
      physics: { turbulence: 'laminar', timeMode: 'transient' },
      geometry: { domain: 'box', parts: [], faceTags: { movingWall: 'wall', fixedWalls: 'wall' } },
      mesh: { fineness: 'coarse' },
      run: { endTime: 10, writeInterval: 20 },
    },
  },
  {
    id: 'dam-break',
    title: 'Dam break',
    summary: 'A column of water collapses and sloshes round an obstacle: free-surface flow.',
    example: 'Waves, sloshing tanks, filling and draining',
    defaults: {
      fluid: WATER,
      // Collapse speed ~ sqrt(g·H) for the 0.292 m column; the domain is 0.584 m wide.
      flow: { speed: 1.7, referenceLength: 0.584 },
      physics: { turbulence: 'laminar', timeMode: 'transient' },
      geometry: { domain: 'box', parts: [], faceTags: { leftWall: 'wall', rightWall: 'wall', lowerWall: 'wall', atmosphere: 'outlet' } },
      mesh: { fineness: 'coarse' },
      run: { endTime: 1, writeInterval: 0.05 },
    },
  },
]

export function scenarioById(id: string): Scenario | undefined {
  return SCENARIOS.find((s) => s.id === id)
}

export function createCaseModel(scenario: ScenarioId, name: string): CaseModel {
  const found = scenarioById(scenario)
  if (!found) throw new Error(`Unknown scenario: ${scenario}`)
  return { version: 1, name, scenario, ...structuredClone(found.defaults) }
}

export function reynoldsNumber(model: CaseModel): number {
  return (model.flow.speed * model.flow.referenceLength) / model.fluid.kinematicViscosity
}

export interface CaseModelIssue { path: string; message: string }

export function validateCaseModel(model: CaseModel): CaseModelIssue[] {
  const issues: CaseModelIssue[] = []
  const positive = (path: string, value: number, label: string) => {
    if (!Number.isFinite(value) || value <= 0) issues.push({ path, message: `${label} must be a positive number` })
  }
  positive('fluid.density', model.fluid.density, 'Density')
  positive('fluid.kinematicViscosity', model.fluid.kinematicViscosity, 'Viscosity')
  positive('flow.speed', model.flow.speed, 'Speed')
  positive('flow.referenceLength', model.flow.referenceLength, 'Reference length')
  positive('run.endTime', model.run.endTime, 'End time')
  positive('run.writeInterval', model.run.writeInterval, 'Write interval')
  for (const part of model.geometry.parts) {
    if (part.size.some((v) => !Number.isFinite(v) || v <= 0)) issues.push({ path: `geometry.parts.${part.id}.size`, message: `${part.name} needs a positive size` })
  }
  return issues
}

/** Accept a stored or received model; throws on shapes this version cannot read. */
export function parseCaseModel(value: unknown): CaseModel {
  if (!value || typeof value !== 'object') throw new Error('Case Model must be an object')
  const model = value as Partial<CaseModel>
  if (model.version !== 1) throw new Error(`Unsupported Case Model version: ${String(model.version)}`)
  if (typeof model.name !== 'string') throw new Error('Case Model needs a name')
  if (!model.scenario || !scenarioById(model.scenario)) throw new Error(`Unknown scenario: ${String(model.scenario)}`)
  for (const key of ['fluid', 'flow', 'physics', 'geometry', 'mesh', 'run'] as const) {
    if (!model[key] || typeof model[key] !== 'object') throw new Error(`Case Model is missing ${key}`)
  }
  return structuredClone(model as CaseModel)
}
