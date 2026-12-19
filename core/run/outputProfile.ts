/**
 * What a finished run must have written, by solver. Most solvers march from startTime to
 * endTime and write U and a pressure; these do not.
 */
export interface OutputProfile {
  /** Solves once and writes its fields at the start time (potentialFoam). */
  oneShot: boolean
  /** Fields to check instead of the default (U, a pressure, and transported fields in 0/). */
  requiredFields?: string[]
}

export function outputProfile(controlDict: string): OutputProfile {
  const text = controlDict.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')
  const application = /(?:^|\n)\s*application\s+(\w+)\s*;/.exec(text)?.[1]
  if (application === 'potentialFoam') return { oneShot: true, requiredFields: ['U'] }
  if (application === 'scalarTransportFoam') return { oneShot: false, requiredFields: ['U', 'T'] }
  return { oneShot: false }
}
