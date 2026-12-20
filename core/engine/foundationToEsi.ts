/**
 * Foundation → ESI case translation for the native engine.
 *
 * The assistant, wiki and repair prompts all write Foundation OpenFOAM 13 cases
 * (`solver incompressibleFluid`, momentumTransport, physicalProperties). The
 * native engine runs ESI OpenFOAM, which wants `application simpleFoam`,
 * turbulenceProperties and transportProperties. This rewrites a run's own copy
 * of the case in place; the project's files stay Foundation.
 */
import fs from 'fs'
import path from 'path'

export type TranslationResult = { translated: false } | { translated: true; application: string; notes: string[] }

const SUPPORTED_MODULES = ['incompressibleFluid', 'incompressibleVoF'] as const

function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
}

function isSteady(caseDir: string): boolean {
  const file = path.join(caseDir, 'system', 'fvSchemes')
  if (!fs.existsSync(file)) return false
  const ddt = /ddtSchemes\s*\{([\s\S]*?)\}/.exec(stripComments(fs.readFileSync(file, 'utf8')))
  return !!ddt && /\bdefault\s+steadyState\s*;/.test(ddt[1]!)
}

function rewrite(file: string, edit: (text: string) => string): void {
  fs.writeFileSync(file, edit(fs.readFileSync(file, 'utf8')).replace(/\r\n/g, '\n'))
}

/** Rename a Foundation constant/ file to its ESI name, applying `edit` and the new FoamFile object. */
function renameDict(caseDir: string, from: string, to: string, edit: (text: string) => string): boolean {
  const source = path.join(caseDir, 'constant', from)
  if (!fs.existsSync(source)) return false
  const text = edit(fs.readFileSync(source, 'utf8')).replace(new RegExp(`(\\bobject\\s+)${from}(\\s*;)`), `$1${to}$2`)
  fs.writeFileSync(path.join(caseDir, 'constant', to), text.replace(/\r\n/g, '\n'))
  fs.rmSync(source)
  return true
}

/** `key value [units];` at the top level of a Foundation dictionary, without its units. */
function entry(text: string, key: string): string | undefined {
  return new RegExp(`^\\s*${key}\\s+([^;\\[]+?)\\s*(?:\\[[^\\]]*\\])?\\s*;`, 'm').exec(text)?.[1]?.trim()
}

/**
 * Foundation VoF: `phaseProperties` (phases, sigma) and one `physicalProperties.<phase>` per
 * phase. ESI interFoam: one `transportProperties` with a sub-dictionary per phase.
 */
function voFTransportProperties(caseDir: string): boolean {
  const constant = path.join(caseDir, 'constant')
  const phaseFile = path.join(constant, 'phaseProperties')
  if (!fs.existsSync(phaseFile)) return false
  const phaseText = stripComments(fs.readFileSync(phaseFile, 'utf8'))
  const phases = /^\s*phases\s*\(([^)]*)\)\s*;/m.exec(phaseText)?.[1]?.trim().split(/\s+/) ?? []
  if (phases.length !== 2) throw new Error('constant/phaseProperties: expected two phases for incompressibleVoF')
  const sigma = entry(phaseText, 'sigma') ?? '0'
  const blocks = phases.map((phase) => {
    const file = path.join(constant, `physicalProperties.${phase}`)
    if (!fs.existsSync(file)) throw new Error(`constant/physicalProperties.${phase} is missing`)
    const text = stripComments(fs.readFileSync(file, 'utf8'))
    const nu = entry(text, 'nu')
    const rho = entry(text, 'rho')
    if (!nu || !rho) throw new Error(`constant/physicalProperties.${phase}: nu and rho are needed`)
    return `${phase}\n{\n    transportModel  Newtonian;\n    nu              ${nu};\n    rho             ${rho};\n}\n`
  })
  const header = 'FoamFile\n{\n    version     2.0;\n    format      ascii;\n    class       dictionary;\n    location    "constant";\n    object      transportProperties;\n}\n'
  fs.writeFileSync(path.join(constant, 'transportProperties'), `${header}\nphases          (${phases.join(' ')});\n\n${blocks.join('\n')}\nsigma           ${sigma};\n`)
  for (const name of ['phaseProperties', ...phases.map(p => `physicalProperties.${p}`)]) fs.rmSync(path.join(constant, name))
  return true
}

