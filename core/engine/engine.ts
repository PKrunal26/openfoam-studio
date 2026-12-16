/**
 * Which engine runs OpenFOAM commands.
 *
 *  demo   — replays a recorded lid-driven cavity run; no Docker, no OpenFOAM.
 *           Used by preview builds so every phase can be clicked through.
 *  docker — the Foundation 13 container (the original path).
 *  (native ESI OpenFOAM arrives in phase 2.)
 */

export type EngineKind = 'demo' | 'docker'

export interface CommandOptions {
  command: string
  args: string[]
  caseDir: string
  signal?: AbortSignal
  onLine: (line: string) => void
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
  if (value === 'demo' || value === 'docker') return value
  throw new Error(`OFS_ENGINE must be "demo" or "docker", got "${value}"`)
}

export function engineInfo(kind: EngineKind): EngineInfo {
  return kind === 'demo'
    ? { kind, label: 'Demo engine', detail: 'Replays a recorded run. No OpenFOAM is executed.', simulated: true }
    : { kind, label: 'Docker · OpenFOAM 13', detail: 'Runs Foundation OpenFOAM 13 in a Docker container.', simulated: false }
}
