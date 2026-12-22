/**
 * Runs one rendered case through OpenFOAM in Docker and collects a compact,
 * immutable result directory:
 *
 *   result.json        status, timings, mesh size, written times
 *   log.txt            full output of every stage
 *   convergence.json   residual / Courant history (see logParse.ts)
 *   inputs/**          the exact case files that were solved
 *   VTK/**             foamToVTK output for the Results viewer
 *   VTK/derived/**     streamline tracks, traced once here (see derived.ts)
 *
 * Every command goes through core/docker/CommandRunner (allowlist, no network,
 * read-only rootfs, memory/CPU/pid limits). Raw OpenFOAM time directories are
 * discarded after export so a result costs megabytes, not hundreds of them.
 *
 * A case rendered for the Rust engine (forEngine) runs the same stages with
 * the bundled foam-engine executable instead: the case is translated from
 * Foundation to ESI dictionaries, checked by the engine before anything runs,
 * and refused with a plain reason when it needs something the engine does not
 * have yet (snappyHexMesh, the compressible `fluid` module, function objects).
 */
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import type Docker from 'dockerode'
import { runDockerCommand, meshCheckPassed, OPENFOAM_IMAGE } from '../../core/docker/CommandRunner.js'
import { hasFatalSolverLog } from '../../core/run/logSafety.js'
import { atomicWrite } from '../../core/project/files.js'
import { extractFatalMessage, parseCellCount, parseConvergence, parseDatTable, parseTimeLine, thinIndices, type MonitorData } from './logParse.js'
import { streamlineSpec, tracksJson, tracksRelPath, type StreamlineSeed } from './derived.js'
import type { EngineChoice, RenderedCase, Tutorial } from './tutorials.js'
import { createRustExecutor, rustPreflight } from '../../core/engine/rustEngine.js'
import { translateFoundationCase } from '../../core/engine/foundationToEsi.js'
import { rustEngine } from './engines.js'

export type StageName = 'setup' | 'mesh' | 'initialise' | 'solve' | 'export'

export interface StageRecord { name: string; exitCode: number; ms: number }

export interface RunResult {
  hash: string
  tutorialId: string
  status: 'succeeded' | 'failed'
  /** Student-facing explanation when status is "failed". */
  reason?: string
  failedStage?: string
  createdAt: string
  durationMs: number
  /** Absent on results stored before the engine choice existed: those are OpenFOAM. */
  engine?: EngineChoice
  image: string
  stages: StageRecord[]
  cells: number | null
  finalTime: number | null
  /** Solver stopped early because its residual targets were met (steady cases). */
  converged: boolean
  vtkBytes: number
}

export interface PipelineHooks {
  onLine?: (line: string) => void
  onStage?: (stage: StageName) => void
  onProgress?: (fraction: number) => void
}

/** Thrown for outcomes that say nothing about the case itself (never cached). */
export class PipelineInterrupted extends Error {
  constructor(public readonly kind: 'cancelled' | 'error', message: string) { super(message) }
}

const CASE_MOUNT = '/cavity'
const MAX_WORK_BYTES = 600 * 1024 * 1024
const MAX_EXPORT_STEPS = 60
/** Copies of foamToVTK that share out the time steps after a solve. */
const EXPORT_WORKERS = Math.max(1, Math.min(6, Number(process.env['OFS_EXPORT_WORKERS'] ?? 3)))
/** Below this many steps each, workers cost more in container startup than they save. */
const MIN_STEPS_PER_EXPORT_WORKER = 8
const MAX_LOG_BYTES = 8 * 1024 * 1024
/** Ceiling on the stored streamline tracks, so derived geometry cannot dwarf the fields. */
const MAX_DERIVED_BYTES = 24 * 1024 * 1024
/** A tracks.vtk larger than this is from a run that got away; skip it rather than parse it. */
const MAX_TRACKS_BYTES = 64 * 1024 * 1024

