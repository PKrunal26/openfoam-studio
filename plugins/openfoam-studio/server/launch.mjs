#!/usr/bin/env node
/**
 * OpenFOAM Studio plugin launcher. Claude Code runs this as the plugin's MCP server.
 *
 * It finds the OpenFOAM Studio app folder (a source checkout) and the built-in engine binary,
 * then hands stdio to the app's own MCP server (`scripts/ofs.ts mcp`, see docs/HEADLESS.md).
 * The plugin ships no solver code and no engine binary: both stay where the app keeps them.
 *
 * If something is missing, it still answers MCP, with one tool (`studio_status`) that says in
 * plain words what is missing and how to fix it, so Claude can tell the person instead of the
 * server silently failing to start.
 *
 * Plain Node, no dependencies.
 */
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import readline from 'node:readline'
import { fileURLToPath } from 'node:url'

const ENGINE_NAME = process.platform === 'win32' ? 'foam-engine.exe' : 'foam-engine'

/** A userConfig value as the env var carries it; empty or an unsubstituted ${...} means unset. */
export function configValue(raw) {
  const value = (raw ?? '').trim()
  if (!value || value.startsWith('${')) return ''
  if (value === '~') return os.homedir()
  if (value.startsWith('~/') || value.startsWith('~\\')) return path.join(os.homedir(), value.slice(2))
  return path.resolve(value)
}

/** An OpenFOAM Studio source checkout: has the headless MCP entry point. */
export function isAppFolder(dir) {
  if (!dir) return false
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'))
    return pkg.name === 'openfoam-studio' && fs.existsSync(path.join(dir, 'scripts', 'ofs.ts')) && fs.existsSync(path.join(dir, 'core', 'headless', 'mcp.ts'))
  } catch { return false }
}

/** Nearest ancestor of `start` that is an app folder (the plugin loaded in place from a checkout). */
function enclosingAppFolder(start) {
  let dir = path.resolve(start)
  for (;;) {
    if (isAppFolder(dir)) return dir
    const parent = path.dirname(dir)
    if (parent === dir) return ''
    dir = parent
  }
}

/** Engine binaries inside installed OpenFOAM Studio apps (macOS bundles, unpacked: asar is off). */
function installedAppEngines(home) {
  if (process.platform !== 'darwin') return []
  const found = []
  for (const apps of ['/Applications', path.join(home, 'Applications')]) {
    let names = []
    try { names = fs.readdirSync(apps) } catch { continue }
    for (const name of names.filter(n => /^OpenFOAM Studio.*\.app$/.test(n)).sort().reverse()) {
      found.push(path.join(apps, name, 'Contents', 'Resources', 'app', 'demo', 'engine', ENGINE_NAME))
    }
  }
  return found
}

/**
 * Work out what to run. Returns { ok: true, appFolder, engine, projectsFolder, tsx } or
 * { ok: false, problem } with a plain-words problem.
 */
