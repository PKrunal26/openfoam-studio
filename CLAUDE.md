# OpenFOAM Studio

AI-powered desktop app. Engineers describe CFD simulations in plain English.
The app handles OpenFOAM setup, execution, error recovery, and results.

## Additional instructions
For wiki ingestion, maintenance, and linting workflow, also follow `WIKI_SCHEMA.md`.

## Current implementation (where the real code lives)
renderer/               Vite + React + TS frontend, Classroom design (Zustand, Monaco, vtk.js) — see docs/UI_SPEC.md
demo/server.ts          HTTP server on port 3456 — REST API + SSE streaming, serves renderer/dist/
demo/electron-main.cjs  Electron entry point — spawns server.ts as child process; hidden title bar (renderer header drags)
demo/projects/<id>/     Persistence: meta.json + case/ + runs.jsonl + commands.jsonl + runs/<runId>.log
core/                   Reusable Node.js modules (AgentLoop, tools, DocsIndex, FileGenerator, CommandRunner, ErrorRecovery, caseLint, health, llm, paths, engine/ Demo executor, caseModel/ project.json schema + geometry ops)
tests/                  Stage-gated, never skip stages · spikes/ = throwaway experiments, never packaged (claude-plugin-probe)
wiki/                   CFD knowledge base in markdown, no vector DB — shipped inside packaged builds
docs/openfoam-v13/      Optional scraped OpenFOAM 13 user guide (run `npm run scrape:docs` to populate)

