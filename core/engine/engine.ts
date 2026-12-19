/**
 * Which engine runs OpenFOAM commands.
 *
 *  demo   — replays a recorded lid-driven cavity run; no Docker, no OpenFOAM.
 *           Used by preview builds so every phase can be clicked through.
 *  docker — the Foundation 13 container (the original path).
 *  native — ESI OpenFOAM from an installed OpenFOAM.app (gerlero/openfoam-app); see nativeEsi.ts.
 *  rust   — the built-in engine (OpenFOAM Studio Rust solver core) bundled in the app; see rustEngine.ts.
 */

export type EngineKind = 'demo' | 'docker' | 'native' | 'rust'

/** One structured message from the built-in engine (JSON-lines protocol): `type` plus its fields. */
export interface EngineEvent {
  type: string
  [key: string]: unknown
}

export interface CommandOptions {
  command: string
  args: string[]
  caseDir: string
  signal?: AbortSignal
  onLine: (line: string) => void
  /** Structured progress (iteration, residuals, time) from engines that report it. */
  onEvent?: (event: EngineEvent) => void
}

/** Runs one allowlisted OpenFOAM command for a case and resolves to its exit code. */
export type CommandExecutor = (options: CommandOptions) => Promise<number>

export interface EngineInfo {
  kind: EngineKind
  label: string
  detail: string
  /** True when results are recorded data rather than a real solve. */
  simulated: boolean
}

export function resolveEngineKind(env: Record<string, string | undefined>): EngineKind {
  const value = env['OFS_ENGINE']?.trim()
  if (!value) return 'demo'
  if (value === 'demo' || value === 'docker' || value === 'native' || value === 'rust') return value
  throw new Error(`OFS_ENGINE must be "demo", "docker", "native", "rust" or "auto", got "${value}"`)
}

/**
 * OFS_ENGINE=auto (the app's setting) runs the built-in engine and nothing else. If the app
 * does not ship one it says so; it never falls back to an installed OpenFOAM, Docker or the
 * recorded demo. The other names stay as explicit developer overrides.
 */
export function chooseEngine(env: Record<string, string | undefined>, hasRustEngine: () => boolean): EngineKind {
  if (env['OFS_ENGINE']?.trim() === 'auto') {
    if (hasRustEngine()) return 'rust'
    throw new Error('The built-in engine is missing from this install (demo/engine/foam-engine). OpenFOAM Studio runs cases only on its built-in engine and does not fall back to OpenFOAM. Reinstall the app, or for a source checkout build it with scripts/build-engine.sh.')
  }
  return resolveEngineKind(env)
}

export function engineInfo(kind: EngineKind, version?: string): EngineInfo {
  if (kind === 'demo') return { kind, label: 'Demo engine', detail: 'Replays a recorded run. No OpenFOAM is executed.', simulated: true }
  if (kind === 'rust') return { kind, label: `Built-in engine ${version ?? ''}`.trim(), detail: 'Solves inside the app with the OpenFOAM Studio solver (icoFoam, simpleFoam and pimpleFoam laminar or kOmegaSST, laminar interFoam, scalarTransportFoam, potentialFoam, laminar buoyantBoussinesqPimpleFoam). Nothing else to install.', simulated: false }
  if (kind === 'native') return { kind, label: `ESI OpenFOAM ${version ?? ''}`.trim(), detail: 'Runs ESI OpenFOAM natively from OpenFOAM.app on this Mac.', simulated: false }
  return { kind, label: 'Docker · OpenFOAM 13', detail: 'Runs Foundation OpenFOAM 13 in a Docker container.', simulated: false }
}
