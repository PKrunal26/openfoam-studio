/**
 * Which bundled case a new project starts from. Shape scenarios are compiled
 * from the Case Model at run time; until then they hold the cavity starter.
 * The native engine runs ESI OpenFOAM, so it gets the ESI starters.
 */
import type { ScenarioId } from './caseModel.js'

export type StarterDir = 'cavity' | 'esi-cavity' | 'esi-dambreak'

export function starterFor(scenario: ScenarioId | undefined, native: boolean): StarterDir {
  if (scenario === 'dam-break') return 'esi-dambreak'
  return native ? 'esi-cavity' : 'cavity'
}
