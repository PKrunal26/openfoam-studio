/**
 * Finds or starts the OpenFOAM Studio backend (demo/server.ts) without a window.
 *
 * Order: OFS_URL (+ OFS_TOKEN) → the headless backend recorded in <configDir>/headless.json →
 * the desktop app's own backend on its port (only when no config folder was named, so the
 * CLI and the window share one backend and one project store) → start a headless backend.
 *
 * A started backend is the same server the app spawns, with OFS_ENGINE=auto (built-in engine
 * only). It is detached and keeps running between CLI calls so a run started by one call can
 * be watched or stopped by the next; `ofs shutdown` ends it.
 */
import { spawn } from 'child_process'
import { randomBytes } from 'crypto'
import fs from 'fs'
import net from 'net'
import os from 'os'
import path from 'path'
import { fileURLToPath } from 'url'
import { resolveAppRoot } from '../paths.js'
import { StudioClient, StudioError } from './client.js'

export interface BackendState { url: string; token: string; pid: number; configDir: string; startedAt: string }

export interface ConnectOptions {
  /** Project store. Default: OFS_CONFIG_DIR, else the installed app's folder. */
  configDir?: string
  /** Port for a backend started here. Default: OFS_HEADLESS_PORT, else a free port. */
  port?: number
  /** Start a backend when none is found (default true). */
  start?: boolean
  env?: Record<string, string | undefined>
  log?: (line: string) => void
}

/** The desktop app's userData folder ("OpenFOAM Studio"), where the window keeps projects. */
export function defaultConfigDir(env: Record<string, string | undefined> = process.env): string {
  if (env['OFS_CONFIG_DIR']) return env['OFS_CONFIG_DIR']
  const home = os.homedir()
  if (process.platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'OpenFOAM Studio')
  if (process.platform === 'win32') return path.join(env['APPDATA'] ?? path.join(home, 'AppData', 'Roaming'), 'OpenFOAM Studio')
  return path.join(env['XDG_CONFIG_HOME'] ?? path.join(home, '.config'), 'OpenFOAM Studio')
}

export function statePath(configDir: string): string { return path.join(configDir, 'headless.json') }

export function readState(configDir: string): BackendState | null {
  try { return JSON.parse(fs.readFileSync(statePath(configDir), 'utf8')) as BackendState } catch { return null }
}

async function isStudio(url: string): Promise<boolean> {
  try {
    const res = await fetch(`${url}/api/identity`, { signal: AbortSignal.timeout(1500) })
    return res.ok && ((await res.json()) as { application?: string }).application === 'openfoam-studio'
  } catch { return false }
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const port = (server.address() as net.AddressInfo).port
      server.close(() => resolve(port))
    })
  })
}

export interface Connection { client: StudioClient; how: 'env' | 'headless' | 'desktop-app' | 'started'; configDir?: string; state?: BackendState }

export async function connectBackend(options: ConnectOptions = {}): Promise<Connection> {
  const env = options.env ?? process.env
  if (env['OFS_URL']) return { client: await StudioClient.connect(env['OFS_URL'], env['OFS_TOKEN']), how: 'env' }

  const configDir = options.configDir ?? defaultConfigDir(env)
  const state = readState(configDir)
  if (state && await isStudio(state.url)) return { client: await StudioClient.connect(state.url, state.token), how: 'headless', configDir, state }

  if (!options.configDir && !env['OFS_CONFIG_DIR']) {
    for (const port of [3456, 3466]) {
      const url = `http://127.0.0.1:${port}`
      if (await isStudio(url)) return { client: await StudioClient.connect(url), how: 'desktop-app' }
    }
  }
  if (options.start === false) throw new StudioError('No OpenFOAM Studio backend is running. Start one with `ofs serve`.')
  const started = await startBackend({ ...options, configDir, env })
  return { client: await StudioClient.connect(started.url, started.token), how: 'started', configDir, state: started }
}

/** Start demo/server.ts detached on loopback and record it in <configDir>/headless.json. */
export async function startBackend(options: ConnectOptions & { configDir: string }): Promise<BackendState> {
  const env = options.env ?? process.env
  const appRoot = resolveAppRoot(path.dirname(fileURLToPath(import.meta.url)))
  const source = path.join(appRoot, 'demo', 'server.ts')
  const tsx = path.join(appRoot, 'node_modules', 'tsx', 'dist', 'cli.mjs')
  const compiled = path.join(appRoot, 'demo', 'server.compiled.js')
  const args = fs.existsSync(source) && fs.existsSync(tsx) ? [tsx, source] : fs.existsSync(compiled) ? [compiled] : null
  if (!args) throw new StudioError(`Cannot find the OpenFOAM Studio backend under ${appRoot}`)

  fs.mkdirSync(options.configDir, { recursive: true })
  const port = options.port ?? (Number(env['OFS_HEADLESS_PORT']) || await freePort())
  const token = randomBytes(32).toString('hex')
  const logFile = path.join(options.configDir, 'headless-server.log')
  const out = fs.openSync(logFile, 'a')
  const child = spawn(process.execPath, args, {
    cwd: appRoot,
    detached: true,
    stdio: ['ignore', out, out],
    env: {
      ...env,
      ELECTRON_RUN_AS_NODE: '1',
      OFS_ENGINE: env['OFS_ENGINE'] || 'auto',
      OFS_CONFIG_DIR: options.configDir,
      OFS_PORT: String(port),
      OFS_SERVER_TOKEN: token,
    },
  })
  fs.closeSync(out)
  child.unref()
  const url = `http://127.0.0.1:${port}`
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    if (child.exitCode !== null) break
    if (await isStudio(url)) {
      const state: BackendState = { url, token, pid: child.pid!, configDir: options.configDir, startedAt: new Date().toISOString() }
      fs.writeFileSync(statePath(options.configDir), JSON.stringify(state, null, 2), { mode: 0o600 })
      options.log?.(`Started OpenFOAM Studio backend at ${url} (pid ${child.pid}, projects in ${options.configDir})`)
      return state
    }
    await new Promise(resolve => setTimeout(resolve, 250))
  }
  try { process.kill(child.pid!) } catch { /* gone */ }
  const tail = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').trim().split('\n').slice(-8).join('\n') : ''
  throw new StudioError(`The backend did not start.${tail ? `\n${tail}` : ''}`)
}

/** Stop the headless backend recorded for this config folder. */
export async function stopBackend(configDir: string): Promise<boolean> {
  const state = readState(configDir)
  if (!state) return false
  try { process.kill(state.pid, 'SIGTERM') } catch { /* already gone */ }
  const deadline = Date.now() + 15_000
  while (Date.now() < deadline && await isStudio(state.url)) await new Promise(resolve => setTimeout(resolve, 200))
  fs.rmSync(statePath(configDir), { force: true })
  return true
}