/** Patches of system/blockMeshDict with the groups each belongs to (its type unless `patch`, plus inGroups). */
function blockMeshPatches(caseDir: string): { name: string; groups: string[] }[] {
  const file = path.join(caseDir, 'system', 'blockMeshDict')
  if (!fs.existsSync(file)) return []
  const text = stripComments(fs.readFileSync(file, 'utf8'))
  const start = /\bboundary\s*\(/.exec(text)
  if (!start) return []
  const out: { name: string; groups: string[] }[] = []
  for (const m of text.slice(start.index + start[0].length).matchAll(/([A-Za-z_][\w.:-]*)\s*\{([^{}]*)\}/g)) {
    const type = /\btype\s+(\w+)\s*;/.exec(m[2]!)?.[1]
    const listed = /\binGroups\s+(?:\d+\s*)?\(([^)]*)\)/.exec(m[2]!)?.[1]?.trim().split(/\s+/).filter(Boolean) ?? []
    out.push({ name: m[1]!, groups: [...(type && type !== 'patch' ? [type] : []), ...listed] })
  }
  return out
}

/**
 * Field files may give one boundary condition for a patch group (`wall { type noSlip; }`
 * covers every wall patch, as the OpenFOAM 13 tutorials do). The built-in engine matches
 * patches by name or regular expression only, so spell each group out as `"(a|b)"`.
 * Returns what was rewritten, as `<file>: <group> → <patches>`.
 */
export function expandPatchGroups(caseDir: string): string[] {
  const patches = blockMeshPatches(caseDir)
  if (!patches.length) return []
  const names = new Set(patches.map(p => p.name))
  const groups = new Map<string, string[]>()
  for (const p of patches) for (const g of p.groups) groups.set(g, [...(groups.get(g) ?? []), p.name])
  const notes: string[] = []
  const zero = path.join(caseDir, '0')
  if (!fs.existsSync(zero)) return []
  for (const entry of fs.readdirSync(zero, { withFileTypes: true })) {
    if (!entry.isFile()) continue
    const file = path.join(zero, entry.name)
    const text = fs.readFileSync(file, 'utf8')
    const at = text.search(/\bboundaryField\s*\{/)
    if (at < 0) continue
    let body = text.slice(at)
    for (const [group, members] of groups) {
      if (names.has(group)) continue
      const key = new RegExp(`^(\\s*)${group.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\s*(?:\\{|$))`, 'm')
      if (!key.test(body)) continue
      body = body.replace(key, `$1"(${members.join('|')})"$2`)
      notes.push(`0/${entry.name}: ${group} → ${members.join(', ')}`)
    }
    const next = text.slice(0, at) + body
    if (next !== text) fs.writeFileSync(file, next)
  }
  return notes
}

// [kg m s K mol A cd] exponents of the unit names OpenFOAM 13 accepts in a dimensions entry.
const UNIT_EXPONENTS: Record<string, number[]> = {
  kg: [1, 0, 0, 0, 0, 0, 0], m: [0, 1, 0, 0, 0, 0, 0], s: [0, 0, 1, 0, 0, 0, 0], K: [0, 0, 0, 1, 0, 0, 0],
  mol: [0, 0, 0, 0, 1, 0, 0], A: [0, 0, 0, 0, 0, 1, 0], cd: [0, 0, 0, 0, 0, 0, 1],
  N: [1, 1, -2, 0, 0, 0, 0], Pa: [1, -1, -2, 0, 0, 0, 0], J: [1, 2, -2, 0, 0, 0, 0], W: [1, 2, -3, 0, 0, 0, 0], Hz: [0, 0, -1, 0, 0, 0, 0],
}

/**
 * `[m/s]` → `[0 1 -1 0 0 0 0]`. Products (`kg*m`, `kg m`), quotients and integer powers
 * (`m^2`) are read left to right, everything after one `/` divides. Returns undefined for
 * anything else, which is then left for the engine to report.
 */
export function numericDimensions(expression: string): string | undefined {
  const text = expression.trim()
  if (!text || text === '-' || text === '1' || text === '0') return text ? '0 0 0 0 0 0 0' : undefined
  if (/^[-+0-9.eE\s]+$/.test(text)) return undefined // already numeric
  const total = [0, 0, 0, 0, 0, 0, 0]
  const [top, ...rest] = text.split('/')
  if (rest.length > 1) return undefined
  const apply = (part: string, sign: number): boolean => {
    for (const token of part.trim().split(/[\s*]+/).filter(Boolean)) {
      if (token === '1') continue
      const m = /^([A-Za-z]+)(?:\^(-?\d+))?$/.exec(token)
      const unit = m ? UNIT_EXPONENTS[m[1]!] : undefined
      if (!m || !unit) return false
      const power = sign * Number(m[2] ?? 1)
      unit.forEach((e, i) => { total[i]! += e * power })
    }
    return true
  }
  if (!apply(top!, 1) || (rest[0] !== undefined && !apply(rest[0], -1))) return undefined
  return total.join(' ')
}

/**
 * Field files may give units by name (`dimensions [m/s];`), which OpenFOAM 13 reads and the
 * built-in engine refuses ("named units in dimensions are not supported"). Write them as the
 * seven exponents. Returns what was rewritten.
 */
export function numericFieldDimensions(caseDir: string): string[] {
  const zero = path.join(caseDir, '0')
  if (!fs.existsSync(zero)) return []
  const notes: string[] = []
  for (const entry of fs.readdirSync(zero, { withFileTypes: true })) {
    if (!entry.isFile()) continue
    const file = path.join(zero, entry.name)
    const text = fs.readFileSync(file, 'utf8')
    const m = /^(\s*dimensions\s*)\[([^\]]*)\](\s*;)/m.exec(text)
    if (!m) continue
    const numeric = numericDimensions(m[2]!)
    if (!numeric || numeric === m[2]!.trim()) continue
    fs.writeFileSync(file, text.replace(m[0], `${m[1]}[${numeric}]${m[3]}`))
    notes.push(`0/${entry.name}: dimensions [${m[2]!.trim()}] → [${numeric}]`)
  }
  return notes
}

