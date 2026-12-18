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

const RUN_COMMANDS = new Set(['foamRun', 'icoFoam', 'simpleFoam', 'pimpleFoam', 'interFoam'])

/** Engine arguments for a pipeline command; throws for commands the engine does not have. */
export function rustCommandFor(command: string, args: string[], caseDir: string): string[] {
  const base = ['-case', caseDir, '--json']
  if (command === 'blockMesh') return ['mesh', ...base]
  if (command === 'checkMesh') return ['check', ...base]
  if (command === 'setFields') return ['setfields', ...base]
  if (RUN_COMMANDS.has(command)) return ['run', ...base]
  if (command === 'foamToVTK') {
    const at = args.indexOf('-fields')
    const fields = at >= 0 ? (args[at + 1] ?? '').replace(/[()]/g, ' ').trim().split(/[\s,]+/).filter(Boolean) : []
    return fields.length ? ['vtk', ...base, '-fields', fields.join(',')] : ['vtk', ...base]
  }
  throw new Error(`${command} is not available in the built-in engine yet. It runs blockMesh meshes with icoFoam, simpleFoam (laminar or kOmegaSST), laminar pimpleFoam and laminar interFoam, plus setFields.`)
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