function dirSize(dir: string): number {
  let total = 0
  const walk = (current: string) => {
    let entries: fs.Dirent[]
    try { entries = fs.readdirSync(current, { withFileTypes: true }) } catch { return }
    for (const entry of entries) {
      const full = path.join(current, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (entry.isFile()) { try { total += fs.statSync(full).size } catch { /* raced with the solver */ } }
    }
  }
  walk(dir)
  return total
}

function openPermissions(dir: string): void {
  // The solver container may run under a different uid than this process.
  fs.chmodSync(dir, 0o777)
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) openPermissions(full)
    else fs.chmodSync(full, 0o666)
  }
}

function writtenTimes(caseDir: string): { name: string; value: number }[] {
  return fs.readdirSync(caseDir, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && /^\d+(?:\.\d+)?(?:e[-+]?\d+)?$/i.test(entry.name))
    .map(entry => ({ name: entry.name, value: Number(entry.name) }))
    .filter(time => Number.isFinite(time.value))
    .sort((a, b) => a.value - b.value)
}

/**
 * Split the exported time steps into one list per worker.
 *
 * foamToVTK reads one time step and writes ASCII, so several copies working
 * on different steps finish well before one working through all of them:
 * measured 16.0s down to 9.3s on a 61-step run, even inside a two-CPU
 * container, because the work is dominated by I/O rather than CPU. Short runs
 * stay in one piece — a container per worker costs more than they would save.
 */
export function splitForExport<T>(times: T[], workers: number, minPerWorker: number): T[][] {
  const count = Math.max(1, Math.min(workers, Math.floor(times.length / Math.max(1, minPerWorker))))
  if (count <= 1 || times.length === 0) return [times]
  const chunks: T[][] = []
  const per = Math.ceil(times.length / count)
  for (let start = 0; start < times.length; start += per) chunks.push(times.slice(start, start + per))
  return chunks
}

/** At most `max` entries, evenly spread, always keeping the first and last. */
export function thinTimes<T>(times: T[], max: number): T[] {
  if (times.length <= max) return times
  const picked = new Set<number>()
  for (let i = 0; i < max; i++) picked.add(Math.round((i * (times.length - 1)) / (max - 1)))
  return [...picked].sort((a, b) => a - b).map(index => times[index]!)
}

/** Collect the tutorial's monitor plots from postProcessing/<functionObject>/<time>/*.dat. */
function readMonitors(caseDir: string, tutorial: Tutorial): MonitorData[] {
  const tables = new Map<string, Record<string, number[]>>()
  const table = (name: string): Record<string, number[]> => {
    const cached = tables.get(name)
    if (cached) return cached
    let parsed: Record<string, number[]> = {}
    try {
      const root = path.join(caseDir, 'postProcessing', name)
      for (const timeDir of fs.readdirSync(root).sort()) {
        const file = fs.readdirSync(path.join(root, timeDir)).find(entry => entry.endsWith('.dat'))
        if (!file) continue
        const full = path.join(root, timeDir, file)
        if (fs.statSync(full).size <= 32 * 1024 * 1024) parsed = parseDatTable(fs.readFileSync(full, 'utf8'))
        break
      }
    } catch { /* the function object wrote nothing */ }
    tables.set(name, parsed)
    return parsed
  }
  const monitors: MonitorData[] = []
  for (const def of tutorial.def.monitors ?? []) {
    const first = table(def.series[0]!.file)
    const times = first['Time'] ?? []
    if (!times.length) continue
    const keep = thinIndices(times.length, 1200)
    monitors.push({
      title: def.title, yLabel: def.yLabel ?? '', times: keep.map(i => times[i]!),
      series: def.series.map(series => {
        const column = table(series.file)[series.column]
        return { label: series.label, values: keep.map(i => { const value = column?.[i]; return value !== undefined && Number.isFinite(value) ? value : null }) }
      }),
    })
  }
  return monitors
}

