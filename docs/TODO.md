# OpenFOAM Studio — Live TODO

> **Rule:** Update this file at the start and end of every session, and whenever a subtask
> changes status. This is the single source of truth for what is being worked on.
>
> Status values: `pending` · `in-progress` · `done` · `blocked`  
> PRDs live in `docs/features/`.

---

## Claude Code plugin v0 — 2026-12-20

- `done` Package the headless MCP server as a plugin: `plugins/openfoam-studio/` (manifest,
  launcher, skill) + repo marketplace `.claude-plugin/marketplace.json`. Branch
  `plugin/claude-code-v0`, not merged.
- `done` Tests: `tests/unit/claudePlugin.test.ts`, `tests/headless/plugin.test.ts` (cavity over
  MCP through the launcher). `claude plugin validate` passes; Claude Code loads it and connects.
- `pending` Try it in the Claude Code desktop app on macOS.
- `pending` Run from the installed app alone (no checkout): bundle the MCP server with the app.
- `pending` Upgrade with the typed API (api/contract-v1) and the case-diagram tool.
- `pending` Public install (`/plugin marketplace add PKrunal26/openfoam-studio`): needs a decision.

 (no OpenFOAM install) — 2026-12-18

- `done` · Run path calls the bundled `foam-engine` binary (`OFS_ENGINE=rust`; `auto` prefers it)
- `done` · Preview P7 arm64 DMG built; packaged server ran the teaching cavity end to end with no OpenFOAM on PATH
- `pending` · Bundle the engine in CI release builds (workflows cannot reach the private solver repo yet)
- `in-progress` · Windows build of the engine + installer (P8 cross-built 2026-12-19; not yet run on Windows)
- `pending` · Engine: prghTotalPressure BC and VoF `interfaceCompression` scheme so OpenFOAM 13 dam breaks run as written; kEpsilon; interFoam/buoyant RAS
- `pending` · Universal (x86_64) Mac binary; signing/notarization covers the engine too
- `done` · Engine runs setFields + interFoam (dam break), laminar pimpleFoam, simpleFoam kOmegaSST
- `pending` · Foundation `incompressibleVoF` cases (AI-written dam breaks) need a Foundation→ESI translation like incompressibleFluid has
- `pending` · Cases the engine cannot run yet: snappyHexMesh (wind tunnel), transient RAS, schemes beyond what the solvers parse, curved blockMesh edges
- `pending` · Click through the Electron window itself (browser pane run done 2026-12-18) incl. Stop
- `pending` · Native project format (small project file + app-managed results)
- `done` · No silent fallback: `auto` = built-in engine only; unsupported cases refused in plain words (2026-12-19, branch native/engine-only-headless)
- `done` · Headless: `npm run ofs` CLI + stdio MCP server over the same backend API (docs/HEADLESS.md)
- `pending` · Headless from the packaged app (server.compiled.js under Electron's Node); Windows/Linux config paths
- `pending` · Headless/MCP: expose /generate (prompt → case) and apply-fix
- `pending` · Package the MCP server as a Claude Code plugin

## Native ESI app, phase by phase — 2026-12-16

Plan: `docs/plans/2026-12-16-native-esi.md`. Branch `native/esi` (worktree `.claude/worktrees/native-esi`).

- `done` · P0 engine seam: `core/engine` (OFS_ENGINE demo|docker, Demo executor), server wired
- `done` · P0 Case Model: `core/caseModel`, `project.json`, GET/PUT `/api/projects/:id/model`, scenarios
- `done` · P0 UI: Apple-style tokens, scenario cards on Home, Case Model view, Learn placeholder, Preview badge
- `done` · P0 DMG built and handed over (`OpenFOAM-Studio-Preview-P0-arm64.dmg`)
- `done` · Reverted the P0 restyle; P0/P1 screens rebuilt on the Classroom primitives
- `done` · Inspector column collapses (button, ⌘\ / Ctrl+\), remembered across projects
- `pending` · IA proposal (stages in the top bar) set aside: user keeps the current sidebar
- `done` · P1 Shape builder: three.js editor, box/cylinder/sphere, move/turn/size gizmo, holes, auto-sized wind tunnel, saved to project.json
- `done` · P1 DMG
- `done` · STL export of the shapes (`core/compiler/stl.ts`, one solid per part)
- `pending` · Holes actually cut (needs a CSG library such as Manifold; not installed)
- `done` · P2 native ESI engine wired: `OFS_ENGINE=native|auto` runs allowlisted commands through `OpenFOAM-vNNNN.app/Contents/Resources/etc/openfoam`; ESI icoFoam cavity starter; preview builds use `auto`
- `done` · P2 real solve: OpenFOAM v2606 (brew `gerlero/openfoam/openfoam`) runs the ESI cavity end to end in the app; Fields, Convergence and run checks pass
- `done` · P2 case folders with spaces: OpenFOAM rejects them (`fileName::stripInvalid`), and the packaged app keeps projects under `~/Library/Application Support/…`; the native engine now runs through a space-free symlink alias
- `done` · P2 ⌘\ hides and shows the side panel in the packaged app (checked by hand)
- `done` · Log headers on native print the translated ESI command
- `done` · P3 case compiler (`core/compiler/compileCase.ts`): wind tunnel and pipe from the Case Model → blockMesh + snappyHexMesh + simpleFoam (k-ω SST or laminar) + forceCoeffs; runs end to end on ESI v2606
- `done` · P3 snappy polyhedra exported with `foamToVTK -poly-decomp`; ESI `trapFpe:` banner no longer read as a fatal error
- `done` · P5 heat and dye: passive scalar via the `scalarTransport` function object (`0/T` or `0/dye`)
- `done` · P5 parts library (car, building, cyclist, drone arm) and Quick edit (plain-English edits of the Case Model, rule-based, no AI)
- `done` · P5 guided lessons (5) in Learn, each creating its own project
- `pending` · P5 STEP/STL import (needs OpenCascade; not installed)
- `pending` · P5 AI edits through the Assistant writing the Case Model (Quick edit is the stand-in)
- `done` · P6 dam break: ESI interFoam tutorial as a scenario (setFields + interFoam), Fields show alpha.water over 21 times
- `done` · P6 run report: GET `/api/projects/:id/runs/:runId/report` (HTML), in the Export menu
- `pending` · P6 CHT (chtMultiRegionFoam) and compressible (rhoSimpleFoam)
- `done` · P4 Windows installer builds (`OpenFOAM-Studio-Preview-P6-Setup-x64.exe`); engine falls back to the labelled demo engine
- `done` · Assistant-written (Foundation) cases run on the native ESI engine: run copies are translated (`core/engine/foundationToEsi.ts`, incompressibleFluid only) and post-generation validation uses the run's engine
- `pending` · Translate more Foundation modules for native (incompressibleVoF → interFoam, fluid → rhoSimpleFoam/buoyant)
- `pending` · Results viewer zooms slowly on small features (a 1 m dune in a 90 m domain needed ~100 wheel ticks)
- `pending` · P4 native ESI engine on Windows (unproven; needs an OpenFOAM for Windows install to test)
- `done` · 2026-12-17 Preview P6 installers rebuilt from 370152a; Mac DMG installed and all four scenarios solved natively (`docs/releases/2026-12-17-preview-p6.md`)
- `blocked` · Windows installer run on a real Windows 10/11 x64 PC (no Windows machine or VM here)
- `pending` · Sign and notarize the Mac app; Authenticode-sign the Windows installer (unsigned builds warn on first open)
- `pending` · New shape projects show cavity setup pages until the first shape is saved

## UI fixes and public-alpha distribution — 2026-12-08

Plan: `docs/plans/2026-12-08-ui-and-distribution.md`. Audience: public alpha; AWS credit $1,000.

- `pending` · A1 screen × state inventory (`docs/audit/ui-matrix.md`)
- `pending` · A2 Docker-free, LLM-free fixture projects + `?fixture=` mode
- `pending` · A3 Playwright journeys, screenshot diffs, axe, bundle size in CI
- `pending` · A4 fixes by severity (P0 → P2), A5 five-stranger install test
- `pending` · B1 versioned releases, electron-updater, launch P1s, `asar: true`
- `pending` · B2 signing: Apple Developer ID + notarization; SignPath or Azure Trusted Signing
- `pending` · B3 GitHub Pages downloads page
- `pending` · B4 Claude plugin spike (MCP server over `core/` tools + skills)
- `pending` · B5 AWS cloud runner pilot (Fargate Spot, capped), only after alpha demand
- `in-progress` · B4 Claude Code plugin moved first (Claude Code only, no chat app)
- `done` · Probe plugin `spikes/claude-plugin-probe` built (image, MCP App, Browser pane, side pane, progress, elicitation)
- `done` · Artifact route: probe viewer published as a private claude.ai artifact via the claude-artifacts connector (`spikes/claude-plugin-probe/artifact/mesh-viewer.html`)
- `done` · Results artifact = the app's own Results workspace (pipeline, filters, legend, time, probe) built from `renderer/artifact/` with a static `/api` shim; `npm run build:results-artifact` then `scripts/export-results-artifact.ts <project dir>`. The first canvas-only page was dropped (user: UI too weak)
- `done` · Results viewer: X / Y / Z labels on the orientation axes (app + artifact); artifact header "Get OpenFOAM Studio" link
- `pending` · Orientation marker overlaps the colour bar's bottom tick in narrow views
- `pending` · Results artifact: user to confirm it renders on claude.ai; then a plugin skill that runs build + export + publish after a solve
- `pending` · Compare with existing plugins before building: CFDAgent (Anthropic directory), Foam-Agent skills, openfoam-mcp (25 tools), parapilot / viznoir (headless VTK render MCPs), LLNL paraview_mcp
- `done` · Probe automated tests: validate, install/uninstall, MCP edge cases, headless Claude Code end-to-end, mod `claude plugin test` (see `spikes/claude-plugin-probe/RESULTS.md`)
- `pending` · Real plugin: skill must also trigger by plain words (Haiku skipped it); name tools explicitly; add icon + author; decide how to handle no `node` on PATH
- `pending` · Run the probe in the desktop Code tab, a terminal and VS Code; fill `spikes/claude-plugin-probe/RESULTS.md`
- `done` · No paid signing: ship unsigned with first-launch steps, apply to SignPath Foundation
- `blocked` · AWS credit expiry date

## Desktop UI revamp to the Classroom design — 2026-12-07

Plan: `docs/plans/2026-12-07-classroom-ui-revamp.md`. Branch `ui/classroom-revamp`.

- `done` · Tokens, fonts and primitives ported from `classroom/web`
- `done` · Workbench shell: top bar, left sidebar (Geometry / Setup / Case files / Runs), Assistant in right column
- `done` · Setup tree derived from case dictionaries, Inspector forms (tests first)
- `done` · Results pipeline restyled into the Inspector column, floating viewport tools
- `done` · Geometry, Case files, Log, Convergence, Commands views
- `done` · Home project cards, settings and setup modals
- `done` · Verification in the running app (copied projects, port 3477); docs
- `pending` · Not yet seen in the app: the diagnosis block after a failed run,
  compare view and probe on a 3D case, the packaged Electron build
- `done` · Window chrome: native title bar hidden, header is the drag handle,
  traffic lights inset (macOS) / caption overlay (Windows)
- `done` · Project-grid thumbnails captured from the newest solved run's Fields view
- `done` · "Open Terminal" sign-in for the Claude Code / Codex CLIs (Settings + Setup)
- `done` · Claude CLI agent: live progress (thinking tokens, file being written),
  ticking clock in the panel, deadline reported as an error instead of
  "No case files changed"
- `done` · Case files shows the assistant's files as read-only drafts while it
  is still working (`draft-file` SSE events from the staging copy)
- `done` · Generate mesh: mesh-only run (blockMesh + checkMesh + mesh export),
  labelled Mesh N in Runs, ends on Geometry
- `done` · Geometry shows a 2D case's cells: the empty front/back faces that
  foamToVTK does not write are rebuilt from the internal mesh; the camera fits
  long domains in narrow viewports
- `done` · Setup no longer goes blank ("No case yet") after a hot reload in the
  dev app; a failed read of the case files shows the error and Retry
- `done` · Results filters always visible ("Add to the view"), streamlines seeded
  at the inlet, colour legend in the interface faces instead of serif
- `pending` · Not yet seen in the app: a draft over an existing file (an edit
  turn), Generate mesh failing on a broken blockMeshDict
- `done` · Fixes from the cylinder walk-through: assistant panel overflow, Escape
  after a connection test, solver tag from controlDict, Convert results for a
  selected run, server reasons shown for refused streams
- `done` · Cylinder-in-channel (Re 100) end to end with the Claude CLI on the
  `sonnet` alias: case written in ~1 min, validation passed, three runs solved,
  Cd 1.39, Cl ±0.38, St 0.165; Fields, Convergence, Log and thumbnail checked.
  The saved custom model `claude-sonnet-4-6` thought 10+ min without writing
- `done` · Fixes from the cylinder run: page froze while a run streamed (log and
  residual events now batched, Log view shows the last 2,000 lines), residual
  chart drew PIMPLE correctors as a solid band (first residual per field per
  step), live chart kept only 2,000 points, Settings editable before it loaded,
  blockMesh `defaultPatch` missing from patch count and setup forms

---

## Demo-day failures from the professor review — 2026-10-31

Two cases failed in front of the review group. Both root causes were found, reproduced
and fixed; neither was a physics or solver-selection problem.

- `done` · `Dam break case` (project `2c80eae6`) failed at `setFields` with
  `Expected a ')' or a '}' while reading List ... 0/alpha.water at line 44`. The generated
  `0/alpha.water` declared `nonuniform List<scalar> 1024` and then wrote 33 rows of 32
  values, which is 1056. The header length is authoritative, so OpenFOAM stopped at the
  surplus. The hand-written list was also redundant: `system/setFieldsDict` already sets
  the same field. Not a duplicate default value, which is how the meeting notes recorded it.
- `done` · Axisymmetric sphere wedge (project `38a42f19`) failed at `checkMesh` with
  `Wedge patch back not planar ... by 9.02672e-08 metre` and `Failed 1 mesh checks`
  (exit 1). Every wedge coordinate was written to six decimal places, which leaves the
  small `z` component with four significant digits; the implied half-angle drifted to
  2.50001 degrees and arc points left the plane by 7e-8 to 9e-7 m.
- `done` · Added `core/run/caseLint.ts`: static checks for nonuniform list length and
  wedge planarity, wired into `inspectCaseReadiness`, so both defects are caught before
  a container starts. 14 new unit tests, written before the implementation.
- `done` · Added two deterministic recovery rules to `core/agent/ErrorRecovery.ts`
  (`field-list-length-mismatch`, `wedge-not-planar`). Applied to the two real failing
  projects, both then pass in Docker: wedge `Mesh OK` with the angle exactly 2.5 degrees,
  dam break `blockMesh`/`checkMesh`/`setFields`/`foamRun` all exit 0 and advance to 0.05 s.
- `done` · Prevention: generator prompt now forbids hand-counted `nonuniform List` initial
  fields and requires 12-significant-digit wedge coordinates derived from the radius.
  `wiki/errors/common-failures.md` gained sections 10 and 11.
- `done` · Third failure, found while auditing the project directory: `Dam break case`
  (project `b96e20b7`) never reached a run at all. It is `validation-failed` because the
  generator never wrote `constant/phaseProperties`, although its own summary described
  surface tension of 0.07 N/m. `inspectCaseReadiness` caught it, so nothing bad ran, but
  the user saw a confident summary followed by a failure. The generator prompt now
  requires listing the case directory to confirm every solver-required file exists before
  calling `finish`, and requires naming the missing file instead of claiming success.
- `pending` · Stronger guard for the same class of defect: `finish` in `core/agent/tools.ts`
  does not consult `inspectCaseReadiness`, and `stopWhen: hasToolCall('finish')` ends the
  loop whatever the tool returns, so the prompt rule is advisory only. Making the loop
  refuse one finish on a case the gate would reject needs an AgentLoop change.
- `pending` · Define the 5-10 fixed class test cases the professor asked for and run the
  whole set, so these two are not the only non-tutorial cases with evidence.
- `pending` · Multi-user concurrency is still untested; one simulation runs at a time.
- `pending` · FOSSEE introduction (Chandan Bose) via the professor's email offer.
- `pending` · Shared lab instance hosting, and whether CDAC academic compute covers it.

## Password-gated demo sharing — 2026-10-29

- `done` · Basic-auth gate in front of the local server (`demo/publicProxy.ts`, `demo/startPublicProxy.ts`, `scripts/share-demo.sh`), 4 unit tests, host/origin rewrite verified end to end against the real server. App guards unchanged.
- `done` · Named tunnel `ofs-demo` created, `ofs.pkrunal.com` CNAMEd to it, `~/.cloudflared/config.yml` written; live HTTPS pass verified (gate rejects, app/API/VTK/bundles all 200 via Cloudflare), then taken offline (530).
- `done` · SPA confirmed booting in a browser over the tunnel.
- `done` · Onboarding flagged `AI provider configured` as failing: the standalone `claude` CLI reported `loggedIn: false`, and generation then failed the version gate in `core/agent/claude-runner.ts` (2.1.201 against a required 2.1.248+ inside the 2.1 series). Owner signed the CLI in and installed 2.1.308. All four health checks now pass, provider `claude-cli`, model `sonnet` (the CLI resolves that alias to the current Sonnet; an exact `claude-sonnet-5-5` pin exists only on the key-based `anthropic` provider).
- `pending` · Retry a generation and a solver run from the remote browser; neither has been exercised through the tunnel yet.
- `done` · Created and solved `Lid-driven cavity (measured run)` (project `39b75736`, run `328469c1`, all commands exit 0, 303 VTK files). `solved-cavity` reference project kept alongside it as the instant-load fallback.
- `pending` · Decide whether Cloudflare Access email OTP goes in front of the password gate.

## Dependency onboarding audit correction — 2026-10-08

- `in-progress` · Expand the incomplete prepared-machine audit to Docker installation/startup, OpenFOAM image acquisition, cancellation/failure/retry and CLI installation/authentication. Clearly separate controlled missing-dependency captures from real machine/install evidence.

## Current onboarding audit — 2026-10-08

- `done` · Captured current first-launch, setup, provider choice, validation, inspect mode, starter, parameters and reference results in disposable data. Report: [ONBOARDING_AUDIT_2026-10-08.md](ONBOARDING_AUDIT_2026-10-08.md).
- `pending` · O01–O08: separate local-run/AI readiness; fix dropdown Escape; clarify selected-provider setup; announce/focus validation errors; expose only the top modal; simplify first parameter review and duplicate home actions; guard Settings loading. No product changes in this audit.

## Pull request and merge — 2026-10-08

- `done` · Prepared the completed launch fixes and CLI/setup follow-up for the user-authorized pull request and merge. Automatic PR checks verify units/types/builds/assets; full ordered simulation validation remains mandatory for release candidates. GitHub records the final PR checks, commit and merge status.

## CLI provider choice — 2026-10-08

- `done` · Restore both Codex CLI and Claude Code CLI in Settings; preserve explicit provider/model choices; retain Codex as the unconfigured default.
- `done` · Verified config/REST/UI persistence and selected-provider connection/recovery routing. Setup instructions no longer masquerade as terminal commands. 281 unit regressions, 15 affected Stage 0 checks, three typechecks and builds passed. Refreshed ARM64 installer integrity and actual mounted payload comparison passed. Live Claude connection failed on this machine; fresh authentication/model access is required. Earlier ordered CFD stage evidence remains recorded separately in the launch report.

## Project lead launch audit — 2026-10-07

### Implementation — Sol agents (finished 2026-10-08)

- `done` · Core/AI and recovery safety; restricted Codex/Sol default; solver-aware validation and Docker lifecycle.
- `done` · Shared safe editor buffers, Save and run, cancellation/project isolation, guided FTUX, explicit question mode, accessibility and historical results.
- `done` · Provider/health/configuration, encrypted desktop credentials, durable data/export, build/type/release gates and packaging safeguards.
- `done` · Lead integration: transactional generation/recovery, authenticated bounded requests, job ownership, immutable run evidence and provenance.
- `done` · Ordered Stage 0–5: **15 + 11 + 3 + 8 + 3 + 9 = 49 passed**. Final units **274/274**; three typechecks and renderer/server builds passed. Actual Codex production HTTP journeys passed.
- `done` · Final ARM64 DMG built and verified; actual mounted payload matches reviewed build. Packaged starter → Save and run → archived results, clean quit and relaunch passed in disposable data. Installer/checksum/native evidence recorded in the implementation report.
- `blocked` · Broad public promotion: needs a reviewed immutable commit, signing/notarization where promised, clean-machine macOS Intel/ARM64 and Windows x64 install/data-preservation proof, advertised-provider fresh-account journeys and five representative user sessions. These are external release gates, not implemented-code failures.
- Follow-through report: [LAUNCH_IMPLEMENTATION_REPORT.md](LAUNCH_IMPLEMENTATION_REPORT.md). Original audit below is historical evidence of the pre-fix state.

- `done` · Reviewed FTUX, workbench, AI and CFD reliability, security, packaging, and announcement readiness against the current working tree. Report: [LAUNCH_READINESS_REPORT.md](LAUNCH_READINESS_REPORT.md), with 25 prioritized findings, visual evidence, work packages, and release acceptance gates. Existing local changes preserved; no production code changed.
- Verification: Stage 0 failed (missing OpenFOAM image plus provider-dependent CLI expectation; 8 passed, 2 failed, 5 environment tests blocked). Stages 1–5 stopped. Renderer typecheck and renderer/server builds passed; root `tsc --noEmit` failed. A directory-read request reproduced a backend crash in an isolated audit project. Downstream UI inspection used explicitly labeled visual fixtures, not a successful solver run.
- `done` · Source fixes and ordered local validation are complete. Publication/artifact and external journey gates remain explicitly open in the implementation report.

## Historical public release readiness (2026-07-26)

### First fixes — 2026-09-15

- Implemented strict localhost Host/Origin checks and removed wildcard CORS, including SSE. Local command-line clients remain supported; per-launch authentication remains follow-up work.
- Made AI Settings accessible from the setup gate; closing Settings rechecks readiness. Docker repair no longer installs optional Claude CLI packages.
- Verification: renderer typecheck and server bundle pass. Stage 0 fails because the OpenFOAM image is missing and an existing CLI test assumes the CLI provider regardless of local configuration. Stages 1–5 not run.

Audit of the "download from GitHub, run with no dependencies" path, verified against
a real packaged build rather than the configs.

| Item | Status |
|------|--------|
| P0 · macOS release artifact — `.github/workflows/build-mac.yml`, arm64 + x64 DMG → tag `mac-latest` | `done` |
| P0 · Ship `wiki/` + `docs/openfoam-v13/` in packaged builds (electron-builder `files`) | `done` |
| P0 · `resolveAppRoot()` (`core/paths.ts`) so DocsIndex/Reviewer find the wiki after esbuild inlines core/** | `done` |
| P0 · Timeouts on Docker health probes + failed probe reported as `ok:false` instead of silence | `done` |
| P0 · Kill the backend on `app.quit()` (Electron skips `window-all-closed`); adopt an existing :3456 server | `done` |
| P1 · `docker`/`npm` auto-fix commands spawn bare names — Finder-launched mac app has a minimal PATH | `pending` |
| P1 · Non-Docker-Desktop socket support (Colima / OrbStack / Rancher / podman, `DOCKER_HOST`) | `pending` |
| P1 · Top-level try/catch on the HTTP handler; `/health/fix` is unwrapped (unhandled rejection kills the server) | `pending` |
| P1 · Versioned releases instead of rolling per-platform tags that CI deletes and recreates | `pending` |
| P2 · Remove empty `main/ipc` stub; Obsidian cruft in `wiki/` (`Untitled.base`, `dashboard.md`) ships in the app | `pending` |
| P2 · `engines` field in package.json; reconsider `asar:false` (ships readable source, 520 MB bundles) | `pending` |

**Tests:** `npm run test:unit` — 130 unit tests green (adds `tests/unit/paths.test.ts`,
`tests/unit/health.test.ts`, `tests/unit/renderer/`). Stage 0–5 not re-run: Docker Desktop
is wedged on the dev machine, and `core/health.ts` changes need a stage0 pass once it is back.

---

## Feature Backlog (priority order)

| # | Feature | ICE | Status | PRD |
|---|---------|-----|--------|-----|
| F01 | Setup / health check page | 20.0 | `done` | [F01](features/F01-setup-health-check.md) |
| F04 | Stage 5: conversation test (write first, TDD) | 10.0 | `done` | [F04](features/F04-stage5-conversation-test.md) |
| F02 | Conversational follow-up (second prompt) | 6.7 | `done` | [F02](features/F02-conversational-followup.md) |
| F03 | Residual convergence plot | 7.5 | `done` | [F03](features/F03-residual-plot.md) |
| F05 | Error recovery loop with approval gate | 5.0 | `done` | [F05](features/F05-error-recovery-loop.md) |

---

## F01 — Setup / Health Check Page

**Status:** `done` ✓

| Subtask | Status |
|---------|--------|
| S1 · `GET /health` endpoint (Docker ping, image check, Claude CLI check) | `done` |
| S2 · Setup view in `demo/index.html` (checklist, fix instructions, re-check button, auto-fix log) | `done` |
| S3 · App startup: gate home/project views behind health check | `done` |
| S4 · Fix instruction copy for each failure case | `done` |
| S5 · `POST /health/fix` auto-repair endpoint + allowlisted host commands | `done` |

**Tests:**

| Test | Status |
|------|--------|
| Happy path: ok:true, all 3 checks pass | `done` |
| Responds in < 2 s | `done` |
| Docker unreachable: docker + image fail | `done` |
| Claude CLI missing: claude_cli fails | `done` |
| Response shape: all fields present, correct order | `done` |

**Files:**
- `core/health.ts` — `runHealthChecks()` function (new)
- `core/docker/CommandRunner.ts` — centralized allowlisted Docker execution
- `core/setup/HostCommandRunner.ts` — allowlisted host repair commands
- `demo/server.ts` — `GET /health` + `POST /health/fix`
- `demo/index.html` — setup view, auto-fix button, repair log
- `tests/stage0/health.test.ts` — health + repair-plan coverage

---

## F04 — Stage 5: Conversational Loop Test

**Status:** `done` ✓

| Subtask | Status |
|---------|--------|
| S1 · Create `tests/stage5/conversation.test.ts` | `done` |
| S2 · Turn 1 block: generate Re=100, assert 8 files, assert nu=0.001 | `done` |
| S3 · Turn 2 block: change to Re=400, assert 1 file, assert nu=0.00025 | `done` |
| S4 · Turn 3 block: extend to 2 s, assert 1 file (controlDict) | `done` |

**Tests:** This feature IS the tests.

---

## F03 — Residual Convergence Plot

**Status:** `done` ✓

| Subtask | Status |
|---------|--------|
| S1 · Residual log parser (regex for icoFoam/foamRun/GAMG lines) | `done` |
| S2 · Emit `residual` SSE events from `handleRun` | `done` |
| S3 · Accumulate residuals in `demo/index.html` during stream | `done` |
| S4 · Render SVG chart after `done` event (log scale, 3 fields, legend) | `done` |
| S5 · Convergence verdict below chart | `done` |

**Tests:**

| Test | Status |
|------|--------|
| Parser extracts Ux, Uy, p from sample icoFoam log | `done` |
| Parser handles GAMG p lines | `done` |
| Parser returns `{}` for log with no solver lines | `done` |
| SSE stream emits ≥1 residual event per field in full run | `done` (requires Docker to verify) |

---

## F02 — Conversational Follow-up

**Status:** `done` ✓

| Subtask | Status |
|---------|--------|
| S1 · Extend `ProjectMeta` with `messages: Message[]` | `done` |
| S2 · Update `/generate` to accept and persist conversation history | `done` |
| S3 · Update `FileGenerator.ts` to accept history and pass to Claude | `done` |
| S4 · Update chat panel in `demo/index.html` (load history, sticky run, clear chat, re-enable input) | `done` |
| S5 · `GET /api/projects/:id` returns `messages` (no change needed — field in meta) | `done` |
| S6 · Delta-write: only overwrite changed files on refinement turns | `done` |
| S7 · `DELETE /api/projects/:id/messages` endpoint (clear chat) | `done` |

**Tests:**

| Test | Status |
|------|--------|
| Stage 5 F04 passes (3-turn conversation) | `done` |
| Stage 1 regression: file generation unchanged | `done` |

---

## F05 — Error Recovery Loop

**Status:** `done` ✓

| Subtask | Status |
|---------|--------|
| S1 · `core/agent/ErrorRecovery.ts` with `diagnose(log)` | `done` |
| S2 · Update `handleRun`: collect log, call diagnose, emit diagnosis SSE | `done` |
| S3 · Render diagnosis + approval gate in `demo/index.html` | `done` |
| S4 · `POST /api/projects/:id/apply-fix` endpoint | `done` |
| S5 · Exhaustion handling (3 retries → manual edit message) | `done` |
| S6 · Unit tests for `ErrorRecovery.diagnose` | `done` |

**Tests:**

| Test | Status |
|------|--------|
| `diagnose` returns correct fix for bad BC | `done` |
| `diagnose` returns correct fix for missing pRef | `done` |
| `diagnose` returns correct fix for high Courant | `done` |
| `diagnose` returns null for unknown error | `done` |
| Integration: inject bad BC → auto-recover in ≤2 retries | `done` (written; requires Docker to run) |

---

## F06 — Results Visualization (CFD-Post-style viewer)

**Status:** `done` ✓ (P0 + P1 + P2)

| Subtask | Status |
|---------|--------|
| P0 · Post-solve foamToVTK (all time steps, -useTimeName) wired into run pipeline | `done` |
| P0 · `POST /postprocess` endpoint (convert solved cases on demand) | `done` |
| P0 · Manifest v2: time series with float times (`core/postprocess/vtkSeries.ts`) | `done` |
| P0 · Legacy VTK parser + surface extraction (`renderer/lib/vtk/`, TDD) | `done` |
| P0 · ResultsEngine (vtk.js isolated): coloring, colormaps, scalar bar, axes widget, camera snaps | `done` |
| P0 · Results tab UI: pipeline tree, properties panel, time transport, playback | `done` |
| P1 · Slice / cut plane (origin + normal; axis presets + offset slider — draggable widget dropped, vtk.js v35 limitation) | `done` |
| P1 · Clip (keep one side) | `done` |
| P1 · Vector glyphs (arrows, density + scale) | `done` |
| P1 · Streamlines (line rake seeds, RK4, color by magnitude) | `done` |
| P1 · Iso-surfaces (value slider) | `done` |
| P2 · Probe at point, two-viewport compare (shared camera) | `done` |
| P2 · Screenshot export + background toggle | `done` (landed early with P0) |

**Tests:** `npm run test:postprocess` — 79 unit tests (parser, surface, series, data cache, tet decomposition, slice/iso/clip, streamlines, glyphs, probe, WebGL context guards), all green.

**Robustness (2026-06-14):** vtk.js viewers no longer blank the whole app on WebGL context loss — `ViewerErrorBoundary` + proactive `webglcontextlost`/`webglcontextrestored` handling with a Retry fallback (`renderer/lib/vtk/webgl.ts`, TDD). Complements PR #16 (hardware accel) which fixed the always-black case.

---

## Completed

- **F01** — Setup / Health Check Page
- **F04** — Stage 5 Conversational Loop Test  
- **F02** — Conversational Follow-up (Cursor-style multi-turn chat)

---

_Last updated: 2026-10-08 — Both CLI choices and setup guidance fixed; 281 units and affected Stage 0 pass. Earlier ordered Stage 0–5 evidence retained separately. See the launch implementation report for current candidate evidence and external promotion gates._
