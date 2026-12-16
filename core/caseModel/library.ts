/**
 * Parts library (phase 5): ready-made bodies built from the Shape builder's
 * primitives. Each item is drawn one unit long (x from -0.5 to 0.5, ground at
 * z = 0) and scaled to the model's reference length when added.
 */
import type { CaseModel, GeometryPart } from './caseModel.js'

type Piece = Pick<GeometryPart, 'kind' | 'name' | 'position' | 'size'> & { rotation?: [number, number, number] }

export interface LibraryItem { id: string; title: string; summary: string; pieces: Piece[] }

const WHEEL: [number, number, number] = [90, 0, 0] // cylinder axis turned from z to y

export const LIBRARY: readonly LibraryItem[] = [
  {
    id: 'car', title: 'Car', summary: 'Body, cabin and four wheels',
    pieces: [
      { kind: 'box', name: 'body', position: [0, 0, 0.225], size: [1, 0.42, 0.25] },
      { kind: 'box', name: 'cabin', position: [-0.05, 0, 0.44], size: [0.5, 0.38, 0.18] },
      { kind: 'cylinder', name: 'wheel FL', position: [0.3, 0.2, 0.09], size: [0.18, 0.18, 0.08], rotation: WHEEL },
      { kind: 'cylinder', name: 'wheel FR', position: [0.3, -0.2, 0.09], size: [0.18, 0.18, 0.08], rotation: WHEEL },
      { kind: 'cylinder', name: 'wheel RL', position: [-0.3, 0.2, 0.09], size: [0.18, 0.18, 0.08], rotation: WHEEL },
      { kind: 'cylinder', name: 'wheel RR', position: [-0.3, -0.2, 0.09], size: [0.18, 0.18, 0.08], rotation: WHEEL },
    ],
  },
  {
    id: 'building', title: 'Building', summary: 'A tower on a podium',
    pieces: [
      { kind: 'box', name: 'podium', position: [0, 0, 0.15], size: [1, 0.8, 0.3] },
      { kind: 'box', name: 'tower', position: [0.1, 0, 0.9], size: [0.45, 0.45, 1.2] },
    ],
  },
  {
    id: 'cyclist', title: 'Cyclist', summary: 'Two wheels, frame, rider and head',
    pieces: [
      { kind: 'cylinder', name: 'front wheel', position: [0.32, 0, 0.18], size: [0.36, 0.36, 0.04], rotation: WHEEL },
      { kind: 'cylinder', name: 'rear wheel', position: [-0.32, 0, 0.18], size: [0.36, 0.36, 0.04], rotation: WHEEL },
      { kind: 'box', name: 'frame', position: [0, 0, 0.32], size: [0.6, 0.05, 0.06] },
      { kind: 'box', name: 'torso', position: [-0.05, 0, 0.62], size: [0.45, 0.3, 0.16], rotation: [0, -30, 0] },
      { kind: 'box', name: 'legs', position: [-0.1, 0, 0.42], size: [0.12, 0.26, 0.3] },
      { kind: 'sphere', name: 'head', position: [0.2, 0, 0.82], size: [0.18, 0.18, 0.2] },
    ],
  },
  {
    id: 'drone-arm', title: 'Drone arm', summary: 'Arm, motor and rotor disc',
    pieces: [
      { kind: 'cylinder', name: 'arm', position: [0, 0, 0.5], size: [0.06, 0.06, 1], rotation: [0, 90, 0] },
      { kind: 'cylinder', name: 'motor', position: [0.42, 0, 0.55], size: [0.12, 0.12, 0.12] },
      { kind: 'cylinder', name: 'rotor', position: [0.42, 0, 0.62], size: [0.5, 0.5, 0.01] },
    ],
  },
]

function freeName(taken: Set<string>, wanted: string): string {
  if (!taken.has(wanted)) return wanted
  let n = 2
  while (taken.has(`${wanted} ${n}`)) n++
  return `${wanted} ${n}`
}

/** Add a library item, scaled to the reference length, centred at x = y = 0 on the ground. */
export function addLibraryItem(model: CaseModel, itemId: string): { model: CaseModel; ids: string[] } {
  const item = LIBRARY.find((i) => i.id === itemId)
  if (!item) throw new Error(`Unknown library item: ${itemId}`)
  const L = model.flow.referenceLength > 0 ? model.flow.referenceLength : 1
  const next = structuredClone(model)
  const taken = new Set(next.geometry.parts.map((p) => p.name))
  const ids: string[] = []
  for (const piece of item.pieces) {
    const id = globalThis.crypto.randomUUID().slice(0, 8)
    const name = freeName(taken, `${item.title} ${piece.name}`)
    taken.add(name)
    next.geometry.parts.push({
      id, kind: piece.kind, name, hole: false,
      position: piece.position.map((v) => v * L) as [number, number, number],
      size: piece.size.map((v) => v * L) as [number, number, number],
      ...(piece.rotation ? { rotation: [...piece.rotation] as [number, number, number] } : {}),
    })
    ids.push(id)
  }
  return { model: next, ids }
}
