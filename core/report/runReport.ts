/**
 * Run report (phase 6): one self-contained HTML page per run with the setup,
 * the run's checks, final residuals and force coefficients. Opens in any
 * browser and prints cleanly; no scripts, no external files.
 */
import { reynoldsNumber, scenarioById, type CaseModel } from '../caseModel/caseModel.js'

export interface ReportRun {
  id: string
  startedAt: string
  finishedAt?: string
  status: string
  exits: { cmd: string; code: number }[]
  image?: string
  errorMessage?: string
  validation?: { meshChecked: boolean; solverCompleted: boolean; finiteFields: boolean; finalTime?: number | null; requestedEndTime?: number | null; warnings?: string[] }
}

/** The last row of a forceCoeffs coefficient.dat, keyed by its header names. */
export function parseForceCoeffs(text: string): { time: number; values: Record<string, number> } | null {
  const lines = text.split(/\r?\n/)
  const header = [...lines].reverse().find((l) => /^#\s*Time\b/.test(l))
  const last = [...lines].reverse().find((l) => l.trim() && !l.startsWith('#'))
  if (!header || !last) return null
  const names = header.replace(/^#/, '').trim().split(/\s+/)
  const cells = last.trim().split(/\s+/).map(Number)
  if (cells.some((n) => !Number.isFinite(n))) return null
  const values: Record<string, number> = {}
  names.slice(1).forEach((name, i) => { if (i + 1 < cells.length) values[name] = cells[i + 1]! })
  return { time: cells[0]!, values }
}

/** Last initial residual of each solved field. */
export function finalResiduals(log: string): Record<string, number> {
  const out: Record<string, number> = {}
  for (const m of log.matchAll(/Solving for (\w+(?:\.\w+)?), Initial residual = ([-\d.eE+]+)/g)) out[m[1]!] = Number(m[2])
  return out
}

const esc = (v: unknown) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const sci = (n: number) => (Math.abs(n) >= 0.01 && Math.abs(n) < 1e4 ? Number(n.toPrecision(4)).toString() : n.toExponential(1))
const row = (label: string, value: unknown, unit = '') => `<tr><th>${esc(label)}</th><td>${esc(value)}${unit ? ` <span class="u">${esc(unit)}</span>` : ''}</td></tr>`
const yes = (b: boolean | undefined) => (b ? 'Yes' : 'No')

export function buildRunReport(input: { projectName: string; model: CaseModel; run: ReportRun; log: string; forceCoeffs?: string }): string {
  const { projectName, model, run, log } = input
  const re = reynoldsNumber(model)
  const coeffs = input.forceCoeffs ? parseForceCoeffs(input.forceCoeffs) : null
  const residuals = finalResiduals(log)
  const seconds = run.finishedAt ? Math.round((Date.parse(run.finishedAt) - Date.parse(run.startedAt)) / 100) / 10 : null
  const v = run.validation
  const scalar = model.physics.scalar

  const setup = [
    row('Scenario', scenarioById(model.scenario)?.title ?? model.scenario),
    row('Fluid', `${model.fluid.name}, ρ ${sci(model.fluid.density)}, ν ${sci(model.fluid.kinematicViscosity)}`, 'kg/m³, m²/s'),
    row('Speed', sci(model.flow.speed), 'm/s'),
    row('Reference length', sci(model.flow.referenceLength), 'm'),
    row('Reynolds number', Number.isFinite(re) ? Math.round(re).toLocaleString('en-US') : '—'),
    row('Flow', `${model.physics.turbulence === 'laminar' ? 'Laminar' : 'Turbulent, k-ω SST'}, ${model.physics.timeMode}`),
    row('Mesh', model.mesh.fineness),
    row('Parts', model.geometry.parts.filter((p) => !p.hole).map((p) => p.name).join(', ') || '—'),
    ...(scalar ? [row(scalar.kind === 'heat' ? 'Heat' : 'Dye', scalar.kind === 'heat' ? `parts ${scalar.source} °C in ${scalar.ambient} °C flow` : 'released from the parts')] : []),
  ].join('')

  const checks = [
    row('Status', run.status),
    row('Mesh checked', yes(v?.meshChecked)),
    row('Solver completed', yes(v?.solverCompleted)),
    row('Fields finite', yes(v?.finiteFields)),
    row('Final time', v?.finalTime ?? '—', v?.requestedEndTime != null ? `of ${v.requestedEndTime}` : ''),
    row('Engine', run.image ?? '—'),
    row('Wall time', seconds ?? '—', seconds != null ? 's' : ''),
    row('Steps', run.exits.map((e) => `${e.cmd} ${e.code === 0 ? '✓' : `exit ${e.code}`}`).join(' · ')),
  ].join('')

  const forces = coeffs ? [
    row('Drag coefficient Cd', sci(coeffs.values['Cd'] ?? NaN)),
    row('Lift coefficient Cl', sci(coeffs.values['Cl'] ?? NaN)),
    ...(coeffs.values['Cs'] != null ? [row('Side force Cs', sci(coeffs.values['Cs']))] : []),
    row('At iteration', coeffs.time),
  ].join('') : ''

  const resid = Object.entries(residuals).map(([f, r]) => row(f, sci(r))).join('')
  const notes = [...(run.errorMessage ? [run.errorMessage] : []), ...(v?.warnings ?? [])]

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>${esc(projectName)} · run ${esc(run.id)}</title>
<style>
body{font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#16181d;max-width:760px;margin:40px auto;padding:0 24px}
h1{font-size:28px;margin:4px 0 2px}h2{font:600 11px/1 ui-monospace,Menlo,monospace;letter-spacing:.08em;text-transform:uppercase;color:#6b7079;margin:32px 0 8px}
.eyebrow{font:11px ui-monospace,Menlo,monospace;letter-spacing:.08em;text-transform:uppercase;color:#6b7079}
table{width:100%;border-collapse:collapse;border-top:1px solid #e3e5e8}th,td{text-align:left;padding:7px 0;border-bottom:1px solid #e3e5e8;vertical-align:top}
th{font-weight:400;color:#4a4f57;width:42%}td{font-family:ui-monospace,Menlo,monospace;font-size:13.5px}.u{color:#8a8f98}
.note{background:#fff7e6;padding:10px 12px;margin-top:8px;font-size:13.5px}footer{margin-top:40px;color:#8a8f98;font-size:12.5px}
</style></head><body>
<p class="eyebrow">OpenFOAM Studio · run report</p>
<h1>${esc(projectName)}</h1>
<p class="eyebrow">Run ${esc(run.id)} · ${esc(run.startedAt)}</p>
<h2>Setup</h2><table>${setup}</table>
<h2>Run checks</h2><table>${checks}</table>
${forces ? `<h2>Forces on the parts</h2><table>${forces}</table>` : ''}
${resid ? `<h2>Final residuals</h2><table>${resid}</table>` : ''}
${notes.map((n) => `<p class="note">${esc(n)}</p>`).join('')}
<footer>Checks show the run finished with finite fields. They do not validate the physics: compare with measurements or published data before relying on these numbers.</footer>
</body></html>
`
}
