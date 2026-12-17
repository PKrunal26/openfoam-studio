/**
 * Which bundled case a new project starts from. Shape scenarios are compiled
 * from the Case Model at run time; until then they hold the cavity starter.
 * The native engine runs ESI OpenFOAM, so it gets the ESI starters; the built-in (Rust)
 * engine gets rust-cavity (the ESI cavity with the tutorial's `Gauss linear` convection).
 */
import type { ScenarioId } from './caseModel.js'

export type StarterDir = 'cavity' | 'esi-cavity' | 'esi-dambreak' | 'rust-cavity'

export function starterFor(scenario: ScenarioId | undefined, native: boolean, rust = false): StarterDir {
  if (scenario === 'dam-break') return 'esi-dambreak'
  // The built-in engine runs icoFoam with the tutorial's own schemes.
  if (rust) return 'rust-cavity'
  return native ? 'esi-cavity' : 'cavity'
}
