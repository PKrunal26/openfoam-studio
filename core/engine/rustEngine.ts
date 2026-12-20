/**
 * Built-in engine: the OpenFOAM Studio Rust solver core, shipped inside the app as one
 * executable (`demo/engine/foam-engine`, built from the private solver repo by
 * scripts/build-engine.sh). Nothing else needs to be installed.
 *
 * The app talks to it through its JSON-lines protocol (one object per stdout line, ending
 * with one `finished`); `log` lines carry OpenFOAM-format text, so the existing residual
 * reader, run evidence and diagnosis keep working. A line `stop` on stdin ends a run after
 * the current step, writing the fields reached.
 *
 * The run pipeline is written in OpenFOAM command names (blockMesh, checkMesh, setFields,
 * foamRun, foamToVTK); rustCommandFor maps them onto engine commands and refuses the rest by name.
 */
import { spawn, spawnSync } from 'child_process'
import fs from 'fs'
import path from 'path'
import readline from 'readline'
import type { CommandExecutor, EngineEvent } from './engine.js'

const BINARY_NAME = process.platform === 'win32' ? 'foam-engine.exe' : 'foam-engine'

/** The engine binary: OFS_RUST_ENGINE, else <app root>/demo/engine/foam-engine; null if neither exists. */
export function findRustEngine(options: { env?: Record<string, string | undefined>; appRoot: string }): string | null {
  const env = options.env ?? process.env
  const override = env['OFS_RUST_ENGINE']?.trim()
  if (override) return fs.existsSync(override) ? override : null
  const bundled = path.join(options.appRoot, 'demo', 'engine', BINARY_NAME)
  return fs.existsSync(bundled) ? bundled : null
}

const RUN_COMMANDS = new Set(['foamRun', 'icoFoam', 'simpleFoam', 'pimpleFoam', 'interFoam', 'scalarTransportFoam', 'potentialFoam', 'buoyantBoussinesqPimpleFoam'])

/** Engine arguments for a pipeline command; throws for commands the engine does not have. */
export function rustCommandFor(command: string, args: string[], caseDir: string): string[] {
  const base = ['-case', caseDir, '--json']
  if (command === 'blockMesh') return ['mesh', ...base]
  if (command === 'checkMesh') return ['check', ...base]
  if (command === 'setFields') return ['setfields', ...base]
  // Function objects (probes, forces, sampling...) only add output; the engine does not run
  // them yet, so it skips them and names them in the log (skippedFunctionObjectsNote) instead
  // of refusing every case that lists one. Source terms, MRF and moving meshes still refuse.
  if (RUN_COMMANDS.has(command)) return ['run', ...base, '-noFunctionObjects']
  if (command === 'foamToVTK') {
    const at = args.indexOf('-fields')
    const fields = at >= 0 ? (args[at + 1] ?? '').replace(/[()]/g, ' ').trim().split(/[\s,]+/).filter(Boolean) : []
    // foamToVTK takes `-time a,b,c`; the engine takes one `-time` per directory.
    const timeAt = args.indexOf('-time')
    const times = timeAt >= 0 ? (args[timeAt + 1] ?? '').split(',').map(t => t.trim()).filter(Boolean).flatMap(t => ['-time', t]) : []
    return [...(fields.length ? ['vtk', ...base, '-fields', fields.join(',')] : ['vtk', ...base]), ...times]
  }
  throw new Error(`${command} is not available in the built-in engine yet. It runs blockMesh meshes with icoFoam, simpleFoam and pimpleFoam (laminar or kOmegaSST), laminar interFoam, scalarTransportFoam, potentialFoam and laminar buoyantBoussinesqPimpleFoam, plus setFields.`)
}

const SKIPPED_FUNCTION_OBJECTS = 'Function objects skipped (-noFunctionObjects):'

/**
 * The plain note for a run whose function objects the engine skipped (its log names them), or
 * null when none were listed.
 */
export function skippedFunctionObjectsNote(lines: string[]): string | null {
  const line = lines.find(l => l.includes(SKIPPED_FUNCTION_OBJECTS))
  const names = line?.split(SKIPPED_FUNCTION_OBJECTS)[1]?.trim()
  if (!names) return null
  return `Function objects in controlDict were not run (the built-in engine does not run them yet): ${names}. The solution itself is unaffected; only their extra output (probes, forces, sampled values and so on) is missing.`
}

/** What the app shows when the built-in engine cannot run a case. Nothing else runs it instead. */
export function engineRefusalMessage(reason: string, when: 'before' | 'during' = 'before'): string {
  const what = when === 'before' ? 'Nothing was run.' : 'The run stopped there.'
  return `The built-in engine can't run this case: ${reason.trim().replace(/\.$/, '')}. ${what} OpenFOAM is not used as a fallback, so change the case to something the engine supports.`
}