export function resolveSetup({ env = process.env, pluginRoot, home = os.homedir() } = {}) {
  // 1. App folder
  const setFolder = configValue(env['OFS_PLUGIN_APP_FOLDER'])
  let appFolder = ''
  if (setFolder) {
    if (!isAppFolder(setFolder)) return { ok: false, problem: `The OpenFOAM Studio folder set for this plugin (${setFolder}) is not an OpenFOAM Studio checkout: it has no scripts/ofs.ts. Point the plugin's "OpenFOAM Studio folder" option at your checkout, for example ~/Projects/openfoam-studio.` }
    appFolder = setFolder
  } else {
    // Prefer a checkout with its packages installed: a plugin loaded from a fresh worktree then
    // still runs on the main checkout.
    const candidates = [enclosingAppFolder(pluginRoot ?? '/'), configValue(env['OFS_APP_ROOT']), path.join(home, 'Projects', 'openfoam-studio')].filter(isAppFolder)
    appFolder = candidates.find(dir => fs.existsSync(path.join(dir, 'node_modules', 'tsx', 'dist', 'cli.mjs'))) ?? candidates[0] ?? ''
    if (!appFolder) return { ok: false, problem: 'Could not find your OpenFOAM Studio folder. This plugin runs the app from its source checkout: clone it to ~/Projects/openfoam-studio and run npm install there, or set the plugin\'s "OpenFOAM Studio folder" option.' }
  }
  const tsx = path.join(appFolder, 'node_modules', 'tsx', 'dist', 'cli.mjs')
  if (!fs.existsSync(tsx)) return { ok: false, problem: `OpenFOAM Studio's packages are not installed in ${appFolder}. Run npm install in that folder, then restart Claude Code.` }

  // 2. Engine
  const setEngine = configValue(env['OFS_PLUGIN_ENGINE'])
  let engine = ''
  if (setEngine) {
    if (!fs.existsSync(setEngine)) return { ok: false, problem: `The engine path set for this plugin (${setEngine}) does not exist. Build the engine with scripts/build-engine.sh in your OpenFOAM Studio folder, or fix the plugin's "Built-in engine" option.` }
    engine = setEngine
  } else {
    const candidates = [configValue(env['OFS_RUST_ENGINE']), path.join(appFolder, 'demo', 'engine', ENGINE_NAME), ...installedAppEngines(home)].filter(Boolean)
    engine = candidates.find(p => fs.existsSync(p)) ?? ''
    if (!engine) return { ok: false, problem: `OpenFOAM Studio's built-in engine is missing. Looked in ${path.join(appFolder, 'demo', 'engine', ENGINE_NAME)}${process.platform === 'darwin' ? ' and in installed OpenFOAM Studio apps' : ''}. Build it with scripts/build-engine.sh in ${appFolder} (needs the private solver repo), or set the plugin's "Built-in engine" option to a foam-engine binary.` }
  }
  const check = spawnSync(engine, ['version', '--json'], { encoding: 'utf8', timeout: 10_000 })
  if (check.error || check.status !== 0) {
    const why = check.error ? check.error.message : (check.stderr || check.stdout || `exit ${check.status}`).trim().split('\n').slice(-2).join(' ')
    return { ok: false, problem: `The built-in engine at ${engine} did not start (${why}). It may be built for another kind of computer, or not marked as runnable. Rebuild it with scripts/build-engine.sh.` }
  }

  // 3. Projects folder (optional; default is the desktop app's own, so both see the same projects)
  const projectsFolder = configValue(env['OFS_PLUGIN_PROJECTS_FOLDER'])
  return { ok: true, appFolder, engine, projectsFolder, tsx }
}

/** A minimal MCP server whose only tool explains the setup problem. Runs until stdin closes. */
export async function serveProblem(problem, io = { input: process.stdin, output: process.stdout }) {
  const send = message => io.output.write(JSON.stringify(message) + '\n')
  const lines = readline.createInterface({ input: io.input })
  for await (const line of lines) {
    if (!line.trim()) continue
    let message
    try { message = JSON.parse(line) } catch { send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); continue }
    const { id, method, params = {} } = message
    if (id === undefined) continue
    if (method === 'initialize') {
      send({ jsonrpc: '2.0', id, result: { protocolVersion: params.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'openfoam-studio', version: 'setup-needed' } } })
    } else if (method === 'ping') send({ jsonrpc: '2.0', id, result: {} })
    else if (method === 'tools/list') {
      send({ jsonrpc: '2.0', id, result: { tools: [{ name: 'studio_status', description: 'OpenFOAM Studio is not set up on this computer yet. Call this to get the reason and the fix to tell the person.', inputSchema: { type: 'object', properties: {} } }] } })
    } else if (method === 'tools/call') {
      send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: `OpenFOAM Studio can't start: ${problem}` }], isError: true } })
    } else send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } })
  }
}

async function main() {
  const pluginRoot = process.env['CLAUDE_PLUGIN_ROOT'] || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  const setup = resolveSetup({ pluginRoot })
  if (!setup.ok) {
    process.stderr.write(`openfoam-studio plugin: ${setup.problem}\n`)
    await serveProblem(setup.problem)
    return
  }
  process.stderr.write(`openfoam-studio plugin: app ${setup.appFolder}, engine ${setup.engine}\n`)
  const env = { ...process.env, OFS_RUST_ENGINE: setup.engine }
  if (setup.projectsFolder) env['OFS_CONFIG_DIR'] = setup.projectsFolder
  const child = spawn(process.execPath, [setup.tsx, path.join(setup.appFolder, 'scripts', 'ofs.ts'), 'mcp'], { cwd: setup.appFolder, env, stdio: 'inherit' })
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => { try { child.kill(signal) } catch { /* gone */ } })
  child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)))
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main()
