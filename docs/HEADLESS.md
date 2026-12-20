# Running OpenFOAM Studio headless

OpenFOAM Studio can be driven without its window. Everything goes through the same backend
HTTP API the window uses (`demo/server.ts`), so a project created or run headless shows up in
the window and the other way round. Runs use the built-in engine only.

Two entry points, both over `core/headless/`:

- **CLI**: `npm run ofs -- <command>` (or `npx tsx scripts/ofs.ts <command>`)
- **MCP server**: `npm run ofs -- mcp`, a stdio MCP server for Claude Code (later a plugin)

## Which backend it talks to

In order:

1. `OFS_URL` (and `OFS_TOKEN`, else the token is fetched from `/api/session`)
2. The headless backend recorded in `<config dir>/headless.json`
3. The open desktop app's backend on port 3456 (or 3466 for preview builds). This only
   happens when no config folder was named, so the CLI and the window share one backend.
4. Otherwise it starts a headless backend: `demo/server.ts` on a free loopback port with
   `OFS_ENGINE=auto`, detached, logging to `<config dir>/headless-server.log`. It keeps
   running between commands, so a run started by one command can be watched or stopped by
   another. `ofs shutdown` stops it.

The config folder (project store) defaults to the app's own: `~/Library/Application
Support/OpenFOAM Studio` on macOS. Use `--config-dir <dir>` or `OFS_CONFIG_DIR` to keep
headless work separate.

## CLI

```
ofs status                       backend, engine, health
ofs list
ofs create <name> [--starter cavity | --scenario teaching-cavity|external-aero|pipe-flow|dam-break]
ofs open <project>               metadata, case files, recent runs
ofs file <project> <path>        print one case file
ofs write <project> <path>       replace one case input file with stdin
ofs run <project> [--mesh] [--verbose]   run and stream progress; Ctrl-C stops it
ofs watch <project>              follow the current/latest run (started anywhere) until it ends
ofs stop <project>
ofs results <project> [--run <id>]       checks, final residuals, times, field min/max
ofs log <project> [--run <id>] [--tail <n>]
ofs serve | shutdown | mcp
```

`<project>` is an id or the exact project name. `--json` gives machine-readable output.
Exit codes: 0 ok, 1 failed, 2 the built-in engine refused the case.

A run belongs to the connection that started it, the way a run belongs to the window: if
`ofs run` is killed, the backend stops the run. To run in the background, start `ofs run`
as a background job and use `ofs watch` / `ofs stop` from another shell.

Example, the cavity:

```
npm run ofs -- create "Cavity" --starter cavity
npm run ofs -- run Cavity
npm run ofs -- results Cavity
```

## MCP server for Claude Code

Tools: `studio_status`, `list_projects`, `create_project`, `open_project`, `read_case_file`,
`write_case_file`, `run_project` (returns once started), `run_status` (optionally waits),
`stop_run`, `get_results`, `get_run_log`. Runs started through MCP belong to the MCP server
process and stop if it exits.

Add it to Claude Code for this user (path is this checkout):

```
claude mcp add openfoam-studio -- npx tsx /path/to/openfoam-studio/scripts/ofs.ts mcp
```

or for one session only, with a config file:

```json
{ "mcpServers": { "openfoam-studio": { "command": "npx", "args": ["tsx", "/path/to/openfoam-studio/scripts/ofs.ts", "mcp"] } } }
```

```
claude --mcp-config ofs-mcp.json
```

The server has no dependencies beyond Node and speaks MCP over stdio (initialize, tools/list,
tools/call).

### As a Claude Code plugin

`plugins/openfoam-studio/` packages this server as a plugin, with a skill that tells Claude
how to use the tools and what the engine can run. The repo root holds the marketplace
(`.claude-plugin/marketplace.json`). Install from a checkout:

```
/plugin marketplace add /Users/<you>/Projects/openfoam-studio
/plugin install openfoam-studio@openfoam-studio
```

Its launcher (`server/launch.mjs`) finds the checkout (plugin setting, the checkout the plugin
was added from, then `~/Projects/openfoam-studio`) and the engine (plugin setting,
`OFS_RUST_ENGINE`, `demo/engine/foam-engine`, then an installed app in `/Applications`), and
runs `scripts/ofs.ts mcp`. When something is missing it serves a single `studio_status` tool
that says what and how to fix it. Tests: `tests/unit/claudePlugin.test.ts`,
`tests/headless/plugin.test.ts`. Details: `plugins/openfoam-studio/README.md`.

## When the engine cannot run a case

The app never falls back to OpenFOAM. Before a run, the backend asks the engine whether it
can run every step and the case's solver; if not, the run is refused with a message that
starts "The built-in engine can't run this case: …" (HTTP 422, CLI exit 2, MCP
`state: "refused"`, and a notice beside the Run button in the window). Limits the engine finds
only while solving (for example RAS turbulence with interFoam) end the run with the same
wording instead of the diagnose-and-retry loop.

## Not covered yet

- The packaged app (`demo/server.compiled.js` under Electron's Node) as a headless backend:
  the launcher can start it, but only the source checkout (`tsx demo/server.ts`) was tested.
- Windows and Linux paths for the default config folder.
- Generating a case from a prompt (`/generate`) and apply-fix are not exposed yet.
