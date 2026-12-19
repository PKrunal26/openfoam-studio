#!/usr/bin/env -S npx tsx
/**
 * ofs — drive OpenFOAM Studio headless, through the same backend API the window uses.
 *
 *   npm run ofs -- <command> [options]          (or: npx tsx scripts/ofs.ts …)
 *
 * Commands
 *   status                       backend, engine and health
 *   list                         projects
 *   create <name> [--starter cavity | --scenario teaching-cavity|external-aero|pipe-flow|dam-break]
 *   open <project>               metadata, case files, recent runs
 *   file <project> <path>        print one case file
 *   write <project> <path>       replace one case input file with stdin
 *   run <project> [--mesh] [--verbose]   run and stream progress; Ctrl-C stops the run
 *   watch <project>              follow the current/latest run (started anywhere) until it ends
 *   stop <project>               stop the project's running operation
 *   results <project> [--run <id>]       status, residuals, times, field ranges
 *   log <project> [--run <id>] [--tail <n>]
 *   serve [--port <n>]           start the headless backend (other commands start it on demand)
 *   shutdown                     stop the headless backend
 *   mcp                          MCP server on stdio (for Claude Code: see docs/HEADLESS.md)
 *
 * Global options: --config-dir <dir> (project store; default: the app's), --json
 * <project> is a project id or its exact name. Exit code: 0 ok, 1 failed, 2 refused by the engine.
 */
import { connectBackend, defaultConfigDir, readState, stopBackend } from '../core/headless/backend.js'
import { endTimeOf, ProgressTracker, readResults, StudioError, type RunProgress } from '../core/headless/client.js'
import { serveMcp } from '../core/headless/mcp.js'
import { isFinal, RunManager } from '../core/headless/runs.js'

const argv = process.argv.slice(2)
const flags = new Map<string, string | true>()
const positional: string[] = []
for (let i = 0; i < argv.length; i++) {
  const arg = argv[i]!
  if (!arg.startsWith('--')) { positional.push(arg); continue }
  const key = arg.slice(2)
  const next = argv[i + 1]
  if (['config-dir', 'starter', 'scenario', 'run', 'tail', 'port', 'interval'].includes(key) && next !== undefined) { flags.set(key, next); i++ }
  else flags.set(key, true)
}
const [command, ...rest] = positional
const json = flags.has('json')
const configDir = typeof flags.get('config-dir') === 'string' ? String(flags.get('config-dir')) : undefined
const say = (text: string) => process.stdout.write(text + '\n')
const note = (text: string) => process.stderr.write(text + '\n')
const out = (value: unknown, human: () => void) => { if (json) say(JSON.stringify(value, null, 2)); else human() }

function need(name: string, value: string | undefined): string {
  if (!value) { note(`Missing <${name}>. Run with no arguments for usage.`); process.exit(64) }
  return value
}

function progressLine(p: RunProgress): string {
  const time = p.time !== undefined ? ` t=${p.time}${p.endTime !== undefined ? `/${p.endTime}` : ''}${p.percent !== undefined ? ` (${p.percent}%)` : ''}` : ''
  const res = Object.entries(p.residuals).map(([f, v]) => `${f}=${v.toExponential(2)}`).join(' ')
  return `[${p.state}]${p.step ? ` ${p.step}` : ''}${time}${res ? `  ${res}` : ''}`
}

