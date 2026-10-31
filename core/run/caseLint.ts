import fs from 'node:fs'
import path from 'node:path'

export interface CaseLintIssue { file: string; message: string }

/** Blank comments in place so every offset still matches the original text. */
const stripComments = (text: string) => text
  .replace(/\/\*[\s\S]*?\*\//g, match => match.replace(/[^\n]/g, ' '))
  .replace(/\/\/[^\n]*/g, match => ' '.repeat(match.length))

/** Index just past the ')' that closes the '(' at open, or -1 when unbalanced. */
function closingParen(text: string, open: number): number {
  let depth = 0
  for (let index = open; index < text.length; index++) {
    if (text[index] === '(') depth++
    else if (text[index] === ')' && --depth === 0) return index
  }
  return -1
}

/** Top-level '(...)' groups if the list holds any, otherwise whitespace-separated tokens. */
function countListItems(body: string): number {
  let groups = 0
  let depth = 0
  for (const character of body) {
    if (character === '(') { if (depth === 0) groups++; depth++ }
    else if (character === ')') depth--
  }
  if (groups > 0) return groups
  const tokens = body.trim()
  return tokens === '' ? 0 : tokens.split(/\s+/).length
}

export interface NonuniformList {
  /** Offsets of the whole `internalField ... (...)` run, including its terminating ';'. */
  start: number
  end: number
  /** Text between `internalField` and the value, so a repair can keep the alignment. */
  spacing: string
  type: string
  declared: number
  actual: number
}

/** The internalField nonuniform list of a field file, with its declared and written lengths. */
export function internalFieldList(content: string): NonuniformList | null {
  const text = stripComments(content)
  const header = /(internalField)(\s+)nonuniform\s+List<(\w+)>\s*(\d+)\s*\(/.exec(text)
  if (!header) return null
  const open = header.index + header[0].length - 1
  const close = closingParen(text, open)
  if (close < 0) return null
  const terminator = /^\s*;/.exec(text.slice(close + 1))?.[0] ?? ''
  return {
    start: header.index,
    end: close + 1 + terminator.length,
    spacing: header[2]!,
    type: header[3]!,
    declared: Number(header[4]),
    actual: countListItems(text.slice(open + 1, close)),
  }
}

/**
 * A `nonuniform List<T> N (...)` header is authoritative: OpenFOAM reads exactly
 * N entries and then demands the closing bracket, so a body of any other length
 * is a FOAM FATAL IO ERROR at the line where the surplus starts. Hand-written
 * lists are the only place this happens, and miscounted rows are easy to miss.
 */
export function checkNonuniformLists(files: Record<string, string>): CaseLintIssue[] {
  const issues: CaseLintIssue[] = []
  for (const [file, raw] of Object.entries(files)) {
    const text = stripComments(raw)
    for (const header of text.matchAll(/nonuniform\s+List<(\w+)>\s*(\d+)\s*\(/g)) {
      const open = header.index + header[0].length - 1
      const close = closingParen(text, open)
      if (close < 0) { issues.push({ file, message: `has an unterminated nonuniform List<${header[1]}>` }); continue }
      const declared = Number(header[2])
      const actual = countListItems(text.slice(open + 1, close))
      if (actual !== declared) {
        issues.push({ file, message: `declares nonuniform List<${header[1]}> ${declared} but writes ${actual} values` })
      }
    }
  }
  return issues
}

interface WedgePoint { start: number; end: number; x: number; y: number; z: number }

const NUMBER = String.raw`-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?`
const triplePattern = () => new RegExp(String.raw`\(\s*(${NUMBER})\s+(${NUMBER})\s+(${NUMBER})\s*\)`, 'g')

/** Coordinates that define wedge geometry: the vertex list and the arc interpolation points. */
function geometryPoints(text: string): WedgePoint[] {
  const spans: Array<[number, number]> = []
  const vertices = /\bvertices\s*\(/.exec(text)
  if (vertices) {
    const open = vertices.index + vertices[0].length - 1
    const close = closingParen(text, open)
    if (close > 0) spans.push([open, close])
  }
  for (const arc of text.matchAll(/\barc\s+\d+\s+\d+\s*\(/g)) {
    const open = arc.index + arc[0].length - 1
    const close = closingParen(text, open)
    if (close > 0) spans.push([open, close + 1])
  }
  const points: WedgePoint[] = []
  for (const match of text.matchAll(triplePattern())) {
    if (!spans.some(([from, to]) => match.index >= from && match.index < to)) continue
    points.push({ start: match.index, end: match.index + match[0].length, x: Number(match[1]), y: Number(match[2]), z: Number(match[3]) })
  }
  return points
}

/**
 * The wedge half-angle the author meant, read back from the points themselves and
 * snapped to four decimal places of a degree. Snapping matters: coordinates rounded
 * to six decimals imply angles like 2.50001 degrees, and reconstructing from the
 * raw median would preserve that drift instead of removing it.
 */
function wedgeHalfAngle(points: WedgePoint[]): number | null {
  const angles = points
    .filter(point => Math.hypot(point.y, point.z) > 1e-12 && Math.abs(point.z) > 1e-12)
    .map(point => Math.atan2(Math.abs(point.z), point.y))
    .sort((a, b) => a - b)
  if (angles.length === 0) return null
  const median = angles[Math.floor(angles.length / 2)]!
  const degrees = Number(((median * 180) / Math.PI).toFixed(4))
  return degrees > 0 && degrees < 45 ? (degrees * Math.PI) / 180 : null
}

const digits = (value: number) => `${Number((Math.abs(value) < 1e-13 ? 0 : value).toPrecision(12))}`

/** Signed perpendicular distance from the wedge plane that contains the x axis. */
const planeDistance = (point: WedgePoint, half: number) =>
  Math.abs(Math.abs(point.z) * Math.cos(half) - point.y * Math.sin(half))

/** Off-plane tolerance: full-precision coordinates land within 1e-15 of the plane. */
const tolerance = (radius: number) => 1e-10 * Math.max(1, radius)

/**
 * checkMesh fails a wedge mesh outright ("Failed 1 mesh checks") when the wedge
 * faces are not planar, and six-decimal coordinates are enough to break it: the
 * small z component carries only four significant digits, so arcs interpolated
 * through it leave the plane by around 1e-7 m. Report the exact replacements.
 */
export function checkWedgePlanarity(blockMeshDict: string): CaseLintIssue[] {
  const text = stripComments(blockMeshDict)
  if (!/\btype\s+wedge\s*;/.test(text)) return []
  const points = geometryPoints(text)
  const half = wedgeHalfAngle(points)
  if (half === null) return []
  const degrees = Number(((half * 180) / Math.PI).toFixed(4))
  const issues: CaseLintIssue[] = []
  for (const point of points) {
    const radius = Math.hypot(point.y, point.z)
    if (radius <= 1e-12) continue
    const distance = planeDistance(point, half)
    if (distance <= tolerance(radius)) continue
    const side = point.z === 0 ? 0 : Math.sign(point.z)
    const expected = side === 0
      ? 'the point must sit on the axis (y 0 z 0) or on one of the two wedge planes'
      : `write y ${digits(radius * Math.cos(half))} z ${digits(side * radius * Math.sin(half))}`
    issues.push({
      file: 'system/blockMeshDict',
      message: `point (${point.x} ${point.y} ${point.z}) lies ${distance.toExponential(2)} m off the ${degrees} degree wedge plane; ${expected} (radius ${digits(radius)}, 12 significant digits)`,
    })
  }
  return issues
}

/**
 * Rewrite wedge coordinates on to the exact plane, keeping each point's authored
 * radius and x. Only the plane is recoverable from rounded input — the radius
 * itself carries the same rounding — and only the plane is what checkMesh tests.
 * Returns null when nothing needs moving.
 */
export function repairWedgeCoordinates(blockMeshDict: string): string | null {
  const text = stripComments(blockMeshDict)
  if (!/\btype\s+wedge\s*;/.test(text)) return null
  const points = geometryPoints(text)
  const half = wedgeHalfAngle(points)
  if (half === null) return null
  const edits: Array<[number, number, string]> = []
  for (const point of points) {
    const radius = Math.hypot(point.y, point.z)
    if (radius <= 1e-12 || point.z === 0) continue
    if (planeDistance(point, half) <= tolerance(radius)) continue
    const y = radius * Math.cos(half)
    const z = Math.sign(point.z) * radius * Math.sin(half)
    edits.push([point.start, point.end, `(${digits(point.x)} ${digits(y)} ${digits(z)})`])
  }
  if (edits.length === 0) return null
  let result = blockMeshDict
  for (const [start, end, replacement] of edits.reverse()) result = result.slice(0, start) + replacement + result.slice(end)
  return result
}

/** Static checks that need no Docker, no mesh and no solver. */
export function lintCaseInputs(caseDir: string): CaseLintIssue[] {
  const fields: Record<string, string> = {}
  try {
    for (const entry of fs.readdirSync(path.join(caseDir, '0'), { withFileTypes: true })) {
      if (!entry.isFile() || entry.isSymbolicLink()) continue
      const full = path.join(caseDir, '0', entry.name)
      if (fs.statSync(full).size > 8 * 1024 * 1024) continue
      fields[`0/${entry.name}`] = fs.readFileSync(full, 'utf8')
    }
  } catch { /* a case without a 0 directory is already caught by the readiness gate */ }
  let blockMeshDict = ''
  try { blockMeshDict = fs.readFileSync(path.join(caseDir, 'system', 'blockMeshDict'), 'utf8') } catch { /* likewise */ }
  return [...checkNonuniformLists(fields), ...checkWedgePlanarity(blockMeshDict)]
}