## Stack
Electron shell + Vite + React + TypeScript renderer
Tailwind v4 (CSS-first tokens) + own primitives (renderer/components/ui/primitives.tsx) + IBM Plex + lucide-react
Zustand stores, Monaco editor (`@monaco-editor/react`), vtk.js (`@kitware/vtk.js`) for the Geometry view, three.js for the Shapes view
Vercel AI SDK (`ai` + `@ai-sdk/{anthropic,openai,google,openai-compatible}`) — BYOK, see `core/agent/llm.ts`
Falls back to `claude` CLI (uses Claude Code login, no API key needed)
OpenFOAM 13 (Foundation), image: microfluidica/openfoam:13 (override via OFS_OPENFOAM_IMAGE env). Engine: OFS_ENGINE=demo (default; replays recorded cavity output, no Docker) | docker | native (ESI via installed OpenFOAM-vNNNN.app, core/engine/nativeEsi.ts; starter demo/starters/esi-cavity) | rust (built-in engine demo/engine/foam-engine, gitignored, built from the PRIVATE solver repo by scripts/build-engine.sh, reached through its API contract: core/engine/contractExecutor.ts over engineClient.ts, types in core/engine/api/ generated in the solver repo (never hand-edit); OFS_ENGINE_PROTOCOL=1 or an engine without `serve` uses the old JSON-lines adapter core/engine/rustEngine.ts; starter rust-cavity; blockMesh, setFields, icoFoam, simpleFoam/pimpleFoam laminar or kOmegaSST, laminar interFoam, scalarTransportFoam, potentialFoam, laminar buoyantBoussinesqPimpleFoam; function objects are skipped with -noFunctionObjects and named in a sidebar note) | auto (the app's setting, set by electron-main: built-in engine ONLY — no fallback to OpenFOAM/Docker/demo; engine missing → plain startup error; rustPreflight refuses unsupported steps/solvers with a plain 422, engineRefusalIn turns mid-run engine refusals into a plain message; the assistant's run_command smoke tests also go through the app's engine). Case Model → OpenFOAM case: core/compiler/compileCase.ts (wind tunnel/pipe → snappyHexMesh + simpleFoam; skipped once AI/editor edits the compiled files, projects/<id>/compiled.json); dam break uses demo/starters/esi-dambreak. Plan docs/plans/2026-12-16-native-esi.md
dockerode (Docker SDK for Node)
Results: own legacy-VTK parser + engine in renderer/lib/vtk/ (React never imports vtk.js); Setup forms derive from case dicts via renderer/lib/foam/

## Dev / build
`npm run dev`           Vite dev server + Electron (OFS_DEV=1, proxies :5173)
`npm run build:renderer`  Build renderer to renderer/dist/ · `build:results-artifact` + scripts/export-results-artifact.ts = read-only Results workspace as a claude.ai artifact (renderer/artifact/, static /api shim)
`npm run build:mac` / `build:win`  Package macOS / Windows app to dist/
`npm run ofs -- <cmd>`  Headless: drive the app without the window through the same backend API (scripts/ofs.ts → core/headless/: client, backend launcher, RunManager, dependency-free stdio MCP server `ofs mcp`); create/open/run/watch/stop/results. docs/HEADLESS.md
`scripts/share-demo.sh` Serve the local app to a remote viewer: Cloudflare tunnel + Basic-auth gate (`demo/publicProxy.ts`, needs `OFS_DEMO_PASSWORD`); demo-only, never packaged
Releases: CI builds both installers on push to main (.github/workflows/build-mac.yml →
tag `mac-latest`, build-windows.yml → tag `windows-latest`). Packaged app needs no
system Node — Electron's own Node runs the pre-bundled demo/server.compiled.js.
Anything the runtime reads from the repo (wiki/, docs/openfoam-v13/) must be listed in
electron-builder `files`, located via `resolveAppRoot()` from core/paths.ts (fixed
`../..` hops break once esbuild inlines core/** into demo/server.compiled.js), AND
present in both release workflows' `paths:` filters or that platform ships stale content.

## Key API surface (demo/server.ts)
GET  /api/projects                    list all projects
POST /api/projects                    create project → {id, name, status, createdAt}; body {scenario} also writes project.json (Case Model)
GET  /api/projects/:id                get project meta
DELETE /api/projects/:id              delete project
GET  /api/projects/:id/files          list case files → [{relPath}]
GET  /api/projects/:id/file?path=     read file content
POST /api/projects/:id/generate       SSE — multi-turn generation (AI SDK agent loop for API-key providers; Claude Code CLI tool-loop for `claude-cli`); claude-cli + openai-compatible get a post-generation blockMesh/setFields/foamRun validation loop with auto-diagnosis + applyFixes (demo/server.ts validateGeneratedCase); streams `draft-file` events for files written to the staging copy
POST /api/projects/:id/run            SSE — Docker: blockMesh, [setFields if setFieldsDict], foamToVTK (mesh), foamRun, foamToVTK (all times → run Fields view); body `{stage:'mesh'}` = blockMesh + checkMesh + mesh export only
POST /api/projects/:id/postprocess    SSE — re-run foamToVTK on a solved case (body {fields?: string[]})
GET  /api/projects/:id/runs           run history (newest first) → RunRecord[]
GET  /api/projects/:id/runs/:runId/log  stored log text for a finished run
GET  /api/projects/:id/commands       command history (newest first, ?limit=N)
GET  /api/projects/:id/vtk/manifest   VTK files + time series {files, series} (core/postprocess/vtkSeries.ts)
GET  /api/projects/:id/vtk/file?path= stream a VTK file (path-guarded, binary)
POST /api/projects/:id/apply-fix      apply a FileFix, increment retryCount, re-run (SSE)
GET|PUT /api/projects/:id/thumbnail   grid thumbnail (JPEG ≤512 KB); POST /settings/login-terminal opens CLI sign-in
DELETE /api/projects/:id/messages     clear chat history
GET  /settings                        current BYOK provider + model + redacted key flags
POST /settings                        update provider, model, API key, customBaseURL
POST /settings/api-key                back-compat: set raw Anthropic key (old clients); GET /api/engine engine + preview milestone; GET|PUT /api/projects/:id/model Case Model + issues

## Current stage: STAGES 0–5 COMPLETE

## Test commands (always in order, stop at first failure)
npm run test:stage0    # Docker + OpenFOAM environment (~5 min)
npm run test:stage1    # File generation, no Docker (~10 sec)
npm run test:stage2    # Mesh quality (~60 sec)
npm run test:stage3    # Solver execution (~3 min)
npm run test:stage4    # Ghia benchmark physics validation (~8 min)
npm run test:stage5    # Conversation + recovery tests
npm run test:agent     # Agent tools + DocsIndex unit tests (~1 sec, no LLM)
npm run test:postprocess # Results-tab VTK parser/surface/series unit tests (~1 sec, no Docker)
npm run test:unit      # All of tests/unit (agent + postprocess + paths + health + renderer), ~2 sec · test:headless = real backend + engine on the cavity (~2 sec, skips without demo/engine/foam-engine)

## Stage 0 success definition
All 5 tests pass:
- Docker is running and image exists
- Container starts and responds
- blockMesh runs on tutorial cavity case (exit 0)
- foamRun exits 0 (no FOAM FATAL ERROR)
- Log files are readable from host via volume mount

## Feature tracking
Feature PRDs: docs/features/F01–F05
Live TODO: docs/TODO.md — update status at the start and end of every session,
and whenever a subtask or test changes state.
Agent paper trail: docs/AGENT_CHANGES.md — append an entry whenever a development
agent changes code or docs.

## Hard rules
- path.join() always, never string concatenation for paths
- LF line endings for all OpenFOAM files, enforced in file writer
- All Docker commands go through core/docker/CommandRunner.ts allowlist
- No raw shell access ever exposed to the agent
- CLAUDE.md stays under 100 lines
- **After every code or doc change: append to docs/AGENT_CHANGES.md AND update CLAUDE.md if anything it describes has changed. No exceptions.**
