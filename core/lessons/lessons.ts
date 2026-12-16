/**
 * Guided lessons (phase 5). Each lesson starts a project from a scenario,
 * applies its setup as a quick edit, then walks through the workbench: every
 * step names the screen it happens on.
 */
import type { ScenarioId } from '../caseModel/caseModel.js'

export type LessonScreen = 'model' | 'shapes' | 'geometry' | 'files' | 'run'

export interface LessonStep { title: string; body: string; screen?: LessonScreen }
export interface Lesson {
  id: string
  title: string
  minutes: number
  summary: string
  scenario: ScenarioId
  /** Quick-edit text applied to the new project's Case Model ('' for none). */
  setup: string
  steps: LessonStep[]
}

export const LESSONS: readonly Lesson[] = [
  {
    id: 'cavity', title: 'Your first flow: the lid-driven cavity', minutes: 10, scenario: 'teaching-cavity', setup: '',
    summary: 'Set up, mesh, run and read the classic benchmark, step by step.',
    steps: [
      { title: 'Read the Case Model', screen: 'model', body: 'A 0.1 m box of fluid with viscosity 0.001 m²/s; the lid slides at 1 m/s. The Reynolds number is 100: slow, smooth, laminar flow.' },
      { title: 'Make the mesh', screen: 'geometry', body: 'Press Generate mesh. blockMesh splits the box into 20 × 20 cells; checkMesh confirms every cell is well shaped.' },
      { title: 'Run it', screen: 'run', body: 'Press Run simulation. icoFoam steps through 10 s of flow; watch the residuals fall in Convergence.' },
      { title: 'Read the answer', screen: 'run', body: 'In Fields, colour by U magnitude: one big vortex turns under the lid. Scrub the time slider to watch it form.' },
    ],
  },
  {
    id: 'mesh', title: 'Why the mesh matters', minutes: 8, scenario: 'external-aero', setup: 'add a box, coarse mesh, 200 iterations',
    summary: 'Run one shape on three meshes and watch the drag settle.',
    steps: [
      { title: 'Run on a coarse mesh', screen: 'run', body: 'Run the box as set up. Note the final Cd in the Log (forceCoeffs prints it every iteration).' },
      { title: 'Refine and run again', screen: 'model', body: 'Set Mesh fineness to Medium, run, then Fine. Each step halves the cell size at the surface.' },
      { title: 'Compare', screen: 'run', body: 'When Cd changes by only a few per cent between meshes, the mesh is fine enough for this question.' },
    ],
  },
  {
    id: 'residuals', title: 'Reading a residual plot', minutes: 6, scenario: 'teaching-cavity', setup: '',
    summary: 'What converging, stalling and diverging look like, and what to do.',
    steps: [
      { title: 'Run the cavity', screen: 'run', body: 'Residuals measure how much each equation still changes per step. Falling lines mean the solution is settling.' },
      { title: 'Flat lines', screen: 'run', body: 'A residual that stops falling has stalled: refine the mesh or tighten relaxation. One that climbs is diverging: reduce the time step.' },
    ],
  },
  {
    id: 'cylinder', title: 'Drag on a cylinder', minutes: 15, scenario: 'external-aero', setup: 'add a cylinder, 300 iterations',
    summary: 'Build a cylinder in the Shape builder and compare drag with published data.',
    steps: [
      { title: 'Shape it', screen: 'shapes', body: 'Select the cylinder. Set its size to 0.2 × 0.2 × 2 m and turn it 90° about x so it lies across the flow.' },
      { title: 'Check the Reynolds number', screen: 'model', body: 'At 10 m/s in air a 0.2 m cylinder has Re ≈ 130 000: turbulent, so keep k-ω SST.' },
      { title: 'Run and compare', screen: 'run', body: 'Published Cd for a long cylinder at this Re is about 1.0–1.2. A coarse mesh lands near it; finer meshes get closer.' },
    ],
  },
  {
    id: 'regime', title: 'Laminar or turbulent?', minutes: 7, scenario: 'external-aero', setup: 'add a sphere, laminar, speed 0.01',
    summary: 'Use the Reynolds number to choose a turbulence model with confidence.',
    steps: [
      { title: 'Slow flow', screen: 'model', body: 'At 0.01 m/s the Reynolds number is below 2000: laminar is right.' },
      { title: 'Speed it up', screen: 'model', body: 'Type 10 into Inlet speed. Re jumps past 4000 and the Case Model warns you to choose k-ω SST.' },
    ],
  },
]

export function lessonById(id: string): Lesson | undefined {
  return LESSONS.find((l) => l.id === id)
}
