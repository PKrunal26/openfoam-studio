export interface ResidualPoint {
  field: string
  /** 1-based time step (count of "Time = " lines seen so far). */
  iteration: number
  value: number
}

const RESIDUAL_RE = /Solving for (\w+(?:\.\w+)?), Initial residual = ([\d.eE+-]+)/
const TIME_STEP_RE = /^Time = /

/**
 * Feed log lines in order, get one point per field per time step: each
 * field's first initial residual of the step. PISO/PIMPLE solve p once per
 * corrector and later solves restart from a far smaller residual, so plotting
 * every solve draws a solid band. Same rule as the server's live stream
 * (core/agent/ResidualParser.ts createResidualReader).
 */
export function createResidualReader(): (line: string) => ResidualPoint | null {
  let step = 0
  const seen = new Set<string>()
  return (line) => {
    if (TIME_STEP_RE.test(line)) { step++; seen.clear(); return null }
    const match = RESIDUAL_RE.exec(line)
    if (!match || seen.has(match[1]!)) return null
    seen.add(match[1]!)
    return { field: match[1]!, iteration: step, value: parseFloat(match[2]!) }
  }
}

/** Residual history of a stored run log. */
export function parseResidualsFromLog(lines: string[]): ResidualPoint[] {
  const read = createResidualReader()
  const out: ResidualPoint[] = []
  for (const line of lines) {
    const point = read(line)
    if (point) out.push(point)
  }
  return out
}
