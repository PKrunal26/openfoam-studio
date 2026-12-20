/**
 * The run pipeline's commands (blockMesh, checkMesh, setFields, foamRun, foamToVTK) carried out
 * through the engine's API contract instead of one engine process per command.
 *
 * It has the same shape as createRustExecutor, so the run pipeline in demo/server.ts does not
 * change: each command becomes one contract request on a shared `foam-engine serve` process,
 * and the engine's progress comes back as the same OpenFOAM-format lines the residual reader,
 * run checks and diagnosis already read.
 *
 *   blockMesh  → start_run { stage: mesh_only }      (only the mesh stage's lines are shown)
 *   checkMesh  → check_mesh                          (report ends "Mesh OK." / "Failed N mesh checks.")
 *   setFields  → nothing yet: the solve sets starting values first
 *   foamRun    → start_run { stage: solve_only, exportResults: false }
 *   foamToVTK  → export_results { fields }
 *
 * An engine without the contract (built before it) is run through the old protocol instead,
 * once, with `onFallback` told why. OFS_ENGINE_PROTOCOL=1 in server.ts skips the contract.
 */
import path from 'path'
import fs from 'fs'
import type { CommandExecutor, CommandOptions } from './engine.js'
import type { Progress, ReplyFor } from './api/foam-api.js'
import { connectEngine, EngineApiError, EngineUnavailableError, type EngineClient } from './engineClient.js'
import { createRustExecutor, rustCommandFor } from './rustEngine.js'

export interface ContractExecutorOptions {
  binary: string
  threads?: number
  /** Called once if the engine has no contract and the old protocol is used instead. */
  onFallback?: (reason: string) => void
}

/** The project folder for a case: the folder holding `case/`, else the case itself. */
export function projectFolderFor(caseDir: string): string {
  return path.basename(caseDir) === 'case' ? path.dirname(caseDir) : caseDir
}

/** The report the run checks read (meshCheckPassed looks for "Mesh OK."). */
export function meshCheckLines(check: Omit<ReplyFor<'check_mesh'>, 'kind'>): string[] {
  const lines = [
    'Mesh stats',
    `    cells:            ${check.cells}`,
    '',
    `    Max non-orthogonality = ${check.maxNonOrthogonality}`,
    `    Min volume = ${check.minVolume}`,
  ]
  for (const warning of check.warnings) lines.push(`   *${warning}`)
  for (const failure of check.failures) lines.push(`  ***${failure}`)
  lines.push('', check.ok ? 'Mesh OK.' : `Failed ${check.failures.length} mesh checks.`)
  return lines
}

/** The lines createRustExecutor writes for a failed command, so refusal checks and diagnosis read them the same way. */
function failureLines(error: unknown): string[] {
  const message = error instanceof Error ? error.message : String(error)
  const lines = ['', '--> FOAM FATAL ERROR: (foam-engine)', `    ${message}`]
  if (error instanceof EngineApiError && error.hint) lines.push(`    ${error.hint}`)
  return lines
}

/** `-fields '(U p k)'` from the pipeline's foamToVTK arguments, as a list. */
function fieldsFrom(engineArgs: string[]): string[] {
  const at = engineArgs.indexOf('-fields')
  return at >= 0 ? (engineArgs[at + 1] ?? '').split(',').map(f => f.trim()).filter(Boolean) : []
}

export function createContractExecutor(options: ContractExecutorOptions): CommandExecutor {
  let connection: Promise<EngineClient> | null = null
  let legacy: CommandExecutor | null = null
  const connect = (): Promise<EngineClient | null> => {
    if (legacy) return Promise.resolve(null)
    if (!connection) {
      connection = connectEngine(options.binary)
      connection.then(client => { if (!client.alive) connection = null }, () => { /* handled below */ })
    }
    return connection.then(
      client => {
        if (client.alive) return client
        connection = null
        return connect()
      },
      error => {
        connection = null
        if (!(error instanceof EngineUnavailableError) || !fs.existsSync(options.binary)) throw error
        legacy = createRustExecutor({ binary: options.binary, ...(options.threads ? { threads: options.threads } : {}) })
        options.onFallback?.(error.message)
        return null
      },
    )
  }

  return async (command: CommandOptions) => {
    const { caseDir, signal, onLine } = command
    const engineArgs = rustCommandFor(command.command, command.args, caseDir)
    if (signal?.aborted) throw signal.reason ?? new Error('Aborted')
    const client = await connect()
    if (!client) return legacy!(command)
    const project = { folder: projectFolderFor(caseDir) }
    const aborted = () => { if (signal?.aborted) throw signal.reason ?? new Error('Aborted') }

    // Lines from the stages a command owns; the rest belong to other pipeline commands.
    // The solve gets the old engine's header, which diagnosis and the log view expect.
    const linesFrom = (stages: string[]) => {
      let stage = ''
      return (event: Progress) => {
        if (event.event === 'stage_started') stage = event.stage
        else if (event.event === 'log' && stages.includes(stage)) onLine(event.line)
        else if (event.event === 'solve_started') {
          onLine(`Solver : ${event.application}`)
          onLine(`Create mesh: ${event.cells} cells`)
          onLine('')
        }
      }
    }

    try {
      switch (engineArgs[0]) {
        case 'mesh':
          await client.call({ op: 'start_run', project, options: { stage: 'mesh_only' } }, { onProgress: linesFrom(['mesh']), ...(signal ? { signal } : {}) })
          aborted()
          return 0
        case 'check': {
          const check = await client.call({ op: 'check_mesh', project }, signal ? { signal } : {})
          for (const line of meshCheckLines(check)) onLine(line)
          return check.ok ? 0 : 1
        }
        case 'setfields':
          onLine('Starting values from system/setFieldsDict are set when the solve starts.')
          return 0
        case 'run': {
          const run = await client.call({
            op: 'start_run',
            project,
            options: { stage: 'solve_only', exportResults: false, ...(options.threads && options.threads > 1 ? { threads: options.threads } : {}) },
          }, { onProgress: linesFrom(['set_initial_fields', 'solve']), ...(signal ? { signal } : {}) })
          aborted()
          if (run.message) onLine(run.message)
          return 0
        }
        case 'vtk': {
          const exported = await client.call({ op: 'export_results', project, times: [], fields: fieldsFrom(engineArgs) }, {
            onProgress: event => { if (event.event === 'result_ready') onLine(`    Wrote ${event.path}`) },
            ...(signal ? { signal } : {}),
          })
          onLine(`Exported ${exported.times.length} time(s)`)
          return 0
        }
        default:
          throw new Error(`${command.command} is not available in the built-in engine`)
      }
    } catch (error) {
      aborted()
      if (error instanceof EngineApiError) {
        for (const line of failureLines(error)) onLine(line)
        return 1
      }
      throw error
    }
  }
}
