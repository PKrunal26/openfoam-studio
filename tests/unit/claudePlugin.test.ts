/**
 * The Claude Code plugin (plugins/openfoam-studio): manifest, marketplace, and the launcher that
 * finds the app folder and the built-in engine. No backend, no engine needed (~1 s).
 * The end-to-end run through the plugin is tests/headless/plugin.test.ts.
 */
import fs from 'fs'
import os from 'os'
import path from 'path'
import { PassThrough } from 'stream'
import { describe, expect, it } from 'vitest'
// @ts-expect-error plain .mjs without types
import { configValue, isAppFolder, resolveSetup, serveProblem } from '../../plugins/openfoam-studio/server/launch.mjs'

const ROOT = path.join(__dirname, '..', '..')
const PLUGIN = path.join(ROOT, 'plugins', 'openfoam-studio')
const readJson = (p: string) => JSON.parse(fs.readFileSync(p, 'utf8'))

function tempDir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'ofs-plugin-')) }
function fakeEngine(dir: string, works = true) {
  const file = path.join(dir, 'foam-engine')
  fs.writeFileSync(file, works ? '#!/bin/sh\necho \'{"version":"0.1.0"}\'\n' : '#!/bin/sh\necho "cannot execute binary file" >&2\nexit 126\n', { mode: 0o755 })
  return file
}

describe('plugin manifest and marketplace', () => {
  const manifest = readJson(path.join(PLUGIN, '.claude-plugin', 'plugin.json'))

  it('registers one stdio server that runs the launcher, and declares every option it uses', () => {
    expect(Object.keys(manifest.mcpServers)).toEqual(['studio'])
    const server = manifest.mcpServers.studio
    expect(server).toMatchObject({ command: 'node', args: ['${CLAUDE_PLUGIN_ROOT}/server/launch.mjs'] })
    const used = Object.values(server.env as Record<string, string>).map(v => /\$\{user_config\.(\w+)\}/.exec(v)?.[1])
    expect(used.sort()).toEqual(Object.keys(manifest.userConfig).sort())
    for (const option of Object.values(manifest.userConfig) as { required?: boolean }[]) expect(option.required).not.toBe(true)
  })

  it('is listed by the repo marketplace under its own name', () => {
    const market = readJson(path.join(ROOT, '.claude-plugin', 'marketplace.json'))
    expect(market.plugins).toEqual([expect.objectContaining({ name: manifest.name, source: './plugins/openfoam-studio' })])
    expect(fs.existsSync(path.join(PLUGIN, 'skills', 'openfoam-studio', 'SKILL.md'))).toBe(true)
  })

  it('ships no engine binary and no solver source', () => {
    const files: string[] = []
    const walk = (dir: string) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) e.isDirectory() ? walk(path.join(dir, e.name)) : files.push(path.join(dir, e.name)) }
    walk(PLUGIN)
    expect(files.filter(f => /foam-engine|\.rs$|Cargo\.toml$/.test(path.basename(f)))).toEqual([])
    expect(files.every(f => fs.statSync(f).size < 64 * 1024)).toBe(true)
  })
})