function containerUser(): string | undefined {
  const uid = process.getuid?.()
  const gid = process.getgid?.()
  return uid !== undefined && gid !== undefined && uid !== 0 ? `${uid}:${gid}` : undefined
}

export async function runPipeline(options: {
  docker: Docker
  tutorial: Tutorial
  rendered: RenderedCase
  workDir: string
  resultDir: string
  signal: AbortSignal
  jobId: string
  hooks?: PipelineHooks
}): Promise<RunResult> {
  const { docker, tutorial, rendered, workDir, resultDir, hooks } = options
  const started = Date.now()
  const caseDir = path.join(workDir, 'case')
  fs.rmSync(workDir, { recursive: true, force: true })
  for (const [relPath, content] of rendered.files) {
    const target = path.join(caseDir, ...relPath.split('/'))
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, content)
  }
  for (const [relPath, data] of rendered.assets) {
    const target = path.join(caseDir, ...relPath.split('/'))
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, data)
  }
  openPermissions(caseDir)

  const limit = AbortSignal.timeout(tutorial.def.run.maxWallSeconds * 1000)
  const oversize = new AbortController()
  const signal = AbortSignal.any([options.signal, limit, oversize.signal])
  const sizeGuard = setInterval(() => {
    if (dirSize(workDir) > MAX_WORK_BYTES) oversize.abort()
  }, 3000)
  sizeGuard.unref()

  const logParts: string[] = []
  let logBytes = 0
  /** relPath under VTK/ (already gzipped) → bytes, written by finish(). */
  const derivedFiles = new Map<string, Buffer>()
  // Only the solver's own output feeds the convergence history: blockMesh and
  // foamToVTK print "Time =" lines too.
  const solverLines: string[] = []
  const stages: StageRecord[] = []
  const emit = (line: string) => {
    if (logBytes < MAX_LOG_BYTES) { logParts.push(line); logBytes += line.length + 1 }
    hooks?.onLine?.(line)
  }
  const user = containerUser()
  const engine: EngineChoice = rendered.engine ?? 'openfoam'
  if (engine === 'rust' && !rustEngine) throw new PipelineInterrupted('error', 'The Rust engine is not installed on this server')
  const rust = engine === 'rust' ? createRustExecutor({ binary: rustEngine!.binary }) : null

  /** Returns the exit code and that stage's own output. */
  const stage = async (name: string, command: string, args: string[], onLine?: (line: string) => void, stageOptions?: { quiet?: boolean }) => {
    const t0 = Date.now()
    const own: string[] = []
    const header = `\n──── ${name} ────  $ ${command} ${args.filter(a => a !== '-case' && a !== CASE_MOUNT).join(' ')}`.trimEnd()
    // Workers that run alongside each other hold their output until they are
    // done, so the log reads as blocks instead of three streams interleaved.
    if (!stageOptions?.quiet) emit(header)
    const lineSink = (line: string) => { own.push(line); if (!stageOptions?.quiet) emit(line); onLine?.(line) }
    const exitCode = rust
      ? await rust({ command, args, caseDir, signal, onLine: lineSink })
      : await runDockerCommand(docker, {
        command, args: ['-case', CASE_MOUNT, ...args.filter(a => a !== '-case' && a !== CASE_MOUNT)], caseDir, signal,
        timeoutMs: tutorial.def.run.maxWallSeconds * 1000 + 30_000, jobId: options.jobId, ...(user ? { user } : {}),
        onLine: lineSink,
      })
    if (stageOptions?.quiet) { emit(header); for (const line of own) emit(line) }
    stages.push({ name, exitCode, ms: Date.now() - t0 })
    return { exitCode, text: own.join('\n') }
  }

  /**
   * Trace streamlines on the cells the solver used, once, here.
   *
   * Never fatal: a run with no tracks is still a complete result, and the
   * viewer falls back to tracing in the browser.
   */
  const traceStreamlines = async (seed: StreamlineSeed, times: { name: string }[]): Promise<void> => {
    const spec = streamlineSpec(seed)
    const traced = await stage('Streamlines', 'postProcess', [
      '-noFunctionObjects', '-func', spec,
      ...(times.length ? ['-time', times.map(time => time.name).join(',')] : []),
    ], undefined, { quiet: true })
    if (traced.exitCode !== 0) {
      emit('\nStreamlines were not traced for this run; the viewer will trace them in the browser instead.')
      return
    }
    const root = path.join(caseDir, 'postProcessing')
    let bytes = 0
    let steps = 0
    collect:
    for (const funcDir of fs.readdirSync(root, { withFileTypes: true })) {
      // postProcessing also holds the tutorial's monitor output; the function
      // object names its own directory after the spec it was given.
      if (!funcDir.isDirectory() || !/^streamlines(Line|Patch)\(/.test(funcDir.name)) continue
      for (const timeDir of fs.readdirSync(path.join(root, funcDir.name)).sort()) {
        const file = path.join(root, funcDir.name, timeDir, 'tracks.vtk')
        let packed: Buffer
        try {
          if (fs.statSync(file).size > MAX_TRACKS_BYTES) continue
          packed = zlib.gzipSync(Buffer.from(tracksJson(fs.readFileSync(file, 'utf8'))), { level: 6 })
        } catch { continue }
        if (bytes + packed.length > MAX_DERIVED_BYTES) break collect
        bytes += packed.length
        steps++
        derivedFiles.set(`${tracksRelPath(timeDir)}.gz`, packed)
      }
    }
    emit(`Traced streamlines for ${steps} time ${steps === 1 ? 'step' : 'steps'} (${(bytes / 1024).toFixed(0)} kB stored).`)
  }

  const base: Omit<RunResult, 'status'> = {
    hash: rendered.hash, tutorialId: tutorial.def.id, createdAt: new Date().toISOString(), durationMs: 0,
    engine, image: rust ? `foam-engine ${rustEngine!.version} (build ${rustEngine!.build})` : OPENFOAM_IMAGE, stages, cells: null, finalTime: null, converged: false, vtkBytes: 0,
  }
  const finish = (result: RunResult): RunResult => {
    result.durationMs = Date.now() - started
    const log = logParts.join('\n') + '\n'
    fs.rmSync(resultDir, { recursive: true, force: true })
    fs.mkdirSync(resultDir, { recursive: true })
    for (const [relPath, content] of rendered.files) {
      const target = path.join(resultDir, 'inputs', ...relPath.split('/'))
      fs.mkdirSync(path.dirname(target), { recursive: true })
      fs.writeFileSync(target, content)
    }
    fs.writeFileSync(path.join(resultDir, 'log.txt'), log)
    fs.writeFileSync(path.join(resultDir, 'convergence.json'), JSON.stringify(parseConvergence(solverLines.join('\n'))))
    fs.writeFileSync(path.join(resultDir, 'monitors.json'), JSON.stringify(readMonitors(caseDir, tutorial)))
    const vtk = path.join(caseDir, 'VTK')
    if (result.status === 'succeeded' && fs.existsSync(vtk)) {
      // ASCII VTK compresses about 5x; results are stored and served gzipped.
      const copy = (from: string, to: string) => {
        fs.mkdirSync(to, { recursive: true })
        for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
          if (entry.isDirectory()) copy(path.join(from, entry.name), path.join(to, entry.name))
          else if (entry.isFile()) fs.writeFileSync(path.join(to, `${entry.name}.gz`), zlib.gzipSync(fs.readFileSync(path.join(from, entry.name)), { level: 6 }))
        }
      }
      copy(vtk, path.join(resultDir, 'VTK'))
      for (const [relPath, content] of derivedFiles) {
        const target = path.join(resultDir, 'VTK', ...relPath.split('/'))
        fs.mkdirSync(path.dirname(target), { recursive: true })
        fs.writeFileSync(target, content)
      }
      result.vtkBytes = dirSize(path.join(resultDir, 'VTK'))
    }
    // result.json is written last: its presence marks the directory complete.
    atomicWrite(path.join(resultDir, 'result.json'), JSON.stringify(result, null, 2))
    return result
  }
  const failed = (failedStage: string, reason: string): RunResult =>
    finish({ ...base, status: 'failed', failedStage, reason })

  try {
    if (rust) {
      hooks?.onStage?.('setup')
      const refusal = prepareRustCase(caseDir, rendered, emit)
      if (refusal) return failed('setup', refusal)
    }
    hooks?.onStage?.('mesh')
    const mesh = await stage('Mesh generation', 'blockMesh', [])
    if (mesh.exitCode !== 0) {
      return failed('mesh', extractFatalMessage(mesh.text) ?? 'blockMesh could not build the mesh from system/blockMeshDict.')
    }
    // A case with surface geometry meshes in three passes: a background grid
    // from blockMesh, feature edges from the surface, then snappyHexMesh
    // cutting the geometry into the grid and snapping to it.
    if (rendered.files.has('system/snappyHexMeshDict')) {
      if (rendered.files.has('system/surfaceFeaturesDict')) {
        const features = await stage('Surface features', 'surfaceFeatures', [])
        if (features.exitCode !== 0) {
          return failed('mesh', extractFatalMessage(features.text) ?? 'surfaceFeatures could not read the case geometry.')
        }
      }
      const snappy = await stage('Mesh refinement', 'snappyHexMesh', ['-overwrite'])
      if (snappy.exitCode !== 0) {
        return failed('mesh', extractFatalMessage(snappy.text) ?? 'snappyHexMesh could not fit the mesh to the geometry.')
      }
    }

    const check = await stage('Mesh check', 'checkMesh', [])
    base.cells = parseCellCount(check.text)
    if (!meshCheckPassed(check.exitCode, check.text)) {
      return failed('mesh', extractFatalMessage(check.text) ?? 'checkMesh reported mesh quality failures. See the log for the failed checks.')
    }

    if (rendered.files.has('system/setFieldsDict')) {
      hooks?.onStage?.('initialise')
      const init = await stage('Field initialisation', 'setFields', [])
      if (init.exitCode !== 0) {
        return failed('initialise', extractFatalMessage(init.text) ?? 'setFields could not initialise the fields.')
      }
    }

    hooks?.onStage?.('solve')
    const solve = await stage('Solver', 'foamRun', [], line => {
      solverLines.push(line)
      const time = parseTimeLine(line)
      if (time === null) return
      base.finalTime = time
      if (rendered.endTime > 0) hooks?.onProgress?.(Math.min(1, Math.max(0, time / rendered.endTime)))
    })
    const ended = /^\s*End\s*$/m.test(solve.text)
    if (solve.exitCode !== 0 || hasFatalSolverLog(solve.text) || !ended || base.finalTime === null) {
      return failed('solve', extractFatalMessage(solve.text)
        ?? (solve.exitCode !== 0 ? `The solver stopped with exit code ${solve.exitCode}.` : 'The solver did not finish cleanly.'))
    }
    base.converged = /solution converged in/i.test(solve.text)
    if (rust && tutorial.def.monitors?.length) {
      emit(`\nNo ${tutorial.def.monitors.map(monitor => monitor.title.toLowerCase()).join(' or ')} plot for this run: it comes from OpenFOAM function objects, which the OpenFOAM Studio engine does not run yet. The flow solution itself is complete.`)
    }

    hooks?.onStage?.('export')
    const skipInitial = tutorial.def.run.steady || tutorial.def.run.skipInitial === true
    const times = writtenTimes(caseDir).filter(time => !skipInitial || time.value > 0)
    const selected = thinTimes(times, MAX_EXPORT_STEPS)
    const exportArgs = (chunk: { name: string }[] | null): string[] => [
      '-ascii', '-useTimeName', ...(skipInitial ? ['-noZero'] : []),
      '-fields', `(${tutorial.def.run.fields.join(' ')})`,
      ...(chunk ? ['-time', chunk.map(time => time.name).join(',')] : []),
    ]
    const chunks = splitForExport(selected, EXPORT_WORKERS, MIN_STEPS_PER_EXPORT_WORKER)
    let exported: { exitCode: number; text: string }
    if (chunks.length > 1) {
      // Each worker writes its own time steps into the same VTK directory, so
      // they never touch the same file. Output is collected rather than
      // streamed, to keep the three logs from interleaving line by line.
      const results = await Promise.all(chunks.map((chunk, index) =>
        stage(`Result export ${index + 1}/${chunks.length}`, 'foamToVTK', exportArgs(chunk), undefined, { quiet: true })))
      const failedWorker = results.find(result => result.exitCode !== 0)
      exported = failedWorker ?? { exitCode: 0, text: results.map(result => result.text).join('\n') }
    } else {
      // The engine exports every time directory unless told which, the initial one included.
      const only = rust || selected.length < times.length ? selected : null
      exported = await stage('Result export', 'foamToVTK', exportArgs(only))
    }
    if (exported.exitCode !== 0 || !fs.existsSync(path.join(caseDir, 'VTK'))) {
      return failed('export', extractFatalMessage(exported.text) ?? 'foamToVTK could not export the results.')
    }

    const seed = tutorial.def.results.streamlines
    if (seed && rust) emit('\nStreamlines are traced in the browser for runs on the OpenFOAM Studio engine.')
    if (seed && !rust) {
      try { await traceStreamlines(seed, selected) }
      catch (error) {
        if (signal.aborted) throw error
        emit(`\nStreamlines were not traced for this run: ${(error as Error).message}`)
      }
    }
    return finish({ ...base, status: 'succeeded' })
  } catch (error) {
    if (limit.aborted) {
      const minutes = Math.round(tutorial.def.run.maxWallSeconds / 60)
      emit(`\nStopped: the run exceeded this tutorial's ${minutes} minute compute limit.`)
      return failed('solve', `The run exceeded this tutorial's ${minutes} minute compute limit. Use a coarser mesh, a larger time step or a shorter end time.`)
    }
    if (oversize.signal.aborted) {
      emit('\nStopped: the run wrote more output than the classroom allows.')
      return failed('solve', 'The run wrote too much data. Increase the write interval so fewer time steps are saved.')
    }
    if (options.signal.aborted) throw new PipelineInterrupted('cancelled', 'Run cancelled')
    throw new PipelineInterrupted('error', (error as Error).message || 'Docker execution failed')
  } finally {
    clearInterval(sizeGuard)
    fs.rmSync(workDir, { recursive: true, force: true })
  }
}

