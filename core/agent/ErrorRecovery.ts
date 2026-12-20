import { internalFieldList, repairWedgeCoordinates } from '../run/caseLint.js'
/** Deterministic diagnosis uses real field/solver context; uncertain physics needs input. */
export interface FileFix {
  file: string
  description: string
  oldValue: string
  newValue: string
  /** Original content captured at diagnosis time; stale approvals are rejected. */
  expectedContent?: string | undefined
}
export interface DiagnosisResult {
  errorClass: string
  description: string
  fix: FileFix[]
  assumptions?: string[]
  /** The case needs the user's input; asking a model for a patch would only guess physics. */
  needsInput?: boolean
}

/**
 * The app writes Foundation OpenFOAM 13 files and translates a run's copy for the built-in
 * engine. When the engine misses one of the translated files, point at the file the user
 * actually has.
 */
const TRANSLATED_FROM: Record<string, string> = {
  'constant/transportProperties': 'constant/physicalProperties (viscosityModel and nu)',
  'constant/turbulenceProperties': 'constant/momentumTransport (simulationType)',
}
/** Default value setFields already applies to a field, from either dictionary spelling. */
function setFieldsDefault(setFieldsDict: string | undefined, field: string): string | undefined {
  if (!setFieldsDict) return undefined
  const block = /\b(?:default|defaultFieldValues)\s*\(([\s\S]*?)\)\s*;/.exec(setFieldsDict)
  if (!block) return undefined
  const escaped = field.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`vol(?:Scalar|Vector)FieldValue\\s+${escaped}\\s+(\\S+?)\\s*(?:;|$|\\n)`, 'm').exec(block[1]!)?.[1]
}

