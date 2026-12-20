/**
 * Engines a classroom run can use.
 *
 *  openfoam — Foundation OpenFOAM 13 in Docker (always offered).
 *  rust     — the OpenFOAM Studio Rust engine, one executable built from the
 *             private solver repository. It is never committed here: the
 *             server looks for it at OFS_RUST_ENGINE, else
 *             classroom/engine/foam-engine, and offers the choice only when
 *             it is there.
 */
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { rustEngineVersion } from '../../core/engine/rustEngine.js'
import { APP_ROOT } from './config.js'
import type { EngineChoice } from './tutorials.js'

export interface RustEngineInfo {
  binary: string
  version: string
  /** First 12 hex of the binary's SHA-256: results are tied to this exact build. */
  build: string
}

function detectRustEngine(): RustEngineInfo | null {
  const override = process.env['OFS_RUST_ENGINE']?.trim()
  const binary = override || path.join(APP_ROOT, 'classroom', 'engine', process.platform === 'win32' ? 'foam-engine.exe' : 'foam-engine')
  try {
    if (!fs.statSync(binary).isFile()) return null
  } catch { return null }
  const version = rustEngineVersion(binary)
  if (!version) {
    console.warn(`[engine] ${binary} exists but did not answer "version"; the Rust engine is off.`)
    return null
  }
  const build = createHash('sha256').update(fs.readFileSync(binary)).digest('hex').slice(0, 12)
  return { binary, version, build }
}

export const rustEngine: RustEngineInfo | null = detectRustEngine()

export interface EngineOption {
  id: EngineChoice
  label: string
  detail: string
  available: boolean
}

export function engineOptions(): EngineOption[] {
  return [
    { id: 'openfoam', label: 'OpenFOAM 13', detail: 'Foundation OpenFOAM 13, run in a container.', available: true },
    {
      id: 'rust', label: 'OpenFOAM Studio engine',
      detail: rustEngine
        ? `Our own solver, written in Rust (v${rustEngine.version}). Runs incompressible flow (laminar, k-epsilon, k-omega SST) and laminar two-phase flow. No OpenFOAM involved.`
        : 'Not installed on this server.',
      available: rustEngine !== null,
    },
  ]
}

export function engineLabel(engine: EngineChoice): string {
  return engine === 'rust' ? 'OpenFOAM Studio engine' : 'OpenFOAM 13'
}