/** Pipeline commands a case needs, in OpenFOAM's names (what rustPreflight checks). */
function commandsFor(rendered: RenderedCase): string[] {
  const commands = ['blockMesh']
  if (rendered.files.has('system/snappyHexMeshDict')) {
    if (rendered.files.has('system/surfaceFeaturesDict')) commands.push('surfaceFeatures')
    commands.push('snappyHexMesh')
  }
  commands.push('checkMesh')
  if (rendered.files.has('system/setFieldsDict')) commands.push('setFields')
  commands.push('foamRun', 'foamToVTK')
  return commands
}

/**
 * What in a case the engine cannot do yet, read from the rendered files alone
 * (no engine process), or null. The form shows this as soon as a student picks
 * the engine, so a case it cannot run never costs them a run.
 */
export function rustCaseGap(rendered: RenderedCase): string | null {
  const strip = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
  const control = strip(rendered.files.get('system/controlDict') ?? '')
  const module = /^\s*solver\s+(\w+)\s*;/m.exec(control)?.[1]
  if (module === 'fluid' || module === 'multicomponentFluid') return 'it uses OpenFOAM\'s compressible heat-transfer solver (the "fluid" module), and the engine has no compressible solver yet'
  if (module && module !== 'incompressibleFluid' && module !== 'incompressibleVoF') return `it uses the OpenFOAM solver module "${module}", which the engine does not have yet`
  const turbulence = turbulenceGap(strip(rendered.files.get('constant/momentumTransport') ?? ''))
  if (turbulence) return turbulence
  if (rendered.files.has('system/snappyHexMeshDict')) return 'it meshes around surface geometry with snappyHexMesh, and the engine only builds blockMesh meshes so far'
  const edges = /\bedges\s*\(([\s\S]*?)\)\s*;/.exec(strip(rendered.files.get('system/blockMeshDict') ?? ''))?.[1] ?? ''
  if (/\b(arc|spline|polyLine|BSpline|projectCurve)\b/.test(edges)) return 'its mesh has curved block edges (arcs), and the engine\'s mesher only builds straight-edged blocks so far'
  return null
}

