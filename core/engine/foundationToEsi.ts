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

const SUPPORTED_MODULES = ['incompressibleFluid'] as const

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

export function translateFoundationCase(caseDir: string): TranslationResult {
  const controlDict = path.join(caseDir, 'system', 'controlDict')
  const control = stripComments(fs.readFileSync(controlDict, 'utf8'))
  const solver = /^\s*solver\s+([A-Za-z0-9_]+)\s*;/m.exec(control)?.[1]
  if (!solver || /^\s*application\s+\w+\s*;/m.test(control)) return { translated: false }
  if (!(SUPPORTED_MODULES as readonly string[]).includes(solver)) {
    throw new Error(`Foundation solver module ${solver} has no ESI translation yet; the native ESI engine runs incompressibleFluid cases (simpleFoam/pimpleFoam).`)
  }

  const steady = isSteady(caseDir)
  const application = steady ? 'simpleFoam' : 'pimpleFoam'
  const notes = [`Translated Foundation solver ${solver} to ESI ${application} for the native engine`]

  rewrite(controlDict, (text) => text.replace(/^(\s*)solver(\s+)[A-Za-z0-9_]+(\s*;)/m, `$1application$2${application}$3`))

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

  const fvSolution = path.join(caseDir, 'system', 'fvSolution')
  if (steady && fs.existsSync(fvSolution)) rewrite(fvSolution, (text) => text.replace(/^PIMPLE(\s*)$/m, 'SIMPLE$1'))

  return { translated: true, application, notes }
}
