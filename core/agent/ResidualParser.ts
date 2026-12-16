/**
 * ResidualParser — extract initial residuals from OpenFOAM solver logs.
 *
 * Pure function, no filesystem access. Handles both smoothSolver and GAMG prefixes.
 * icoFoam / foamRun emit one "Initial residual" line per field per time step.
 */

// Matches lines like:
//   smoothSolver:  Solving for Ux, Initial residual = 0.0823, ...
//   GAMG:  Solving for p, Initial residual = 0.0512, ...
const RESIDUAL_RE = /Solving for (\w+), Initial residual = ([\d.eE+-]+)/g

/**
 * Parse a solver log string and return a map of field → ordered residual values.
 * Returns an empty object if no solver lines are found.
 */
export function parseResiduals(log: string): Record<string, number[]> {
  const result: Record<string, number[]> = {}
  let match: RegExpExecArray | null

  RESIDUAL_RE.lastIndex = 0
  while ((match = RESIDUAL_RE.exec(log)) !== null) {
    const field = match[1]!
    const value = parseFloat(match[2]!)
    if (!result[field]) result[field] = []
    result[field]!.push(value)
  }

  return result
}

export interface ResidualPoint {
  field: string
  /** 1-based time step (count of "Time = " lines seen so far). */
  iteration: number
  value: number
}

const STREAM_RESIDUAL_RE = /Solving for (\w+(?:\.\w+)?), Initial residual = ([\d.eE+-]+)/
const TIME_STEP_RE = /^Time = /

/**
 * Streaming reader: feed log lines in order, get one point per field per time
 * step. PISO/PIMPLE solve p once per corrector and each later solve restarts
 * from a far smaller residual, so plotting every solve draws a solid band.
 * Like foamMonitor, keep each field's first initial residual of the step.
 * Mirrored for stored logs in renderer/lib/residuals.ts (the renderer does not
 * import core); tests/unit/residualReader.test.ts holds both to one rule.
 */
export function createResidualReader(): (line: string) => ResidualPoint | null {
  let step = 0
  const seen = new Set<string>()
  return (line) => {
    if (TIME_STEP_RE.test(line)) { step++; seen.clear(); return null }
    const match = STREAM_RESIDUAL_RE.exec(line)
    if (!match || seen.has(match[1]!)) return null
    seen.add(match[1]!)
    return { field: match[1]!, iteration: step, value: parseFloat(match[2]!) }
  }
}