async function main() {
  if (!command || command === 'help' || flags.has('help')) {
    const usage = (await import('fs')).readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(2, 26).map(l => l.replace(/^ \*\s?/, '')).join('\n')
    say(usage); return 0
  }
  if (command === 'shutdown') {
    const dir = configDir ?? defaultConfigDir()
    say((await stopBackend(dir)) ? `Stopped the headless backend for ${dir}.` : `No headless backend recorded in ${dir}.`)
    return 0
  }

  const connection = await connectBackend({ ...(configDir ? { configDir } : {}), ...(flags.has('port') ? { port: Number(flags.get('port')) } : {}), log: note })
  const { client } = connection
  if (connection.how === 'desktop-app') note(`Using the open OpenFOAM Studio app at ${client.baseUrl}.`)

  switch (command) {
    case 'serve': {
      const state = connection.state ?? readState(connection.configDir ?? defaultConfigDir())
      out({ url: client.baseUrl, how: connection.how, state }, () => say(`OpenFOAM Studio backend: ${client.baseUrl} (${connection.how})`))
      return 0
    }
    case 'status': {
      const [engine, health] = [await client.engine(), await client.health()]
      out({ backend: client.baseUrl, how: connection.how, configDir: connection.configDir, engine, health }, () => {
        say(`Backend  ${client.baseUrl} (${connection.how}${connection.configDir ? `, projects in ${connection.configDir}` : ''})`)
        say(`Engine   ${engine.label} — ${engine.detail}`)
        for (const check of health.checks) say(`Health   ${check.pass ? 'ok ' : 'FAIL'} ${check.label}`)
      })
      return health.ok ? 0 : 1
    }
    case 'list': {
      const projects = await client.listProjects()
      out(projects.map(p => ({ id: p.id, name: p.name, status: p.status, latestRunId: p.latestRunId ?? null })), () => {
        if (!projects.length) say('No projects.')
        for (const p of projects) say(`${p.id}  ${p.status.padEnd(12)} ${p.name}`)
      })
      return 0
    }
    case 'create': {
      const starter = flags.get('starter')
      if (starter !== undefined && starter !== 'cavity') { note('--starter must be "cavity".'); return 64 }
      const scenario = flags.get('scenario')
      const meta = await client.createProject({ name: need('name', rest.join(' ')), ...(starter ? { starter: 'cavity' as const } : {}), ...(typeof scenario === 'string' ? { scenario } : {}) })
      out(meta, () => say(`Created ${meta.id}  ${meta.name} (${meta.status})`))
      return 0
    }
    case 'open': {
      const meta = await client.findProject(need('project', rest[0]))
      const files = (await client.listFiles(meta.id)).map(f => f.relPath)
      const runs = (await client.runs(meta.id)).slice(0, 5)
      out({ id: meta.id, name: meta.name, status: meta.status, validation: meta.validation, files, runs }, () => {
        say(`${meta.id}  ${meta.name}  (${meta.status})`)
        if (meta.validation?.note) say(`  ${meta.validation.note}`)
        say(`Files: ${files.join(', ') || 'none'}`)
        for (const r of runs) say(`Run ${r.id}  ${r.status}${r.kind ? ` (${r.kind})` : ''}  ${r.startedAt}${r.errorMessage ? `  — ${r.errorMessage}` : ''}`)
      })
      return 0
    }
    case 'file': {
      const meta = await client.findProject(need('project', rest[0]))
      process.stdout.write(await client.readFile(meta.id, need('path', rest[1])))
      return 0
    }
    case 'write': {
      const meta = await client.findProject(need('project', rest[0]))
      const chunks: Buffer[] = []
      for await (const chunk of process.stdin) chunks.push(chunk as Buffer)
      const result = await client.writeFile(meta.id, need('path', rest[1]), Buffer.concat(chunks).toString('utf8'))
      out(result, () => say(`Wrote ${rest[1]} (revision ${result.revision}).`))
      return 0
    }
    case 'run': {
      const meta = await client.findProject(need('project', rest[0]))
      const tracker = new ProgressTracker(endTimeOf(await client.readFile(meta.id, 'system/controlDict').catch(() => '')))
      const controller = new AbortController()
      process.once('SIGINT', () => { note('Stopping the run…'); void client.stop(meta.id).catch(() => controller.abort()) })
      let lastPrint = 0
      try {
        const done = await client.run(meta.id, {
          stage: flags.has('mesh') ? 'mesh' : 'all',
          signal: controller.signal,
          onEvent: event => {
            tracker.event(event)
            if (json) { say(JSON.stringify(event)); return }
            if (event.type === 'run-started') say(`Run ${String(event['runId'])} started on project ${meta.id}.`)
            else if (event.type === 'log') {
              const line = String(event['line'] ?? '')
              if (flags.has('verbose')) say(line)
              else if (/^> /.test(line.trim())) say(line.trim())
              else if (/^Time = /.test(line.trim()) && Date.now() - lastPrint > 1000) { lastPrint = Date.now(); say(`  ${progressLine(tracker.progress)}`) }
            } else if (event.type === 'exit') say(`  ${String(event['cmd'])} exited ${String(event['code'])}`)
            else if (event.type === 'error') say(`Error: ${String(event['message'])}`)
          },
        })
        if (!json) say(`Run ${String(done['runId'] ?? tracker.progress.runId)} finished: ${String(done['status'])}. ${progressLine(tracker.progress)}`)
        return done['status'] === 'success' ? 0 : 1
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        if (json) say(JSON.stringify({ type: 'refused', message })); else note(message)
        return error instanceof StudioError && error.status === 422 ? 2 : 1
      }
    }
    case 'watch': {
      const meta = await client.findProject(need('project', rest[0]))
      const runs = new RunManager(client)
      const interval = Number(flags.get('interval') ?? 2) * 1000
      let last = ''
      for (;;) {
        const p = await runs.status(meta.id)
        const line = progressLine(p)
        if (line !== last) { out(p, () => say(`${p.runId ?? ''} ${line}`)); last = line }
        if (isFinal(p.state)) return p.state === 'success' ? 0 : 1
        await new Promise(resolve => setTimeout(resolve, interval))
      }
    }
    case 'stop': {
      const meta = await client.findProject(need('project', rest[0]))
      await client.stop(meta.id)
      out({ ok: true }, () => say(`Asked project ${meta.id} to stop.`))
      return 0
    }
    case 'results': {
      const meta = await client.findProject(need('project', rest[0]))
      const r = await readResults(client, meta.id, typeof flags.get('run') === 'string' ? String(flags.get('run')) : undefined)
      out(r, () => {
        say(`${r.project.name} (${r.project.id})`)
        if (!r.run) { say(r.note ?? 'No runs.'); return }
        const v = r.run.validation
        say(`Run ${r.run.id}: ${r.run.status} on ${r.run.image ?? 'unknown engine'}${r.run.errorMessage ? ` — ${r.run.errorMessage}` : ''}`)
        if (v) say(`Checks: mesh ${v.meshChecked ? 'ok' : 'no'}, solver completed ${v.solverCompleted ? 'yes' : 'no'}, finite fields ${v.finiteFields ? 'yes' : 'no'}, final time ${v.finalTime ?? '?'} / ${v.requestedEndTime ?? '?'}`)
        for (const w of v?.warnings ?? []) say(`Note: ${w}`)
        if (Object.keys(r.finalResiduals).length) say(`Final initial residuals: ${Object.entries(r.finalResiduals).map(([f, x]) => `${f}=${x.toExponential(2)}`).join(' ')}`)
        if (r.times.length) say(`Written times: ${r.times.length} (${r.times[0]} … ${r.times.at(-1)})`)
        if (r.cells !== undefined) say(`Cells: ${r.cells}  (${r.internalMeshFile})`)
        for (const f of r.fields) say(`  ${f.field.padEnd(12)} ${f.location.padEnd(5)} min ${f.min.toPrecision(5)}  max ${f.max.toPrecision(5)}`)
        if (r.note) say(r.note)
      })
      return r.run?.status === 'success' ? 0 : 1
    }
    case 'log': {
      const meta = await client.findProject(need('project', rest[0]))
      const runId = typeof flags.get('run') === 'string' ? String(flags.get('run')) : (await client.runs(meta.id))[0]?.id
      if (!runId) { note('This project has no runs yet.'); return 1 }
      const lines = (await client.runLog(meta.id, runId)).split('\n')
      say(lines.slice(-Number(flags.get('tail') ?? lines.length)).join('\n'))
      return 0
    }
    case 'mcp': {
      note(`OpenFOAM Studio MCP server on stdio, backend ${client.baseUrl} (${connection.how}).`)
      await serveMcp(client)
      return 0
    }
    default:
      note(`Unknown command "${command}". Run with no arguments for usage.`)
      return 64
  }
}

main().then(code => process.exit(code), (error: unknown) => {
  note(error instanceof Error ? error.message : String(error))
  process.exit(error instanceof StudioError && error.status === 422 ? 2 : 1)
})