export function diagnose(log: string, files: Record<string, string> = {}): DiagnosisResult | null {
  const solution = files['system/fvSolution']
  const control = files['system/controlDict']
  if (/keyword UFinal is undefined in dictionary/.test(log)) {
    return { errorClass: 'missing-ufinal', description: 'The solver requires a final velocity solve entry. Review the proposed UFinal entry.',
      fix: solution && /\bU\s*\{/.test(solution) && !/\bUFinal\b/.test(solution) ? [{
        file: 'system/fvSolution', description: 'Reuse the U solver settings with relTol 0 for the final solve',
        oldValue: 'ADD_UFINAL', newValue: 'ADD_UFINAL', expectedContent: solution,
      }] : [] }
  }
  // The built-in engine's wording for a file it cannot open:
  //   <case>/constant/transportProperties: cannot read: No such file or directory (os error 2)
  const unreadable = /(?:^|[\s/])((?:constant|system|0)\/[\w.]+): cannot read: ([^\n]*)/.exec(log)
  if (unreadable) {
    const file = unreadable[1]!
    const reason = unreadable[2]!.trim()
    const missing = /no such file|not found|os error 2\b/i.test(reason)
    const source = TRANSLATED_FROM[file]
    const description = !missing
      ? `The engine could not read ${file}: ${reason}. Check that the file is readable, then run again.`
      : source
        ? `The engine could not find ${file}. The app writes that file for each run from ${source}, so check that ${source.split(' ')[0]} is in the case and complete, then run again.`
        : `The engine could not find ${file}, which this case needs. Add ${file} with the values you intend, then run again.`
    return { errorClass: missing ? 'missing-input-file' : 'unreadable-input-file', description, fix: [], needsInput: true }
  }
  if (/cannot find file\s+"[^"]*constant\/phaseProperties"/.test(log)) {
    return { errorClass: 'missing-phaseproperties',
      description: 'The VoF phaseProperties dictionary is absent. Supply the intended phase names and surface tension; these physical inputs cannot be inferred from a startup error.',
      fix: [], assumptions: ['No water/air pairing or surface tension has been assumed.'] }
  }
  // A nonuniform list header is authoritative: OpenFOAM reads exactly N entries
  // and then demands the closing bracket. The only safe repair is the uniform
  // value setFields already applies, which is what the dict is there for.
  if (/Expected a '\)' or a '\}' while reading List/.test(log)) {
    const field = /file:\s*[^\n]*?\/(?:0|[\d.]+)\/([\w.]+)\s+at line/.exec(log)?.[1]
    const fieldFile = field ? `0/${field}` : undefined
    const content = fieldFile ? files[fieldFile] : undefined
    const list = content ? internalFieldList(content) : null
    let fix: FileFix[] = []
    let detail = ''
    if (content && list && fieldFile) {
      detail = ` The list declares ${list.declared} values and writes ${list.actual}.`
      const value = setFieldsDefault(files['system/setFieldsDict'], field!)
      if (value !== undefined) {
        fix = [{ file: fieldFile, description: `Initialise ${field} with the uniform default setFields applies, instead of a hand-written list`,
          oldValue: content.slice(list.start, list.end),
          newValue: `internalField${list.spacing}uniform ${value};`, expectedContent: content }]
      }
    }
    return { errorClass: 'field-list-length-mismatch',
      description: `A nonuniform initial field list does not hold the number of values its header declares, so OpenFOAM stops at the surplus.${detail}${fix.length ? '' : ' No setFields default is available for this field, so the intended initial values must be supplied.'}`,
      fix }
  }
  // checkMesh fails a wedge mesh outright when the wedge faces are not planar.
  // Six-decimal coordinates are enough to break it, because the small z
  // component then carries only four significant digits.
  // Only the '***' planarity error, never the softer "may not be sufficiently
  // planar" warning, which a mesh that passes checkMesh can also print.
  if (/Wedge patch\s+\S+\s+not planar/.test(log)) {
    const dict = files['system/blockMeshDict']
    const repaired = dict ? repairWedgeCoordinates(dict) : null
    return { errorClass: 'wedge-not-planar',
      description: repaired
        ? 'Wedge coordinates are rounded off the wedge plane. The proposed rewrite puts every point back on the exact plane at full precision, keeping each authored radius and x.'
        : 'A wedge patch is not planar, but the blockMeshDict coordinates do not show a recoverable wedge angle. The intended wedge geometry must be supplied.',
      fix: repaired && dict ? [{ file: 'system/blockMeshDict',
        description: 'Rewrite the wedge vertices and arc points on to the exact wedge plane at 12 significant digits',
        oldValue: dict, newValue: repaired, expectedContent: dict }] : [],
      assumptions: ['Each point keeps its authored radius; only the wedge plane is corrected.'] }
  }
  const bad = /Unknown patchField type\s+"?([\w]+)"?/.exec(log)
  if (bad) {
    const badType = bad[1]!
    const field = /for field\s+"?([\w.]+)"?/.exec(log)?.[1] ??
      /(?:file:|dictionary)\s+[^\n]*\/(?:0|[\d.]+)\/([\w.]+)/.exec(log)?.[1]
    const fieldFile = field ? `0/${field}` : undefined
    const content = fieldFile ? files[fieldFile] : undefined
    // A noSlip replacement is meaningful only for an identified velocity wall,
    // with exactly one offending entry. Do not mutate pressure/scalar/inlet fields.
    let wallPatch: string | undefined
    if (field === 'U' && content) {
      const patches = [...content.matchAll(/([\w.-]+)\s*\{([^{}]*)\}/g)]
      const candidates = patches.filter(match => new RegExp(`\\btype\\s+${badType}\\s*;`).test(match[2]!))
      if (candidates.length === 1) {
        const candidate = candidates[0]![1]!
        const escaped = candidate.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        if (new RegExp(`\\b${escaped}\\s*\\{[^{}]*\\btype\\s+wall\\s*;`).test(files['system/blockMeshDict'] ?? '')) wallPatch = candidate
      }
    }
    const entry = content ? new RegExp(`\\btype\\s+${badType}\\s*;`).exec(content)?.[0] : undefined
    return { errorClass: 'bad-boundary-condition',
      description: wallPatch ? `Unknown velocity boundary type on wall ${wallPatch}. The proposed noSlip condition assumes a stationary impermeable wall; approve only if that is intended.` :
        `Unknown boundary type ${badType}${field ? ` for ${field}` : ''}. Field and patch intent must be confirmed before choosing a boundary condition.`,
      fix: wallPatch && fieldFile && content && entry ? [{ file: fieldFile,
        description: `Use noSlip on identified stationary wall ${wallPatch}`, oldValue: entry, newValue: 'type noSlip;', expectedContent: content }] : [],
      ...(wallPatch ? { assumptions: [`${wallPatch} is a stationary impermeable wall (velocity is zero).`] } : {}) }
  }
  if (/No reference cell found/.test(log)) {
    const algorithms = solution ? [...solution.matchAll(/\b(PIMPLE|SIMPLE|PISO)\s*\{/g)] : []
    const algorithm = algorithms.length === 1 ? algorithms[0] : undefined
    const pressureField = /for field\s+(p_rgh|p)\b/.exec(log)?.[1] ?? 'p'
    return { errorClass: 'missing-pressure-reference',
      description: algorithm ? `The ${pressureField} field needs a gauge reference in the actual ${algorithm[1]} algorithm block. Review the zero-gauge reference.` : 'Pressure reference is missing. The active algorithm block must be identified before applying a reference.',
      fix: algorithm && solution && !/\bpRef(?:Cell|Value)\b/.test(solution) ? [{
        file: 'system/fvSolution', description: `Add cell 0 / zero gauge pressure to ${algorithm[1]}`,
        oldValue: algorithm[0], newValue: algorithm[0] + '\n    pRefCell 0;\n    pRefValue 0;', expectedContent: solution,
      }] : [], assumptions: ['Pressure reference fixes a gauge; it does not establish a physical inlet or outlet pressure.'] }
  }
  const courants = [...log.matchAll(/Courant Number mean:\s*[\d.eE+-]+\s+max:\s*([\d.eE+-]+)/g)]
  const max = Number(courants.at(-1)?.[1])
  if (Number.isFinite(max) && max > 1) {
    return { errorClass: 'high-courant-number', description: `The last reported maximum Courant number is ${max}. Halving deltaT reduces the step size; revalidation is required and this does not guarantee stability.`,
      fix: control && /\bdeltaT\s+[\d.eE+-]+\s*;/.test(control) ? [{ file: 'system/controlDict',
        description: 'Halve the actual positive deltaT and revalidate', oldValue: 'HALVE_DELTA_T', newValue: 'HALVE_DELTA_T', expectedContent: control }] : [] }
  }
  return null
}