describe('launcher setup', () => {
  it('treats empty and unsubstituted option values as unset, and expands ~', () => {
    expect(configValue('')).toBe('')
    expect(configValue('${user_config.app_folder}')).toBe('')
    expect(configValue('~/x')).toBe(path.join(os.homedir(), 'x'))
  })

  it('finds this checkout from the plugin folder when nothing is set', () => {
    expect(isAppFolder(ROOT)).toBe(true)
    const engines = tempDir()
    const setup = resolveSetup({ env: { OFS_RUST_ENGINE: fakeEngine(engines) }, pluginRoot: PLUGIN, home: tempDir() })
    if (!fs.existsSync(path.join(ROOT, 'node_modules', 'tsx'))) return expect(setup.problem).toMatch(/npm install/)
    expect(setup).toMatchObject({ ok: true, appFolder: ROOT, engine: path.join(engines, 'foam-engine'), projectsFolder: '' })
  })

  it('says plainly when the set app folder is not a checkout', () => {
    const setup = resolveSetup({ env: { OFS_PLUGIN_APP_FOLDER: tempDir() }, pluginRoot: tempDir(), home: tempDir() })
    expect(setup.ok).toBe(false)
    expect(setup.problem).toMatch(/is not an OpenFOAM Studio checkout/)
  })

  it('says plainly when no app folder can be found', () => {
    const setup = resolveSetup({ env: {}, pluginRoot: tempDir(), home: tempDir() })
    expect(setup.problem).toMatch(/Could not find your OpenFOAM Studio folder/)
  })

  it.skipIf(!fs.existsSync(path.join(ROOT, 'node_modules', 'tsx')) || process.platform === 'win32')('says plainly when the engine is missing, wrong or broken', () => {
    const home = tempDir()
    const env = { OFS_PLUGIN_APP_FOLDER: ROOT }
    const bundled = path.join(ROOT, 'demo', 'engine', 'foam-engine')
    if (!fs.existsSync(bundled)) expect(resolveSetup({ env, pluginRoot: PLUGIN, home }).problem).toMatch(/built-in engine is missing.*build-engine\.sh/s)
    expect(resolveSetup({ env: { ...env, OFS_PLUGIN_ENGINE: path.join(home, 'nope') }, pluginRoot: PLUGIN, home }).problem).toMatch(/does not exist/)
    expect(resolveSetup({ env: { ...env, OFS_PLUGIN_ENGINE: fakeEngine(tempDir(), false) }, pluginRoot: PLUGIN, home }).problem).toMatch(/did not start/)
    expect(resolveSetup({ env: { ...env, OFS_PLUGIN_ENGINE: fakeEngine(tempDir()), OFS_PLUGIN_PROJECTS_FOLDER: '~/p' }, pluginRoot: PLUGIN, home })).toMatchObject({ ok: true, projectsFolder: path.join(os.homedir(), 'p') })
  })

  it('serves one status tool that explains the problem when setup fails', async () => {
    const input = new PassThrough()
    const output = new PassThrough()
    const lines: Record<string, unknown>[] = []
    output.on('data', chunk => { for (const l of String(chunk).split('\n').filter(Boolean)) lines.push(JSON.parse(l)) })
    const done = serveProblem('the engine is missing.', { input, output })
    for (const m of [
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      { jsonrpc: '2.0', id: 2, method: 'tools/list' },
      { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'studio_status', arguments: {} } },
    ]) input.write(JSON.stringify(m) + '\n')
    input.end()
    await done
    expect(lines.map(l => l['id'])).toEqual([1, 2, 3])
    expect((lines[1] as any).result.tools.map((t: { name: string }) => t.name)).toEqual(['studio_status'])
    expect((lines[2] as any).result).toMatchObject({ isError: true, content: [{ type: 'text', text: "OpenFOAM Studio can't start: the engine is missing." }] })
  })
})

describe('launcher setup with more than one checkout', () => {
  it.skipIf(!fs.existsSync(path.join(ROOT, 'node_modules', 'tsx')))('prefers the checkout that has its packages installed', () => {
    const home = tempDir()
    const bare = path.join(tempDir(), 'worktree')
    for (const f of ['scripts/ofs.ts', 'core/headless/mcp.ts', 'plugins/openfoam-studio/x']) { fs.mkdirSync(path.dirname(path.join(bare, f)), { recursive: true }); fs.writeFileSync(path.join(bare, f), '') }
    fs.writeFileSync(path.join(bare, 'package.json'), JSON.stringify({ name: 'openfoam-studio' }))
    const setup = resolveSetup({ env: { OFS_APP_ROOT: ROOT, OFS_RUST_ENGINE: fakeEngine(tempDir()) }, pluginRoot: path.join(bare, 'plugins', 'openfoam-studio'), home })
    expect(setup).toMatchObject({ ok: true, appFolder: ROOT })
    expect(resolveSetup({ env: {}, pluginRoot: path.join(bare, 'plugins', 'openfoam-studio'), home }).problem).toMatch(/npm install/)
  })
})