/**
 * The engine's own "I don't do that" message from a failed command's output (createRustExecutor
 * turns a failed `finished` into a FOAM FATAL ERROR block), or null for an ordinary failure such
 * as divergence, which stays with diagnosis.
 */
export function engineRefusalIn(lines: string[]): string | null {
  const at = lines.findIndex(line => line.includes('FOAM FATAL ERROR: (foam-engine)'))
  const message = at >= 0 ? lines[at + 1]?.trim() : undefined
  if (!message) return null
  const bc = /(?:^|\/)(0\/[^:\s]+): field '[^']+': patch '([^']+)': unknown boundary condition '([^']+)'; supported: (.+)$/.exec(message)
  if (bc) return `${bc[1]}: patch '${bc[2]}' uses the boundary condition ${bc[3]}, which is not supported by the built-in engine (it has: ${bc[4]})`
  return /\b(?:is|are) not (?:available|supported)\b/i.test(message) ? message : null
}

/**
 * Before a run: can the built-in engine run every pipeline step, and does it accept the case
 * (`foam-engine info` reads controlDict and refuses solvers it does not have)?
 */
export function rustPreflight(binary: string, caseDir: string, commands: string[], options: { solver?: boolean } = {}): { ok: true } | { ok: false; reason: string } {
  for (const command of commands) {
    try { rustCommandFor(command, [], caseDir) } catch (err) { return { ok: false, reason: err instanceof Error ? err.message : String(err) } }
  }
  if (options.solver === false) return { ok: true }
  const out = spawnSync(binary, ['info', '-case', caseDir, '--json'], { encoding: 'utf8', timeout: 15_000 })
  if (out.error) return { ok: false, reason: `the engine could not start (${out.error.message})` }
  for (const line of (out.stdout ?? '').split('\n')) {
    try {
      const event = JSON.parse(line) as { type?: string; status?: string; message?: string | null }
      if (event.type === 'finished' && event.status === 'failed') return { ok: false, reason: event.message || 'the engine refused the case' }
    } catch { /* not JSON */ }
  }
  return { ok: true }
}

/** Engine version via `foam-engine version --json`, or undefined. */
export function rustEngineVersion(binary: string): string | undefined {
  try {
    const out = spawnSync(binary, ['version', '--json'], { encoding: 'utf8', timeout: 5000 })
    for (const line of (out.stdout ?? '').split('\n')) {
      try {
        const o = JSON.parse(line) as { type?: string; engine?: string }
        if (o.type === 'hello' && o.engine) return o.engine
      } catch { /* not JSON */ }
    }
  } catch { /* unavailable */ }
  return undefined
}

/** Run pipeline commands with the bundled engine. Abort asks it to stop, then kills it after `stopGraceMs`. */
export function createRustExecutor(options: { binary: string; stopGraceMs?: number; threads?: number }): CommandExecutor {
  const grace = options.stopGraceMs ?? 5000
  return ({ command, args, caseDir, signal, onLine, onEvent }) => new Promise<number>((resolve, reject) => {
    let engineArgs: string[]
    try { engineArgs = rustCommandFor(command, args, caseDir) } catch (err) { reject(err); return }
    if (engineArgs[0] === 'run' && options.threads && options.threads > 1) engineArgs.push('-threads', String(options.threads))
    if (signal?.aborted) { reject(signal.reason ?? new Error('Aborted')); return }

    const child = spawn(options.binary, engineArgs, { cwd: caseDir, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
    let aborted: unknown = null
    let killTimer: ReturnType<typeof setTimeout> | null = null
    const onAbort = () => {
      aborted = signal?.reason ?? new Error('Aborted')
      try { child.stdin.write('stop\n') } catch { /* already gone */ }
      killTimer = setTimeout(() => { try { child.kill('SIGKILL') } catch { /* already gone */ } }, grace)
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    child.stdin.on('error', () => { /* engine exited before reading stop */ })

    readline.createInterface({ input: child.stdout }).on('line', (raw) => {
      let event: EngineEvent | null = null
      try { event = JSON.parse(raw) as EngineEvent } catch { /* plain text */ }
      if (!event || typeof event.type !== 'string') { onLine(raw); return }
      onEvent?.(event)
      if (event.type === 'log' && typeof event['line'] === 'string') onLine(event['line'])
      else if (event.type === 'finished' && event['status'] === 'failed') {
        onLine('')
        onLine('--> FOAM FATAL ERROR: (foam-engine)')
        onLine(`    ${String(event['message'] ?? 'the engine reported a failure')}`)
      }
    })
    readline.createInterface({ input: child.stderr }).on('line', (line) => onLine(line))
    child.on('error', (err) => { signal?.removeEventListener('abort', onAbort); reject(err) })
    child.on('close', (code, sig) => {
      signal?.removeEventListener('abort', onAbort)
      if (killTimer) clearTimeout(killTimer)
      if (aborted) reject(aborted)
      else resolve(code ?? (sig ? 1 : 0))
    })
  })
}
