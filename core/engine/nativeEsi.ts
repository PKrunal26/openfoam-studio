/**
 * Native ESI OpenFOAM engine (phase 2): runs commands through an installed
 * OpenFOAM.app from gerlero/openfoam-app. The app keeps OpenFOAM in a
 * case-sensitive read-only disk image; its `Contents/Resources/etc/openfoam`
 * launcher mounts that image, sets the OpenFOAM environment and runs the
 * command it is given. No Docker, no shell exposed to the agent: only the
 * allowlisted commands below can run, as argument vectors, never through a shell.
 */
import { spawn } from 'child_process'
import crypto from 'crypto'
import fs from 'fs'
import os from 'os'
import path from 'path'
import readline from 'readline'
import type { CommandExecutor } from './engine.js'

export interface OpenFoamApp {
  appPath: string
  /** e.g. "v2606"; "custom" when OFS_OPENFOAM_APP names an app without a version. */
  version: string
  launcher: string
}

const APP_NAME = /^OpenFOAM-(v\d{4})\.app$/

function launcherOf(appPath: string): string {
  return path.join(appPath, 'Contents', 'Resources', 'etc', 'openfoam')
}

/** The newest OpenFOAM-vNNNN.app in the usual folders, or the one OFS_OPENFOAM_APP names. */
export function findOpenFoamApp(options: { env?: Record<string, string | undefined>; searchDirs?: string[] } = {}): OpenFoamApp | null {
  const env = options.env ?? process.env
  const override = env['OFS_OPENFOAM_APP']?.trim()
  if (override) {
    if (!fs.existsSync(launcherOf(override))) return null
    return { appPath: override, version: APP_NAME.exec(path.basename(override))?.[1] ?? 'custom', launcher: launcherOf(override) }
  }
  const dirs = options.searchDirs ?? ['/Applications', path.join(os.homedir(), 'Applications')]
  let best: OpenFoamApp | null = null
  for (const dir of dirs) {
    let names: string[]
    try { names = fs.readdirSync(dir) } catch { continue }
    for (const name of names) {
      const version = APP_NAME.exec(name)?.[1]
      if (!version) continue
      const appPath = path.join(dir, name)
      if (!fs.existsSync(launcherOf(appPath))) continue
      if (!best || version > best.version) best = { appPath, version, launcher: launcherOf(appPath) }
    }
  }
  return best
}

/** Commands the native engine may run. `foamRun` stands for the case's own solver. */
const ALLOWED_COMMANDS = new Set(['blockMesh', 'checkMesh', 'setFields', 'foamToVTK', 'snappyHexMesh', 'surfaceFeatureExtract'])
const ALLOWED_SOLVERS = new Set(['icoFoam', 'simpleFoam', 'pimpleFoam', 'pisoFoam', 'interFoam'])

function controlDictApplication(caseDir: string): string | undefined {
  try {
    const text = fs.readFileSync(path.join(caseDir, 'system', 'controlDict'), 'utf8')
    return /^\s*application\s+([A-Za-z0-9_]+)\s*;/m.exec(text)?.[1]
  } catch {
    return undefined
  }
}

/**
 * Translate a pipeline command (written for the Foundation container) for ESI:
 * `foamRun` → the controlDict application, `-case <container path>` → the real
 * folder, and foamToVTK writes legacy VTK, which the Results viewer parses.
 */
export function esiCommandFor(command: string, args: string[], caseDir: string): { command: string; args: string[] } {
  let resolved = command
  if (command === 'foamRun') {
    const application = controlDictApplication(caseDir)
    if (!application || !ALLOWED_SOLVERS.has(application)) throw new Error(`Solver is not on the native engine's allowlist: ${application ?? 'none in controlDict'}`)
    resolved = application
  } else if (!ALLOWED_COMMANDS.has(command) && !ALLOWED_SOLVERS.has(command)) {
    throw new Error(`Command is not on the native engine's allowlist: ${command}`)
  }
  const out = [...args]
  const caseAt = out.indexOf('-case')
  if (caseAt >= 0) out[caseAt + 1] = caseDir
  if (resolved === 'foamToVTK') {
    // ESI ignores -useTimeName (it warns); times come from VTK/<case>.vtk.series instead.
    const named = out.indexOf('-useTimeName')
    if (named >= 0) out.splice(named, 1)
    if (!out.includes('-legacy')) out.push('-legacy')
    // snappyHexMesh makes polyhedra; the Results viewer draws tets, pyramids, prisms and hexes.
    if (!out.includes('-poly-decomp')) out.push('-poly-decomp')
  }
  return { command: resolved, args: out }
}