export function translateFoundationCase(caseDir: string): TranslationResult {
  const controlDict = path.join(caseDir, 'system', 'controlDict')
  const control = stripComments(fs.readFileSync(controlDict, 'utf8'))
  const solver = /^\s*solver\s+([A-Za-z0-9_]+)\s*;/m.exec(control)?.[1]
  const groupNotes = expandPatchGroups(caseDir).map(n => `Patch group spelled out for the engine: ${n}`)
  // OpenFOAM 13 cases may also carry `application foamRun;` beside `solver`: foamRun is
  // Foundation's own runner for solver modules, so the case is still Foundation. Any other
  // application line means the case is already ESI-style and is left as it is.
  const runner = /^\s*application\s+(\w+)\s*;/m.exec(control)?.[1]
  if (!solver || (runner !== undefined && runner !== 'foamRun')) return { translated: false }
  if (!(SUPPORTED_MODULES as readonly string[]).includes(solver)) {
    throw new Error(`Foundation solver module ${solver} has no ESI translation yet; the engine runs incompressibleFluid (simpleFoam/pimpleFoam) and incompressibleVoF (interFoam) cases.`)
  }

  const steady = solver === 'incompressibleFluid' && isSteady(caseDir)
  const application = solver === 'incompressibleVoF' ? 'interFoam' : steady ? 'simpleFoam' : 'pimpleFoam'
  const notes = [`Translated Foundation solver ${solver} to ESI ${application} for the engine`, ...groupNotes]
  notes.push(...numericFieldDimensions(caseDir).map(n => `Unit names written as exponents for the engine: ${n}`))

  rewrite(controlDict, (text) => text
    .replace(/^[ \t]*application\s+foamRun\s*;[^\n]*\n?/m, '')
    .replace(/^(\s*)solver(\s+)[A-Za-z0-9_]+(\s*;)/m, `$1application$2${application}$3`))
  if (runner === 'foamRun') notes.push('Removed `application foamRun;` (Foundation\'s runner) from controlDict for the engine')

  if (renameDict(caseDir, 'momentumTransport', 'turbulenceProperties',
    (text) => text.replace(/^(\s*)model(\s+)/gm, (_, indent: string, gap: string) => `${indent}${/LES\s*\{/.test(text) ? 'LESModel' : 'RASModel'}${gap}`))) {
    notes.push('constant/momentumTransport → constant/turbulenceProperties')
  }
  if (renameDict(caseDir, 'physicalProperties', 'transportProperties', (text) => text
    .replace(/^(\s*)viscosityModel(\s+)(constant|Newtonian)\s*;/m, '$1transportModel$2Newtonian;')
    // Foundation allows units after the value (`nu 1e-5 [m^2/s];`); ESI does not.
    .replace(/^(\s*nu\s+[-+0-9.eE]+)\s*\[[^\]]*\]\s*;/m, '$1;'))) {
    notes.push('constant/physicalProperties → constant/transportProperties')
  }

  if (solver === 'incompressibleVoF' && voFTransportProperties(caseDir)) {
    notes.push('constant/phaseProperties + physicalProperties.<phase> → constant/transportProperties')
  }

  const fvSolution = path.join(caseDir, 'system', 'fvSolution')
  if (steady && fs.existsSync(fvSolution)) rewrite(fvSolution, (text) => text.replace(/^PIMPLE(\s*)$/m, 'SIMPLE$1'))

  return { translated: true, application, notes }
}
