/**
 * Quick edits (phase 5): plain-language changes to the Case Model that work
 * without an AI key. Each clause ("speed 20 m/s", "use water", "finer mesh",
 * "add a car", "heat the body to 80 °C") maps to one model change; clauses it
 * does not understand are returned untouched so the assistant can take them.
 */
import { AIR, WATER, type CaseModel } from './caseModel.js'
import { addPart } from './geometry.js'
import { LIBRARY, addLibraryItem } from './library.js'

export interface QuickEditResult { model: CaseModel; changes: string[]; unknown: string[] }

const NUMBER = /(-?\d+(?:\.\d+)?(?:e-?\d+)?)/i

export function applyQuickEdit(model: CaseModel, text: string): QuickEditResult {
  let next = structuredClone(model)
  const changes: string[] = []
  const unknown: string[] = []
  const clauses = text.split(/[,;\n]|\band then\b|\band\b/i).map((c) => c.trim()).filter(Boolean)

  for (const clause of clauses) {
    const c = clause.toLowerCase()
    const value = Number(NUMBER.exec(c)?.[1])
    const library = LIBRARY.find((item) => c.includes(item.title.toLowerCase()))

    if (/\badd\b/.test(c) && library) {
      next = addLibraryItem(next, library.id).model
      changes.push(`Added a ${library.title.toLowerCase()}`)
    } else if (/\badd\b/.test(c) && /\b(box|cylinder|sphere)\b/.test(c)) {
      const kind = /\b(box|cylinder|sphere)\b/.exec(c)![1] as 'box' | 'cylinder' | 'sphere'
      next = addPart(next, kind).model
      changes.push(`Added a ${kind}`)
    } else if (/\b(no heat|turn off heat|remove (the )?(dye|heat)|no dye)\b/.test(c)) {
      delete next.physics.scalar
      changes.push('Removed heat and dye')
    } else if (/\bheat\b|\bhot\b|°\s*c\b/.test(c) && Number.isFinite(value)) {
      const ambient = next.physics.scalar?.kind === 'heat' ? next.physics.scalar.ambient : 20
      next.physics.scalar = { kind: 'heat', ambient, source: value }
      changes.push(`Parts held at ${value} °C in ${ambient} °C flow`)
    } else if (/\b(dye|tracer|smoke)\b/.test(c)) {
      next.physics.scalar = { kind: 'dye', ambient: 0, source: 1 }
      changes.push('Dye released from the parts')
    } else if (/\b(speed|velocity|fast)\b/.test(c) && Number.isFinite(value) && value > 0) {
      next.flow.speed = value
      changes.push(`Speed ${value} m/s`)
    } else if (/\blength\b/.test(c) && Number.isFinite(value) && value > 0) {
      next.flow.referenceLength = value
      changes.push(`Reference length ${value} m`)
    } else if (/\b(iterations?|iters?|steps)\b/.test(c) && Number.isFinite(value) && value > 0) {
      next.run.endTime = Math.round(value)
      changes.push(`${Math.round(value)} iterations`)
    } else if (/\bwater\b/.test(c)) {
      next.fluid = { ...WATER }
      changes.push('Fluid: water')
    } else if (/\bair\b/.test(c)) {
      next.fluid = { ...AIR }
      changes.push('Fluid: air')
    } else if (/\b(finer|fine|refine)\b/.test(c)) {
      next.mesh.fineness = 'fine'
      changes.push('Fine mesh')
    } else if (/\b(coarser|coarse|faster run)\b/.test(c)) {
      next.mesh.fineness = 'coarse'
      changes.push('Coarse mesh')
    } else if (/\bmedium\b/.test(c)) {
      next.mesh.fineness = 'medium'
      changes.push('Medium mesh')
    } else if (/\blaminar\b/.test(c)) {
      next.physics.turbulence = 'laminar'
      changes.push('Laminar flow')
    } else if (/\b(turbulent|turbulence|k-?omega|sst)\b/.test(c)) {
      next.physics.turbulence = 'kOmegaSST'
      changes.push('Turbulent flow (k-ω SST)')
    } else {
      unknown.push(clause)
    }
  }
  return { model: next, changes, unknown }
}
