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

/**
 * Interface compression. OpenFOAM 13 writes it as a convection scheme,
 * `div(phi,alpha) Gauss interfaceCompression vanLeer 1;`, with the MULES controls
 * `nCorrectors`, `nSubCycles` and `MULES { nIter }` in the alpha solver entry. ESI
 * interFoam takes `div(phi,alpha) Gauss vanLeer;` plus `div(phirb,alpha) Gauss linear;`
 * and the compression factor as `cAlpha`, with `nAlphaCorr`, `nAlphaSubCycles` and
 * `nLimiterIter`. The two formulations are close but not identical, so results
 * agree with OpenFOAM 13 closely rather than to round-off.
 */
function voFCompressionSettings(caseDir: string): string[] {
  const notes: string[] = []
  const schemes = path.join(caseDir, 'system', 'fvSchemes')
  let cAlpha: string | null = null
  if (fs.existsSync(schemes)) {
    rewrite(schemes, (text) => text.replace(
      /^(\s*)div\(phi,alpha\)(\s+)Gauss\s+interfaceCompression\s+(\w+)\s+([-+0-9.eE]+)\s*;/m,
      (_, indent: string, gap: string, limiter: string, c: string) => {
        cAlpha = c
        return `${indent}div(phi,alpha)${gap}Gauss ${limiter};\n${indent}div(phirb,alpha) Gauss linear;`
      }))
    if (cAlpha !== null) notes.push(`system/fvSchemes: interfaceCompression → div(phirb,alpha) Gauss linear with cAlpha ${cAlpha}`)
  }
  const solution = path.join(caseDir, 'system', 'fvSolution')
  if (fs.existsSync(solution)) {
    rewrite(solution, (text) => {
      const start = /^(\s*)"?alpha[^\n{]*"?\s*\n?\s*\{/m.exec(text)
      if (!start) return text
      // The alpha solver entry, up to its matching closing brace.
      let depth = 0
      let end = start.index + start[0].length - 1
      for (; end < text.length; end++) {
        if (text[end] === '{') depth++
        else if (text[end] === '}' && --depth === 0) break
      }
      let block = text.slice(start.index, end + 1)
      const nIter = /\bMULES\s*\{[^{}]*?\bnIter\s+(\d+)\s*;[^{}]*\}/.exec(block)?.[1]
      block = block
        .replace(/\n?[ \t]*\bMULES\s*\{[^{}]*\}[ \t]*/, nIter ? `\n        nLimiterIter    ${nIter};` : '')
        .replace(/\bnCorrectors(\s+)/, 'nAlphaCorr$1')
        .replace(/\bnSubCycles(\s+)/, 'nAlphaSubCycles$1')
      if (cAlpha !== null && !/\bcAlpha\b/.test(block)) block = block.replace(/\{/, `{\n        cAlpha          ${cAlpha};`)
      return text.slice(0, start.index) + block + text.slice(end + 1)
    })
    notes.push('system/fvSolution: alpha controls renamed for ESI (nAlphaCorr, nAlphaSubCycles, nLimiterIter, cAlpha)')
  }
  return notes
}

/** Body of `name { ... }` (matching braces) at the top level of `text`, or null. */
function block(text: string, name: string): string | null {
  const start = new RegExp(`(?:^|\\s)${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{`).exec(text)
  if (!start) return null
  let depth = 0
  for (let i = start.index + start[0].length - 1; i < text.length; i++) {
    if (text[i] === '{') depth++
    else if (text[i] === '}' && --depth === 0) return text.slice(start.index + start[0].length, i)
  }
  return null
}

/** Named sub-dictionaries `name { ... }` directly inside a dictionary body. */
function subBlocks(body: string): { name: string; body: string }[] {
  const out: { name: string; body: string }[] = []
  const re = /([A-Za-z_"][\w."()|*-]*)\s*\{/g
  let m: RegExpExecArray | null
  while ((m = re.exec(body))) {
    let depth = 0
    let i = m.index + m[0].length - 1
    for (; i < body.length; i++) {
      if (body[i] === '{') depth++
      else if (body[i] === '}' && --depth === 0) break
    }
    out.push({ name: m[1]!, body: body.slice(m.index + m[0].length, i) })
    re.lastIndex = i + 1
  }
  return out
}

/** `key value;` entries of a flat dictionary body, values as written. */
function flatEntries(body: string): [string, string][] {
  return [...body.matchAll(/([A-Za-z_][\w.]*)\s+([^;{}]+?)\s*;/g)].map(m => [m[1]!, m[2]!.trim()])
}

function fieldValue(field: string, value: string): string {
  return `${value.startsWith('(') ? 'volVectorFieldValue' : 'volScalarFieldValue'} ${field} ${value}`
}

/**
 * OpenFOAM 13 setFieldsDict (`defaultValues { }`, `zones { name { type box; box ...; values { } } }`)
 * to the ESI form the engine reads (`defaultFieldValues ( )`, `regions ( boxToCell { ... } )`).
 * Box, cylinder and sphere zones are translated; anything else is refused by name.
 */
export function translateSetFieldsDict(caseDir: string): string | null {
  const file = path.join(caseDir, 'system', 'setFieldsDict')
  if (!fs.existsSync(file)) return null
  const raw = fs.readFileSync(file, 'utf8')
  const text = stripComments(raw)
  if (/\bdefaultFieldValues\b|\bregions\b/.test(text)) return null
  const defaults = block(text, 'defaultValues')
  const zones = block(text, 'zones')
  if (defaults === null && zones === null) return null
  const regions: string[] = []
  for (const zone of subBlocks(zones ?? '')) {
    const entries = new Map(flatEntries(zone.body.replace(/\bvalues\s*\{[^{}]*\}/, '')))
    const values = flatEntries(block(zone.body, 'values') ?? '').map(([k, v]) => `            ${fieldValue(k, v)}`).join('\n')
    const type = entries.get('type')
    let geometry: string
    if (type === 'box') geometry = `boxToCell\n    {\n        box ${entries.get('box')};`
    else if (type === 'cylinder') geometry = `cylinderToCell\n    {\n        p1 ${entries.get('point1') ?? entries.get('p1')};\n        p2 ${entries.get('point2') ?? entries.get('p2')};\n        radius ${entries.get('radius')};`
    else if (type === 'sphere') geometry = `sphereToCell\n    {\n        centre ${entries.get('centre') ?? entries.get('origin')};\n        radius ${entries.get('radius')};`
    else throw new Error(`system/setFieldsDict: zone '${zone.name}' has type '${type}'; the engine sets fields in box, cylinder and sphere zones`)
    regions.push(`    ${geometry}\n        fieldValues\n        (\n${values}\n        );\n    }`)
  }
  const header = /FoamFile\s*\{[^}]*\}/.exec(raw)?.[0] ?? ''
  const defaultsList = flatEntries(defaults ?? '').map(([k, v]) => `    ${fieldValue(k, v)}`).join('\n')
  fs.writeFileSync(file, `${header}\n\ndefaultFieldValues\n(\n${defaultsList}\n);\n\nregions\n(\n${regions.join('\n')}\n);\n`)
  return `system/setFieldsDict: defaultValues/zones → defaultFieldValues/regions (${regions.length} ${regions.length === 1 ? 'zone' : 'zones'})`
}

export function translateFoundationCase(caseDir: string): TranslationResult {
  const controlDict = path.join(caseDir, 'system', 'controlDict')
  const control = stripComments(fs.readFileSync(controlDict, 'utf8'))
  const solver = /^\s*solver\s+([A-Za-z0-9_]+)\s*;/m.exec(control)?.[1]
  const groupNotes = expandPatchGroups(caseDir).map(n => `Patch group spelled out for the engine: ${n}`)
  // OpenFOAM 13 cases may name the generic `application foamRun;` beside the solver module.
  const application0 = /^\s*application\s+(\w+)\s*;/m.exec(control)?.[1]
  if (!solver || (application0 && application0 !== 'foamRun')) return { translated: false }
  if (!(SUPPORTED_MODULES as readonly string[]).includes(solver)) {
    throw new Error(`Foundation solver module ${solver} has no ESI translation yet; the engine runs incompressibleFluid (simpleFoam/pimpleFoam) and incompressibleVoF (interFoam) cases.`)
  }

  const steady = solver === 'incompressibleFluid' && isSteady(caseDir)
  const application = solver === 'incompressibleVoF' ? 'interFoam' : steady ? 'simpleFoam' : 'pimpleFoam'
  const notes = [`Translated Foundation solver ${solver} to ESI ${application} for the engine`, ...groupNotes]

  rewrite(controlDict, (text) => text
    .replace(/^\s*application\s+foamRun\s*;[^\n]*\n/m, '')
    .replace(/^(\s*)solver(\s+)[A-Za-z0-9_]+(\s*;)/m, `$1application$2${application}$3`))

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

  if (solver === 'incompressibleVoF') notes.push(...voFCompressionSettings(caseDir))
  const setFieldsNote = translateSetFieldsDict(caseDir)
  if (setFieldsNote) notes.push(setFieldsNote)

  // Foundation's prghTotalPressure is ESI's totalPressure on p_rgh. They differ by
  // rho*g*h on the patch, which is a constant on a level outlet (the dam-break
  // atmosphere), so the flow is the same and only the pressure level shifts.
  const prgh = path.join(caseDir, '0', 'p_rgh')
  if (fs.existsSync(prgh) && /\bprghTotalPressure\b/.test(fs.readFileSync(prgh, 'utf8'))) {
    rewrite(prgh, (text) => text.replace(/\bprghTotalPressure\b/g, 'totalPressure'))
    notes.push('0/p_rgh: prghTotalPressure → totalPressure')
  }

  const fvSolution = path.join(caseDir, 'system', 'fvSolution')
  if (steady && fs.existsSync(fvSolution)) rewrite(fvSolution, (text) => text.replace(/^PIMPLE(\s*)$/m, 'SIMPLE$1'))

  return { translated: true, application, notes }
}