/** Characters OpenFOAM keeps in a file name; anything else (spaces, quotes…) makes it refuse the path. */
const FOAM_SAFE_PATH = /^[A-Za-z0-9_./+-]+$/

function defaultAliasRoot(): string {
  const preferred = path.join(os.tmpdir(), 'ofs-case-links')
  return FOAM_SAFE_PATH.test(preferred) ? preferred : path.join('/tmp', 'ofs-case-links')
}

/**
 * OpenFOAM rejects case paths with spaces, and the app keeps projects under
 * "~/Library/Application Support/OpenFOAM Studio…". For such a folder, return a
 * stable symlink in a space-free folder that points at it; otherwise the folder itself.
 */
export function foamSafeCaseDir(caseDir: string, aliasRoot: string = defaultAliasRoot()): string {
  if (FOAM_SAFE_PATH.test(caseDir)) return caseDir
  const target = path.resolve(caseDir)
  const alias = path.join(aliasRoot, crypto.createHash('sha256').update(target).digest('hex').slice(0, 16))
  fs.mkdirSync(aliasRoot, { recursive: true })
  let current: string | null = null
  try { current = fs.readlinkSync(alias) } catch { /* missing */ }
  if (current !== target) {
    fs.rmSync(alias, { force: true })
    fs.symlinkSync(target, alias, 'dir')
  }
  return alias
}

/** Run allowlisted commands through the OpenFOAM.app launcher; abort stops the whole process group. */
export function createNativeEsiExecutor(options: { launcher: string; aliasRoot?: string }): CommandExecutor {
  return ({ command, args, caseDir: realCaseDir, signal, onLine }) => new Promise<number>((resolve, reject) => {
    let resolvedCommand: { command: string; args: string[] }
    let caseDir: string
    try {
      caseDir = foamSafeCaseDir(realCaseDir, options.aliasRoot)
      resolvedCommand = esiCommandFor(command, args, caseDir)
    } catch (err) { reject(err); return }
    if (signal?.aborted) { reject(signal.reason ?? new Error('Aborted')); return }

    const child = spawn(options.launcher, [resolvedCommand.command, ...resolvedCommand.args], {
      cwd: caseDir,
      detached: true, // own process group, so abort reaches the solver the launcher starts
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, PWD: caseDir }, // OpenFOAM reads $PWD; keep it on the space-free alias
    })
    let aborted: unknown = null
    let killTimer: ReturnType<typeof setTimeout> | null = null
    const killGroup = (sig: NodeJS.Signals) => { try { if (child.pid) process.kill(-child.pid, sig) } catch { /* already gone */ } }
    const onAbort = () => {
      aborted = signal?.reason ?? new Error('Aborted')
      killGroup('SIGTERM')
      killTimer = setTimeout(() => killGroup('SIGKILL'), 2000)
    }
    signal?.addEventListener('abort', onAbort, { once: true })

    for (const stream of [child.stdout, child.stderr]) {
      readline.createInterface({ input: stream }).on('line', (line) => onLine(line))
    }
    child.on('error', (err) => { signal?.removeEventListener('abort', onAbort); reject(err) })
    child.on('close', (code, sig) => {
      signal?.removeEventListener('abort', onAbort)
      if (killTimer) clearTimeout(killTimer)
      if (aborted) reject(aborted)
      else resolve(code ?? (sig ? 1 : 0))
    })
  })
}