/** RAS models the engine has (foam-turbulence `create`), by their OpenFOAM names. */
const RUST_RAS_MODELS = new Set(['kEpsilon', 'kOmegaSST'])

/** The turbulence setting of a comment-free momentumTransport the engine does not have, or null. */
function turbulenceGap(momentumTransport: string): string | null {
  const type = /^\s*simulationType\s+(\w+)\s*;/m.exec(momentumTransport)?.[1]
  if (!type || type === 'laminar') return null
  const have = 'the engine has standard k-epsilon and k-omega SST so far'
  if (type !== 'RAS') return `it uses ${type} turbulence, and ${have}`
  const model = /\bRAS\s*\{[^{}]*?\b(?:model|RASModel)\s+(\w+)\s*;/.exec(momentumTransport)?.[1]
  return model && !RUST_RAS_MODELS.has(model) ? `it uses the ${model} turbulence model, and ${have}` : null
}

/** Student-facing reason a case cannot run on the engine. */
function rustRefusal(reason: string): string {
  return `The OpenFOAM Studio engine can't run this case yet: ${reason.trim().replace(/\.$/, '')}. Nothing was run. Switch the engine to OpenFOAM 13 to run it.`
}

/**
 * Translate the work copy from Foundation (OpenFOAM 13) to the ESI dictionaries
 * the engine reads, then ask the engine whether it can run every stage.
 * Returns the refusal, or null when the case is good to go.
 */
function prepareRustCase(caseDir: string, rendered: RenderedCase, emit: (line: string) => void): string | null {
  emit('\n──── Engine setup ────')
  try {
    const translation = translateFoundationCase(caseDir)
    if (translation.translated) for (const note of translation.notes) emit(note)
  } catch (error) {
    const message = (error as Error).message
    emit(message)
    if (/solver module fluid\b/.test(message)) {
      return rustRefusal('it uses OpenFOAM\'s compressible heat-transfer solver (the "fluid" module), and the engine has no compressible solver yet')
    }
    return rustRefusal(message)
  }
  const known = rustCaseGap(rendered)
  if (known) return rustRefusal(known)
  // The engine reads the files it is given; make them readable whatever the uid.
  openPermissions(caseDir)
  const check = rustPreflight(rustEngine!.binary, caseDir, commandsFor(rendered))
  if (!check.ok) {
    emit(check.reason)
    const reason = /snappyHexMesh|surfaceFeatures/.test(check.reason)
      ? 'it meshes around surface geometry with snappyHexMesh, and the engine only builds blockMesh meshes so far'
      : check.reason
    return rustRefusal(reason)
  }
  emit(`foam-engine ${rustEngine!.version} (build ${rustEngine!.build}) accepted the case.`)
  return null
}
