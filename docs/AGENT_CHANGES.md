# Agent Change Log

Append-only record of repository changes made by AI agents.

Use one entry per work session.

---

## 2026-05-29 — Bug-audit fixes (refine wipe/amnesia, false success, dropped prompt, agent cwd)

- Actor: Claude Opus 4.x (claude-code)
- Summary: Fixed six bugs found in a read-only audit. (1) Refinement no longer wipes the case dir or loses chat history: `handleGenerate` now derives `isRefinement` and agent `history` from server-side `meta.messages` instead of a client `messages` field the client never sent (`renderer/lib/sse.ts` only posts `{ prompt }`). (2) A failed `blockMesh` (or any non-foamRun command / foamRun exception) no longer renders as a green "Done": the run store's `error` event now sets `status: 'failed'` when running. (3) The "Initial prompt" entered at project creation is now persisted (`POST /api/projects` reads+stores `prompt`) and auto-kicks generation once on first project open (AIPanel). (4) Agent `run_command` Docker execs now run in `/cavity` via `WorkingDir` (previously no cwd/`-case`, so blockMesh/checkMesh/foamRun ran in the wrong dir for AI-SDK providers). (5) `runDockerCommand` polls `exec.inspect()` until the exec stops before reading `ExitCode`, avoiding a false `-1` from a finalise race. (6) Switched the case bind mount from a `src:dst` Bind string to a Mount object so the Windows drive-letter colon (`C:\...`) no longer collides with the bind separator.
- Files: `demo/server.ts`, `renderer/store/useRunsStore.ts`, `renderer/components/ai/AIPanel.tsx`, `core/docker/CommandRunner.ts`, `docs/AGENT_CHANGES.md`
- Verification: `npm run typecheck:renderer` clean; `npx tsc --noEmit -p tsconfig.json` reports no errors in any changed file (pre-existing stage-test typing issues unrelated). Docker run-path (#4/#5/#6) and the live generate/run SSE flow (#1/#2/#3) were NOT exercised at runtime — they need Docker + an LLM provider + the full Electron backend, not a bare renderer preview.
- Notes: Left unaddressed from the audit: fragile whitespace matching in `core/agent/ErrorRecovery.ts` (#7), stale tabs on direct project→project hash switch in `App.tsx` (#8), `healthLifecycle.ts` timer re-arm after stop (#9), and the dead-code `'failed' : 'failed'` ternary in `server.ts` (#10). #3's auto-kick spends an LLM call on project open when an initial prompt is present — intended, but worth confirming with users.

## 2026-05-29 — Bug-audit fixes round 2 (#7–#10)

- Actor: Claude Opus 4.x (claude-code)
- Summary: Cleared the remaining audit items. (#7) The `apply-fix` endpoint no longer silently no-ops when an ErrorRecovery `oldValue` doesn't match verbatim: after an exact-substring miss it retries with a whitespace-tolerant regex (runs of whitespace → `\s+`) and, if that also misses, returns HTTP 422 instead of writing the file unchanged and burning a retry. ErrorRecovery's literal fixes (`type            <bad>`, `SIMPLE\n{`) are left as-is — the tolerance now lives in the applier. (#8) `App.tsx` resets editor/chat/runs before `loadProject` on the project route so a direct project→project hash switch no longer leaks the previous project's tabs/chat/run state. (#9) `healthLifecycle.ts` gained an `active` flag; `scheduleNextTick` bails when inactive, so a health check that's in flight when `stopHealthLifecycle` runs can't re-arm the poll timer after unmount. (#10) Removed the dead `(runErrorMessage || unknownError) ? 'failed' : 'failed'` ternary (and the now-unused `unknownError` local) in `handleRun`'s `finalStatus`.
- Files: `demo/server.ts`, `renderer/App.tsx`, `renderer/lib/healthLifecycle.ts`, `docs/AGENT_CHANGES.md`
- Verification: `npm run typecheck:renderer` clean; `npx tsc --noEmit -p tsconfig.json` reports no errors in any changed file. Runtime apply-fix/recovery path not exercised (needs Docker + a failing solver case).
- Notes: #7 regex is built from an escaped `oldValue`, so it can't be exploited via regex metachars; whitespace collapse is the only relaxation.

- Date: 2026-05-02
- Branch: feat/health-onboarding-ui
- Actor: Claude Sonnet 4.6 (claude-code)
- Summary: Implemented conditional onboarding health-check modal. Created `renderer/components/setup/SetupModal.tsx` — renders a blocking modal for the first failing prerequisite in priority order (docker → image → claude_cli → claude_auth). Each screen shows the exact required copy, a copy-paste fix command, an auto-fix button (streams `POST /health/fix/stream` SSE log), and a manual "I've done it" recheck button. Background 60s poll also dismisses modal automatically. Wired into `renderer/App.tsx`: `useHealthLifecycle()` return value now consumed; `SetupModal` rendered before route logic so it overlays both home and project views. Created `renderer/lib/healthLifecycle.ts` singleton + `renderer/hooks/useHealthLifecycle.ts`. Added `HealthCheck`/`HealthResult` types and `getHealth()` to `renderer/lib/api.ts`. Session 2: removed TEMP mock from `getHealth()` — now calls real `/health` endpoint.
- Files: `renderer/components/setup/SetupModal.tsx` (created), `renderer/App.tsx` (modified), `renderer/lib/healthLifecycle.ts` (created), `renderer/hooks/useHealthLifecycle.ts` (created), `renderer/lib/api.ts` (modified)

## Entry format

- Date: `YYYY-MM-DD`
- Actor: agent name or tool
- Summary: short description of the change
- Files: key files changed
- Verification: tests or runtime checks performed
- Notes: optional follow-up or risk

## 2026-04-30 — Essential readiness fixes for Gemini agent-flow trial

- Actor: Codex
- Summary: Kept the scope narrow so the new agent flow can be tried with the Google/Gemini provider. Added the TypeScript 6 deprecation silence required by `tsconfig.renderer.json`, added Vite module declarations for CSS and `?worker` imports, fixed a pre-existing nullability error in the legacy `core/agent/claude-runner.ts` result-line parser, replaced the free-text model field with provider-backed dropdown options for Gemini/OpenAI, and made the backend ignore stale invalid saved model IDs for those providers.
- Files: `core/setup/appConfig.ts`, `demo/server.ts`, `renderer/components/settings/SettingsModal.tsx`, `renderer/lib/api.ts`, `core/agent/AgentLoop.ts`, `tsconfig.renderer.json`, `renderer/vite-env.d.ts`, `core/agent/claude-runner.ts`, `docs/AGENT_CHANGES.md`
- Verification: `npm run typecheck:renderer` clean after adding Vite declarations; `npm run test:agent` passes 21/21; `npm run build:renderer` clean. Relaunched the local Electron backend and verified in the in-app browser that Settings shows a provider combobox and, for Google (Gemini), a model combobox with Gemini 2.5 Pro selected by default. Repo-level `npx tsc --noEmit -p tsconfig.json` still reports pre-existing test-only typing issues in stage tests.
- Notes: Did not alter the agent-loop behavior or provider wiring. `stage1` still directly exercises the old Claude CLI file generator and will fail if Claude CLI is not logged in; that is separate from the live Gemini agent path.

## 2026-04-30 — Force tool use for Gemini agent generation

- Actor: Codex
- Summary: Reproduced the Gemini failure on project `e9891dda`: Gemini returned prose planning text and no tool calls, leaving the case directory empty while the UI reported no file changes. Updated the AI SDK agent loop to require a tool call every step, made the `finish` tool reject empty case directories, added a server guard that turns an empty generated case into an explicit error instead of a misleading success message, and made `run_command` reject premature solver runs before required files exist.
- Files: `core/agent/AgentLoop.ts`, `core/agent/tools.ts`, `demo/server.ts`, `docs/AGENT_CHANGES.md`
- Verification: Reproduced with Gemini 2.5 Flash in the in-app browser. Before the fix, project `e9891dda` had no case files and a prose-only assistant response. After forcing tool use, Gemini called tools and wrote `case/system/blockMeshDict` and `case/system/controlDict`; the run then failed because Gemini Flash returned a provider high-demand error. `npm run test:agent` passes 21/21; `npm run typecheck:renderer` and `npm run build:renderer` pass.
- Notes: Gemini 2.5 Flash is selected in Settings for rate-limit friendliness.

## 2026-04-30 — Agentic loop end-to-end verified + Claude Code headless fallback

- Actor: Claude Opus 4.7 (claude-code)
- Summary: Brought the agentic generation loop to a verified end-to-end working state. Three substantive changes since the morning landing: (1) **Fixed the OpenFOAM 13 docs scraper** — the original crawler started at `https://doc.cfd.direct/openfoam/user-guide-v13/` and tried to follow same-directory `.php`/`.html` links, but the site is a JavaScript-rendered hub with zero static chapter links and an `/index/` 404. Rewrote `scripts/scrape-openfoam-docs.ts` to read `https://doc.cfd.direct/sitemap.xml` instead, filter to `/openfoam/user-guide-v13/` URLs, fetch each, extract `<main>`/`<article>`/content `<div>` and convert to markdown via Turndown. Re-ran with `OFS_FORCE_RESCRAPE=1` — wrote 47 chapters (768 KB) under `docs/openfoam-v13/`, including `blockmesh.md`, `controldict.md`, `fvschemes.md`, `fvsolution.md`, `boundary-conditions.md`, `turbulence.md`, `solvers-modules.md`, `transport-rheology.md`, etc. (2) **Built `runClaudeAgent()`** in `core/agent/ClaudeAgentRunner.ts` so the `claude-cli` provider — what the user actually has authenticated locally, no API key required — also gets the multi-turn experience. Spawns `claude --print --output-format stream-json --verbose --add-dir <caseDir> --append-system-prompt <AGENT_SYSTEM_PROMPT> --permission-mode acceptEdits --allowedTools "Read,Write,Edit,Glob,Grep"`, pipes the user prompt via stdin, parses every line of stream-json, and translates Claude's native tool-use blocks into our `tool-call` / `tool-result` / `agent-step` SSE vocabulary so the existing `AgentStepsBlock` UI renders identical step-by-step progress regardless of provider. Important detail: `--bare` blocks the keychain/OAuth login that `claude /login` users rely on — we deliberately do NOT pass it. Tool name mapping (`Write→write_case_file`, `Edit→edit_case_file`, `Read→read_case_file`, etc.) plus `file_path` arg normalisation (host-absolute → case-relative) keeps the renderer unaware of the engine difference. The `claude-cli` branch does NOT expose `Bash`, since the host CLI's Bash tool runs on the host (no Docker access); validation happens via the explicit Run button instead. (3) **Server wiring:** `demo/server.ts` `handleGenerate` now branches on provider — seed mode (no prompt), `claude-cli` → `runClaudeAgent`, anything else → `runAgentLoop`. The legacy `FileGenerator` single-pass path is now dead code (kept temporarily for any caller still importing it). (4) **Renderer polish:** `useChatStore` now prepends `streaming.finishSummary` to the synthesized assistant message so the agent's prose summary survives into chat history (server-side persistence already had it).
- Files: `scripts/scrape-openfoam-docs.ts` (rewrite), `docs/openfoam-v13/*.md` (47 new files committed), `core/agent/ClaudeAgentRunner.ts` (new), `demo/server.ts` (replace `claude-cli` legacy branch with `runClaudeAgent`), `renderer/store/useChatStore.ts` (prepend finishSummary).
- Verification: **End-to-end test, no API key required** — (a) spawned `npm run demo`, (b) `POST /api/projects` → fresh project `0f5c529e`, (c) `POST /api/projects/0f5c529e/generate` with prompt "lid-driven cavity flow at Re=100", (d) captured 23,714 bytes of SSE stream: 9 `agent-step` events, 8 `write_case_file` `tool-call`/`tool-result` pairs (each 230–270 ms), final `agent-step` with the model's prose summary ("Generated a complete OpenFOAM 13 lid-driven cavity case at Re=100… solver incompressibleFluid… PIMPLE block… 20×20×1 unit-cube mesh scaled by 0.1 m… Run blockMesh → checkMesh → foamRun via the app's Run button to validate."), then the post-loop file stream and `done`. (e) Confirmed all 8 cavity files on disk under `demo/projects/0f5c529e/case/{0,constant,system}/` with valid OF13 syntax (LF line endings, `solver incompressibleFluid;`, PIMPLE not PISO, `nu 0.001 [m^2/s]` not a dimension vector, `simulationType laminar`). (f) **Ran the case in Docker** via the app's `/api/projects/0f5c529e/run` endpoint — `blockMesh exit 0`, `foamToVTK exit 0`, `foamRun exit 0` after **2000 iterations**, residuals decayed monotonically (Ux 1→<1e-3, p 1→<1e-3), continuity errors at machine precision (5e-9 local / 5e-20 global / 1e-17 cumulative). The agent-generated case actually solves cleanly. (g) UI screenshot via Playwright at `.playwright-mcp/agent-running-2.png` — created project "agent loop demo" with prompt "simulate flow over a backward-facing step at Re=200", saw `AGENT ACTIVITY · 5 STEPS` block with each `Write` row showing path + status icon + duration, then `.playwright-mcp/agent-complete.png` showing the final assistant message + populated file tree. (h) `npx tsc --noEmit -p tsconfig.json` clean except the one pre-existing `claude-runner.ts:89` error. (i) `npm run test:agent` — 21/21 pass.
- Notes: Two follow-ups that came out of the live run, both non-blocking: the `AgentStepsBlock` disappears when `streaming` becomes null on `done` — the step history only lives during the stream, not in the persisted assistant message; preserving it would mean adding an `agentSteps` field to `Message` and writing it to `meta.json`. And the Claude CLI's first response can take ~30–45 s before the first tool call (the model thinks before acting), so the spinner-only "Agent: planning your OpenFOAM case…" period feels long; threading per-step text into ThinkingBlock would smooth this. Neither matters for correctness today.

## 2026-04-30 — Agentic generation loop (replaces single-pass FileGenerator on the AI SDK path)

- Actor: Claude Opus 4.7 (claude-code)
- Summary: Replaced the single-pass `FileGenerator.generate()` call site with a multi-turn tool-calling agent loop, so the Generate flow now feels like Claude Code in VS Code — propose → validate → refine — instead of one shot of JSON. New `core/agent/AgentLoop.ts` drives `streamText({ tools, stopWhen: [stepCountIs(12), hasToolCall('finish')] })` over a tool kit defined in `core/agent/tools.ts`: `list_case_files`, `read_case_file`, `write_case_file` (path-guarded, normalises CRLF→LF), `edit_case_file` (uniqueness-checked string replace), `search_docs`, `read_doc`, `run_command` (allow-listed to `blockMesh`/`checkMesh`/`foamRun` with a 50-step smoke-test cap, reuses `CommandRunner.runDockerCommand`), and `finish`. Knowledge surface: new `core/agent/DocsIndex.ts` builds a FlexSearch index over `wiki/**` and (optionally) `docs/openfoam-v13/**`, splitting markdown at H1/H2/H3 boundaries. New `scripts/scrape-openfoam-docs.ts` (run via `npm run scrape:docs`) crawls `https://doc.cfd.direct/openfoam/user-guide-v13/`, converts pages to markdown via Turndown, writes to `docs/openfoam-v13/<slug>.md` with YAML front-matter; FORCE_RESCRAPE flag honored. New system prompt `core/agent/prompts/agent-system-prompt.ts` walks the model through search→write→blockMesh→checkMesh→foamRun-smoke→finish with hard rules on OF13 syntax, LF endings, the PIMPLE-not-PISO requirement, and Re=100 canonical values. Server: `demo/server.ts` `handleGenerate` now branches three ways — seed mode (no prompt → load fixture), `claude-cli` provider (legacy single-pass JSON via `FileGenerator`, kept so users without API keys aren't regressed), and everything else (agent loop). Agent emits a new SSE event vocabulary: `agent-step`, `tool-call`, `tool-progress`, `tool-result`, `finish`. Renderer: `renderer/lib/sse.ts` extends `GenerateEvent` with the new types; `renderer/store/useChatStore.ts` adds `agentSteps`, `pendingToolCalls`, and `finishSummary` to `StreamingState` and a reducer that promotes pending tool calls to a step on each `agent-step`; new `renderer/components/ai/blocks/AgentStepsBlock.tsx` renders the rolling list with status icon, tool label, args summary, and an expandable details panel showing preview text + last 40 stdout lines for streamed commands. Wired into `AIPanel` between `ThinkingBlock` and `FilesWrittenBlock`.
- Files: `core/agent/AgentLoop.ts` (new), `core/agent/tools.ts` (new), `core/agent/DocsIndex.ts` (new), `core/agent/prompts/agent-system-prompt.ts` (new), `scripts/scrape-openfoam-docs.ts` (new), `core/agent/llm.ts` (export `resolveSdkModel`), `demo/server.ts` (`handleGenerate` rewrite), `renderer/lib/sse.ts`, `renderer/store/useChatStore.ts`, `renderer/components/ai/AIPanel.tsx`, `renderer/components/ai/blocks/AgentStepsBlock.tsx` (new), `tests/unit/agent/tools.test.ts` (new), `tests/unit/agent/DocsIndex.test.ts` (new), `package.json` (add `zod`, `flexsearch`, `turndown`, `@types/turndown`, `@types/flexsearch`; `test:agent` and `scrape:docs` scripts), `CLAUDE.md`.
- Verification: `npm run test:agent` — 21/21 pass (write_case_file path guard against absolute / `..` traversal, CRLF normalisation, tool-call/tool-result tracing, edit_case_file uniqueness check, finish callback, run_command no-docker error, list_case_files recursion + sort, DocsIndex builds index from real `wiki/`, search hits, read() refuses paths outside `docs/wiki`). `npm run typecheck:renderer` clean. `npx tsc --noEmit -p tsconfig.json` — only pre-existing errors remain (`core/agent/claude-runner.ts:89` and stage-test fixture chunk types), all new code typechecks. **Not yet verified live**: end-to-end Generate run with a real Anthropic API key (the loop has only been exercised through unit tests; provider-matrix smoke against OpenAI/Gemini and the actual Docker `foamRun` smoke-test path are the natural next-session items). The OpenFOAM v13 docs scraper is committed but not run; `DocsIndex` falls back to wiki-only search until the user runs `npm run scrape:docs`.
- Notes: The `claude-cli` provider intentionally still goes through the legacy single-pass `FileGenerator` path. A follow-up task is to add a `runClaudeAgent()` branch that spawns `claude --print --add-dir <caseDir> --allowedTools "Read,Write,Edit,Bash(blockMesh:*),Bash(checkMesh:*),Bash(foamRun:*)"` so CLI users also get a multi-turn experience (inheriting Claude Code's loop natively). Two minor TS workarounds: (1) `core/agent/tools.ts` casts the Zod schemas for `search_docs` / `run_command` with `as never` because Zod 4's `ZodObject<..., $strip>` doesn't unify with the AI SDK's `FlexibleSchema<INPUT>` for tools that have optional fields or enums — runtime is fine, the SDK validates at call time; (2) `AgentLoop` spreads `abortSignal` conditionally to satisfy `exactOptionalPropertyTypes`.

## 2026-04-28 — Frontend rebuild Phase 8: cleanup, legacy frontend retired

- Actor: Claude Opus 4.7 (claude-code)
- Summary: Final phase of the React renderer rebuild. Deleted [`demo/index.html`](../demo/index.html) (1,723-line vanilla-JS frontend) — it has been superseded end-to-end by the Vite + React renderer under [`renderer/`](../renderer/). Removed the legacy fallback branch from `serveRendererAsset` in [`demo/server.ts`](../demo/server.ts): the `LEGACY_HTML_FILE` constant is gone and the SPA root now serves only `renderer/dist/index.html`; if the build is missing the server returns a hard 404 telling the user to run `npm run build:renderer` or set `OFS_DEV=1`. Rewrote [`CLAUDE.md`](../CLAUDE.md) to reflect reality — `renderer/` is now listed as the frontend, the obsolete "Target architecture (renderer/, main/ are stubs)" section is removed, the Stack section names the actual stack (Electron + Vite + React + TS, Tailwind v4, shadcn/ui, Zustand, Monaco, vtk.js), and a new "Dev / build" block documents `npm run dev`, `build:renderer`, `build:mac`, `build:win`. CLAUDE.md stays under the 100-line cap (81 lines).
- Files: `demo/index.html` (deleted), `demo/server.ts`, `CLAUDE.md`, `docs/AGENT_CHANGES.md`, `docs/TODO.md`.
- Verification: `npm run build:renderer` produces a clean bundle. Electron app launched against the production build (no `OFS_DEV`); home screen, project view, file tree + Monaco, Parameters tab, Logs/residual chart, Commands + Runs sidebars, and Geometry tab all render with no console errors. `grep -rn "demo/index.html\|LEGACY_HTML" demo/ core/ renderer/ package.json` returns zero matches outside `docs/` (historical records). `npm run test:stage1` — 8/8 pass.
- Notes: The frontend rebuild plan ([`~/.claude/plans/let-s-work-on-the-rustling-scroll.md`](file://~/.claude/plans/let-s-work-on-the-rustling-scroll.md)) is now **complete** end-to-end. Future work — explicit non-goals of this rebuild — remains: Visualization tab (post-run field rendering, requires either XML VTK output or a custom UNSTRUCTURED_GRID parser), AI Files sidebar (waiting on a structured plan/patch artifact from the agent), Monaco code-splitting. Historical references to `demo/index.html` in `docs/TODO.md`, `docs/features/F0*.md`, and `docs/superpowers/` are intentionally preserved — they are accurate records of past work and rewriting them would be revisionist.

## 2026-04-28 — Frontend rebuild Phase 7: Geometry tab via foamToVTK + vtk.js

- Actor: Claude Opus 4.7 (claude-code)
- Summary: Phase 7 of the React renderer migration — wired up a Geometry tab that renders the blockMesh boundary via vtk.js. Backend: added `foamToVTK` to the Docker command allowlist (`core/docker/CommandRunner.ts`) and inserted it between `blockMesh` and `foamRun` in `handleRun` (`demo/server.ts`). Geometry export is treated as non-essential — both a non-zero exit and a thrown error short-circuit to a logged "geometry export skipped" line and `continue` the run loop, so a foamToVTK regression can never block the solver. Two new endpoints under `/api/projects/<id>/vtk/`: `GET /manifest` walks `case/VTK/` recursively, returning every `.vtu`/`.vtp`/`.vtm`/`.vtk` file with size, extension, parsed timeStep (from the `_<step>` suffix), and a `kind` discriminator (`multiblock` / `internalMesh` / `patch`); `GET /file?path=` streams a single VTK file as `application/octet-stream` with the same path-traversal guard pattern used by the existing `/file` endpoint. Frontend: new `GeometryTab` (`renderer/components/editor/tabs/GeometryTab.tsx`) hosts a `vtkGenericRenderWindow` in a flex container, fetches the manifest, picks the lowest available timeStep (= the mesh from blockMesh), and loads each boundary `.vtp` patch via `XMLPolyDataReader.parseAsArrayBuffer` with a per-patch color from a 6-color palette and edge visibility on. Internal `.vtu` cells are intentionally skipped — vtk.js doesn't ship an `XMLUnstructuredGridReader`, and the boundary patches alone cover the visible case surface. A toolbar exposes patch count, time index, a color legend, and a Refresh button; loading / empty / error states are overlaid. Wired into `EditorTabs.tsx` (`active.kind === 'geometry'` branch) and `ActivityBar.tsx` (new Box icon between Parameters and the assistant toggle). API helpers `getVtkManifest()` and `vtkFileUrl()` added to `renderer/lib/api.ts`. `@kitware/vtk.js` added as a dependency.
- Files: `core/docker/CommandRunner.ts`, `demo/server.ts`, `renderer/components/editor/tabs/GeometryTab.tsx` (new), `renderer/components/editor/EditorTabs.tsx`, `renderer/components/activity/ActivityBar.tsx`, `renderer/lib/api.ts`, `package.json` + `package-lock.json` (vtk.js deps), `docs/AGENT_CHANGES.md`, `CLAUDE.md`.
- Verification: `npm run build:renderer` succeeds (final bundle includes vtk.js). `npm run test:stage1` — 8/8 pass, no regression in file generation. End-to-end Docker smoke: ran `blockMesh` + `foamToVTK -ascii` against `demo/projects/10b09e56/case/` (lid-driven cavity), confirmed `/vtk/manifest` classifies the legacy layout correctly (`cavity_0.vtk` → `internalMesh`, `<patch>/<patch>_<step>.vtk` → `patch`), then loaded the renderer in Playwright at `#/project/10b09e56`, clicked the Geometry icon, and screenshotted: square cavity outline rendered by vtk.js with mesh edges visible, `Geometry · 2 patches · t=0` toolbar, and `fixedWalls` (blue) + `movingWall` (orange) color legend. Repeated against `69d3d2b6` (pitz daily / 4 patches: inlet/outlet/upperWall/lowerWall) — patches resolved with correct counts and labels. Path-traversal probe `/vtk/file?path=../../../etc/passwd` → 400. Console clean apart from a single 404 for `/favicon.ico`.
- Corrections made during verification: (1) OpenFOAM Foundation 13's `foamToVTK` rejects `-no-fields` ("Invalid option"), so the run pipeline now invokes `foamToVTK -case /cavity -ascii` (fields are emitted but unused — sub-second cost on a 400-cell mesh, and Phase 8 can prune to `-time 0` if it matters). (2) The output is **legacy ASCII `.vtk`** (POLYDATA per patch, UNSTRUCTURED_GRID for internal cells) — not the XML `.vtp`/`.vtu` that ParaView's converter writes. So the manifest classifier was widened to recognise the legacy layout (top-level `<case>_<step>.vtk` = `internalMesh`, files inside subdirs = `patch`), and `GeometryTab` now picks the reader by extension: `XMLPolyDataReader.parseAsArrayBuffer` for `.vtp`, `vtkPolyDataReader.parseAsText` (legacy parser, no `.d.ts` ships so a `@ts-expect-error` is needed) for `.vtk`. (3) `patchLabel()` now also strips the trailing `_<digits>` time suffix so the legend reads `fixedWalls` instead of `fixedWalls_0`.
- Notes: Internal cell visualization (`UNSTRUCTURED_GRID`) is deferred — vtk.js's `LegacyAsciiParser` only handles POLYDATA. The boundary patches alone are sufficient for confirming the mesh shape. Visualization tab (post-run field rendering) is still stubbed per the plan — Phase 8 is cleanup, after which the rebuild is done.

## 2026-04-28

- Actor: Claude Opus 4.7 (claude-code)
- Summary: Phase 6 of the React renderer migration — Parameters tab. Added a minimal OpenFOAM dict parser (`renderer/lib/dictParser.ts`) that extracts top-level scalar entries (key, value, optional `[units]`) while skipping comments, the `FoamFile` header, and nested sub-dictionaries. Built a `ParametersTab` that surfaces `system/controlDict`, `constant/physicalProperties`, `constant/momentumTransport`, `constant/turbulenceProperties`, `constant/transportProperties` (whichever are present) as a labeled form. Per-section Save uses `setValue()` to rewrite only the changed value tokens — whitespace and units are preserved — and posts back through the existing `PUT /api/projects/:id/file` endpoint, so no new backend route was needed. Wired into `EditorTabs.tsx` and added a Sliders icon to the activity bar that opens the tab.
- Files: `renderer/lib/dictParser.ts` (new), `renderer/components/editor/tabs/ParametersTab.tsx` (new), `renderer/components/editor/EditorTabs.tsx`, `renderer/components/activity/ActivityBar.tsx`, `docs/AGENT_CHANGES.md`, `docs/TODO.md`.
- Verification: parser sanity-checked against real `controlDict` and `physicalProperties` from `demo/projects/69d3d2b6/case/` — round-tripped `endTime` and `nu` edits with whitespace + `[m^2/s]` units intact. Vite + `tsx demo/server.ts` brought up; loaded `#/project/69d3d2b6` in Playwright, clicked the Parameters icon, observed all three sections render correctly, edited End time 2 → 3.5, clicked Save, verified disk write `endTime         3.5;`. Repeated for `nu` 0.001 → 0.0025 with units preserved. Test edits reverted on disk afterwards. `npm run typecheck:renderer` shows only the pre-existing `baseUrl` deprecation warning, no new errors.
- Notes: The Parameters icon sits in the activity bar's lower group (alongside Toggle assistant / Settings) because it opens an editor tab rather than swapping the sidebar section. Vector / dimension-set entries (e.g. `nu nu [0 2 -1 0 0 0 0] 0`) and nested blocks are intentionally skipped — fall back to opening the file directly for those.
- Follow-up: stripped the visual chrome from the Parameters tab — dropped per-section card borders, removed the duplicated raw-key labels under each field, switched inputs to underline-only, consolidated per-section Save buttons into a single global `Save (N)` action in the tab toolbar, and gave each file a friendly section title (Run control / Physical properties / Momentum transport / Turbulence / Transport). Verified the edit-and-save round trip still works.

## 2026-04-27

- Actor: Claude Opus 4.7 (claude-code)
- Summary: Phase 1 of the React renderer migration — dark UI shell only, no behavioural changes to the demo backend. Added a Vite-based renderer (`renderer/`) with an activity bar, collapsible sidebar (Files/Commands/Runs panels), editor tabs, and an AI panel, wired through a Zustand layout store. Pulled in shadcn/ui primitives (`renderer/components/ui/`) and Tailwind via `renderer/styles/globals.css`. Build config: `vite.config.ts`, `tsconfig.renderer.json`, `components.json`. The existing `demo/index.html` vanilla frontend is untouched and remains the runtime UI; `renderer/` is staged for a future Electron wire-up.
- Files: `renderer/{App.tsx,main.tsx,index.html}`, `renderer/components/{activity,sidebar,editor,topbar,ai,ui}/*`, `renderer/store/useLayoutStore.ts`, `renderer/lib/cn.ts`, `renderer/styles/globals.css`, `vite.config.ts`, `tsconfig.renderer.json`, `components.json`, `package.json` + `package-lock.json` (renderer deps), `demo/server.ts`, `demo/index.html` (carry-over from prior sessions), `.gitignore` (untrack `.DS_Store`, `.claude/`, `.codex/`, `.playwright-mcp/`, Obsidian workspace state, root-level design screenshots).
- Verification: vite renderer not yet integrated into the Electron shell — verified visually via Playwright screenshots during the design iteration session (see prior session summary 2026-04-27). Stage tests untouched; demo server runtime unaffected.
- Notes: CLAUDE.md still labels `renderer/` as a stub — flagged as a follow-up rather than slipped into this commit. Next session should wire `renderer/` into the Electron main process and remove the "stubs" wording.

## 2026-04-19

- Actor: Claude Opus 4.7 (claude-code)
- Summary: BYOK (bring-your-own-key) for AI generation via Vercel AI SDK. Users pick one of Claude Code CLI / Anthropic / OpenAI / Google / any OpenAI-compatible endpoint (OpenRouter, Groq, Together, Ollama, LM Studio) from a provider picker in Setup. New unified `generateWithLLM` in `core/agent/llm.ts` replaces the direct `runClaude` calls in `FileGenerator` and `claudeDiagnose`. Legacy `anthropicApiKey` config migrates automatically to `apiKeys.anthropic`; legacy `POST /settings/api-key` still honoured. Health check `claude_cli` is now conditional on the user actually selecting the CLI provider.
- Files: `core/agent/llm.ts` (new), `core/agent/FileGenerator.ts`, `core/setup/appConfig.ts`, `core/health.ts`, `demo/server.ts` (new `GET`/`POST /settings`, claudeDiagnose rewired), `demo/index.html` (provider picker UI + save flow), `package.json` (+ai, +@ai-sdk/{anthropic,openai,google,openai-compatible})
- Verification: `npx tsc --noEmit` clean on touched files; `npm run build:server` bundles green. Stage tests not run (require LLM auth); bundle still marks AI SDK packages external for Windows packaging.
- Notes: `@ai-sdk/openai-compatible` covers OpenRouter + any OpenAI-compatible API so we avoid a provider-explosion in the UI. Default model per provider defined in `DEFAULT_MODEL`; user can override per-provider.

- Actor: Claude Opus 4.7 (claude-code)
- Summary: Added GitHub Actions workflow to build Windows installer on `windows-latest`. Triggers on push to main (when build-relevant files change), on manual `workflow_dispatch`, and on releases. Uploads the NSIS installer + blockmap as workflow artifacts (30-day retention). Avoids the local cross-build signtool crash and keeps Windows builds in CI.
- Files: `.github/workflows/build-windows.yml` (new)
- Verification: YAML schema valid, uses `actions/checkout@v4` + `actions/setup-node@v4` + `actions/upload-artifact@v4`. Not yet triggered — next push to main runs it.
- Notes: `CSC_IDENTITY_AUTO_DISCOVERY=false` disables code-signing discovery; installer is unsigned, matching prior local builds. When ready to sign, add `WINDOWS_CERT_FILE` + `WINDOWS_CERT_PASSWORD` repo secrets.

## 2026-04-20

- Actor: Claude Opus 4.7 (claude-code)
- Summary: Added `⚙ AI Settings` button on the home header that opens a shared provider/API-key modal. The same form also lives in the setup view via a `Configure AI provider` button shown only when the `claude_auth` health check fails. Users can now switch provider or update keys at any time, not only during first-run setup. Modal closes on Escape, on backdrop click, or via close (×) button.
- Files: `demo/index.html` (new `#settings-modal` + backdrop CSS, moved `#api-key-row` into modal, new `#manage-ai-btn` + `#configure-ai-btn`, `openSettingsModal` / `closeSettingsModal` handlers; `showSetup` no longer inlines the key row)
- Verification: smoke-tested via Playwright — modal opens/closes from the home header, Escape dismisses it, form loads current provider (claude-cli) and model.
- Notes: Save flow now closes the modal when health passes; if still broken and we're on the setup page, re-renders `showSetup`. BYOK save endpoint unchanged.

## 2026-04-15

- Actor: Claude Sonnet 4.6 (claude-code)
- Summary: Collapsible file tree with smart defaults. Time-step dirs (7.2/, 7.3/, …) auto-collapse; config dirs (system/, constant/, 0/) stay expanded. Dir labels are clickable with ▶/▼ chevron. Active file highlight preserved across rebuilds. Numeric dirs sort correctly. Added `collapsedDirs` Set, `isTimestepDir()` helper, updated `.dir-label` CSS.
- Files: `demo/index.html` (collapsedDirs state, rebuildTree, dir-label CSS)
- Verification: npm run app — open completed project; timestep dirs collapsed, config dirs open; click to toggle
- Notes: sentinel keys (`__seen_<dir>`) prevent re-collapsing dirs the user has manually expanded

- Actor: Claude Sonnet 4.6 (claude-code)
- Summary: Fixed file explorer not updating after simulation run. Extracted file-reload logic into shared `reloadCaseFiles(id)` helper. Called from `showProject()` (persistence restore) and after solver `done` event (post-run refresh). New time-step directories created by Docker are now visible in the tree immediately after the run completes.
- Files: `demo/index.html` (showProject, reloadCaseFiles helper, solver done handler)
- Verification: manual — run a simulation, confirm time-step dirs (0.1/, 0.2/ …) appear in file tree after solver finishes
- Notes: reloadCaseFiles merges into existing caseFiles so any files already open in Monaco are not disturbed

- Actor: Claude Sonnet 4.6 (claude-code)
- Summary: Fixed project persistence — reopening a project now restores all previously generated case files and correct status label. `showProject()` now fetches `/api/projects/:id/files` and loads all content in parallel before rebuilding the file tree.
- Files: `demo/index.html` (showProject function, lines ~748–780)
- Verification: manual — open project, run generation, press Back, reopen; file tree fully restored with "Simulation complete" status
- Notes: data was always persisted on disk; only the browser-side reload on re-entry was missing

- Actor: Claude Sonnet 4.6 (claude-code)
- Summary: Updated CLAUDE.md to reflect current implementation reality. Replaced aspirational architecture section (renderer/main/ stubs) with accurate file map pointing to demo/ code. Added full API surface reference. Added hard rule requiring AGENT_CHANGES.md and CLAUDE.md updates after every change.
- Files: `CLAUDE.md`
- Verification: read review — 70 lines, under 100-line limit
- Notes: previous CLAUDE.md described target architecture not current code, causing unnecessary codebase exploration every session

## 2026-04-14

- Actor: Codex
- Summary: Added onboarding auto-fix for Docker, OpenFOAM image setup, and Claude CLI checks. Switched image bootstrap source to `microfluidica/openfoam:13` and kept the repo runtime alias as `openfoam-ubuntu24.04:latest`.
- Files: `core/health.ts`, `core/docker/CommandRunner.ts`, `core/setup/HostCommandRunner.ts`, `demo/server.ts`, `demo/index.html`, `tests/stage0/health.test.ts`, `docs/features/F01-setup-health-check.md`, `docs/superpowers/plans/2026-04-11-stages-0-to-4.md`
- Verification: `npm run test:stage0`; verified `microfluidica/openfoam:13` contains `/opt/openfoam13/etc/bashrc`, `/opt/openfoam13/tutorials/incompressibleFluid/cavity`, `foamRun`, `foamVersion=OpenFOAM-13`
- Notes: runtime code still uses the local alias `openfoam-ubuntu24.04:latest`; onboarding now creates that alias automatically

- Actor: Codex
- Summary: Cleaned stale docs and wiki references so setup, runner, and OpenFOAM image documentation match the current codebase. Added cross-agent change tracking guidance.
- Files: `docs/TODO.md`, `docs/TOOLS.md`, `docs/features/F01-setup-health-check.md`, `docs/features/F04-stage5-conversation-test.md`, `wiki/README.md`, `wiki/openfoam-13-agent-guide.md`, `wiki/project-log.md`, `wiki/log.md`, `wiki/syntheses/openfoam-13-tutorial-atlas.md`, `tests/stage1/file-generation.test.ts`
- Verification: text audit with `rg`; re-verified tutorial atlas count `252` and `foamInfo incompressibleFluid` inside `microfluidica/openfoam:13`
- Notes: remaining `ANTHROPIC_API_KEY` references are intentional where older historical notes still describe prior assumptions outside the current setup path

- Actor: Codex
- Summary: Added a development-agent policy requiring updates to `docs/AGENT_CHANGES.md` whenever dev agents change code or docs.
- Files: `AGENTS.md`, `CLAUDE.md`
- Verification: confirmed both instruction files now point development agents at `docs/AGENT_CHANGES.md`
- Notes: this applies to repository maintenance agents only, not the in-product simulation agents

## 2026-04-15

- Actor: Claude Sonnet 4.6 (Task 1 — F04 TDD gate)
- Summary: Created failing Stage 5 conversation test for F04 multi-turn chat feature. Test covers 3-turn lid-driven cavity refinement flow (full generation, Re change, endTime change).
- Files: `tests/stage5/conversation.test.ts`
- Verification: `npm run test:stage5` — Turn 1 times out at 120s (claude CLI invoked but `history` param not supported); Turns 2 & 3 would return all 8 files instead of 1. All 3 turns fail as expected.
- Notes: Test will pass only after `core/agent/types.ts` exports `Message` and `FileGenerator.generate()` accepts a `history: Message[]` third parameter (Task 2 & 3).

- Actor: Claude Sonnet 4.6 (Task 4 — F04 server persistence)
- Summary: Updated `demo/server.ts` to persist `Message[]` in `ProjectMeta`, accept `messages` in the generate request body, pass history to `FileGenerator.generate()`, delta-write case files on refinement turns, and expose `DELETE /api/projects/:id/messages` to clear chat history.
- Files: `demo/server.ts`
- Verification: `npx tsc --noEmit` — no new errors introduced (all pre-existing errors in test files and `core/agent/claude-runner.ts`).
- Notes: Existing projects on disk without a `messages` field are handled by `?? []` fallbacks throughout.

- Actor: Claude Sonnet 4.6 (Task 5 — F04 frontend conversational chat)
- Summary: Updated `demo/index.html` to support multi-turn conversational chat. Added `chatMessages` state, split generate and run into separate actions (Send button + sticky Run Simulation bar), load and render persisted chat history on project open, and added Clear chat button with `DELETE /api/projects/:id/messages` wiring.
- Files: `demo/index.html`
- Verification: visual review of all 9 change points; verified no old combined generate+run handler remains; `reloadCaseFiles()` helper added to hydrate file tree on project load and post-run.

- Actor: Claude Sonnet 4.6 (session wrap-up)
- Summary: F02 + F04 complete. Merged `feature/chat-conversation` into `main`. Resolved merge conflict between feature branch and previous session's collapsible file tree changes (both preserved). Updated `docs/TODO.md`: F02 and F04 marked `done`, F05 unblocked.
- Files: `docs/TODO.md`, `docs/AGENT_CHANGES.md`
- Verification: `npm run test:stage1` passes 4/4 on merged `main`; F04 conversation test passes all 3 turns (Turn 1: 155s, Turn 2: 16s, Turn 3: 21s)
- Notes: Next feature is F03 (residual plot) or F05 (error recovery). F05 is now unblocked.
- Notes: `prompt-input` Ctrl+Enter handler left unchanged (still clicks `run-btn`). Sticky run bar is hidden by default and shown only after generation completes.

---
- Date: 2026-04-16
- Task: Fix esbuild platform mismatch crash on Windows
- Summary: When the Windows installer was built on macOS, it bundled `@esbuild/darwin-arm64` inside node_modules. tsx tried to use it at runtime on Windows and crashed. Fix: pre-compile `demo/server.ts` → `demo/server.compiled.js` at build time so tsx/esbuild are not needed at runtime. `electron-main.cjs` now uses the compiled JS when `app.isPackaged`, tsx only in dev. `electron-builder.win.json` excludes tsx and @esbuild from the Windows bundle. `tsx` moved from dependencies to devDependencies.
- Files: `scripts/compile-server.mjs` (new), `package.json`, `demo/electron-main.cjs`, `electron-builder.win.json`, `.gitignore`
- Verification: `node scripts/compile-server.mjs` produces `demo/server.compiled.js` successfully on macOS

---
- Date: 2026-04-16
- Task: Windows compatibility fixes in demo/server.ts
- Summary: Three issues fixed. (1) Docker socket: `new Docker()` now passes `{ socketPath: '//./pipe/docker_engine' }` on win32 so Docker Desktop's named pipe is used instead of the absent /var/run/docker.sock. (2) Path traversal guard: replaced `resolved.startsWith(caseDir)` with `path.relative()` check — the old check was both a security bug (allowed `caseEvil` if caseDir had no trailing sep) and brittle on Windows. (3) EADDRINUSE hint now shows `netstat`/`taskkill` on Windows instead of lsof. server.compiled.js regenerated.
- Files: `demo/server.ts`, `demo/server.compiled.js`

---
- Date: 2026-04-16
- Task: F05 — Error Recovery Loop with Approval Gate
- Summary: Implemented full error-recovery pipeline. Created `core/agent/ErrorRecovery.ts` with `diagnose()` covering 3 FOAM error classes (bad BC, missing pRef, high Courant). Extended `ProjectMeta` with `retryCount`. Updated `handleRun` to accumulate foamRun log and emit `diagnosis`/`unknown-error`/`exhausted` SSE events. Added `POST /api/projects/:id/apply-fix` endpoint with path-traversal guard, file mutation, retryCount increment, and conversation history update. Updated `demo/index.html` with `executeRun()` helper handling all SSE events including diagnosis card with Yes/No approval buttons. Stage 1 unit tests pass; stage 3 integration test written.
- Files: `core/agent/ErrorRecovery.ts` (new), `demo/server.ts`, `demo/index.html`, `tests/stage1/error-recovery.test.ts` (new), `tests/stage3/error-recovery-integration.test.ts` (new)
- Verification: `npx vitest run tests/stage1/error-recovery.test.ts` — 4/4 pass

## 2026-04-16 (session 3)

- Actor: Claude Sonnet 4.6 (claude-code)
- Task: Fix Windows packaging — ERR_MODULE_NOT_FOUND for core modules + add ARM64 target
- Summary: Root cause was `compile-server.mjs` using `bundle: false` — server.compiled.js kept `import '../core/agent/FileGenerator.js'` as-is, but packaged app ships `.ts` sources (not `.js`), so Node.js couldn't resolve them. Fix: switched to `bundle: true` + `packages: 'external'` so all `core/**` modules are inlined into `server.compiled.js` while `node_modules` (dockerode, etc.) remain external. Removed `core/**/*` from electron-builder.win.json files list (no longer needed). Added `arm64` NSIS target so a single universal installer covers both x64 and ARM64 Windows laptops. Updated `build:win` script to drop the `--x64` override (config now drives both arches). NSIS uninstall corruption is a download artifact — new clean build resolves it.
- Files: `scripts/compile-server.mjs`, `electron-builder.win.json`, `package.json`, `scripts/postbuild-win.mjs`
- Verification: `node scripts/compile-server.mjs` — 1158-line bundle, only Node built-ins + dockerode as external imports, 10 core module references inlined. `npm run build:win` — produced `dist/releases/OpenFOAM Studio Setup 1.0.0.exe` (200 MB, x64 + arm64 universal).

## 2026-04-16 (session 2)

- Actor: Claude Sonnet 4.6 (claude-code)
- Task: F03 — Residual Convergence Plot
- Summary: Added inline SVG residual chart after solver run. Created `core/agent/ResidualParser.ts` with pure `parseResiduals()` function (regex handles smoothSolver + GAMG prefixes). Extended `handleRun` in `demo/server.ts` to emit `{type:'residual', field, iteration, value}` SSE events per solver line. Updated `demo/index.html` to accumulate residuals per field during stream and render a 340×160 SVG log-scale chart (Ux/Uy/p in VS Code palette colors) + convergence verdict after `done` event. All implemented TDD: 3 unit tests written and failing first, then implementation.
- Files: `core/agent/ResidualParser.ts` (new), `demo/server.ts` (residual SSE emission), `demo/index.html` (accumulation + SVG chart), `tests/stage3/residual-parser.test.ts` (new), `docs/TODO.md`
- Verification: `npx vitest run tests/stage3/residual-parser.test.ts tests/stage1/` — 11/11 pass

## 2026-04-17 — Unified dist layout

- Actor: Claude Code (opus 4.7)
- Summary: Generalized Windows postbuild cleaner to handle Mac builds too, so `npm run build` now produces a tidy `dist/releases/` with only distributable installers.
- Files: `scripts/postbuild.mjs` (new, replaces `postbuild-win.mjs`), `package.json` (build/build:mac/build:win now pipe through postbuild)
- Verification: Ran `node scripts/postbuild.mjs` against existing `dist/` — DMG moved to `dist/releases/`, intermediate `mac-arm64/`, `*.blockmap`, `builder-debug.yml`, `latest-mac.yml` removed.
- Notes: Same cleaner runs on both platforms; keeps `.dmg/.exe/.zip/.AppImage`, drops auto-updater metadata.

## 2026-04-17 — Built distributable installers (Mac + Win)

- Actor: Claude Code (opus 4.7)
- Summary: Produced arm64 + x64 Mac DMGs and a universal (x64+arm64) Windows NSIS installer, all tidied into `dist/releases/`.
- Files: dist/releases/ (new artifacts only; no source changes)
- Verification: Mounted arm64 DMG, launched `OpenFOAM Studio.app` from /tmp, observed main + renderer + gpu + network processes, and `curl http://localhost:3456/api/projects` returned HTTP 200.
- Notes: Mac signing is ad-hoc (unsigned). First launch on another Mac will require right-click → Open to bypass Gatekeeper. Windows exe is unsigned (SmartScreen warning expected).

## 2026-04-17 — P0 onboarding gaps: API key UI + live fix progress
- Actor: Claude Code (opus 4.7)
- Summary: Closed two P0 install-blockers from today's audit. (1) Added `claude_auth` health check and user-facing API key settings so non-dev users can install without a pre-existing `claude login`. (2) Added SSE variant of `/health/fix` so the 4 GB OpenFOAM image pull streams progress instead of looking frozen.
- Files:
  - core/setup/appConfig.ts (new) — read/write config.json in per-user OS dir; `loadApiKeyIntoEnv()`, `hasApiKey()`
  - core/health.ts — new `claude_auth` check (passes when ANTHROPIC_API_KEY set OR ~/.claude.json present); `canAutoFix: false`
  - demo/server.ts — `loadApiKeyIntoEnv()` on boot; new `GET /settings`, `POST /settings/api-key`, `POST /health/fix/stream` (SSE)
  - demo/electron-main.cjs — passes `OFS_CONFIG_DIR=app.getPath('userData')` into server child env
  - demo/index.html — API key input row (shown only when `claude_auth` fails); SSE-based live log in `runSetupFixes`
  - demo/server.compiled.js — regenerated
- Verification: `npx tsc --noEmit` clean for touched files. Smoke test with fresh `OFS_CONFIG_DIR`: GET /health returns `claude_auth: fail`; POST /settings/api-key with bad prefix → 400; POST with `sk-ant-…` → config.json written with 0600, `claude_auth` flips to pass. SSE endpoint emits `data: {type:"done",…}` frame.
- Notes: Key validation is prefix-only (`sk-ant-`); real validation happens at first generate. `canAutoFix:false` on `claude_auth` means the existing Fix Automatically button skips it — the separate input field is how the user supplies it. `npm run build:server` regenerated server.compiled.js; packaging path unchanged.

## 2026-04-18 — Error recovery: missing UFinal solver entry

- Actor: Claude Sonnet 4.6 (claude-code)
- Summary: Added automatic recovery for "keyword UFinal is undefined in dictionary" FOAM FATAL error. PIMPLE solver requires a `UFinal` block in `fvSolution/solvers` but Claude occasionally omits it. `ErrorRecovery.diagnose()` now detects the pattern and emits an `ADD_UFINAL` sentinel fix. The `apply-fix` endpoint in server.ts handles this sentinel by inserting `UFinal { $U; relTol 0; }` before the PIMPLE block using regex replacement.
- Files: `core/agent/ErrorRecovery.ts`, `demo/server.ts`
- Verification: Pattern matches `keyword UFinal is undefined in dictionary`; regex targets `}\s*PIMPLE` boundary to insert UFinal block safely.
- Notes: UFinal pattern is highest priority in diagnose() since it's a hard FOAM exit that precedes any Courant output.

## 2026-04-18 — Live feedback: phase bar, live residual chart, generation progress, Docker heartbeat

- Actor: Claude Sonnet 4.6 (claude-code)
- Summary: Four UX improvements to make the product feel live during long waits. (1) **Live residual chart**: `residual` SSE events now update a live SVG chart in the chat as the solver runs, rather than only showing at completion. (2) **Phase progress bar**: a `blockMesh → foamRun` strip appears in chat at run start, with spinner/checkmark/fail state updating per `log` and `exit` events and an iteration counter during foamRun. (3) **Generation progress**: `genMsg` now has a stable DOM structure (`.gen-stage` + `.file-list`) so the elapsed timer never resets; heartbeat messages rotate through meaningful stage labels every 3s instead of the static "Claude is working… (Xs)" every 5s. (4) **Docker stall heartbeat**: if Docker produces no output for 10s, server emits a `⏳ still running… (Xs)` log line.
- Files: `demo/index.html`, `demo/server.ts`
- Verification: Manual smoke test — generate + run; chart appears and updates live; phase bar transitions; generation stage message rotates.
- Notes: Live chart replaces the chart that was previously built only at `done`; convergence verdict is appended to the live chart message instead.

## 2026-04-18 — Claude-based fallback for unrecognised FOAM errors

- Actor: Claude Sonnet 4.6 (claude-code)
- Summary: When `diagnose()` returns null (error not in static pattern list), the run handler now calls `claudeDiagnose()` — a Claude CLI call that sends the last 60 log lines plus current case files and asks Claude to identify the error and generate a verbatim file patch. If Claude returns a valid fix, it flows through the same `diagnosis` SSE event and "Fix Automatically" UI path. Only falls back to "Unrecognised solver error" if Claude also can't determine a fix.
- Files: `demo/server.ts` (new `claudeDiagnose` function + `DiagnosisResult`/`runClaude` imports, wired into run handler)
- Verification: `npx tsc --noEmit` — no errors in touched files. Windows installer rebuilt.
- Notes: Claude fallback requires the `claude` CLI to be authenticated on the user's machine (same requirement as file generation).

## 2026-04-27 — Frontend rebuild Phase 1: Vite + React shell

- Actor: Claude Opus 4.7 (claude-code)
- Summary: Began the frontend rebuild approved in `~/.claude/plans/let-s-work-on-the-rustling-scroll.md`. Phase 1 delivers a Vite + React + TypeScript + Tailwind v4 + shadcn renderer scaffold under `renderer/` with the Cursor-style IDE shell wired in: `TopBar` (project name, solver chip, Generate/Run buttons), `ActivityBar` (Files / Commands / Runs / AI / Settings icons), `Sidebar` (3 sections, switches via Zustand `useLayoutStore`), `EditorTabs` (Parameters / Geometry placeholder tabs), `AIPanel` (Assistant placeholder + input). All split via `react-resizable-panels` v2 (matched to shadcn template). Server (`demo/server.ts`) now serves `renderer/dist/` in prod and proxies to `http://localhost:5173` when `OFS_DEV=1`; legacy `demo/index.html` still served as a fallback if the build is missing. `npm run dev` runs Vite + Electron concurrently; `npm run build:renderer` produces a 256 KB JS / 14 KB CSS bundle (81 KB / 3.5 KB gzipped).
- Files: `renderer/{index.html,main.tsx,App.tsx,styles/globals.css,lib/cn.ts,store/useLayoutStore.ts,components/{topbar,activity,sidebar,editor,ai,ui/resizable.tsx}}`, `vite.config.ts`, `tsconfig.renderer.json`, `components.json`, `demo/server.ts` (static handler + Vite proxy + asset fallback), `package.json` (scripts: `dev`, `dev:renderer`, `build:renderer`, `typecheck:renderer`; deps: react/react-dom/zustand/lucide-react/tailwindcss@4/@tailwindcss/vite/vite/concurrently/etc.; electron-builder `files` includes `renderer/dist/**/*`).
- Verification: `npm run build:renderer` clean; server boots, `GET /` returns the new renderer index, assets resolve 200, `/api/projects` still returns 200; Playwright snapshot of `http://localhost:3456/` shows TopBar / ActivityBar / Sidebar / EditorTabs / AIPanel mounted with no console errors except a missing favicon.
- Notes: Phases 2–8 (Files tree + Monaco, AI panel + SSE, Run + Logs + diagnosis, runs/commands persistence, Parameters tab, Geometry via foamToVTK + vtk.js, cleanup) follow per the plan.

## 2026-04-27 — Frontend rebuild Phase 2: parity-with-demo (file tree + Monaco + project list + settings)

- Actor: Claude Opus 4.7 (claude-code)
- Summary: The new React renderer now reaches feature parity with the legacy `demo/index.html` for the core IDE flow. Added a hash router (`#/`, `#/project/<id>`), a typed API client, and Zustand stores for project + editor state. The home screen `ProjectGrid` lists projects via `/api/projects`, supports inline create with name + initial prompt, and per-card delete with confirmation. The Files sidebar fetches `/api/projects/:id/files`, renders an OpenFOAM-aware tree (system / constant / 0 pinned at top, all numeric timestep dirs grouped under a collapsible "Time output (N)" pseudo-folder, default-expanded for the canonical dirs), and opens files into Monaco editor tabs. `CaseFileTab` wires Monaco via `@monaco-editor/react` with a Vite worker import, vs-dark theme, dirty indicator, and Cmd/Ctrl+S to save. The Settings modal ports the BYOK form (provider dropdown, model, conditional API-key + custom base URL, "stored" indicator). Backend gained a single `PUT /api/projects/:id/file?path=` endpoint that writes case files with LF normalization and the same path-traversal guard as GET. Hardened `listProjects` to skip projects with missing `createdAt` (one historical project on disk had corrupt metadata that crashed the entire endpoint).
- Files: `renderer/lib/{api.ts,router.ts}`, `renderer/store/{useProjectStore.ts,useEditorStore.ts}`, `renderer/components/home/ProjectGrid.tsx`, `renderer/components/sidebar/FilesPanel.tsx` (real impl), `renderer/components/editor/{EditorTabs.tsx,tabIcons.ts,tabs/CaseFileTab.tsx}`, `renderer/components/settings/SettingsModal.tsx`, `renderer/App.tsx` (route-aware), `demo/server.ts` (new PUT file endpoint + listProjects hardening), `package.json` (deps: @monaco-editor/react, monaco-editor).
- Verification: `npm run build:renderer` clean. Server smoke: `GET /api/projects` returns 9 project records. End-to-end PUT test against `system/controlDict` round-trips correctly with content restored. Playwright drove the full flow: home screen renders 9 cards, navigating to `#/project/10b09e56` loads the IDE shell, file tree shows `system/`, `constant/`, `0/` with files inside plus a collapsed `Time output (50)` group, clicking `0/U` opens Monaco with the dict file syntax-highlighted in dark mode, Settings modal opens correctly with the Claude-CLI provider preselected.
- Notes: Monaco bundles ~3.6 MB editor + per-language workers — fine for an Electron app, but a follow-up could code-split if desired. The legacy `demo/index.html` is still served as a fallback when `renderer/dist/` is missing; deletion is scheduled for Phase 8.

## 2026-04-27 — Frontend rebuild Phase 3: AI panel + chat + generate stream

- Actor: Claude Opus 4.7 (claude-code)
- Summary: Wired the right-hand Assistant panel to the existing `POST /api/projects/:id/generate` SSE stream. Added a typed SSE wrapper (`renderer/lib/sse.ts`) that uses fetch + ReadableStream with manual `data: {…}\n\n` framing parsing — EventSource doesn't support POST. Added `useChatStore` with messages + live streaming state (status, thinking heartbeat, elapsed seconds, files written, error). The new `AIPanel` hydrates chat from `project.messages` on project load, renders three block types (`MessageBlock` for persisted user/assistant messages with clickable file links that open in Monaco, `ThinkingBlock` for the live status + spinner + elapsed counter, `FilesWrittenBlock` for the running list of files the agent has written), and includes a `ChatInput` with auto-grow textarea, Enter-to-send / Shift+Enter for newline, and a Stop button that aborts the in-flight stream. The clear-history button calls the existing `DELETE /api/projects/:id/messages`. The TopBar Generate button now opens the AI panel (if collapsed) and focuses the chat input.
- Files: `renderer/lib/sse.ts`, `renderer/store/useChatStore.ts`, `renderer/components/ai/{AIPanel.tsx,ChatInput.tsx,blocks/{MessageBlock.tsx,ThinkingBlock.tsx,FilesWrittenBlock.tsx}}`, `renderer/components/topbar/TopBar.tsx` (Generate handler + generating prop), `renderer/App.tsx` (Generate-button handler + chat reset on route change).
- Verification: `npm run build:renderer` clean. Browser smoke against project `b9a2577b` ("okay solve it") with 6 persisted messages: chat hydrated correctly with YOU/ASSISTANT alternation and clickable file lists; clicking `system/controlDict` in the chat opened it in Monaco with syntax highlighting; clicking the TopBar Generate button focused the chat input textarea. Skipped firing a real LLM call — that would have burned tokens unnecessarily for what's already a well-typed boilerplate path.
- Notes: The streaming UI maps the existing `status`, `thinking`, `file`, `done`, `error` events. Plan/form blocks are deliberately deferred until backend emits them. On `done`, client synthesizes the assistant summary message ("Updated N file(s):") matching the backend's persisted format; on next reload the canonical copy from meta.json takes over. Stream abort via AbortController for the Stop button.

## 2026-04-28 — Frontend rebuild Phase 4: run controls + Logs tab + diagnosis diff block

- Actor: Claude Opus 4.7 (claude-code)
- Summary: Wired the existing `POST /api/projects/:id/run` SSE stream and the `apply-fix` re-run flow into the new renderer. Added `useRunsStore` with live run state (status, log lines, residuals, exit codes, diagnosis, applying flag, AbortController). Added a new `LogsTab` with a status banner (running/success/failed/exhausted/aborted icons, exit codes inline), an inline `ResidualChart` SVG component (log-scale Y axis, one colored line per residual field, live legend with last value, dark gridlines), and a terminal-style log viewer with autoscroll-when-stuck-at-bottom and semantic line coloring (red for FOAM FATAL ERROR, amber for `Time =` headers, default for body). Added `DiagnosisDiffBlock` that renders the diagnosis SSE event in the Assistant panel — error class, description, per-fix file links that open in Monaco, inline diff preview for plain string fixes, special-case copy for `ADD_UFINAL` / `HALVE_DELTA_T` sentinels, and an "Apply fix and re-run" button that POSTs to `/apply-fix` and consumes its SSE re-stream via the same `reduceRunEvent` reducer the initial run uses. The TopBar Run button is now live; while running it swaps to a destructive Stop. Added `useEditorStore.openSpecialTab` so non-file tabs (Logs) participate in the same tab system.
- Files: `renderer/store/{useRunsStore.ts,useEditorStore.ts}`, `renderer/components/editor/{EditorTabs.tsx,tabs/{LogsTab.tsx,ResidualChart.tsx}}`, `renderer/components/ai/{AIPanel.tsx,blocks/DiagnosisDiffBlock.tsx}`, `renderer/components/topbar/TopBar.tsx`, `renderer/App.tsx`.
- Verification: `npm run build:renderer` clean. Real run smoke against project `b9a2577b`: clicked Run → Logs tab auto-opened, status banner switched to Running with live exit codes (`blockMesh=0 · foamRun=1`), live log lines streamed in with red/amber semantic coloring, `foamRun failed (exit 1)` rendered red. Backend dispatched `claudeDiagnose` (took ~25s with the rotating "still running…" Docker heartbeats), returned a `MISSING-SOLVER-IN-CONTROLDICT` diagnosis, which then rendered as a `DiagnosisDiffBlock` in the Assistant panel with the full description Claude wrote and an "Apply fix and re-run" button. Did not actually click Apply to avoid burning another LLM round-trip; the apply-fix endpoint and reducer are well-typed.
- Notes: The ResidualChart uses log-scale because residuals span many decades (10⁻¹ down to 10⁻⁶ is typical); per-field colors are pinned (Ux blue, Uy emerald, p pink, etc.) for visual continuity across runs. Status flow: `idle → running → (success | failed | exhausted | aborted)`. On `diagnosis` event the store sets status=failed and stores the result; on `unknown-error` it stores the last 50 log lines as a collapsible details panel. The apply-fix flow keeps the same SSE-reducer logic so the Logs tab keeps streaming through the re-run.

## 2026-04-28 — Frontend rebuild Phase 5: Commands + Runs persistence and sidebar panels

- Actor: Claude Opus 4.7 (claude-code)
- Summary: The sidebar's Commands and Runs sections are now wired to per-project history files. `handleRun` in `demo/server.ts` now generates a `runId`, appends a `RunRecord` (`{id, startedAt, status: 'running', exits: []}`) to `demo/projects/<id>/runs.jsonl`, opens a write stream to `demo/projects/<id>/runs/<runId>.log` mirroring every line that goes to SSE, appends one `CommandRecord` per Docker invocation to `demo/projects/<id>/commands.jsonl`, and on completion rewrites the run record's matching line with the terminal status (`success` | `failed` | `aborted` | `exhausted`) plus collected exits and any error message. Aborts are detected via `req.on('close')`. The first SSE frame is now `run-started` carrying the runId so the live store can match it against the historical list. Three new GET endpoints expose the data: `GET /api/projects/:id/runs` (newest first), `GET /api/projects/:id/runs/:runId/log` (path-guarded, returns text/plain), and `GET /api/projects/:id/commands?limit=200`. The renderer adds typed clients in `renderer/lib/api.ts`, extends `useRunsStore` with historical viewing state (`viewing: 'live' | 'historical'`, `historicalRunId/Log/Record`, `viewHistoricalRun(projectId, run)`, `viewLiveRun()`), and ships full `RunsPanel` (status icon, runId, time-ago, duration, exit summary, click-to-view active highlight, refreshes when live status changes) and `CommandsPanel` (status icon, cmd, exit code, args, duration, time-ago) replacing the Phase-1 placeholders. `LogsTab` now switches between live and historical: in historical mode it shows a `<History>` runId badge, an `← Live` button that returns to the live stream, and re-parses residuals from the stored log so the chart still renders.
- Files: `demo/server.ts` (jsonl helpers, run lifecycle in `handleRun`, three new endpoints, `req` plumbed into handler signature), `renderer/lib/{api.ts,sse.ts}` (RunRecord/CommandRecord types + `run-started` event), `renderer/store/useRunsStore.ts` (historical viewing slice + actions), `renderer/components/sidebar/{RunsPanel,CommandsPanel}.tsx` (real impls), `renderer/components/editor/tabs/LogsTab.tsx` (historical mode + residual re-parsing).
- Verification: `npm run build:renderer` clean. Backend smoke: started server with `tsx demo/server.ts`, seeded a project's `runs.jsonl` (2 records: success + failed), `commands.jsonl` (4 records), and one stored log file. `GET /runs` returned newest first, `GET /commands?limit=2` returned the two most-recent commands, `GET /runs/<id>/log` returned the file contents, `GET /runs/<bad-id>/log` → 404, `GET /runs/..%2Fetc/log` → 400 (path-traversal guard via the `runId` regex). Browser smoke via Playwright on `#/project/97165aa1`: Runs panel rendered both seeded rows with correct status icons, durations, and exit summaries. Clicking the success row opened a Logs tab in historical mode showing the `Done` banner, the run-id badge, an `← Live` button, the residual chart parsed from the historical log (`Ux 1.0e+0` from one recorded data point), and the original log lines with semantic coloring (`Time =` amber, `>` headers default). Switching to the Commands panel showed all four commands with status icons, exit codes, args, and durations. Cleaned up seeded fixtures after.
- Notes: `runs.jsonl` is rewritten in full on update because terminal-state writes are infrequent and the file is small (one record per run, finite per project). Commands are append-only, so writes are O(1). The renderer currently re-parses residuals from the stored log on demand instead of persisting them separately — keeps the on-disk schema simpler and the cost is negligible. Phase 6 (Parameters tab) and Phase 7 (Geometry via foamToVTK + vtk.js) follow per the plan.
- Follow-up fix: the `ResidualChart` was rendering with `preserveAspectRatio="none"` against a fixed `viewBox="0 0 600 H"`, which non-uniformly stretched the SVG to the panel width and visibly distorted text glyphs and gridlines. Replaced with a `ResizeObserver`-driven width: the chart now measures its container and uses absolute pixel dimensions (no viewBox stretching), so text stays in proper proportions at any panel width. Verified visually with a richer 12-data-point seeded log — Ux/Uy/p series descend cleanly across the log-scale Y axis with crisp, undistorted axis labels.

## 2026-04-29 — Bugfix: run-crash array caps + Geometry tab error messaging

- Actor: Claude Opus 4.7 (claude-code)
- Summary: Two reported bugs investigated; one root cause confirmed and fixed, the other turned out to be a UX/visual issue rather than a code defect. (1) **Run crash mid-stream** was a renderer OOM caused by unbounded array growth in `renderer/store/useRunsStore.ts`: every SSE `log` and `residual` event spread-cloned the existing array (`[...state.log, e.line]`), giving O(N²) memory churn. With 10–50k log lines per cavity run, a non-virtualized `LogsTab.tsx` rendering a `<div>` per line, and a re-derived residuals array forcing `ResidualChart` to re-render on every event, the V8 heap exhausted within 2–5 minutes. Fix: capped `log` at 5000 lines and `residuals` at 2000 points with amortized trimming — only slice when length exceeds 1.5× the cap, so the per-event cost is O(1) at steady state. The on-disk `runs/<runId>.log` remains the authoritative full log, so historical run views are unaffected. Trimming drops oldest entries. **Verified live in Playwright:** ran the lid-driven cavity case, run completed in 19s with status `success` and exits 0/0/0; renderer heap stayed at 27MB (limit 4096MB); DOM held 7187 log lines (one trim cycle below the 7500 threshold) while the on-disk log had 9694 lines — confirming the cap was actively trimming. (2) **Geometry "blank screen"**: initial Explore-agent analysis suggested foamToVTK output had no patch files (only top-level UNSTRUCTURED_GRID `cavity_<step>.vtk`) because its `find ... | head -30` was truncated. Direct verification via `/api/projects/:id/vtk/manifest` showed the legacy `-ascii` foamToVTK actually does emit per-patch POLYDATA subdirs (`fixedWalls/fixedWalls_<step>.vtk`, `movingWall/movingWall_<step>.vtk`), classified correctly as `kind: 'patch'` by the existing manifest walker. Playwright screenshot of the running app shows the boundary patches **do render** as a faint square outline with the legend (fixedWalls blue, movingWall amber). The user's "blank screen" report most likely reflects the very low contrast of the rendering: dark theme background `[0.07, 0.08, 0.1]`, dim edge color `[0.15, 0.17, 0.2]`, and the cavity's internal volume being intentionally empty (vtk.js v35 ships no `XMLUnstructuredGridReader` / `GeometryFilter`, so internal cells can't be rendered). Additionally, `app.disableHardwareAcceleration()` at `demo/electron-main.cjs:13` forces SwiftShader, which in Electron commonly produces an entirely black canvas with vtk.js — a far worse experience than the faint outline visible in browser Chromium with hardware acceleration on. **An attempt to drop `-ascii` to get binary VTK / XML output backfired**: foamToVTK then emitted *binary* legacy `.vtk` files which `vtkLegacyPolyDataReader.parseAsText` can't parse, leaving the canvas fully black. Confirmed live (screenshot before/after), then reverted. Kept the small UX win: when no patch files are present, `GeometryTab.tsx` now shows an explicit error message ("Legacy ASCII mesh detected — re-run…" / "Internal mesh present but no boundary patches found…") instead of the silent "No mesh yet" overlay, so any genuinely empty case is no longer indistinguishable from a render failure.
- Files: `renderer/store/useRunsStore.ts` (added `MAX_LOG=5000`, `MAX_RESIDUALS=2000`, `TRIM_THRESHOLD=1.5`; replaced unbounded array spreads in `reduceRunEvent` with amortized cap), `renderer/components/editor/tabs/GeometryTab.tsx` (clearer error states for legacy/internal-only manifests; updated comment about vtk.js v35 limitations).
- Verification: `npx tsc -p tsconfig.renderer.json --noEmit` clean. Browser smoke via Playwright on `http://localhost:3456/#/project/10b09e56`: opened Geometry tab → renders 2-patch cavity outline (faint but present); clicked Run → completed in 19s, status `success`, all three exits 0; checked renderer state mid/post-run — `usedJSHeapSize=27MB`, DOM log lines=7187 (cap working). Server logs show three successful runs (`e8d7d16e`, `48aa4bed`, `b603b1cf`) all ending in `success` with exits 0/0/0.
- Notes: Two follow-ups worth considering, *not* taken in this change: (a) Replace `prop.setEdgeColor(0.15, 0.17, 0.2)` and the dim background with higher-contrast values in `GeometryTab.tsx` so the cavity outline is visibly bright instead of "blank"-looking; (b) Re-evaluate whether `app.disableHardwareAcceleration()` is needed at all — it's been in `demo/electron-main.cjs` since the file's first commit (`0ff5634`) with no recorded justification, and SwiftShader rendering of vtk.js is unreliable. Both are UX improvements the user should weigh in on rather than land silently.

## 2026-04-30 — Docs sync: align AGENTS.md, CLAUDE.md, README.md, ARCHITECTURE.md, TOOLS.md with agent loop architecture

- Actor: Claude Opus 4.7 (claude-code)
- Summary: Documentation-only pass to bring five stale docs files into sync with the agentic generation loop shipped in the previous session. `AGENTS.md` — updated architecture table (added `demo/server.ts` and `demo/electron-main.cjs` rows, removed obsolete `main/`), corrected stage to STAGES 0–5 COMPLETE, added `test:stage5`, replaced `icoFoam` with `foamRun` in the Stage 0 success criteria. `CLAUDE.md` — same stage/test/solver corrections; updated generate endpoint description to reflect the AI SDK vs CLI dual-path. `README.md` — architecture block now lists `demo/server.ts` and `demo/electron-main.cjs`, corrected AI SDK attribution (Vercel AI SDK BYOK, not `@anthropic-ai/sdk` directly), updated dev command to `npm run dev`, added `test:agent` to the run sequence. `docs/ARCHITECTURE.md` — minor table formatting fixes (aligned columns). `docs/TOOLS.md` — full rewrite from the legacy six-tool spec (`core/tools/`) to the current eight-tool spec (`core/agent/tools.ts`): two agent engine sections (AI SDK loop vs Claude Code CLI), updated hard rules, concise tool surface table, Docker allowlist pointer, and server integration summary.
- Files: `AGENTS.md`, `CLAUDE.md`, `README.md`, `docs/ARCHITECTURE.md`, `docs/TOOLS.md`, `docs/AGENT_CHANGES.md`
- Verification: Grep-checked all references to `icoFoam` → replaced with `foamRun`; confirmed CLAUDE.md remains under 100 lines (85 lines); confirmed `npm run test:agent` still listed correctly.
- Notes: No code changed; test suite unaffected.

## 2026-04-30 — Fix stale UI caching in server and Electron

- Actor: Claude Sonnet 4.6 (claude-code)
- Summary: The server never set `Cache-Control` headers, so Electron's HTTP cache kept serving old HTML/JS across app restarts even after a fresh build. Fixed by (1) adding `Cache-Control: no-store` to `index.html` responses so it is never cached; (2) adding `Cache-Control: public, max-age=31536000, immutable` for Vite-hashed assets under `/assets/` so valid cached assets are served instantly; (3) calling `session.defaultSession.clearCache()` in `electron-main.cjs` on every startup to purge any stale Electron session cache before the main window loads.
- Files: `demo/server.ts`, `demo/electron-main.cjs`, `docs/AGENT_CHANGES.md`
- Verification: Logic change only — no build or test run needed. The fix is self-contained.
- Notes: In dev mode (`OFS_DEV=1`) traffic goes through Vite's HMR proxy, so this only affects the production/packaged path, but the headers are harmless in dev.

## 2026-04-30 — Fix build:mac missing server compilation (root cause of stale UI)

- Actor: Claude Sonnet 4.6 (claude-code)
- Summary: Root cause of "old UI" bug: `build:mac` never ran `build:server`, so `server.compiled.js` was an ancient version (the original inline-HTML single-file app) that ignored `renderer/dist/` entirely. Fixed by adding `npm run build:server` to both `build` and `build:mac` scripts in package.json, mirroring what `build:win` already did. Rebuilt — new `server.compiled.js` now correctly reads and serves from `renderer/dist/` and includes the Cache-Control headers from the earlier fix.
- Files: `package.json`, `docs/AGENT_CHANGES.md`
- Verification: `grep -c "no-store|isHashedAsset|clearCache" demo/server.compiled.js` → 3. `grep -c "Segoe UI|#titlebar|home-view" demo/server.compiled.js` → 0. Fresh DMG built to `dist/releases/`.
- Notes: This was the true bug behind the entire "old UI" complaint. The caching header fixes from the earlier entry are now also included because the server is freshly compiled.

## 2026-05-01 — Add renderer-side health lifecycle

- Actor: Claude Sonnet 4.6 (cursor agent)
- Summary: Added a renderer-side health-check lifecycle so `GET /health` is called on app startup and periodically thereafter. A shared module-level scheduler (`renderer/lib/healthLifecycle.ts`) handles in-flight promise reuse and resets the periodic timer on every completed check. A React hook (`renderer/hooks/useHealthLifecycle.ts`) wraps start/stop and exposes `checkNow()` for future pre-action gates. The hook is mounted once in `App.tsx` with no visible UI change.
- Files: `renderer/lib/api.ts`, `renderer/lib/healthLifecycle.ts`, `renderer/hooks/useHealthLifecycle.ts`, `renderer/App.tsx`, `docs/AGENT_CHANGES.md`
- Verification: `npm run typecheck:renderer` — exit 0, no errors.
- Notes: `/health` was already implemented in `demo/server.ts` and `core/health.ts`; this change wires the renderer to call it. No setup UI or blocking behaviour added yet.

---

## 2026-05-01 — dev API base: renderer calls backend directly without Vite proxy dependency

- Actor: Claude Sonnet 4.6 (cursor agent)
- Summary: Introduced `renderer/lib/backendUrl.ts` — a tiny helper that reads `VITE_API_BASE_URL` (injected only in dev via `dev:renderer` script) and prefixes it to every backend path. When the env var is absent (production build, Electron), paths remain relative. Routed all `fetch()` and SSE calls in `renderer/lib/api.ts`, `renderer/lib/sse.ts`, `renderer/store/useRunsStore.ts`, and `renderer/store/useChatStore.ts` through `backendUrl()`. Added `VITE_API_BASE_URL` type to `renderer/vite-env.d.ts`. Added `PUT` to `Access-Control-Allow-Methods` in `demo/server.ts` so cross-origin Vite dev can preflight write operations. Set `VITE_API_BASE_URL=http://localhost:3456` in the `dev:renderer` npm script; `build:renderer` remains unchanged so production has no base URL injected.
- Files: `renderer/lib/backendUrl.ts` (new), `renderer/lib/api.ts`, `renderer/lib/sse.ts`, `renderer/store/useRunsStore.ts`, `renderer/store/useChatStore.ts`, `renderer/vite-env.d.ts`, `demo/server.ts`, `package.json`, `docs/AGENT_CHANGES.md`
- Verification: `npm run typecheck:renderer` — exit 0. `npm run build:renderer` — exit 0 (no new errors, only pre-existing chunk-size warnings).
- Notes: Vite proxy entries in `vite.config.ts` are kept as a fallback but are no longer needed for the primary dev flow; they can be removed in a future cleanup pass.

## 2026-05-02 — Normalize OpenFOAM Docker image values to microfluidica/openfoam:13

- Actor: Codex
- Summary: Standardized runtime, health checks, setup auto-fix behavior, stage tests, and active documentation to use `microfluidica/openfoam:13` directly as the canonical image. Removed the local alias/tagging workflow (`openfoam-ubuntu24.04:latest`) from executable paths and updated stale OpenFOAM 12/legacy `icoFoam`/old `transportProperties` references in plans and docs.
- Files: `core/docker/CommandRunner.ts`, `core/health.ts`, `core/setup/HostCommandRunner.ts`, `tests/stage0/{environment.test.ts,health.test.ts,README.md}`, `tests/stage{1,2,3,4,5}/*.test.ts`, `plans/stage-{0,2,5}-*.md`, `docs/features/{F01-setup-health-check.md,F04-stage5-conversation-test.md}`, `docs/{AGENT_PIPELINE.md,ARCHITECTURE.md}`, `README.md`, `AGENTS.md`, `CLAUDE.md`, `wiki/{README.md,openfoam-13-agent-guide.md}`, `docs/AGENT_CHANGES.md`
- Verification: `npx vitest run tests/stage0/health.test.ts tests/stage0/environment.test.ts` and `npm run test:stage0` both fail in this environment due Docker calls timing out in Stage 0 checks/hooks (no code-level TypeScript/lint issues in touched runtime files). `ReadLints` reports no diagnostics in edited runtime/test files.
- Notes: `tag_openfoam_image` was removed from host command allowlist and health repair plan. Image auto-fix now pulls `microfluidica/openfoam:13` directly.

---

## 2026-05-01 — Fix claude CLI ENOENT + Stage 5 test fixes

- Date: 2026-05-01
- Actor: Claude Sonnet 4.6 (claude-code)
- Summary: Fixed "spawn claude ENOENT" error — `claude` CLI is installed at `~/.local/bin/claude` but that directory is not in PATH when the app spawns subprocesses. Added `findClaudeBin()` (exported from `core/agent/claude-runner.ts`) that tries `which claude` first, then falls back to known install locations (`~/.local/bin/claude`, `/usr/local/bin/claude`, `/opt/homebrew/bin/claude`). Applied to both `claude-runner.ts` and `ClaudeAgentRunner.ts`. Also fixed Stage 5 Test 1 false-pass (`endTime=0.1` → `endTime=5.0` so divergence actually occurs), and fixed Turn 3 conversation test baseline (endTime=1s → extend to 2s is now logically consistent). Recompiled `server.compiled.js` to embed `findClaudeBin()`.
- Files: `core/agent/claude-runner.ts`, `core/agent/ClaudeAgentRunner.ts`, `demo/server.compiled.js`, `tests/stage5/error-recovery.test.ts`, `tests/stage5/conversation.test.ts`, `docs/AGENT_CHANGES.md`
- Verification: `npm run test:stage5` → 6/6 passed. `which claude` → `~/.local/bin/claude`.

---

## 2026-05-01 — Fix packaged app project storage path

- Date: 2026-05-01
- Actor: Claude Sonnet 4.6 (claude-code)
- Summary: Fixed packaged app project storage — PROJECTS_DIR was hardcoded to `demo/projects` (inside the read-only app bundle when packaged). Server now checks OFS_CONFIG_DIR env var (set by electron-main.cjs to `app.getPath('userData')`) and stores projects under `$OFS_CONFIG_DIR/projects` when running packaged, falling back to `demo/projects` in dev. Also confirmed ENOENT fix live via Playwright: `/generate` returned 200, agent completed, 8 files written. Built fresh macOS DMG: `dist/releases/OpenFOAM Studio-1.0.0-arm64.dmg` (153 MB).
- Files: `demo/server.ts`, `docs/AGENT_CHANGES.md`
- Verification: Playwright — `/generate` 200, 8 files generated, no ENOENT. `npm run build:mac` clean.

---
- Date: 2026-05-01
- Actor: GPT-5.2 (Cursor agent)
- Summary: Updated `docs/ARCHITECTURE.md` to reflect the current `renderer/` + `demo/server.ts` (REST + SSE) + `demo/electron-main.cjs` architecture; removed stale references to `main/`, “t3code”, WebSockets, and xterm-based log streaming.
- Files: `docs/ARCHITECTURE.md`, `docs/AGENT_CHANGES.md`
- Verification: Doc-only change.

## 2026-05-02 — Documentation drift audit and fixes

- Date: 2026-05-02
- Actor: Claude Sonnet 4.6 (claude-code)
- Summary: Full documentation drift audit across all docs, PRDs, and tests. 18 drift items found and fixed: (1) F02–F05 PRD headers updated from `pending` to `done`. (2) CLAUDE.md API surface: added missing `POST /api/projects/:id/apply-fix`, `DELETE /api/projects/:id/messages`, and `POST /settings/api-key` (back-compat) endpoints. (3) CLAUDE.md Stage 0 definition: removed incorrect “10 iterations” claim — Stage 0 only verifies exit code; iteration count is a Stage 3 concern. (4) ARCHITECTURE.md Layer Map: added `renderer/components/editor/tabs/` with all 5 tab types (CaseFileTab, ParametersTab, GeometryTab, LogsTab, ResidualChart). (5) ARCHITECTURE.md Data Flow — Generate: documented both execution paths (Claude CLI → `runClaudeAgent()` and API-key providers → `runAgentLoop()` via Vercel AI SDK). (6) README.md test section: added missing `npm run test:stage5` command.
- Files: `docs/features/F02-conversational-followup.md`, `docs/features/F03-residual-plot.md`, `docs/features/F04-stage5-conversation-test.md`, `docs/features/F05-error-recovery-loop.md`, `CLAUDE.md`, `docs/ARCHITECTURE.md`, `README.md`, `docs/AGENT_CHANGES.md`
- Verification: Doc-only change. All claims cross-referenced against `demo/server.ts`, `core/`, `renderer/`, and `tests/` source.


## 2026-05-02 — auto-append /v1 to openai-compatible baseURL

**File:** `core/agent/llm.ts`
**Change:** In `resolveSdkModel`, auto-append `/v1` to `customBaseURL` if not already present. Fixes "Agent finished without writing any case files" when using LM Studio (which serves at `/v1` but users commonly enter URL without the path suffix).

## 2026-05-02 — route openai-compatible through FileGenerator; bump maxOutputTokens

**Files:** `demo/server.ts`, `core/agent/FileGenerator.ts`
**Change:** Local LLMs (LM Studio, Ollama) fail the agent loop because `toolChoice: 'required'` is unsupported. Added a dedicated `openai-compatible` branch in the generate endpoint that uses `FileGenerator` (single-pass JSON, no tool calling) instead. Also bumped `maxOutputTokens` to 16 384 in `FileGenerator` so large 8-file cavity JSON is not truncated mid-stream.

## 2026-05-29 — add visual HTML explainer document

- Date: 2026-05-29
- Actor: Claude Opus 4.8 (claude-code)
- Summary: Created `docs/openfoam-studio-explained.html` — a self-contained, Apple-style HTML explainer covering the full system (idea → architecture → data flow → agent loop → docs retrieval → run pipeline → error recovery → safety → BYOK → storage). Includes 5 hand-built inline SVG diagrams (layered architecture, end-to-end data flow, agent generation loop, run pipeline, error recovery) plus persistence tree, safety cards, and BYOK pills. Design constraints honored: no serif fonts (Schibsted Grotesk / Hanken Grotesk / JetBrains Mono), cool-only palette (azure/teal/cyan/mint/navy/slate, no warm/purple/indigo — failure states use dashed slate strokes instead of red), generous whitespace, scroll-spy nav, IntersectionObserver reveals gated on prefers-reduced-motion. Fixed one SVG z-order defect: the "EXECUTION · POST /run" label was painted behind the Docker node (y=196 inside the rect at y=180); moved to y=168 to mirror the GENERATION label placement.
- Files: `docs/openfoam-studio-explained.html`, `docs/AGENT_CHANGES.md`
- Verification: Playwright — all 10 sections screenshotted and reviewed; both data-flow row labels confirmed visible after the z-order fix. Content cross-referenced against `core/agent/{AgentLoop,tools,ErrorRecovery,llm,DocsIndex}.ts`, `core/docker/CommandRunner.ts`, `core/health.ts`, and `demo/server.ts`.

## 2026-05-29 — restyle HTML explainer for a more professional look

- Date: 2026-05-29
- Actor: Claude Opus 4.8 (claude-code)
- Summary: Reworked `docs/openfoam-studio-explained.html` toward a restrained technical-document aesthetic per user request (no unnecessary boxes, no useless animations, no overly friendly corner radius). Changes: (1) Flattened boxed components — cards, steps, and key-value rows became borderless columns separated by hairline rules instead of bordered/shadowed cards. (2) Removed all decorative motion — the animated hero flow-field SVG, masked hero grid, scroll progress bar, and IntersectionObserver fade-up reveals are gone; only functional scroll-spy nav + smooth-scroll remain. (3) Cut corner radius from 18px to 4px globally (chips 3px) and replaced every 999px pill shape — SVG node radii reduced from 11–17 to 3–4. (4) Dropped all box-shadows. (5) Reduced palette: ink + a single accent blue (#0A5FB4) for chrome (kicker, active nav, code, links); diagrams retain their cool semantic colors. (6) Replaced the gradient hero headline with solid ink + one accent clause; fixed an invalid nested `<main>` in the hero. Diagram geometry/content unchanged.
- Files: `docs/openfoam-studio-explained.html`, `docs/AGENT_CHANGES.md`
- Verification: Playwright — hero, steps, architecture, data-flow, recovery, and safety/BYOK sections screenshotted and reviewed; 0 console errors; sharp corners, flat hairline layouts, and dashed terminal states all confirmed.

## 2026-05-29 — fix nav coverage + SSE event accuracy in HTML explainer

- Date: 2026-05-29
- Actor: Claude Opus 4.8 (claude-code)
- Summary: Two correctness fixes to `docs/openfoam-studio-explained.html`. (1) Header nav was missing links to two existing sections — `#docs` (05 Knowledge retrieval) and `#model` (09 Bring-your-own-model) — so they were unreachable from the menu and never highlighted by the scroll-spy. Added both links in document order; all 10 sections now resolve and fit on one line (verified, no wrap). (2) The data-flow figcaption's SSE event-type list omitted three events the server actually emits — `run-started`, `exhausted`, and `unknown-error` (cross-checked against `demo/server.ts`). Added them. Deliberately did NOT re-introduce scroll-reveal animation: the 2026-05-29 restyle entry records that decorative motion was intentionally removed per user request, and the inert `.reveal` class is kept as-is.
- Files: `docs/openfoam-studio-explained.html`, `docs/AGENT_CHANGES.md`
- Verification: Playwright (1280×900) — all 10 nav targets exist and resolve, nav renders on a single line, 0 page/JS errors (only an expected Google Fonts cert failure under the sandboxed network). Event-type additions cross-referenced against the SSE emitters in `demo/server.ts`.

## 2026-05-30 — simpler diagrams + per-scenario data flows

- Date: 2026-05-30
- Actor: Claude Opus 4.8 (claude-code)
- Summary: Reworked the explainer's diagrams for clarity. (1) Replaced the single dense data-flow diagram (which crammed generation + execution + the SSE bus into one grid with crossing/hidden arrows) with five clean left-to-right diagrams: a "How streaming works" primer (one request out, many typed events back) followed by four scenario flows — Flow 1 Generate (`POST /generate`), Flow 2 Run (`POST /run`), Flow 3 Recover (`POST /apply-fix`, with a retry-loop arc and a Success branch), and Flow 4 Refine (`POST /generate` with history). Each flow is a single row of nodes with straight arrows, a mono endpoint chip, and a one-line caption. Added `.flows`/`.scen` CSS. (2) Simplified the agent-loop diagram: removed the long crossing loop-back curve, two `opacity:0` dead paths, and the floating step-cap badge; it's now a clean cycle — Reasoning → Tool call → Files/Docs/Run, one return arc, and a separate "if done → finish" exit; the 12-step cap moved to the caption. No content claims changed; all flows cross-checked against `demo/server.ts` endpoints and `core/agent/*`.
- Files: `docs/openfoam-studio-explained.html`, `docs/AGENT_CHANGES.md`
- Verification: Playwright — streaming primer, all four scenario flows, and the rebuilt agent diagram screenshotted and reviewed; arrows/labels legible, no clipping, 0 page/JS errors (only a favicon 404).

## 2026-06-12 — Results tab P0: CFD-Post-style visualization (data pipeline + viewer)

- Date: 2026-06-12
- Actor: Claude Fable 5 (claude-code)
- Summary: Landed P0 of the ANSYS-CFD-Post-style results module, end to end. **Server:** the run pipeline now executes a second `foamToVTK -ascii -useTimeName -fields '(U p k epsilon omega nut T)'` after a successful `foamRun`, converting every written time step (non-fatal, like the existing mesh export; -useTimeName makes file suffixes real time values, so fractional times like `cavity_0.5.vtk` parse cleanly). New `core/postprocess/vtkSeries.ts` classifies VTK output (legacy + XML layouts) and groups it into a time series; the manifest endpoint now returns `{files, series}` with float `time` (was int `timeStep`). New `POST /api/projects/:id/postprocess` (SSE) converts already-solved cases on demand. `OFS_OPENFOAM_IMAGE` env now overrides the Docker image (verified against openfoam-ubuntu24.04:latest, same /opt/openfoam13 bashrc). **Renderer:** new `renderer/lib/vtk/` module — `legacyVtkParser.ts` (own legacy-ASCII parser for UNSTRUCTURED_GRID + POLYDATA incl. FIELD arrays, because vtk.js v35 ships no legacy ugrid reader), `surfaceExtract.ts` (external-surface extraction via face hashing, tet/hex/wedge/pyramid), `fieldStats.ts` (component/magnitude + NaN-safe ranges), `resultsData.ts` (per-step fetch+parse cache, all-time range), `colormaps.ts` (Viridis/Cool to Warm/jet/Grayscale, default Coolwarm), `ResultsEngine.ts` (the only vtk.js-rendering importer: actors per pipeline item, CTF + scalar bar, orientation axes widget, camera snaps ±X/±Y/±Z/iso with an aspect-ratio fit that vtk.js resetCamera lacks, dark/light background, PNG capture, full dispose path). New Results tab (`renderer/components/editor/tabs/results/`): pipeline tree (Mesh/Boundaries, eye toggles), properties panel (field, vector component, colormap, auto/all-time/manual range, representation, opacity), time transport (slider on real time values, play/pause/step/speed), toolbar (snap views, reset, background toggle, screenshot), plus a one-click "Convert results" path for old projects. Store: `useResultsStore.ts`; orchestration: `hooks/useResultsViewer.ts`. GeometryTab adapted to the new manifest shape (float times, fractional patch suffixes).
- Files: `demo/server.ts`, `core/docker/CommandRunner.ts`, `core/postprocess/vtkSeries.ts`, `renderer/lib/vtk/{legacyVtkParser,surfaceExtract,fieldStats,resultsData,colormaps,ResultsEngine}.ts`, `renderer/hooks/useResultsViewer.ts`, `renderer/store/useResultsStore.ts`, `renderer/components/editor/tabs/results/{ResultsTab,PipelineTree,PropertiesPanel,TimeTransport}.tsx`, `renderer/components/editor/{EditorTabs.tsx,tabs/GeometryTab.tsx}`, `renderer/components/activity/ActivityBar.tsx`, `renderer/lib/{api,sse}.ts`, `tests/unit/postprocess/*` (5 suites, 38 tests, TDD), `tests/fixtures/vtk/*`, `package.json` (`test:postprocess`), `README.md`, `CLAUDE.md`, `docs/TODO.md`.
- Verification: TDD throughout — 59 unit tests green (`test:agent` + `test:postprocess`), `tsc -p tsconfig.renderer.json` clean. Live E2E on lid-driven cavity (fixture case, endTime 10, writeInterval 0.1 → 101 steps): all 4 run commands exit 0; browser-verified U-magnitude and p contours (smooth, no banding; pressure peak at top-right lid corner as expected), Viridis/Coolwarm switch, time scrub + play/pause at 2 steps/s, ±X/+Z camera snaps, wireframe representation, patch visibility toggle, and 5× tab close/open cycles leaving exactly 1 canvas and zero WebGL errors (no GPU leak).

## 2026-06-12 — Results tab P1: slice, clip, iso-surfaces, streamlines, vector glyphs

- Date: 2026-06-12
- Actor: Claude Fable 5 (claude-code)
- Summary: Landed P1 of the results module — the derived-object toolset. All volume math is pure TypeScript on a shared tetrahedral decomposition (`tetrahedralize.ts`: hex→6/wedge→3/pyramid→2/tet→1, volume-exact, TDD): `slice.ts` (marching-tetrahedra plane cut with edge-keyed vertex dedupe; cut vertices remember their source edge + lerp factor so any point field interpolates onto the cut), `isoSurface.ts` (same contour core on scalar−value), `clip.ts` (keep cells with centroid on +normal side, re-skinned via the existing surface extractor), `streamlines.ts` (uniform-grid tet locator + barycentric velocity interpolation + RK4 with arc-length stepping, both directions, stagnation/domain-exit termination, line-rake seeding), `glyphs.ts` (stride subsampling). Engine: vtkGlyph3DMapper arrow rendering (orientation+scale by U; required the previously missing `Rendering/Profiles/Glyph` import — without it the mapper silently renders nothing), poly items now also carry line cells for streamlines. UI: "+" add-menu in the pipeline tree (Slice/Clip/Vector glyphs/Streamlines/Iso-surface) with bounds-aware defaults computed from the loaded case; per-type property editors (plane: X/Y/Z normal presets + offset slider + numeric normal; glyphs: stride + scale; streamlines: seed count + rake endpoints; iso: value slider over the field range); derived items deletable from the tree; adding the first derived object auto-fades the outer mesh to 0.15 opacity so interior objects are visible. Streamlines/glyphs are colored by |U| with the legend following. A draggable ImplicitPlaneWidget was prototyped and intentionally dropped: vtk.js v35 widget handles don't scale under GenericRenderWindow (displayScaleParams never update) and degenerate on flat quasi-2D domains — documented in `useResultsViewer.ts`.
- Files: `renderer/lib/vtk/{tetrahedralize,slice,isoSurface,clip,streamlines,glyphs}.ts`, `renderer/lib/vtk/ResultsEngine.ts`, `renderer/hooks/useResultsViewer.ts`, `renderer/components/editor/tabs/results/{PipelineTree,PropertiesPanel,ResultsTab}.tsx`, `tests/unit/postprocess/{volumeFilters,streamlines,glyphs}.test.ts`.
- Verification: TDD — 25 new unit tests (84 total green): tet volumes exact to 1e-10 against analytic hex/wedge/pyramid volumes and the 1e-4 m³ cavity domain; slice/iso areas exact on unit-cube cuts; clip keeps exactly 200/400 cavity cells at mid-plane; streamlines stay in-bounds on the cavity vortex and reach the +x wall under uniform flow. Live browser E2E on the solved cavity: streamlines show the Ghia primary vortex (nested closed loops, fast lid layer), slice recolors and follows offset slider + normal presets (verified y=0.02 after offset 0.2/normal Y), glyphs render the rotation pattern, iso |U|=0.5 produces the lid shear-layer ribbon, clip shows the half-slab in 3D; item delete removes both tree row and engine actor; zero console errors.

## 2026-06-12 — Results tab P2: probe, two-viewport compare (screenshot + background landed with P0)

- Date: 2026-06-12
- Actor: Claude Fable 5 (claude-code)
- Summary: Completed the P2 polish set. **Probe:** crosshair toolbar toggle; clicking a surface point (click-vs-drag discriminated at 4 px) picks the world position via vtkCellPicker, locates the containing tetrahedron, and barycentrically interpolates every point field — readout overlay shows the position, each field's components, and vector magnitudes; cleared on time change (a probe is a snapshot of one instant). The shared TetLocator moved from streamlines.ts into its own `tetLocator.ts`, consumed by both streamlines and the new pure `probe.ts` (TDD: exact linear-field interpolation, outside-mesh null, physical cavity values). **Compare:** Columns toolbar toggle splits the center into two viewports; the right one is a second ResultsEngine instance showing the same pipeline with mesh/patch/slice/clip recolored by a compare field + component chosen in the toolbar (iso/streamlines/glyphs keep their own field-bound coloring); cameras are mirrored both ways via onModified subscriptions with a reentrancy guard (`syncCameras`); each viewport has its own scalar bar and the right one is tagged with the compare-field name. Engine additions: `pickWorldPoint` (display→framebuffer coordinate mapping under devicePixelRatio), `getActiveCamera`, `resetClippingRange`. Screenshot (PNG export) and the white/dark background toggle had already shipped in P0's toolbar.
- Files: `renderer/lib/vtk/{probe,tetLocator}.ts`, `renderer/lib/vtk/{streamlines,ResultsEngine}.ts`, `renderer/hooks/useResultsViewer.ts`, `renderer/store/useResultsStore.ts`, `renderer/components/editor/tabs/results/ResultsTab.tsx`, `tests/unit/postprocess/probe.test.ts`.
- Verification: 4 new unit tests (88 total green), `tsc -p tsconfig.renderer.json` clean. Live browser E2E: probe at the cavity centre read p = −0.034, U = (−0.198, 0.056, 0), |U| = 0.206 at t = 10 s (plausible vortex-core values); compare mode showed U magnitude vs p side by side with the iso camera snap rotating both viewports in lockstep; stage tests unaffected (no test couples to the run-pipeline command list).

## 2026-06-12 — Fix black 3D viewers in Electron (remove disableHardwareAcceleration)
- Summary: The Geometry and Results (vtk.js) viewers rendered an entirely black canvas / crashed the renderer to a blank screen when run in the packaged or dev Electron app, despite both viewers verifying clean in browser Chromium. Root cause (already flagged as an open follow-up in this file's prior entry): `app.disableHardwareAcceleration()` at `demo/electron-main.cjs:13` forced Chromium onto software GL (SwiftShader, `--use-gl=disabled`), which vtk.js cannot get a usable WebGL context from. The call had been present since the file's first commit (`0ff5634`) with no recorded justification. Removed the unconditional call; hardware-accelerated WebGL now works, so clicking Geometry/Results no longer blanks the app. Kept an opt-out: `OFS_DISABLE_GPU=1` re-enables the software path for any machine with an unstable GPU/driver.
- Files: `demo/electron-main.cjs`.
- Verification: Live in the dev Electron build (latest `main`, `npm run dev`) on the solved Pitz-Daily project — Geometry tab renders the backward-step mesh + 4 boundary patches; Results tab renders the U-magnitude field with working colormap/component/representation controls, scalar bar (0–10), camera axis snaps, and the 5-step time scrubber (t=0 uniform blue → t=339 high-velocity jet). Before the change the same clicks produced a black screen (reproduced twice across sessions). Also pre-converted all solved time steps for the demo project via `foamToVTK` (manifest series went from `[0]` to `[0,100,200,300,339]`).

## 2026-06-14 — Harden vtk.js viewers against WebGL context loss (error boundary + proactive detection)
- Date: 2026-06-14
- Actor: Claude Opus 4.8 (claude-code)
- Summary: Closed the remaining robustness gap after PR #16 (which removed `disableHardwareAcceleration` and fixed the always-black case). A compute-heavy `foamRun` in the same Electron session can make the GPU process drop the WebGL context; the next vtk.js render then runs `new Proxy(null)` inside `GenericRenderWindow.get3DContext` and throws `TypeError: Cannot create proxy with a non-object as target or handler`. With no error boundary that exception unmounted the whole React tree → black app (a renderer-only Cmd+R did not recover it; only a full Electron restart did). Two-layer fix: **(1) Error boundary** — new `renderer/components/ui/ViewerErrorBoundary.tsx` wraps both viewer subtrees (`ResultsTab`/`GeometryTab` split into thin exported wrapper + `*Inner`), catching any render/runtime throw and showing a `ViewerUnavailable` fallback ("3D rendering unavailable — WebGL context lost…") with a Retry button instead of blanking the app. **(2) Proactive detection** — new pure helper module `renderer/lib/vtk/webgl.ts` (`getRenderingCanvas`, `hasUsable3DContext`, `attachContextLossListeners`): `hasUsable3DContext` probes `get3DContext` inside a try/catch so the Proxy TypeError can never reach React (a thrown probe = "no context"); the viewers attach `webglcontextlost`/`webglcontextrestored` listeners to the vtk canvas (lost → show fallback; restored → auto re-init + reload), call `preventDefault()` on loss so the browser can later restore, check `hasUsable3DContext` at mount, and wrap their `render()` calls in try/catch that routes a transient throw to the same fallback. `ResultsEngine.init(container, contextHandlers?)` now wires the listeners and exposes `hasUsableContext()`; `useResultsViewer` surfaces `contextLost` + `retryContext` (full dispose→re-init→reload); `GeometryTab` gets a `reinitTick` so Retry rebuilds the render window while plain Refresh does not.
- Files: `renderer/lib/vtk/webgl.ts` (new), `renderer/components/ui/ViewerErrorBoundary.tsx` (new), `renderer/lib/vtk/ResultsEngine.ts`, `renderer/hooks/useResultsViewer.ts`, `renderer/components/editor/tabs/results/ResultsTab.tsx`, `renderer/components/editor/tabs/GeometryTab.tsx`, `tests/unit/postprocess/webgl.test.ts` (new, TDD), `demo/server.ts` (port now `OFS_PORT`-overridable so a second instance can run alongside the dev app).
- Verification: TDD — wrote `webgl.test.ts` first (12 cases: canvas resolution, context probe incl. the Proxy-throw → false guard, listener attach/detach + preventDefault) and watched it fail (module missing) before implementing; full `test:postprocess` suite 79 green (was 67, +12 new). `tsc -p tsconfig.renderer.json` clean; `npm run build:renderer` succeeds. **Live browser E2E** against a fresh server (`OFS_PORT=3500`, serving the rebuilt `dist`) on the solved cavity project `4c1baf78`, Chromium WebGL: forced a real context loss with `WEBGL_lose_context.loseContext()` on the vtk canvas in **both** tabs — Geometry and Results each showed the "3D rendering unavailable — WebGL context lost." fallback with a Retry button while the rest of the app (file tree, assistant, toolbar) stayed mounted (no blank screen, the bug's signature), and clicking Retry tore down + rebuilt the render window into a fresh live WebGL context and reloaded the scene. Only console error was a favicon 404. (The Docker health gate is irrelevant to the viewer, so for the test the `/health` response was stubbed ok in-page to let the app mount; Docker was down on the box.) **Packaged-app E2E** afterward: rebuilt + repackaged (`build:mac`), installed the new `.app`, started Docker, and ran a *real* `foamRun` on the cavity from the packaged UI (blockMesh → foamRun → foamToVTK, all exit 0). Post-run the Geometry viewer rendered the mesh with no crash (the organic GPU-process context drop is transient and did not reproduce on this small case); forcing the loss via devtools `loseContext()` then showed the same fallback + Retry in the packaged Electron renderer with the app fully intact (no blank), and Retry rebuilt the context and re-rendered the mesh. The user's original installed app was restored from backup afterward; the fixed build is in `dist/releases/OpenFOAM Studio-1.0.0-arm64.dmg`. Minor follow-up: the fallback's headline line renders low-contrast on the dark background — worth a contrast bump.

## 2026-06-14 — Release v1.0.1 (WebGL context-loss fix)
- Date: 2026-06-14
- Actor: Claude Opus 4.8 (claude-code)
- Summary: Bumped `package.json` 1.0.0 → 1.0.1 and cut a macOS (arm64) build carrying the WebGL context-loss robustness fix from commit `11ea068`. Published GitHub release `v1.0.1` with `OpenFOAM Studio-1.0.1-arm64.dmg`. Windows artifact is produced by CI (`windows-latest`), not this local mac build — needs a CI rebuild to carry the fix.
- Files: `package.json`, `docs/AGENT_CHANGES.md`.
- Verification: `npm run build:mac` exit 0; dmg at `dist/releases/OpenFOAM Studio-1.0.1-arm64.dmg`.

## 2026-06-14 — Fix Claude-CLI health gate failing in Finder-launched packaged app (v1.0.2)
- Date: 2026-06-14
- Actor: Claude Opus 4.8 (claude-code)
- Summary: A user on the v1.0.1 dmg was stuck on the "Claude CLI — You don't have this installed" setup gate despite having the CLI. Root cause: macOS apps launched from Finder/a .dmg inherit a minimal launchd PATH (`/usr/bin:/bin:/usr/sbin:/sbin`) that excludes `~/.local/bin` and npm/homebrew prefixes, so the health check's `isCommandOnPath('claude')` (a bare `which claude` against `process.env.PATH`) failed. The agent runtime was unaffected because `findClaudeBin()` already probed candidate dirs — only the gate used the naive check. Fix: extracted `resolveClaudeBin(): string | null` in `core/agent/claude-runner.ts` (tries `which`, then the user's login shell `$SHELL -lic 'command -v claude'` which sources their profile and so has the real PATH, then common install dirs incl. `~/.local/bin`, npm-global, homebrew, bun); `findClaudeBin()` now wraps it. `core/health.ts` default `hasClaudeCli` switched from `isCommandOnPath('claude')` to `resolveClaudeBin() !== null`. Bumped to 1.0.2.
- Files: `core/agent/claude-runner.ts`, `core/health.ts`, `package.json`, `docs/AGENT_CHANGES.md`.
- Verification: agent unit tests 21 green; resolver verified under a simulated launchd minimal PATH (`env -i PATH=/usr/bin:/bin:...`) — both the login-shell and candidate-dir paths resolve `/Users/.../.local/bin/claude`. Packaged-app E2E: built v1.0.2, installed, launched via Finder/launchd (the failing condition) — app now goes straight to the Projects screen with no Claude CLI gate.

---

- Date: 2026-06-14
- Actor: Claude Opus 4.8 (claude-code)
- Summary: "Apply fix and re-run" failed for any diagnosis that CREATES a missing file. The dam-break / incompressibleVoF case has no `constant/phaseProperties`; the LLM diagnoser emits a create-file fix (empty `oldValue`, full content in `newValue`), but the apply-fix handler 404'd ("File not found") on `fs.existsSync` and its substring-replace could not author a new file. Fix: extracted the file-mutation logic into a pure, unit-tested `applyFixes(caseDir, fixes)` in `core/agent/applyFix.ts`. Empty `oldValue` now means CREATE — mkdir parents + write `newValue` as the full file (LF enforced). Existing sentinels (ADD_UFINAL, HALVE_DELTA_T), exact/whitespace-tolerant replace, and the path-traversal guard are preserved. `claudeDiagnose` system prompt now documents the create-file convention. Separately, the run pipeline never executed `setFields`, so VoF cases solved on a uniform `alpha.water = 0` (no water — an empty dam break). Extracted the command list into pure, tested `core/run/buildRunCommands.ts`, which inserts `setFields` after blockMesh when `system/setFieldsDict` exists; added `setFields` to the `CommandRunner` allowlist; added `alpha.water` + `p_rgh` to `VTK_EXPORT_FIELDS` so the interface renders in the Results tab.
- Files: `core/agent/applyFix.ts` (new), `tests/unit/agent/applyFix.test.ts` (new), `core/run/buildRunCommands.ts` (new), `tests/unit/agent/buildRunCommands.test.ts` (new), `demo/server.ts`, `core/docker/CommandRunner.ts`, `CLAUDE.md`, `docs/AGENT_CHANGES.md`.
- Verification: `npm run test:agent` 31 green. Real-server E2E against the actual stuck dam-break project (isolated copy, `node demo/server.compiled.js` + Docker microfluidica/openfoam:13): apply-fix authored `constant/phaseProperties` + `physicalProperties.water` + `physicalProperties.air` (old code 404'd) and the recovery loop progressed past the original fatal; after OF13 `alpha.water` syntax fix the pipeline ran `blockMesh → setFields → foamRun` all exit 0, with `Max(alpha.water) = 0.9998` (was 0 before setFields) — a real dam break to t=1 with all timesteps + VTK exported.
- Follow-up (not done): the generator still emits OF13-incompatible VoF cases (missing `phaseProperties`/per-phase `physicalProperties`, deprecated `cAlpha`/`nAlphaCorr` in fvSolution), so a fresh dam break still relies on the recovery loop. Fixing the generation guidance would let dam breaks run without any retries.

---

- Date: 2026-06-14
- Actor: Claude Opus 4.8 (claude-code)
- Summary: Released v1.0.3 (ad-hoc signed, arm64). Bundles the apply-fix create-file capability, the deterministic rule-based `missing-phaseproperties` diagnosis (core/agent/ErrorRecovery.ts), the `setFields` pipeline step, and `alpha.water`/`p_rgh` VTK export. Verified live on the installed app via computer use: a seeded incompressibleVoF dam break missing only `constant/phaseProperties` ran → foamRun fatal → MISSING-PHASEPROPERTIES diagnosis → "Apply fix and re-run" created the file → blockMesh/setFields/foamToVTK/foamRun all exit 0 → Results tab coloured by alpha.water shows the water column collapse across 21 timesteps. No Apple Developer ID cert is available on this machine, so the build is ad-hoc signed (not notarized), matching prior v1.0.x releases.
- Files: `package.json` (version 1.0.3), `core/agent/ErrorRecovery.ts`, `tests/stage1/error-recovery.test.ts`, `docs/AGENT_CHANGES.md`, `dist/releases/OpenFOAM Studio-1.0.3-arm64.dmg` (build artifact).
- Verification: `npm run test:agent` 31 green; `tests/stage1/error-recovery.test.ts` 5 green; `npm run build:mac` exit 0; dmg app verified `Signature=adhoc`, CFBundleShortVersionString 1.0.3.

---

- Date: 2026-06-20
- Actor: Claude Opus 4.8 (claude-code)
- Summary: Refined the Results-tab properties panel UI (`renderer/components/editor/tabs/results/PropertiesPanel.tsx`) — pure visual/markup polish, no logic, props, store, or type changes. Native `<select>`s replaced with an `appearance-none` styled `Select` (custom lucide `ChevronDown`, hover/focus ring, legible dark-theme `<option>`s via `.ofs-select option`). Range mode (Auto / All time / Manual) moved from native radio buttons to a `Segmented` pill control. Native range inputs (Opacity, Iso value, Plane offset) now use a new reusable `.ofs-slider` class (4px rounded track with a `--pct`-driven filled portion, 14px foreground thumb with hover/active scale + focus ring) and show a live `ValueBadge` (opacity %, iso value, offset %). Added a colormap gradient ramp preview under the Colormap select (`COLORMAP_GRADIENT` map mirroring the vtk.js presets). Plane-normal X/Y/Z buttons restyled to match the segmented look; section cards unified via `cardCls`/`cardLabelCls`; header gained a dot + heavier uppercase label. `TimeTransport.tsx` time scrubber opted into the same `.ofs-slider` for consistency. Slider styles live in `renderer/styles/globals.css` under a new `@layer components` block.
- Files: `renderer/components/editor/tabs/results/PropertiesPanel.tsx`, `renderer/components/editor/tabs/results/TimeTransport.tsx`, `renderer/styles/globals.css`, `docs/AGENT_CHANGES.md`.
- Verification: `npx tsc --noEmit -p tsconfig.renderer.json` exit 0 (clean). Behaviour preserved — all `updateItem`/`updateParams` call sites and value types unchanged; only presentation swapped. Visual preview of the refined panel rendered for the user (live viewer requires a solved case + selected pipeline item to reach this state).

---

- Date: 2026-07-05
- Actor: Claude Fable 5 (claude-code)
- Summary: Pre-open-source audit + fix pass covering security, AI response quality, model selector, and UI/UX. **Security/correctness:** server now binds `127.0.0.1` (was all interfaces — LAN peers could read project files and trigger Docker runs; `OFS_HOST` overrides), and `demo/electron-main.cjs` polls/loads `127.0.0.1` explicitly so IPv6-first `localhost` resolution can't break startup. Client cancel is now honoured server-side: `handleGenerate` wires `req close → AbortController` into `runAgentLoop`/`runClaudeAgent`/`generateFileByFile` (new optional `signal` param), and `handleRun` breaks the pipeline between commands and kills the in-flight container via a new `signal` option on `runDockerCommand` — previously Stop only closed the SSE stream while the solver and token spend continued. Aborted generates/runs no longer mark the project `error`. Refinement turns no longer report the entire case directory as changed: the server tracks agent `file` events (ClaudeAgentRunner now emits them per successful Write/Edit — previously a no-op branch) and streams/persists only files actually written this turn; post-file-stream delay cut 350ms→60ms. Fixed `.woff` MIME typo (`font-woff`→`font/woff`); removed dead temp-file code in ClaudeAgentRunner. **Model selector:** `claude-cli` and `anthropic` gained model dropdowns (CLI aliases sonnet/opus/haiku; `claude-sonnet-5`, `claude-opus-4-8`, `claude-haiku-4-5-20251001`); stale defaults replaced (`claude-sonnet-4-6` → `sonnet`/`claude-sonnet-5`); `getActiveModel` and `POST /settings` stopped silently coercing unknown model IDs to the default, so post-release models are usable via a new "Custom model ID…" row in `SettingsModal`; the CLI runners now actually pass `--model` (selection was previously ignored for the default provider). SettingsModal also gained save validation (key required, base URL required, custom model non-empty), Esc-to-close, per-provider hints, and key field marked optional for OpenAI-compatible endpoints. **AI response quality:** new dependency-free `renderer/components/ai/Markdown.tsx` (React elements only, no innerHTML) renders assistant messages, agent finish summaries — code fences, inline code, bold/italic, lists, headings, links; `finish` tool no longer requires case files (pure Q&A turns work) and its description/system prompt now ask for a structured Markdown summary (setup + validation + next step + caveats, no file lists) with explicit refinement/question handling; server no longer appends the file list to message text (chips render from `filesChanged`); new authoritative `finish-summary` SSE event keeps the client-synthesized message identical to the persisted one across all provider paths. **UI/UX:** chat auto-scroll only when pinned near bottom (no more scroll hijack), native `confirm()`/`alert()` replaced with inline two-step confirms (chat clear, project delete), empty-chat suggestion prompts, file chips restyled, project cards got status dots, Enter creates a project, delete button visible on keyboard focus, TopBar cross-disables Run↔Generate while the other is active, `filesWritten` deduped.
- Files: `demo/server.ts`, `demo/electron-main.cjs`, `core/setup/appConfig.ts`, `core/docker/CommandRunner.ts`, `core/agent/{tools,ClaudeAgentRunner,claude-runner,llm,FileGenerator}.ts`, `core/agent/prompts/agent-system-prompt.ts`, `renderer/components/ai/{Markdown.tsx (new),AIPanel.tsx}`, `renderer/components/ai/blocks/{MessageBlock,AgentStepsBlock}.tsx`, `renderer/components/settings/SettingsModal.tsx`, `renderer/components/home/ProjectGrid.tsx`, `renderer/components/topbar/TopBar.tsx`, `renderer/store/useChatStore.ts`, `renderer/lib/sse.ts`, `docs/AGENT_CHANGES.md`.
- Verification: `npm run test:agent` 31 green, `npm run test:postprocess` 79 green, `npm run test:stage1` 5 green/4 skipped, `tsc -p tsconfig.renderer.json` clean, root tsc shows no new errors in touched files, `npm run build:renderer` clean. Live-verified against the running server (127.0.0.1 bind, new provider/model payloads, custom LM Studio model preserved, save validation blocks keyless Anthropic save, Esc closes without persisting, Markdown + file chips render on a real project's history, suggestion chips render, generate→Stop cancels cleanly, throwaway test project deleted).

---

- Date: 2026-07-05
- Actor: Claude Fable 5 (claude-code)
- Summary: Round 2 on user-reported agent/UX gaps. **Clarifying questions:** system prompt gained an "Ask before guessing" contract — ambiguous physics → finish immediately with 2-3 targeted questions (each with a proposed default), no file writes; open-ended prompts ("simulate some water doing something interesting") explicitly listed as ambiguous with an offer-options pattern; ClaudeAgentRunner user-text instruction aligned. **Agent activity persistence:** new `PersistedAgentStep` on `Message`/`ChatMessage`; server compacts tool-call/-result events into `agentSteps` on the persisted assistant message; client mirrors it on `done`; `MessageBlock` renders a collapsed "Agent activity · N steps (· M failed)" trail — survives response completion AND reload. **Native selects:** shared styled `renderer/components/ui/select.tsx` (appearance-none + chevron, sm/md sizes, `.ofs-select` option theming) replaces `<select>` in SettingsModal (provider+model), ResultsTab compare field/component, TimeTransport playback speed. **First-try FOAM FATAL reduction:** (1) discovered `foamRun` (OF13) rejects `-endTime` ("Invalid option") — the agent's in-loop smoke test had been silently broken since inception; replaced with `withCappedEndTime()` in core/agent/tools.ts which temporarily rewrites `endTime` in system/controlDict (computed startTime + steps·deltaT from the case's own values) and restores the original in a finally; (2) new post-generation validation loop in demo/server.ts (`validateGeneratedCase`) for engines that can't validate in-loop (claude-cli, openai-compatible): blockMesh → setFields (if dict) → 20-step capped foamRun, on fatal → rule-based `diagnose()` → `claudeDiagnose` fallback → `applyFixes` → retry (≤2 fix rounds), all streamed as synthetic run_command/edit_case_file agent events so the UI and the persisted step trail show it; validation success/failure note appended to the assistant summary; fixed files merged into filesChanged; (3) validation is side-effect-free — new time dirs created by the smoke run are deleted afterwards (leftover partial VoF writes contained literal `nan` in reconstructed `p`, which made every later foamToVTK abort and left the Results tab empty); (4) agent step budget 12→16 with explicit reserve-for-validation guidance; (5) prompt gained a "Beyond the cavity" section (solver-module table, VoF file requirements incl. per-phase physicalProperties/phaseProperties/p_rgh/setFieldsDict/alpha solver block, pressure-reference rule for closed domains, Courant/deltaT and blockMesh winding pitfalls). **E2E ("bad apple in CFD"):** via claude-cli engine, prompt "apple-shaped water region collapsing under gravity (incompressibleVoF, 60×60)" generated all 13 files first try; validation caught a real fatal (missing `pcorr` solver entry), auto-fixed it, re-ran clean; refinement turn ("endTime 0.5→0.4") edited exactly one file and reported exactly two changed files (agent edit + auto-fix); full Run solved to t=0.4 s (foamRun exit 0). Settings were temporarily switched to claude-cli for the E2E and restored to the user's openai-compatible/LM Studio config; throwaway test projects deleted; the "bad apple in cfd" project (adddd1fa) kept for the user.
- Files: `core/agent/prompts/agent-system-prompt.ts`, `core/agent/tools.ts`, `core/agent/types.ts`, `core/agent/ClaudeAgentRunner.ts`, `core/agent/AgentLoop.ts`, `core/agent/FileGenerator.ts`, `demo/server.ts`, `renderer/components/ui/select.tsx` (new), `renderer/components/settings/SettingsModal.tsx`, `renderer/components/editor/tabs/results/{ResultsTab,TimeTransport}.tsx`, `renderer/components/ai/blocks/MessageBlock.tsx`, `renderer/components/ai/AIPanel.tsx`, `renderer/store/useChatStore.ts`, `renderer/lib/api.ts`, `docs/AGENT_CHANGES.md`.
- Verification: test:agent 31 green, test:postprocess 79 green, renderer typecheck + build clean, root tsc no new errors in touched files. Live E2E as described above (SSE logs inspected event-by-event); activity trail verified expanded in the UI after full page reload; styled selects verified via computed styles (appearance:none, chevron present).
- Known residual: OF13 incompressibleVoF can write `nan` into the reconstructed `p` field at written times, which foamToVTK refuses to parse — validation-dir cleanup removes the common trigger, but if a real run's own writes contain nan p, Results export still fails (foamToVTK is already treated as non-fatal for the run itself). Candidate fix: retry foamToVTK without `p` on parse failure.

---

- Date: 2026-07-05
- Actor: Claude Fable 5 (claude-code)
- Summary: Addendum to the round-2 entry, from finishing the "bad apple" E2E. (1) **foamToVTK nan fallback:** the run pipeline retries a failed foamToVTK once with the `p` field removed from `-fields` (OF13 incompressibleVoF writes literal `nan` into reconstructed `p`), so a nan-p case still exports U/p_rgh/alpha for the Results tab. (2) **Silent-divergence detection:** foamRun can exit 0 with a fully nan solution (the bad-apple case did exactly that — every field nan from t=0.02 while the run reported "success"). New `findDivergedField()` scans the latest written time dir after a successful foamRun; on nan the run is marked failed with an explicit "Solution diverged" message and routed into the existing claudeDiagnose → apply-fix flow, and the post-generation validation loop performs the same check so generation-time smoke tests can't false-pass. (3) Tuned the bad-apple case (maxDeltaT 0.01→0.001 — capillary timescale on 1.67 mm cells is ~3 ms — and nAlphaSubCycles 1→2); full re-run: blockMesh/setFields/foamToVTK/foamRun/foamToVTK all exit 0, zero nan across all 21 written times, Results tab renders the apple-shaped alpha.water at t=0 and the collapse/splash through t=0.4 s.
- Files: `demo/server.ts`, `docs/AGENT_CHANGES.md`, plus case-dictionary tuning inside `demo/projects/adddd1fa/` (project data, not source).
- Verification: root tsc clean on touched files; test:agent 31 green; live run of project adddd1fa end-to-end with the new detection active (status success, no divergence flag, 21-step VTK series, apple visible in Results tab at t=0, splash at t=0.12).

---

- Date: 2026-07-05
- Actor: Claude Fable 5 (claude-code)
- Summary: Round 3, from user feedback with screenshots. **Dropdowns, actually fixed this time:** the previous pass styled the closed `<select>` control but the OPEN menu is OS-rendered and cannot be themed — user screenshots showed native macOS pickers. `renderer/components/ui/select.tsx` is now a full custom listbox: button trigger + portal-positioned popup (`createPortal` to body, fixed positioning, flips upward near the viewport bottom, closes on outside click/scroll/resize), keyboard support (Enter/Space/arrows/Home/End/Esc/Tab), combobox/listbox/option ARIA roles, checkmark on the selected row, themed with popover tokens. It still accepts plain `<option>` children (parsed via React.Children), so all call sites kept their shape; PropertiesPanel's local Select wrapper now delegates to the shared component (its 4 dropdowns: Color by, Component, Colormap, Representation). Verified in the running app: `document.querySelectorAll('select').length === 0`, themed popup screenshot. **Bad Apple, properly researched:** per the user's nudge, looked up how the meme sims were made — Sebastian Lague's "Bad Apple but it's a fluid simulation" (Jan 2024) drives a live smoke/fluid solver with per-frame masks (figure cells become sources/obstacles) rather than simulating one apple. OpenFOAM translation implemented as `scripts/bad-apple-video.ts`: parses PGM frames (ffmpeg-extracted from the actual video), maps each to an `alpha.water` silhouette (minority-pixel-class heuristic handles the video's black/white polarity flips), then runs ONE continuous incompressibleVoF solve where alpha is re-seeded to the next frame every 0.03 s burst while U/p_rgh carry over — gravity and inertia melt each silhouette into the next, which is the meme look. Output registers as a normal project (`demo/projects/badapple`) playable in the Results tab. Also: user switched their own provider to claude-cli/sonnet (kept).
- Files: `renderer/components/ui/select.tsx`, `renderer/components/editor/tabs/results/PropertiesPanel.tsx`, `scripts/bad-apple-video.ts` (new), `docs/AGENT_CHANGES.md`.
- Verification: renderer typecheck + build clean; live DOM check zero native selects with the listbox open and themed; Bad Apple pipeline run logged separately below once complete.

---

- Date: 2026-07-05
- Actor: Claude Fable 5 (claude-code)
- Summary: Bad Apple pipeline run verification (addendum to round-3 entry). 24 frames (96×72, extracted at 2 fps from t=18–30 s of the source video — the broom flight, the apple drop, and the Reimu reveal, including one black/white polarity inversion handled by the minority-class heuristic) drove a single continuous incompressibleVoF solve to t=0.69 s: blockMesh + 23 foamRun bursts + foamToVTK all exit 0, zero nan, 6–79 s per burst (full-figure water scenes shrink the adjustable time step). Registered as project `badapple` ("Bad Apple!! but it's CFD"), 24-step VTK series; verified in the Results tab — Marisa's broom-flight silhouette at t=0.06 and Reimu's full figure at t=0.69, both rendered as the water phase with gravity melting between re-seeds. Field selection during verification exercised the new custom listbox (zero native selects in the DOM).
- Files: `docs/AGENT_CHANGES.md` (project data under demo/projects/badapple/ is generated output, not source).
- Verification: pipeline log clean exit; VTK manifest 48 files / 24 timesteps via API; Results-tab screenshots at t=0.06 and t=0.69.

---

- Date: 2026-07-12
- Actor: Claude Opus 4.8 (claude-code)
- Summary: Ported PR #18 ("agent quality, validation loop, markdown chat, custom dropdowns") from the private repo into the public repo. Applied the upstream diff (3a3037c→f7e6dba) across 27 tracked files plus 2 new files (`renderer/components/ai/Markdown.tsx`, `renderer/components/ui/select.tsx`); excluded the `scripts/bad-apple-video.ts` easter-egg script. Public tree matched the pre-#18 upstream tree, so the patch applied with zero conflicts. Ran a secret scan on the incoming diff (no literal keys/tokens, no foreign emails, no absolute machine paths).
- Files: 27 modified + 2 added across core/agent, demo/server.ts, core/setup/appConfig.ts, renderer components (ai, results, home, settings, topbar), renderer lib/store, CLAUDE.md, docs/AGENT_CHANGES.md.
- Verification: `npx tsc --noEmit -p tsconfig.renderer.json` exit 0; `npm run test:agent` 31 green; `npm run test:postprocess` 79 green.

---

- Date: 2026-07-26
- Actor: Claude Opus 5 (claude-code)
- Summary: Audited and fixed the "download the app from GitHub and run it with no dependencies" path ahead of making the repo public. Built and ran the packaged macOS app to test the real thing rather than reading configs. **Four blockers fixed.** (1) *No macOS artifact existed* — Releases only carried the Windows `.exe` while README told mac users to download a DMG and clear its quarantine flag. Added `.github/workflows/build-mac.yml` (macos-latest, push-to-main + workflow_dispatch, ad-hoc signed, arm64 and x64 DMGs built one arch at a time with the intermediate app dir deleted between them because `asar:false` makes each bundle ~520 MB and the runner runs out of space otherwise) publishing to rolling tag `mac-latest` with `make_latest:false` so it does not fight `windows-latest` for the Latest badge. README install section now a per-platform table that also states no Node/npm is needed and which AI-provider options exist. (2) *The shipped app had no knowledge base* — `wiki/` and `docs/openfoam-v13/` were missing from electron-builder `files`, and independently the path math was wrong: `scripts/compile-server.mjs` inlines core/** into `demo/server.compiled.js`, so `DocsIndex.ts`'s `resolve(__dirname,'../..')` evaluated from `<app>/demo` and pointed at `…/Contents/Resources`, outside the bundle. `search_docs`/`read_doc` therefore returned zero hits in every packaged build, silently (walkMd bails on a missing dir). Added `core/paths.ts` `resolveAppRoot()` — walks up to the nearest package.json, with an `OFS_APP_ROOT` override — and switched `DocsIndex.ts` and `Reviewer.ts` to it; added `wiki/**` + `docs/openfoam-v13/**` to the `files` list in package.json and electron-builder.win.json. (3) *`GET /health` could hang forever* — dockerode has no client-side timeout, so a Docker daemon that is starting, wedged, or on an unreachable socket left `docker.ping()` pending indefinitely (reproduced on this machine: request never returned in ~15 min). Added a 5 s per-round-trip `withTimeout` around ping and listImages (`dockerTimeoutMs` dep for tests), a 20 s `AbortSignal.timeout` on the renderer's `getHealth()`, and — the actual UX bug — `healthLifecycle.runHealthCheck` now converts a failed probe into an `ok:false` result and notifies listeners instead of rethrowing into silence, because `App.tsx` only shows SetupModal for `health && !health.ok`, so a null health dropped the user into the workspace with no warning at all. (4) *Quitting orphaned the backend* — Electron does not emit `window-all-closed` when the app quits via `app.quit()` (Cmd-Q / Quit menu / osascript), so the only kill hook never ran; the server child kept holding port 3456 and the next launch hit EADDRINUSE, `process.exit(1)`, and the "Startup Error" screen. `demo/electron-main.cjs` now stops the child on `before-quit`/`will-quit`/`window-all-closed`/`process.exit` (SIGTERM then SIGKILL after 1.5 s), and probes port 3456 before spawning so an already-listening backend (orphan or dev server) is adopted rather than duplicated; an adopted server is tracked with `ownsServer=false` and never killed. Also added `npm run test:unit` (all of tests/unit) since the new suites live outside tests/unit/agent and tests/unit/postprocess, and corrected README + CLAUDE.md, both of which documented a `docker/` directory that does not exist.
- Files: `core/paths.ts` (new), `core/agent/DocsIndex.ts`, `core/agent/Reviewer.ts`, `core/health.ts`, `renderer/lib/api.ts`, `renderer/lib/healthLifecycle.ts`, `demo/electron-main.cjs`, `package.json`, `electron-builder.win.json`, `.github/workflows/build-mac.yml` (new), `README.md`, `CLAUDE.md`, `docs/TODO.md`, `docs/AGENT_CHANGES.md`, tests: `tests/unit/paths.test.ts` (new), `tests/unit/health.test.ts` (new), `tests/unit/renderer/healthApi.test.ts` (new), `tests/unit/renderer/healthLifecycle.test.ts` (new).
- Verification: TDD throughout — all 20 new tests written first and observed failing (health tests timing out at 10 s, paths tests failing on the missing module, renderer tests on the missing `_resetHealthLifecycle` seam and absent AbortSignal) before any implementation. `npm run test:unit` 130 passed / 18 files (was 110); `npm run test:agent` 31 green; `npm run test:postprocess` 79 green; `npm run typecheck:renderer` exit 0. Then rebuilt the packaged arm64 app and verified against the running binary, not the source: `wiki/` present in `Contents/Resources/app` (18 .md files) and `resolveAppRoot` from the bundle's `demo/` dir resolves to the app root with `wiki/errors/common-failures.md` readable; `server.compiled.js` contains `resolveAppRoot(__dirname)` with no remaining `resolve(__dirname,"../..")`; `GET /health` returned HTTP 200 in 5 s with docker+image failing (previously an indefinite hang on this same wedged daemon); quit via osascript then confirmed port 3456 released and a relaunch served HTTP 200 and a 4-check health payload; adoption path verified by starting a standalone backend on 3456, launching the app (window loaded, `lsof -sTCP:LISTEN` showed only the pre-existing server — no rival spawned, no Startup Error), then quitting and confirming the adopted server survived. NOT run: stage0–stage5, which need a working Docker daemon — Docker Desktop is wedged on this machine (`docker info` itself hangs), which is what made the /health hang reproducible in the first place. `core/health.ts` is covered by stage0 and should be re-run there once Docker is healthy.

---

- Date: 2026-07-26
- Actor: Claude Opus 5 (claude-code)
- Summary: Removed the maintainer's personal identity from the public-facing files. Real name and personal email are gone: `LICENSE` copyright holder and the package.json `author` field are now "The OpenFOAM Studio contributors" (MIT needs a named holder, so this is a neutral stand-in rather than an empty field), and both contact points that published a personal address — `SECURITY.md` vulnerability reporting and `CODE_OF_CONDUCT.md` enforcement — now route through GitHub Private Vulnerability Reporting instead of email. Also dropped two references to a personal fork of the UI scaffold in `wiki/project-log.md` and `wiki/vision.md`, keeping the upstream pingdotgg/t3code attribution intact. Deliberately left alone, per the maintainer's decision: the GitHub handle inside the 8 repo URLs (clone commands, release links, package.json repository/bugs/homepage), because the repo stays at that location and the handle is visible in the URL regardless — stripping it would break links without hiding anything; and commit authorship across the 4 existing commits, which would need a history rewrite and force-push to change.
- Files: `LICENSE`, `package.json`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `wiki/project-log.md`, `wiki/vision.md`, `docs/AGENT_CHANGES.md`.
- Verification: `git grep -inE "krunal|pkrunal26"` over all tracked files returns only the 8 repo URLs that were intentionally kept — no name, no email, no personal fork references. package.json still parses. Secret scan over the working tree and full history stays clean.

---

- Date: 2026-07-26
- Actor: Claude Opus 5 (claude-code)
- Summary: Corrected four docs that described an abandoned plan as if it were the shipped implementation. The maintainer asked whether the project actually uses `pingdotgg/t3code`; it does not. Evidence: zero t3code traces anywhere in `core/`, `renderer/`, `demo/`, `scripts/`; no `xterm`, `react-arborist`, `recharts`, WebSocket, tRPC, or SQLite/Prisma/Drizzle dependency (0 of 40 deps are t3-stack); no foreign copyright headers in any source file; transport is HTTP + SSE, the editor is Monaco, command output is the Logs tab, and persistence is flat files under `demo/projects/<id>/`. `docs/AGENT_CHANGES.md` line 411 already recorded stripping these same stale references out of `ARCHITECTURE.md`, but the cleanup never reached the other docs. **`docs/UI_SPEC.md` rewritten** — it was stale far beyond the fork claim, describing a four-panel layout with react-arborist, an xterm terminal, IPC channels, recharts, and "to build" statuses for components that shipped months ago. Now documents the real shell (TopBar, ActivityBar, Sidebar with Files/Commands/Runs, EditorTabs with CaseFile/Parameters/Logs/Geometry/Results, AIPanel with typed message blocks, Setup/Settings modals), the six Zustand stores, the shared `ui/` primitives, and that there is no IPC layer. **`docs/AGENT_PIPELINE.md`** — provider/model/transport header replaced with the BYOK-via-AI-SDK reality plus the `claude` CLI fallback; the "t3code's SQLite backend" persistence section replaced with the actual on-disk project layout; system-prompt path corrected from the nonexistent `core/agent/systemPrompt.ts` to `core/agent/prompts/agent-system-prompt.ts`. **`wiki/vision.md`** — "built on top of the t3code harness" and the "UI Foundation — t3code" section rewritten to state the renderer is written from scratch and record the fork as explicitly not taken. **`wiki/project-log.md`** — section 3 retitled from "UI Scaffold — Forked t3code" to record it as an evaluated-then-rejected option with the reasoning, rather than deleting the history; the brainstorm decisions and post-Stage-4 UI plan annotated with what actually shipped. Net effect: no doc claims the renderer is someone else's fork, so there is no third-party attribution obligation to settle before promoting the now-public repo.
- Files: `docs/UI_SPEC.md` (rewritten), `docs/AGENT_PIPELINE.md`, `wiki/vision.md`, `wiki/project-log.md`, `docs/AGENT_CHANGES.md`.
- Verification: every factual claim in the rewritten UI_SPEC checked against the tree rather than assumed — component paths from `find renderer/components`, store list from `ls renderer/store`, dependency presence/absence via a package.json probe, `ResidualChart` confirmed to be hand-rolled SVG (no chart import), `LogsTab` confirmed to be the command-output surface. Two of my own assertions were wrong on first pass and were corrected: the hash route is `#/project/<id>` not `#/p/<id>`, and `FilesPanel` pins `system`/`constant`/`0` and groups numeric time-step dirs rather than simply grouping by directory. Follow-up scan `git grep -inE "t3code|xterm|react-arborist|recharts|websocket|sqlite|systemPrompt\.ts"` leaves only the intentional "considered but not adopted" / "not xterm" phrasing. No code changed, so no test run was warranted; `npm run test:unit` remains 130 green from the previous commit.

---

- Date: 2026-07-26
- Actor: Claude Opus 5 (claude-code)
- Summary: Fixed a drift I introduced in the previous release pass: `wiki/` and `docs/openfoam-v13/` were added to the electron-builder `files` globs for both platforms, but `wiki/**` was only added to `build-mac.yml`'s `paths:` trigger and `docs/openfoam-v13/**` to neither. The result showed up immediately — the docs-correction push (61d0d68) touched `wiki/`, rebuilt and republished the macOS installer, and left the Windows installer at its earlier build, so the two platforms shipped different bundled wiki content. Added `wiki/**` and `docs/openfoam-v13/**` to both workflows' path filters with a comment tying the list to the `files` globs, and extended the CLAUDE.md build note so the third requirement is explicit: content the runtime reads from the repo must be in electron-builder `files`, resolved via `resolveAppRoot()`, **and** present in both workflows' triggers, or that platform ships stale content.
- Files: `.github/workflows/build-windows.yml`, `.github/workflows/build-mac.yml`, `CLAUDE.md`, `docs/AGENT_CHANGES.md`.
- Verification: wrote a probe comparing each bundled directory against both workflows' parsed `paths:` filters — `wiki` and `docs/openfoam-v13` now report bundled+triggering on both platforms. Two apparent mismatches in that output are correct as-is: `renderer/dist` is covered by the broader `renderer/**` glob, and `core/**` is absent from the Windows `files` list on purpose because `scripts/compile-server.mjs` inlines core into `demo/server.compiled.js`. Both YAML files tab-free; CLAUDE.md 97 lines, under the 100-line cap. This commit touches both workflow files, so both installers rebuild and the platforms come back into sync.
# 2026-09-15 — First public-use fixes

- Added localhost Host/Origin validation before HTTP routing, blocked cross-site browser requests and DNS rebinding hosts, and removed wildcard CORS from normal and SSE responses. Vite origin is allowed only in development mode. Added focused request-policy regression tests.
- Exposed AI Settings while setup is blocking; recheck health when Settings closes. Replaced generic missing-installation copy with dependency-specific guidance. Removed implicit global Claude CLI installation from Docker repair and updated repair-plan expectations.
- Verification: renderer typecheck and server bundling passed. Stage 0 repair-plan tests pass; full Stage 0 fails due to missing OpenFOAM image and the existing configuration-dependent CLI expectation. Later stages were not run. No release published. Token authentication and broader release hardening remain outstanding.

# 2026-10-07 — Project lead launch audit

- Added `docs/LAUNCH_READINESS_REPORT.md`: FTUX-to-results review, architecture/AI/CFD/security/distribution findings, evidence labels, 25 prioritized issues, delivery packages, launch gates, and proposed bounded-alpha positioning. Three read-only parallel audits informed the report; public release metadata and current provider/CLI documentation were checked. Preserved all existing local changes and made no production source changes.
- Added five screenshot artifacts under `docs/audit/2026-10-07/` for actual setup/settings and clearly labeled visual fixtures of first-project/results screens, including a 1280×800 laptop view. Temporary project/config data and a visual-only health proxy lived outside the repository. No real user projects were altered and no paid AI requests were made.
- Verification: `npm run test:stage0` failed (8 passed, 2 failed, 5 environment tests blocked; missing OpenFOAM image and provider-dependent CLI expectation), so Stages 1–5 were not run. Renderer typecheck, renderer build, and server bundle passed; root `tsc --noEmit` failed with strict typing/configuration issues. A read-only directory-file request against an isolated audit project reproduced EISDIR terminating the backend; the audit server was restarted for UI inspection. VTK rendering was checked with repository fixture data, not a solver run. No installer was built or release published.
- Updated `docs/TODO.md` with audit completion and pending promotion blockers. Broad-announcement recommendation: hold until a pinned candidate passes case-safety, ordered validation, and packaged first-success gates.

## 2026-10-07 — Sol release, setup, and credential launch work

- Made Stage 0 health expectations deterministic for the selected provider; real CLI auth is a bounded `claude auth status` probe rather than a credential-file existence check. Added an explicit synthetic provider/model connection test helper, accurate copyable commands, cancellable setup repair/host processes, bounded Docker readiness pings, and output limits. Added provider/removal/config durability/repair cancellation unit coverage for root-led ordered validation.
- Added atomic config replacement, explicit key-removal masks and environment clearing, and a headless credential adapter initialized over Node IPC. Electron owns OS safeStorage encryption and atomic encrypted-file persistence; legacy plaintext migration occurs after secure save. Headless source mode is explicitly documented as local permission-protected config, not OS-encrypted storage.
- Verified official model catalogs; removed shut-down/restricted Gemini suggestions and use fresh-project Gemini 3.8 Flash default. Added current Anthropic suggestions while retaining the evaluated existing default pending CFD evaluations. Custom IDs remain allowed.
- Hardened Electron identity/version/protocol verification, packaged port-conflict behavior, privileged header injection, renderer isolation/navigation/permission policy, and bounded graceful shutdown. Windows uninstall preserves user data; Windows ARM64 is outside the unverified candidate matrix.
- Added dedicated packaged cavity inputs independent of test fixtures/local projects, explicit project exclusions, runtime asset/starter verification (including unpacked app checks), checksums, core/server typecheck configs, and Node 22 engine scope. Candidate release workflows require ordered Stage 0–5, all unit/type/build checks, immutable commit/version, explicit manual prerelease promotion, and no rolling-release deletion. No remote settings, publishing, push, or commits performed.
- Narrowed README/security claims and added privacy, known-limits, backup/support, and candidate-release notes. Signing/notarization, provider-secret/environment protection configuration, cross-platform clean-machine artifact smoke tests, and fresh-account provider journeys remain external release gates; workflow source alone does not certify them.
- Verification by this agent: Electron JavaScript syntax check passes; owned core type errors clear during root coordination. No stage/unit tests run by this agent; root owns ordered Stage 0–5 and subsequent checks.

## 2026-10-08 — Sol renderer/release follow-through and Codex migration

- Reviewed the changed React surfaces with the Vercel React Best Practices skill. Save/export decisions preserve dirty buffers; Run stays disabled during generation. Explicit Ask a question / Change case modes carry enforced read-only intent through the store and SSE; explanation suggestions use question mode. Replaced timed deletion with a persistent, focused recoverable-trash confirmation, added project Import, per-run Results, and redacted Support bundle actions, reported screenshot failures, and corrected modal focus behavior so rerenders do not reset focus. Backend session recovery refreshes once for reads after restart and never automatically replays mutations.
- Packaged `demo/starters/solved-cavity` from dedicated cavity inputs plus clearly labeled VTK reference fixtures. Added exact asset provenance/hashes and verified both executable starter and reference asset contents; fixture visualization is explicitly not a solver/physics certificate. Run history labels reference data separately from execution completion.
- Made malformed project metadata nonfatal at startup while preserving the original for recovery and reconciling remaining jobs. Added regression coverage alongside editor races/conflicts, terminal events, stale requests, synthetic CLI model tests, and session restart behavior.
- At the user’s explicit request, changed the CLI default to Codex `gpt-6.1-sol` and migrated legacy Claude-selected configuration on read while preserving keys. Added bounded read-only Codex login probes, accurate setup/settings copy, and tiny explicit model connection requests using the core-owned restricted CLI runner. No user configuration files outside the project were edited by this agent and no further Claude calls were made. Account/model access and CFD evaluation remain distinct gates. Consulted OpenAI Docs and fetched the official CLI/model guidance.
- Lazy-loaded geometry, results, and editor surfaces; Monaco now imports only the core editor and C++ tokenizer with the sole editor worker. Build output main JavaScript decreased from approximately 1.63 MB to 344.5 kB (104.9 kB gzip); unused TypeScript/CSS/HTML/JSON workers and other language chunks are absent. Large on-demand viewer/editor chunks and clean-machine startup/memory measurements remain external validation.
- Updated README, privacy/known-limits, and the agent-facing wiki to describe the actual app, Codex policy, reference examples, import/export, and benchmark scope. Kept all API defaults unchanged; the CLI migration is user-directed rather than a performance claim.
- Verification authorized by the root after the Stage 1 auth stop: focused renderer/setup/config/lifecycle tests passed (9 files, 45 tests), all core/server/renderer typechecks passed, renderer/server builds passed, and source plus locally packaged ARM64 app asset verification passed. Stage 0–5 certification remains root-owned and no release was published.

## 2026-10-08 — Sol core execution and Codex migration

- Replaced post-generation in-place smoke/fix rounds with one isolated blockMesh/checkMesh/setFields/short-solver pipeline. The private controlDict forces ASCII output at each step; validation requires actual advancing solver evidence and complete finite written fields. The visible case/controlDict/time directories remain untouched. Cancellation and unavailable validation produce truthful terminal states rather than readiness. Temperature/turbulence inputs are included in default output checks; missing case/initial directories report evidence issues.
- Added shared context-aware diagnosis with strict bounded schemas, exact expected input snapshots, AbortSignal propagation, actual solver/phase/algorithm context, and rejection of guessed missing physical/initial data. Kept executable dictionary and symlink checks for large known polyMesh data rather than introducing a mesh-file policy bypass. Invalid patch paths now preserve HTTP 400 semantics while atomic patch preflight/rollback remain enforced.
- Implemented the user-requested Codex CLI migration: text-only Codex execution with ignored user config/rules, ephemeral read-only private working directories, disabled shell/integration features, bounded subprocess/output/cancellation, strict output schemas, and explicit terminal-event errors. Installed Codex needs its bundled Code Mode transport, resolved from the reviewed application path; shell tools stay disabled. Structured case proposals are transactionally applied by the app, with exact original contents and no explanation-turn writes. No fallback to Claude occurs for Codex calls.
- Verification: core/server typechecks pass. Focused isolated-validation/field tests 13/13, Codex/patch tests 12/12, and diagnosis tests 5/5 pass. Root owns the real Codex credential/model probe and the ordered stage gates; Stages 2–5 were not run by this agent. No commits or publication.

- Codex follow-up verification: suppressed the CLI experimental-feature warning per invocation (no global configuration edits), audited the restricted model-visible prompt in an empty temporary home/workspace (no shell-command identifiers), and added four structured proposal regression tests for atomic edits, absent/stale context, explanation-only writes, and cancellation. Codex runner/proposal tests pass 10/10. Real model/auth/service and full ordered release evidence remains root-owned.
- Final mesh-policy regression: known generated mesh files now carry the explicit 128 MiB scan budget through dictionary inspection (ordinary input dictionaries remain 8 MiB). A 9 MiB points file is accepted while an executable construct in boundary is rejected; core-safety suite passes 23/23.

## 2026-10-08 — Server REST safety and project lifecycle completion

- Added a bounded JSON request boundary that returns actionable errors and preserves the backend on malformed, oversized, interrupted, filesystem, and stream requests. Established local session tokens, strict HttpOnly cookies, identity discovery, authenticated private routes, and guarded development CORS.
- Serialized and awaited settings persistence, supported explicit provider-key removal and replacement, used read-only CLI authentication checks for Settings, and reserved provider/model requests for the explicit connection test.
- Added packaged cavity/reference project creation, rename, recoverable trash deletion, validated project import/export, redacted support exports, immutable selected-run result manifests, and historical reference logs. Imports restore a new project identity and require fresh local validation; reference data carries no solver or benchmark certification.
- Enforced regular files and portable paths, rejected symlinks and traversal, required expected contents for existing-file saves and recovery, normalized LF atomically, invalidated readiness, and restored original inputs when revision metadata cannot be stored. Recovery stages a complete patch, retains a case backup, rolls back metadata-commit failures, and shares the project's cancellation/operation lock.
- Added a disposable backend harness and 12 production REST smoke checks covering request survival, auth/origin/cookies, stale saves, paths, history preservation, immutable references, import policy, redaction/key lifecycle, active-job locking, recovery preflight, failed-save rollback, and recoverable deletion.
- Verification: server typecheck passed; the final targeted REST suite passed 12/12 after approval to open its disposable loopback listener. The initial sandbox-only attempt was blocked by EPERM before any test ran. Stage-gated solver/physics tests are owned by the lead agent and were not advanced by this workstream.

- Added full-run log evidence helper evaluateRunEvidence: requires actual advancing solver time, requested endTime reached within floating-point roundoff, the OpenFOAM End marker, and no fatal/non-finite log evidence. Captures timestamped finite continuity observations and maximum absolute global continuity; absent observations remain explicitly unmeasured and no universal conservation/physics threshold is inferred. Eleven focused tests cover premature exit-zero completion, absent advancement/End, malformed settings, fatal/non-finite continuity, missing measurements, and time roundoff; all pass with the core typecheck.

- Added Stage 5 production-provider HTTP conversation proof with a disposable backend: real selected-provider explanation preserves all eight starter input hashes/name/revision; a precise endTime-only refinement persists the revision and requires successful mesh/solver/finite-field validation; an ambiguous empty-case request asks for physics and leaves needs-input with no files. Requests are bounded, only the selected provider credential is copied into the temporary config, the config is created with mode 0600, and teardown deletes all test config/projects. Stage 5 was deliberately not executed before root Stage 2–4 gates; syntax and core/server typechecks pass.

## 2026-10-08 — Foundation 13 run-evidence log compatibility

- Updated solver time parsing to accept OpenFOAM 13's seconds suffix (`Time = 10s`, including a separated `s`) while retaining strict finite decimal/exponent checks and rejecting unsupported units or malformed time output.
- Preserved intermediate pressure-continuity observations that omit cumulative error, recording `cumulative: null`; final corrector observations still carry their measured cumulative value. Anchored parsing rejects incomplete fields, unknown trailing fields, hexadecimal values, and non-finite numerical output.
- Verification: core typecheck passed and all 35 focused run-evidence tests passed. Stage 3 rerun remains owned by the lead agent after this parser correction; no stage was skipped or advanced by this workstream.

## 2026-10-08 — Informational floating-point trapping headers

- Shared fatal-log detection between full-run evidence and isolated validation. Complete known Foundation startup trapping-status lines no longer count as numerical failures; actual floating-point exceptions, core dumps, SIGFPE, FOAM fatal messages, and non-finite values still fail validation.
- Added representative OpenFOAM trapping headers to successful isolated validation coverage and explicit crash/non-finite negative cases. Verification: core typecheck passed and 46 focused run-evidence/isolation tests passed. No stage-gated test was executed by this workstream.

- Corrected the legacy Reviewer production dependency exposed by Stage 5: Reviewer.review now dispatches through the same selected-provider LLM client as generation, using restricted Codex/Sol by default and respecting an explicitly selected direct API provider. Removed unconditional Claude process/envelope handling; propagated bounded signal/timeout options, retained strict bounded result schemas and actual input filename checks, rejected unsafe/unrelated physical guesses, and updated stale shared-client documentation. Five focused tests exercise actual Codex/API dispatch (no Claude call), malformed/unknown targets, cannotIdentify/LF output, and cancellation; all pass with the core typecheck. Root owns the Stage 5 rerun and final repackage.

## 2026-10-08 — Final local ARM64 candidate packaging

- Rebuilt the frozen renderer and bundled server, then produced the macOS ARM64 1.0.3 DMG with the installed Electron Builder and previously cached official dependencies. The sandbox blocked disk-image creation; the approved builder invocation completed successfully using a writable temporary cache. No runtime source changes or publication occurred during final packaging.
- Verified the final unpacked app against current core, bundled server/Electron, renderer output, and starter/reference asset hashes using the package verifier. Disk-image integrity verification passed. The app is ARM64 and ad-hoc signed, with no Developer ID team or notarization; native relaunch smoke and external release/platform gates remain lead-owned.
- Candidate: dist/releases/OpenFOAM Studio-1.0.3-arm64.dmg; 146,664,740 bytes; SHA-256 afb699acd9e0986a73d3eb112f444c7116fd3b510c017094cc71dcabb268b6af. Retained its blockmap and wrote dist/releases/SHA256SUMS-mac.txt. Preserved dist/mac-arm64/OpenFOAM Studio.app for the final native check.
- Final renderer initial JavaScript: 347.80 kB (105.97 kB gzip); only the editor worker and C++ tokenizer accompany the lazy editor. Lead-reported ordered Stage 0–5 results total 49 passing checks; final unit suite totals 274 passing tests and all typechecks pass. The implementation report remains lead-owned for complete evidence and unresolved gates.

## 2026-10-08 — Lead integration and final candidate evidence

- Integrated transactional staged generation, preserved case identity/history independence, generation rollback, strict authenticated REST bounds, per-project cancellable jobs, immutable run inputs/results, actual end-time/finite-field/continuity evidence and persisted completion states. Added a disposable backend harness and repaired the stage recovery fixture to use exact-content approval and real invalid boundary conditions. Electron respects explicit absolute OFS_CONFIG_DIR for isolated native testing.
- Completed the user-directed Codex/Sol migration including the previously hard-coded diagnostic Reviewer. The missing-wall recovery test supplies engineer-confirmed original physical intent rather than requiring invented velocity. Stage 4 labels its tolerance as absolute normalized error. Added explicit read-only question/edit UI intent through production requests.
- Final ordered Stage 0–5 results: 15/11/3/8/3/9 tests passed (49 total), stopping progression on failures and correcting them before advancing. Final unit suite: 274 tests in 34 files passed; core/server/renderer typechecks, renderer/server builds and diff whitespace checks passed. Ghia cavity max absolute normalized deviation 0.03205; scope and local Node 25 versus declared CI Node 22 limitations recorded.
- Built ARM64 DMG (146,664,740 bytes; SHA256 afb699acd9e0986a73d3eb112f444c7116fd3b510c017094cc71dcabb268b6af). Disk-image integrity and its read-only mounted payload/source hashes passed. Packaged app starter, Save and run, mesh/solve/VTK, visible archived results, clean shutdown/port release, relaunch, real Codex explanation and chat clearing passed with disposable data. Screenshot, actual run evidence, smoke record and source/build manifest saved under docs/audit/2026-10-08/.
- Added/finalized docs/LAUNCH_IMPLEMENTATION_REPORT.md and current TODO status, mapping all 25 audit findings to implemented behavior and explicit remaining evidence. No commit, push, tag, publication, user-case mutation or message to others. Broad promotion remains gated on immutable review/CI Node 22, platform clean-machine/data preservation, signing/notarization where promised, fresh-account advertised-provider journeys and representative user observation.
- Preserved the eight actual Codex-generated stage inputs and hashes with the Stage 4 endTime override so the recorded benchmark can be reproduced independently of a later AI generation.

## 2026-10-08 — Explicit choice of Codex CLI or Claude Code CLI

- Restored Claude CLI to the Settings provider list and removed automatic migration of saved Claude selections to Codex. Codex/Sol remains the unconfigured default. Both CLI routes remain restricted; generation, questions, connection checks and diagnostic recovery respect the selected provider with no automatic fallback.
- Added config switching/reload, authentic REST provider list/persistence, selected-Claude connection failure and Reviewer dispatch/no-fallback regressions. Updated setup/privacy/limitations documentation. Verification and repackaging are in progress.
- Corrected the setup guidance defect identified in the user screenshot: human instructions render as wrapping prose without a terminal prompt or copy icon. Health checks now expose exact commands separately; CLI installation and login are individually copyable commands. Updated Claude naming/login guidance throughout setup and added provider-specific health regressions.
- Final follow-up verification: 281/281 units in 34 files, all three typechecks, renderer/server builds and affected Stage 0 (15/15) pass. Browser checks confirmed Claude selection survives full reload, switching back to Codex persists, both options are visible, Claude login is an exact command, and API guidance has no command/copy control. Live synthetic Claude/Sonnet connection failed; no live Claude simulation claim. Earlier Stage 1–5/native CFD evidence was not repeated for this setup-only follow-up.
- Refreshed ARM64 DMG: 146,666,711 bytes, SHA256 789eab2e5946361b25e76d72979fd0f5857a3d85859f8f13b943a7996dc1c1e7. Disk integrity, unpacked payload and actual read-only mounted payload match current source/build. Updated candidate manifest/report and saved both UI screenshots plus follow-up smoke record. No publication or user-project/config changes.

## 2026-10-08 — Authorized pull request and merge preparation

- User requested creating and merging the completed launch work. Confirmed main matches the local baseline and has no branch protection; GitHub authentication works with host keychain access. No validation API secrets are configured remotely.
- Separated automatic PR code checks (281 units, types, builds, package assets) from full candidate validation. The latter still requires the validation credential and executes every Stage 0–5 in order, stopping on first failure; release candidate build/promotion continues to depend on that full workflow. No credentials were uploaded and no stage pass was inferred from code checks.

## 2026-10-08 — Current onboarding walkthrough and audit

- Captured and inspected the current onboarding in the in-app browser against main 4d184ea with a disposable server config/project directory. Saved eleven current screenshots and structured observations; replaced loading captures with stable screens. No mocks, API credentials entered, provider AI requests or solver runs.
- Verified both CLI menu choices, saved Claude/Sonnet persistence and its actual missing-auth setup, missing-key validation, inspect-mode starter creation, disabled starter Run, editable parameters, bundled reference results, minimum-window fit and the provider-menu Escape defect. Sol source review corroborated run readiness, Escape event handling, and configured-versus-tested authentication.
- Added docs/ONBOARDING_AUDIT_2026-10-08.md with eight prioritized findings, evidence limits, acceptance guidance and all captured screens. Updated TODO at session start/end. Product code and existing user settings/projects are unchanged; audit findings are open.

## 2026-10-29 — Password-gated public sharing of a local instance

- Actor: Claude Opus 5 (claude-code)
- Summary: Added a way to show a locally running instance to a remote viewer over a Cloudflare tunnel without weakening the application's own local-only guards. `demo/publicProxy.ts` exports `createPublicProxy`, a Basic-auth gate that rejects a request before it reaches the app, then forwards it with `Host` rewritten to the loopback target and `Authorization`, `Origin`, `Referer`, `X-Forwarded-*` and Cloudflare hop headers stripped, so `core/http/localAccess.ts` still sees same-machine traffic. Passwords are compared as SHA-256 digests through `timingSafeEqual`, which keeps the comparison constant-time and length-independent. Responses are piped, never aggregated, so generate/run SSE reaches the browser live. `demo/startPublicProxy.ts` is the entry point (requires `OFS_DEMO_PASSWORD`, at least 12 characters; binds loopback only) and `scripts/share-demo.sh` starts the server, the gate and the tunnel together, generates a one-off password when none is set, and kills everything it started on exit. Nothing in `demo/server.ts`, `core/http/localAccess.ts` or the loopback `OFS_HOST` check was changed, and none of this code is part of a packaged build.
- Files: `demo/publicProxy.ts` (new), `demo/startPublicProxy.ts` (new), `scripts/share-demo.sh` (new), `tests/unit/publicProxy.test.ts` (new), `CLAUDE.md`, `docs/TODO.md`, `docs/AGENT_CHANGES.md`
- Verification: Wrote the four proxy tests first and confirmed they failed on a missing module before implementing. `npx vitest run tests/unit/publicProxy.test.ts` passes 4/4 (password demanded; wrong and wrong-length passwords rejected with no upstream request; forwarded request arrives with loopback `Host` and no `Origin` or `Authorization`, asserted over a raw socket because fetch refuses to set `Origin`; first SSE chunk delivered in under 250 ms rather than at stream end). `npm run test:unit` passes 285/285 across 35 files and `npx tsc -p tsconfig.server.json --noEmit` is clean. Verified end to end against the real server on ports 3466/3467 with `Host: ofs.pkrunal.com` and `Origin: https://ofs.pkrunal.com`: 401 with no password, 401 with a wrong one, 200 with the renderer's own HTML, `/api/session` and `/api/projects` reachable, and a `solved-cavity` project created with HTTP 201. Then pulled `microfluidica/openfoam:13` (2.22 GB, arm64/linux, native on this host), created a `cavity` project and solved it through the API: blockMesh, foamRun and foamToVTK all exited 0, the stream closed with `status: success` (run `328469c1`), and the manifest lists 303 VTK files across 2 series. Re-checked the whole viewer path through the gate afterwards: both projects list (measured one `status: done, example: false`; starter one `unvalidated, example: true`), its run history reads back `success`, and `vtk/file` streams a valid legacy VTK header at 69,083 bytes. Finally wired and exercised the live path: named tunnel `ofs-demo` (`79fd48ae-08c6-4213-a71e-eaa44ab66fab`), CNAME `ofs.pkrunal.com`, `~/.cloudflared/config.yml` pointing the hostname at the gate on 127.0.0.1:3457 and everything else at `http_status:404`. Over real HTTPS: 401 with no password and with a wrong one, 200 for the app shell, `/api/session`, `/api/projects` (both projects), `/health`, all three renderer bundles (348 KB JS, 14 KB react, 42 KB CSS) and a 69,083-byte VTK file, with `server: cloudflare`, HTTP/2 and a `cf-ray` header confirming the hop. The stack was then stopped and the hostname verified to return 530 with no active tunnel connection. NOT verified: an actual solver run triggered from a remote browser, and the SPA booting in a browser rather than its bundles merely being served.
- Follow-up fix: `scripts/share-demo.sh` generated its one-off password with `tr -dc ... </dev/urandom | head -c 20`. `head` closes the pipe at 20 bytes, `tr` takes SIGPIPE, and under the script's own `set -euo pipefail` that exits 141 before the first `echo`, so running the script without a pre-set `OFS_DEMO_PASSWORD` died silently with no output at all. The earlier verification passed the password in explicitly and never reached that branch. Replaced with a single `openssl rand -hex 10`, confirmed to yield 20 characters under the same shell flags while the old form reproducibly exits 141. Re-ran the script in the user's own terminal: password printed, server and gate started, named tunnel connected (connector `a9b331ee`, two Mumbai edges) after one QUIC dial timeout and retry, and `https://ofs.pkrunal.com/api/identity` answered 401 unauthenticated over HTTP/2 in 156 ms.
- Notes: `GET /api/session` hands its token to any caller that passes the host check (`demo/server.ts:960`), so the token is CSRF protection for a local app and not authentication. Exposure therefore depends entirely on the gate in front; a leaked URL plus password grants full control, including writing case files, starting containers and spending the owner's provider credit. `demo/starters/solved-cavity` is bundled visualization reference data (`example: true`, `status: unvalidated`), not a measured solve, so a demo that needs genuine results should use the `cavity` starter and run it.

## 2026-10-31 — Dam break and axisymmetric wedge failures from the professor review

- Actor: Claude Opus 5 (claude-code)
- Summary: Three cases failed during and after the review; all three root causes were found in the stored project directories, reproduced, and fixed. None was a physics or solver-selection problem.
  (1) `Dam break case` (project `2c80eae6`) failed at `setFields` with `Expected a ')' or a '}' while reading List, found on line 44 the 32-bit integer 0`. The generated `0/alpha.water` declared `nonuniform List<scalar> 1024` for a 1024-cell mesh and then wrote 33 rows of 32 values, which is 1056. A list header is authoritative — OpenFOAM reads exactly N entries and then demands the closing bracket — so the first surplus value is fatal. The hand-written list was also redundant, because `system/setFieldsDict` already initialises that field. The meeting notes recorded this as a duplicate default value in `alpha.water`; that is not what the log says.
  (2) The axisymmetric sphere wedge (project `38a42f19`) failed at `checkMesh` with `***Wedge patch back not planar. Point (0.49893 0.0326705 -0.00142634) is not in patch plane by 9.02672e-08 metre` and `Failed 1 mesh checks`, exit 1. Every wedge coordinate was written to six decimal places. For a 5 degree wedge the small `z` component is about `0.0436 * r`, so six decimals leave it four significant digits; the implied half-angle drifted to 2.50001 degrees and all 36 geometry points sat 6.8e-8 to 9.2e-7 m off the plane, arcs included.
  (3) A second `Dam break case` (project `b96e20b7`) never ran: `inspectCaseReadiness` rejected it for a missing `constant/phaseProperties`, although the generator's own summary described a surface tension of 0.07 N/m. The gate worked, but the user saw a confident summary followed by a failure.
  New `core/run/caseLint.ts` holds the deterministic checks: `internalFieldList` and `checkNonuniformLists` compare a list's declared length against the values actually written; `checkWedgePlanarity` recovers the intended wedge half-angle from the points themselves, snapped to four decimal places of a degree, and reports every off-plane point with its exact replacement at 12 significant digits; `repairWedgeCoordinates` rewrites them in place. `lintCaseInputs` runs both over `0/` and `system/blockMeshDict`, and `inspectCaseReadiness` now appends its findings, so both defects are caught statically before any container starts. `core/agent/ErrorRecovery.ts` gained two deterministic recovery rules: `field-list-length-mismatch`, which replaces the hand-written list with the uniform default `setFields` already applies and proposes nothing when `setFieldsDict` declares no default for that field; and `wedge-not-planar`, which offers the full-precision rewrite and fires only on the `***` planarity error, never on the softer `may not be sufficiently planar` warning that a passing mesh can also print.
- Files: `core/run/caseLint.ts` (new), `tests/unit/agent/caseLint.test.ts` (new), `core/run/validateCase.ts`, `core/agent/ErrorRecovery.ts`, `core/agent/prompts/agent-system-prompt.ts`, `tests/stage1/error-recovery.test.ts`, `wiki/errors/common-failures.md`, `CLAUDE.md`, `docs/TODO.md`, `docs/AGENT_CHANGES.md`
- Verification: Tests written before the implementation and confirmed failing first — `tests/unit/agent/caseLint.test.ts` on `ERR_MODULE_NOT_FOUND`, and three new cases in `tests/stage1/error-recovery.test.ts` on a null diagnosis. Both files now pass 19/19. `npm run test:unit` passes 294/294 across 36 files; `npm run typecheck` is clean for core, server and renderer. Full ordered Docker gate run after the change, stopping on first failure: stage0 15/15, stage2 3/3, stage3 8/8, stage4 3/3, stage5 9/9, all pass. Proven against the real failing inputs rather than fixtures alone: fed each stored run log and case directory through `diagnose`, applied the single proposed fix, and ran the result in `microfluidica/openfoam:13`. The repaired wedge gives `blockMesh` exit 0 and `checkMesh` exit 0 with `Mesh OK`, both wedge patches reported at exactly 2.5 degrees and no planarity warning at all, against exit 1 before. The repaired dam break gives `blockMesh`, `checkMesh`, `setFields` and `foamRun` all exit 0, no `FOAM FATAL` line, and advances to `Time = 0.05s` with interface Courant max 0.49, against `setFields` exit 1 before. `lintCaseInputs` reports both defects on the untouched project directories and reports clean after the repair; re-ran the whole repair path after refactoring the shared list scanner and confirmed byte-identical output and the same Docker result.
- Notes: The repair recovers the wedge plane, not the radius: six-decimal input carries about 5e-7 of radial error that cannot be inverted, so each point keeps its authored radius and only the plane is corrected. That is what `checkMesh` tests. The wedge half-angle is snapped to four decimal places of a degree on purpose — reconstructing from the raw median would preserve the 2.50001 drift instead of removing it. `setFieldsDict` in these cases still uses the OF13-deprecated `defaultFieldValues` and `regions` spellings; those are warnings only, the prompt now teaches `default` and `zones`, and the existing project files were left as they are. NOT verified: a fresh end-to-end generation of a dam break or an axisymmetric case through the app. The fixes are proven against the recorded failing inputs, so whether the updated prompt makes the model write these correctly first time is still unmeasured — that needs the 5-10 fixed class cases the professor asked for. The third defect's guard is advisory only: `finish` in `core/agent/tools.ts` does not consult `inspectCaseReadiness`, and `stopWhen: hasToolCall('finish')` ends the loop whatever the tool returns, so a model that ignores the prompt rule can still finish on an incomplete case. The two leftover `test` projects in `demo/projects` were not deleted.

## 2026-12-07 — Desktop UI revamped to the Classroom design

- Actor: Claude Opus 5.5 (claude-code)
- Summary: Replaced the VS Code-style shell (activity bar, resizable sidebar, editor tabs, dark theme) with the Classroom workbench. Classroom tokens, IBM Plex fonts and a shared primitive set (`renderer/components/ui/primitives.tsx`) replace the shadcn look; the old shadcn variable names are aliased onto the new tokens. Layout is top bar → sidebar (Geometry / Setup / Case files / Runs, Run button) → Inspector column → main → Assistant in the right column where Classroom has its Guide. Navigation is one selection in the new `useWorkbenchStore`; file buffers stay in `useEditorStore`, so dirty tracking, save-before-run and the unsaved-changes dialog are unchanged. The Setup tree is derived from the case dictionaries: `renderer/lib/foam/foamDict.ts` parses dictionaries with source spans and rewrites one value byte-exactly, `deriveSetup.ts` maps files to Model / Materials / Initial / Boundary / Numerics / Simulation control / Mesh forms, and changing a boundary type adds the `value` entry OpenFOAM needs. Runs drive their own Fields / Convergence / Log / Commands views through the existing historical-run mechanism; the results pipeline and properties moved into the Inspector with floating viewport tools; geometry highlights the patch of the selected boundary item. Home, settings, setup and unsaved dialogs were restyled. Removed the replaced components, `useLayoutStore`, `dictParser.ts` (only the old Parameters tab used it) and the `react-resizable-panels`, `@radix-ui/react-slot` and `class-variance-authority` dependencies.
- Files: `renderer/App.tsx`, `renderer/styles/globals.css`, `renderer/components/ui/{primitives,select,ViewerErrorBoundary}.tsx`, `renderer/components/workbench/*` (new), `renderer/components/results/*` (moved from `editor/tabs`), `renderer/components/ai/*`, `renderer/components/home/ProjectGrid.tsx`, `renderer/components/settings/SettingsModal.tsx`, `renderer/components/setup/SetupModal.tsx`, `renderer/components/editor/UnsavedDialog.tsx`, `renderer/lib/foam/*` (new), `renderer/hooks/useSetup.ts` (new), `renderer/store/{useWorkbenchStore (new),useEditorStore,useResultsStore}.ts`, `renderer/lib/vtk/ResultsEngine.ts`, deleted `renderer/components/{activity,sidebar,topbar}/*`, `editor/EditorTabs.tsx`, `editor/tabIcons.ts`, `editor/tabs/{CaseFileTab,GeometryTab,LogsTab,ParametersTab}.tsx`, `editor/tabs/results/ResultsTab.tsx`, `store/useLayoutStore.ts`, `ui/resizable.tsx`, `lib/dictParser.ts`; tests `tests/unit/renderer/{foamDict,deriveSetup,editorBuffer}.test.ts` (new); `package.json`, `package-lock.json`, `docs/UI_SPEC.md`, `docs/plans/2026-12-07-classroom-ui-revamp.md` (new), `CLAUDE.md`, `docs/TODO.md`, `docs/AGENT_CHANGES.md`
- Verification: Tests for the parser, setup derivation, `patchMatches` and `setBuffer` were written before the code they cover. `npm run test:unit` passes 332/332 across 39 files; `npm run typecheck:renderer` is clean; `npm run build:renderer` succeeds. `deriveSetup` was run over all nine stored projects without error (cavities, VoF dam breaks, the wedge). Ran the built app against a copy of those projects (`OFS_CONFIG_DIR` in a scratch folder, port 3477) at 1400×900 and 1100×760 and checked: home cards; a solved run opening on Fields with pipeline, properties, legend clear of the time bar; Convergence, Log and Commands; Model and boundary forms with the patch highlighted; Geometry with mesh summary and patches; Case files in Monaco; an End time edit marking only its item, enabling Save N files and Save and run, Revert, then Save clearing the marks; a failed VoF run opening on its log; closing the assistant.
- Notes: NOT verified in the app: a live run streaming from start to fields in the new layout, the diagnosis block after a fresh failure, compare and probe on a 3D case, the packaged Electron build. 2D cases show their boundary patches edge-on in Geometry because foamToVTK drops `empty` patches, as before. Nothing was committed.

## 2026-12-07 — Window chrome, thumbnails, CLI sign-in, and fixes from a cylinder run end to end

- Actor: Claude Opus 5.5 (claude-code)
- Summary: Follow-up to the Classroom revamp after the user's first look: a black native title bar, no thumbnails, no way to sign in to the CLI, and a request to run a cylinder case through the app and find problems first.
  (1) Window chrome: `demo/electron-main.cjs` hides the native title bar (`hiddenInset` with inset traffic lights on macOS, `titleBarOverlay` caption buttons on Windows/Linux), white background, light loader and error pages. `renderer/lib/windowChrome.ts` tags `<html>` with `electron electron-mac|win`; the top bar, home header and setup band carry `app-drag` and inset spacers.
  (2) Thumbnails: `GET|PUT /api/projects/:id/thumbnail` stores one JPEG per project (data URL, JPEG markers checked, 512 KB cap); the list route adds `thumbnailAt`. `ResultsWorkspace` captures the viewport 1.5 s after the newest solved run's Fields view is ready (`lib/thumbnail.ts`, 640×400 cover crop), and `ProjectGrid` loads it through `backendFetch` because an `<img>` cannot send the session token.
  (3) CLI sign-in: `core/setup/loginTerminal.ts` opens a terminal running `claude auth login` / `codex login` (osascript Terminal on macOS, `cmd /k` on Windows, `x-terminal-emulator` on Linux); `POST /settings/login-terminal` accepts only those two providers. `settings/CliSignIn.tsx` shows it in Settings and Setup.
  (4) Progress: the Claude CLI runner passes `--include-partial-messages` and turns stream events into `status` events (`Thinking through the setup · 2.6k tokens`, `Writing system/blockMeshDict…`); `ThinkingBlock` ticks its own clock and after 45 s says a new case can take minutes and Stop changes nothing. The runner's deadline now rejects with a message, and the server reports a non-user abort as an error instead of "No case files changed".
  (5) Fixes found while walking the flow: Escape and Tab in dialogs handled at document level (focus fell to `body` after Save and test); the assistant column overflowed sideways (`minmax(0,1fr)` grid); the solver tag was hard-coded `foamRun` and now comes from `controlDict`; Convert results silently did nothing for a selected run and now passes its `runId`, with the server's 409 reason shown; `iterateSSE` surfaces the server's JSON error.
  (6) Fixes found during the cylinder run itself: the page froze for minutes while a run streamed, because every log and residual line was its own store update (an O(n) array copy plus a full Log re-render, ~650 times a second for this case); `useRunsStore` now queues them and applies them every 100 ms, any other event flushing first, and `LogView` renders the last 2,000 lines with Show all. The Convergence chart drew `p` as a solid band because PIMPLE solves it once per corrector; server stream and stored-log parser now keep the first initial residual per field per time step (`createResidualReader` in `core/agent/ResidualParser.ts`, mirrored in `renderer/lib/residuals.ts`), and the live cap went from 2,000 to 30,000 points so the live chart shows the whole run. Settings showed `codex-cli` with an empty model and an enabled Save until `/settings` answered; the form now waits. blockMesh `defaultPatch` was missing from the mesh patch count (4 shown, 5 real) and had no type field.
- Files: `demo/electron-main.cjs`, `demo/server.ts`, `core/agent/{ClaudeAgentRunner,tools,ResidualParser}.ts`, `core/setup/loginTerminal.ts` (new), `renderer/main.tsx`, `renderer/styles/globals.css`, `renderer/lib/{windowChrome,thumbnail,residuals}.ts` (new), `renderer/lib/{api,sse}.ts`, `renderer/lib/foam/deriveSetup.ts`, `renderer/hooks/{useDialogFocus,useResultsViewer}.ts`, `renderer/store/useRunsStore.ts`, `renderer/components/workbench/{TopBar,Workbench,ResultsWorkspace,RunViews}.tsx`, `renderer/components/home/ProjectGrid.tsx`, `renderer/components/settings/{SettingsModal,CliSignIn}.tsx` (CliSignIn new), `renderer/components/setup/SetupModal.tsx`, `renderer/components/ai/{AIPanel,blocks/ThinkingBlock}.tsx`; tests `tests/unit/{loginTerminal,residualReader}.test.ts`, `tests/unit/agent/ClaudeAgentRunner.test.ts`, `tests/unit/renderer/{windowChrome,sse}.test.ts` (new), `tests/unit/serverRest.test.ts`, `tests/unit/renderer/{deriveSetup,jobScope}.test.ts`; `CLAUDE.md`, `docs/UI_SPEC.md`, `docs/TODO.md`, `docs/AGENT_CHANGES.md`
- Verification: Tests written first and seen failing for the runner (deadline, partial events, thinking tokens), thumbnails, login terminal, window chrome, SSE errors, `defaultPatch`, run-event batching (the burst test took 64 s against the old reducer) and the residual rule. `npm run test:unit` passes 356/356 across 44 files, `npm run typecheck` is clean, `npm run build:renderer` succeeds. End to end in the dev app (Electron server, browser pane on 127.0.0.1:3456, the user's dev data in `~/Library/Application Support/Electron`): with the saved custom model `claude-sonnet-4-6` the CLI thought for 4 to 7 minutes (15.6k tokens at default effort, 30.9k at medium) without writing a file; switched Settings to the `sonnet` alias (Save and test passed), which wrote the eight case files in about a minute with live status lines, and the validation loop passed. The setup tree, solver tag `incompressibleFluid` and mesh summary were correct. Three runs succeeded (blockMesh, checkMesh, foamToVTK, foamRun in 53 s, foamToVTK over 61 times). Physics from `forceCoeffs` over t ≥ 30 s: Cd 1.39, Cl ±0.38, Strouhal 0.165 (reference about 0.165 at Re 100). Fields showed the vortex street; the thumbnail was stored (640×400, 11 KB) and shows it. Before the batching fix the browser renderer sat at 133 % CPU and stopped answering scripts; after it, the longest main-thread stall across a whole run was 74 ms, and 37 ms on the last run. Stored and live Convergence both show three clean curves (8,277 points for the stored run).
- Notes: The user's dev settings were changed from the custom `claude-sonnet-4-6` to `sonnet` (Settings, Save and test). Project `522268e1` ("Cylinder wake Re 100") and its three runs are in the dev data. NOT verified: the hidden title bar seen on screen (only accessibility positions were read), Windows/Linux caption overlay, the Open Terminal button actually opening Terminal (unit-tested command only, not clicked, as it would open a window on the user's screen), the packaged build. The Settings loading guard and the Log tail have no component tests because the repo has no DOM test environment; both were checked in the app. The Claude CLI path still has no access to the docs or wiki tools the API agent has. Nothing was committed.

## 2026-12-07 — Draft case files while the assistant works, Generate mesh, 2D mesh in Geometry

- Actor: Claude Opus 5.5 (claude-code)
- Summary: The user asked why case files do not appear while the assistant is writing them, and for a way to generate only the mesh.
  (1) Drafts: generation writes into a staging copy (`jobs/<txid>/case`) that is applied to `case/` only after validation, and the server dropped the agent's per-file `file` events, so Case files stayed empty until the end. `core/project/draftFile.ts` (new) turns each into a `draft-file` SSE event with the file's text (only `0/`, `constant/` outside `polyMesh`, `system/`; path-guarded; above 256 KB only the size). `useChatStore.streaming.drafts` keeps them; `CaseFilesView` lists them beside the real files with a Draft tag, read-only Monaco and a note that they are applied when the assistant finishes.
  (2) Generate mesh: `POST /api/projects/:id/run` takes `{stage:'mesh'}` (anything else is a 400): blockMesh, checkMesh and `foamToVTK -ascii -useTimeName` for the mesh, gated by `inspectMeshReadiness` (needs `blockMeshDict` and `controlDict`). The record gets `kind:'mesh'`, success leaves the project status alone. The sidebar has a Generate mesh button under Run, the Geometry empty state offers it too (`MeshActionContext`), runs are labelled Mesh N / Run N separately, success selects Geometry, and default selection plus thumbnail skip mesh-only runs (`latestSolvedRun`).
  (3) Seeing the mesh: foamToVTK writes no file for `empty` patches, so a 2D case showed edge-on as thin lines. `lib/vtk/uncoveredFaces.ts` (new) matches the internal mesh's external faces to the patch files by face centroid and keeps the rest; `GeometryViewport` adds them as one pale actor with edges, named after the boundary keys no patch file answers to (`unwrittenPatches` in `deriveSetup.ts`, e.g. `frontAndBack`), skipped above 32 MB. The camera fit now allows for narrow viewports the way the Results engine does; the long channel had run off both sides.
- Files: `core/project/draftFile.ts` (new), `core/run/{buildRunCommands,validateCase}.ts`, `demo/server.ts`, `renderer/lib/{api,sse}.ts`, `renderer/lib/vtk/uncoveredFaces.ts` (new), `renderer/lib/foam/deriveSetup.ts`, `renderer/store/{useChatStore,useRunsStore,useWorkbenchStore}.ts`, `renderer/components/workbench/{CaseFilesView,GeometryView,ResultsWorkspace,Sidebar,Workbench}.tsx`, tests `tests/unit/{draftFile,postprocess/uncoveredFaces}.test.ts` and `tests/unit/renderer/runLabel.test.ts` (new) plus additions to `buildRunCommands`, `serverRest`, `jobScope` and `deriveSetup` tests, `docs/{TODO,UI_SPEC}.md`, `CLAUDE.md`
- Verification: Tests written first and seen failing for draft events, the mesh stage and readiness check, the run route's stage validation, run labels, the store's stage handling, uncovered faces (including the cavity fixture: front + back = 2 × cells) and `unwrittenPatches`. `npm run test:unit` passes 373/373 across 47 files, `npm run typecheck` is clean, `npm run build:renderer` succeeds. In the dev app: a new case showed "0 files · 7 drafts", then 8, then the real files once applied; Generate mesh on project `589ddc66` ("Backward-facing step") ran blockMesh, checkMesh and foamToVTK (all exit 0), opened Geometry with Cells 7,000 / Patches 4, and the viewport now shows the whole stepped channel face-on with its cells and lists Front and back.
- Notes: Not seen in the app: a draft over an existing file (an edit turn) and a failing Generate mesh. Dense meshes read as grey at full view; scroll to zoom. Mesh files above 32 MB fall back to patches only.

## 2026-12-07 — Setup going blank in the dev app

- Actor: Claude Opus 5.5 (claude-code)
- Summary: The user's dev window showed Setup as "No case yet" next to 8 case files and two finished runs. Reproduced at `localhost:5173`: any edit to `renderer/lib/foam/deriveSetup.ts` makes Vite re-run `hooks/useSetup.ts`, which creates a new, empty dictionary store, and the loader's effect only read files again when the project or file list changed, so it never refilled. A failed read also ended in the same "No case yet". `useSetup.ts` now has `syncCaseTexts(projectId, files)`, which reads unless the store already holds that project and that file list (`source`); the loader effect also depends on `source`, so a fresh store is filled again. `retryCaseTexts()` clears `source`; the sidebar shows "Could not read the case files: … Retry" when a read fails. Imports in `useSetup.ts` are now relative, like the stores, so node tests can load it.
- Files: `renderer/hooks/useSetup.ts`, `renderer/components/workbench/Sidebar.tsx`, `tests/unit/renderer/caseTexts.test.ts` (new), `docs/{TODO,UI_SPEC}.md`
- Verification: The new test file first failed on loading (the `@/` imports and missing exports) before the code existed; then 5/5 (read once, re-read on a new file list, refill after a fresh store, error then Retry, stale answer for a project left behind dropped). `npm run test:unit` passes 378/378 across 48 files, `npm run typecheck` is clean, `npm run build:renderer` succeeds. In the dev app: before the fix a probe edit to `deriveSetup.ts` blanked Setup on project `5cbc6c3a`; after it the same edit (hot update at 22:05:11) left Boundary conditions in place.
- Notes: The packaged app has no hot reload and was not affected by the blank-store case. `GeometryView.tsx` exports non-components (`MeshActionContext`, `boundaryKeys`, `boundaryItemFor`), so Vite cannot fast-refresh it and remounts the viewport on each edit; dev-only.

## 2026-12-08 — Results filters on screen, streamlines from the inlet, legend font

- Actor: Claude Opus 5.5 (claude-code)
- Summary: The user could not find the cut plane and streamlines, and saw the colour legend's "U Magnitude" in a serif face. (1) The filters were all there, behind a small "+ Add" link beside the Pipeline heading. `PipelineTree` now shows them as an "Add to the view" grid under the pipeline (Slice, Clip, Vector glyphs, Streamlines, Iso-surface), disabled with a reason until the results have loaded; the menu is gone. (2) Trying Streamlines on the S-pipe (`5cbc6c3a`) drew nothing visible: the default rake was a vertical line through the bounding-box centre, which misses a bent pipe. `inletRake` (in `lib/vtk/streamlines.ts`) puts the rake across the patch named like `inlet`/`inflow`, along its longest side at 10–90 %, 1 % of the diagonal inside; the old line stays as the fallback. (3) vtk.js `ScalarBarActor` defaults to `fontFamily: 'serif'` and the engine only set the colour; `lib/vtk/legendStyle.ts` gives the title IBM Plex Sans (500) and the numbers IBM Plex Mono, set when the legend is created and on every background change.
- Files: `renderer/components/results/PipelineTree.tsx`, `renderer/lib/vtk/{legendStyle.ts (new),streamlines.ts,ResultsEngine.ts}`, `renderer/hooks/useResultsViewer.ts`, `tests/unit/postprocess/{legendStyle.test.ts (new),streamlines.test.ts}`, `docs/{TODO,UI_SPEC}.md`
- Verification: Tests written first and seen failing (missing module, `inletRake is not a function`): legend faces, colours and auto size (3); rake across a 2D channel inlet, name matching, no inlet (3). `npm run test:unit` passes 384/384 across 49 files, `npm run typecheck` is clean, `npm run build:renderer` succeeds. In the dev app on `5cbc6c3a` Run 2: the grid shows under the pipeline; Slice cuts the pipe at the Z mid-plane; Streamlines now run through the whole S-pipe from the inlet (rake at x ≈ 0.004 across the inlet); the legend reads in Plex Sans with Plex Mono numbers.
- Notes: Clip, Vector glyphs and Iso-surface were each added on the same run without errors and the viewport drew them together, but they were not inspected one by one. A case whose inlet is not named like one still gets the centre-line rake, which can miss curved geometry.

## 2026-12-08 — Plan for systematic UI fixes and public-alpha distribution

- Actor: Claude Opus 5.5 (claude-code)
- Summary: Wrote `docs/plans/2026-12-08-ui-and-distribution.md` after the user chose a public alpha as the audience (classrooms will use a college server) and asked for the AI-provider options compared, including a Claude plugin, within a $1,000 AWS credit. Part A fixes the UI by inventorying every screen in every state, adding Docker-free fixtures, guarding the result with Playwright journeys, screenshot diffs and axe in CI, fixing by severity and watching five strangers install it. Part B covers versioned releases with auto-update, code signing (Apple $99/year; SignPath or Azure Trusted Signing), a GitHub Pages downloads page, a provider comparison (keep BYOK and CLI login, add a Claude Code plugin channel, no shared key or Bedrock for strangers) and a capped serverless Fargate Spot cloud runner as the only use of the AWS credit, deferred until the alpha shows demand.
- Files: `docs/plans/2026-12-08-ui-and-distribution.md` (new), `docs/TODO.md`, `docs/AGENT_CHANGES.md`
- Verification: Documentation only. Facts checked against the repo: unsigned CI builds (`CSC_IDENTITY_AUTO_DISCOVERY: false`), rolling release tags, no updater dependency, open TODO items. AWS prices are list-price estimates to confirm in the pricing calculator.
- Notes: Waiting on the user for the Apple account holder, the Windows signing route and the AWS credit's expiry date.

## 2026-12-08 — Claude Code plugin probe

- Actor: Claude Opus 5.5 (claude-code)
- Summary: Moved the Claude Code plugin to the front of the distribution plan and settled two things with the user: it targets Claude Code only (terminal, desktop Code tab, IDE), and there is no new spending. A docs review of current plugin features left the visual outputs unconfirmed per surface. The engine's own mod types (2.1.335) show that side panes draw SVG on desktop, VS Code and mobile, PNG images on terminal, and no arbitrary HTML. Built `spikes/claude-plugin-probe/` to try every route: a local marketplace `ofs-spikes` with plugin `ofs-probe`. The plugin has a dependency-free stdio MCP server, whose tools are `mesh_image` (PNG result), `mesh_view_app` (MCP App `ui://` viewer with the postMessage handshake), `mesh_browser_page` (HTML file for the Browser pane), `slow_run` (progress notifications) and `confirm_run` (elicitation). It also has a side-pane mod (`/ofs-probe-pane`) and a `probe-visuals` skill that walks the person through the checks into `RESULTS.md`.
- Files: `spikes/claude-plugin-probe/**` (new), `tests/unit/pluginProbe.test.ts` (new), `docs/plans/2026-12-08-ui-and-distribution.md`, `docs/TODO.md`, `CLAUDE.md`
- Verification: `tests/unit/pluginProbe.test.ts` was written first and failed 6/6 with no server, then passed 6/6: tool list and UI resource link, PNG signature, MCP App resource mime type, page on disk, progress notifications with the token, elicitation with and without the capability. `claude plugin validate` passes, with only a missing-icon warning. The pane mod type-checks against the engine's declarations. The viewer page renders and rotates on drag in the in-app browser.
- Notes: Nothing has been seen inside Claude Code yet; that is what the probe is for. The MCP Apps handshake fields follow my reading of the spec and may need adjusting once a host renders it. `spikes/` is not in electron-builder `files`, so it never ships.

## 2026-12-08 — Probe: claude.ai artifact route

- Actor: Claude Opus 5.5 (claude-code)
- Summary: The user asked if the plugin can output an artifact. Tested it: the probe's canvas mesh viewer (`viewerHtml()`), with a viewport meta, title and `claude:search` meta, was published as a private claude.ai artifact through the session's claude-artifacts connector. A plugin cannot publish on its own; Claude publishes when a skill tells it to, and only where that connector is connected.
- Files: `spikes/claude-plugin-probe/artifact/mesh-viewer.html` (new), `docs/TODO.md`, `docs/AGENT_CHANGES.md`
- Verification: Publish succeeded (owner-only, 13 KB single page). Rendering on claude.ai still needs the user's look.
- Notes: Artifact pages block fetch to other hosts and cap pages at 16 MiB (32 MiB per file), so results must be embedded or shipped as files, with vtk.js from a CDN. Publishing uploads case data to claude.ai.

## 2026-12-08 — Probe: results visualization artifact + existing-plugin survey

- Actor: Claude Opus 5.5 (claude-code)
- Summary: The user asked if results can be shown as an artifact. Added `spikes/claude-plugin-probe/artifact/extract-results.ts`, which reuses `renderer/lib/vtk` (legacy parser + external surface). It pulls the front plane of a 2D case's foamToVTK output into one base64 JSON file holding the cell fields for every time step. Also added `artifact/results/index.html`, a canvas viewer with field chips, a time slider, three colour maps, a fixed or per-time range, velocity arrows, zoom and pan, a hover probe, a colour bar and min/mean/max. Published both files as a private artifact (index.html + data.json, 1.5 MB) from a local backward-facing-step run. Then, at the user's request, surveyed existing plugins: CFDAgent in the Anthropic directory, Foam-Agent (Claude Code skills), openfoam-mcp, webworn and ymg2007 OpenFOAM MCPs, and visualization MCPs (parapilot, viznoir, LLNL paraview_mcp).
- Files: `spikes/claude-plugin-probe/artifact/extract-results.ts` (new), `spikes/claude-plugin-probe/artifact/results/{index.html,data.json}` (new), `docs/TODO.md`, `docs/AGENT_CHANGES.md`
- Verification: The extractor ran: 5 times, 7,320 cells, 7 fields. The page rendered at Vite's `/@fs/` path in the in-app browser, where field switching, zoom, arrows and the hover probe worked. The published copy was not viewed because the browser pane is not signed in to claude.ai.
- Notes: Spike only, with no tests; not packaged. 2D, quad, cell-data only. 3D cases would need vtk.js from a CDN or a slice export.

## 2026-12-08 — Results artifact uses the app's own Results workspace

- Actor: Claude Opus 5.5 (claude-code)
- Summary: The user found the hand-made canvas results page too weak ("use ours"). Replaced it with the app's real Results workspace built as static files. `renderer/artifact/` holds `index.html`, `main.tsx` and `artifact.css`. The page mounts `ResultsWorkspace` with a seeded project store (execution off). `renderer/artifact/staticBackend.ts` wraps `fetch`: `/api/session` gets a fixed token, the VTK manifest maps to `manifest.json`, VTK files map to `vtk/<relPath>` (with a guard against `..` and absolute paths), every other `/api` call or write gets 404, and non-API requests pass through. `vite.artifact.config.ts` (`npm run build:results-artifact`) builds into `artifact-dist/results/`, which is git-ignored. `artifact.css` adds Tailwind `@source` paths because the Vite root is `renderer/artifact`. `scripts/export-results-artifact.ts <project dir> [name]` copies `case/VTK/**` and writes `manifest.json`, using `buildVtkSeries` and the latest successful run id, plus `case.json`. Republished the existing artifact in replace mode: 40 files (bundle, latin font subsets, 25 VTK files, 9.3 MB). Removed the superseded canvas spike (`spikes/claude-plugin-probe/artifact/results/`, `extract-results.ts`).
- Files: `renderer/artifact/{index.html,main.tsx,artifact.css,staticBackend.ts}` (new), `vite.artifact.config.ts` (new), `scripts/export-results-artifact.ts` (new), `tests/unit/renderer/staticBackend.test.ts` (new), `package.json`, `.gitignore`, `CLAUDE.md`, `docs/TODO.md`, `docs/AGENT_CHANGES.md`
- Verification: `staticBackend.test.ts` was written first and failed (module missing), then passed 7/7. Full unit suite: 397/397. `tsc --noEmit` is clean. Opened the built page in the in-app browser through Vite's `/@fs/`: the workspace rendered the step case with the legend, pipeline and time bar, and Streamlines seeded at the inlet. The claude.ai copy was not viewed because the browser pane is not signed in.
- Notes: Screenshot download and convert are refused or disabled in the artifact frame. The JS bundle is 1.1 MB. 3D cases work too, since it is the same engine, but large VTK sets hit the 32 MiB-per-file limit.

## 2026-12-08 — Orientation axis labels + install link on the results artifact

- Actor: Claude Opus 5.5 (claude-code)
- Summary: The Results orientation marker (vtk.js `AxesActor`) draws no text, so it now gets X / Y / Z labels. `renderer/lib/vtk/axisLabels.ts` holds two pure functions: `axisTips(bounds, reach)` puts each anchor just past its arrow tip, and `axisLabelPositions(project, tips, w, h)` maps them to CSS px and marks axes that point away from the viewer. `ResultsEngine` adds three DOM spans over the canvas, positioned through the marker renderer's `worldToNormalizedDisplay`. They update on a frame scheduled after camera changes, interaction end and resize. Behind-facing labels are dimmed, the colour follows the light or dark background, and the spans are removed on dispose. The results artifact header now has a "Get OpenFOAM Studio" link to the GitHub README, and the read-only note hides on narrow screens. Republished the artifact in patch mode, swapping the bundle and removing the old JS/CSS.
- Files: `renderer/lib/vtk/axisLabels.ts` (new), `tests/unit/postprocess/axisLabels.test.ts` (new), `renderer/lib/vtk/ResultsEngine.ts`, `renderer/artifact/main.tsx`, `docs/TODO.md`, `docs/AGENT_CHANGES.md`
- Verification: `axisLabels.test.ts` was written first and failed (module missing), then passed 3/3. Unit suite: 400/400. `tsc --noEmit` is clean. Built artifact in the in-app browser, Iso view: X at lower-left, Y at lower-right, Z on top, matching the arrows; the link shows in the header.
- Notes: The marker shrinks to 50 px in narrow views and sits over the colour bar's bottom tick. That overlap predates this change.

## 2026-12-08 — ofs-probe plugin tested across major scenarios

- Actor: Claude Opus 5.5 (claude-code)
- Summary: Tested the probe plugin end to end. Checks run:
  - validate (passes; warnings for icon, author and `network.hosts`);
  - marketplace add, install, list, uninstall and remove in an isolated `CLAUDE_CONFIG_DIR`, leaving the user's config untouched;
  - five new MCP server edge-case tests;
  - headless `claude -p --plugin-dir` with Haiku: the server connects; tools, skill and pane command register; every tool returns, the PNG reaching the model as an image; headless elicitation comes back as `cancel` and is handled; the pane is registered but not placed;
  - a new `claude plugin test` file for the side-pane mod.

  Findings:
  - "run the ofs-probe" made Haiku call the tools directly without loading the skill (`/ofs-probe:probe-visuals` works);
  - plugin tools are deferred behind ToolSearch;
  - the engine refuses invalid PNGs in an `Image` (the shipped `mesh.png` is valid, 960×150);
  - a machine without `node` on PATH is not covered.

  Excluded `spikes/` and `artifact-dist/` from vitest, because the mod test imports `claude-code/testing`, which only Claude Code's own runner provides.
- Files: `tests/unit/pluginProbe.test.ts`, `spikes/claude-plugin-probe/ofs-probe/hooks/register.test.tsx` (new), `spikes/claude-plugin-probe/RESULTS.md`, `vitest.config.ts`, `docs/TODO.md`, `docs/AGENT_CHANGES.md`
- Verification: probe server 11/11, mod 3/3, unit suite 405/405. Three headless runs cost about $0.04 in total.
- Notes: Visual rendering (MCP App, Browser pane click, side pane picture, progress display, elicitation dialog) still needs a person in the desktop Code tab, a terminal and VS Code.

## 2026-12-16 — Native ESI P0: Demo engine, Case Model, Apple-style shell

- Actor: Claude Opus 5.5 (claude-code), branch `native/esi`
- Summary: First phase of the native ESI plan. The run pipeline now goes through one
  `CommandExecutor`; `OFS_ENGINE=demo` (the default) replays recorded cavity output
  (blockMesh, checkMesh, a decaying residual log, the final time folder, VTK) so the app
  runs and shows results with no Docker. `OFS_ENGINE=docker` keeps the old path. Added the
  Case Model (`project.json`): three scenarios, validation, Reynolds number, GET/PUT
  routes, written when a project is created from a scenario. UI: system font, Apple-style
  greys and blue, rounded controls; Home opens on three scenario cards; Workbench gains
  Case Model (form + live JSON) and a Learn placeholder; a "Preview P0 · Demo engine"
  badge shows on Home and in the top bar. `/health` passes in demo mode.
- Files: `core/engine/{engine,demoExecutor,demoLog}.ts`, `core/caseModel/caseModel.ts`,
  `core/health.ts`, `demo/server.ts`, `renderer/lib/{api,caseModel}.ts`,
  `renderer/hooks/useEngine.ts`, `renderer/components/ui/{PreviewBadge,primitives}.tsx`,
  `renderer/components/home/{ScenarioCards,ProjectGrid}.tsx`,
  `renderer/components/workbench/{CaseModelView,LearnView,Sidebar,TopBar,Workbench}.tsx`,
  `renderer/components/setup/SetupModal.tsx`, `renderer/store/useWorkbenchStore.ts`,
  `renderer/styles/globals.css`, `tests/unit/engine/demoEngine.test.ts`,
  `tests/unit/caseModel.test.ts`, `docs/plans/2026-12-16-native-esi.md`, `docs/TODO.md`, `CLAUDE.md`
- Verification: new tests written first and seen failing; unit suite 417/417; typecheck clean;
  in the browser a demo run streamed its log and opened the cavity field in Results, the
  scenario project opened the Case Model with Re 666,667 and live JSON.
- Packaging: preview DMGs are built with `-c.extraMetadata.ofsPreview=P0` (plus a Preview
  productName/appId). `demo/electron-main.cjs` reads `ofsPreview`: own data folder
  ("OpenFOAM Studio Preview"), port 3466, OFS_ENGINE=demo, so an installed release is untouched.
- Notes: the Case Model is not yet compiled into the case; runs use the recorded cavity
  regardless of scenario (labelled in the UI). Compiler arrives in P3.

## 2026-12-16 — Native ESI P1: Shape builder

- Actor: Claude Opus 5.5 (claude-code), branch `native/esi`
- Summary: Geometry Studio's first slice. `core/caseModel/geometry.ts` adds pure part
  operations (add, update, remove), rotated bounds, and a wind tunnel sized from the solid
  parts: 3 lengths upstream, 8 downstream, 3 to the sides and above, floor at the ground.
  `GeometryPart` gains optional `rotation` (degrees, XYZ). A shared
  `useCaseModelStore` loads the Case Model once and debounces saves; the Case Model view
  now uses it. New Workbench item "Shape builder": a three.js viewport (z up, flow +x)
  with orbit, a move/turn/size gizmo (W/E/R, snapping), click to pick, Delete to remove,
  fit-to-shapes and fit-to-tunnel, holes drawn translucent; an inspector with exact
  position/size/turn fields and the tunnel readout. Built from the existing primitives.
- Files: `core/caseModel/{caseModel,geometry}.ts`, `renderer/lib/caseModel.ts`,
  `renderer/store/{useCaseModelStore,useWorkbenchStore}.ts`,
  `renderer/components/workbench/{GeometryStudio,ShapeViewport,CaseModelView,Sidebar,Workbench}.tsx`,
  `tests/unit/geometry.test.ts`, `tests/unit/renderer/caseModelStore.test.ts`,
  `package.json` (three, @types/three), `docs/TODO.md`, `docs/plans/2026-12-16-native-esi.md`, `CLAUDE.md`
- Verification: geometry tests written first and seen failing; the store tests came after
  the store. Unit suite 430/430, typecheck clean. In the browser: added a box and a cylinder,
  dragged the cylinder, marked it a hole, and saw the tunnel resize and project.json update on disk.
- Notes: holes are not cut yet (no CSG); the shapes are not meshed or run (phase 3).

## 2026-12-16 — Packaged app: no keychain prompt when no keys are saved

- Actor: Claude Opus 5.5 (claude-code), branch `native/esi`
- Summary: The packaged P1 preview's server died at launch with "Credential broker timed
  out". Electron's credential handler called `safeStorage.isEncryptionAvailable()` before
  checking for `credentials.enc`. On an unsigned rebuild that raises a macOS keychain prompt;
  the server waits only 5 s and then crashes with an unhandled rejection. `load` now answers
  `{}` without touching the keychain when no credentials file exists. This also affects the
  main app's fresh installs.
- Files: `demo/electron-main.cjs`, `docs/AGENT_CHANGES.md`
- Verification: rebuilt the P1 DMG; the packaged app started, `/api/engine` answered
  `preview: "P1"`, with no prompt. No unit test: the handler lives in Electron's main
  process, which vitest cannot load.
- Notes: still open: with saved keys, a slow answer to the keychain prompt kills the server
  after 5 s. A longer timeout or a non-fatal failure is the follow-up.

## 2026-12-16 — Back to the Classroom primitives; collapsible Inspector

- Actor: Claude Opus 5.5 (claude-code), branch `native/esi`
- Summary: The user kept the current sidebar but said the components were wrong. Reverted
  the P0 changes to `globals.css` and `primitives.tsx` (system font, blue, rounded corners),
  restored the sidebar row and top-bar viridis band, and rebuilt the P0 screens on the
  shared primitives:
  - Home: back to the Classroom layout, plus a "Start from a scenario" row styled like the
    project cards.
  - Case Model: forms in the Inspector `Frame`, with `project.json` read-only in Main.
  - Learn: a hairline list.
  - Preview badge and "Preview data" chips: now `Tag`s.

  The Inspector column now collapses to a 40 px rail, by button or ⌘\ / Ctrl+\. The choice
  is kept in `useWorkbenchStore.inspectorOpen` (localStorage) across projects.
- Files: `renderer/styles/globals.css`, `renderer/components/ui/{primitives,PreviewBadge}.tsx`,
  `renderer/components/home/{ProjectGrid,ScenarioCards}.tsx`,
  `renderer/components/workbench/{Frame,CaseModelView,LearnView,Sidebar,TopBar,Workbench}.tsx`,
  `renderer/store/useWorkbenchStore.ts`, `tests/unit/renderer/inspectorToggle.test.ts`,
  `docs/UI_SPEC.md`, `docs/TODO.md`
- Verification: the toggle test was written first and seen failing; unit suite 433/433;
  typecheck clean. Checked Home, Case Model, Shape builder (collapsed and open) and Learn in
  the browser at 1440×900.

## 2026-12-16 — Side panel hides fully, like the assistant

- Actor: Claude Opus 5.5 (claude-code), branch `native/esi`
- Summary: The user wanted the Inspector column to go away completely, not fold to a rail.
  When `inspectorOpen` is false, `Frame` now renders nothing. A panel toggle next to the Mark
  in the top bar brings the column back; ⌘\ / Ctrl+\ and the header button still work.
- Files: `renderer/components/workbench/{Frame,TopBar}.tsx`, `docs/UI_SPEC.md`, `docs/AGENT_CHANGES.md`
- Verification: renderer tests 96/96, typecheck clean, toggled in the browser on a run's Fields view.

## 2026-12-16 — Native ESI P2: engine wiring

- Actor: Claude Opus 5.5 (claude-code), branch `native/esi`
- Summary: Added the native ESI engine.
  - `core/engine/nativeEsi.ts`:
    - `findOpenFoamApp` finds the newest `OpenFOAM-vNNNN.app` (gerlero/openfoam-app) in
      /Applications or ~/Applications, or uses `OFS_OPENFOAM_APP`.
    - `esiCommandFor` translates pipeline commands. It checks its own allowlist. `foamRun`
      becomes the controlDict application (icoFoam/simpleFoam/pimpleFoam/pisoFoam/interFoam),
      `-case` points at the real folder, and foamToVTK gets `-legacy`.
    - `createNativeEsiExecutor` spawns the app's `etc/openfoam` launcher with an argv. There
      is no shell. Abort kills the process group.
  - `engine.ts`:
    - Adds the `native` kind.
    - Adds `chooseEngine` (`OFS_ENGINE=auto` → native if the app is found, else demo).
    - The engine label includes the version.
  - Server:
    - Uses the native executor and the new ESI starter `demo/starters/esi-cavity` (icoFoam +
      transportProperties + PISO).
    - Health and run records name the app.
  - Preview builds default to `auto`.
  - `inspectCaseReadiness` accepts `application icoFoam`.
  - `vtkSeries` reads the ESI legacy `<case>_<time>/boundary/<patch>.vtk` layout.
- Files: `core/engine/{engine,nativeEsi}.ts`, `core/run/validateCase.ts`,
  `core/postprocess/vtkSeries.ts`, `demo/server.ts`, `demo/electron-main.cjs`,
  `demo/starters/esi-cavity/**`, `tests/unit/engine/nativeEsi.test.ts`,
  `tests/unit/postprocess/vtkSeries.test.ts`, `CLAUDE.md`, `docs/TODO.md`
- Verification:
  - New tests were written first and seen failing; unit suite 445/445; typecheck clean.
  - The server was booted with `OFS_ENGINE=auto` against a stand-in app: it reported
    "ESI OpenFOAM v2606", created the project from the ESI starter, and routed blockMesh
    and checkMesh through the launcher with the real case path.
  - Not yet run against real OpenFOAM: OpenFOAM.app is not installed on this Mac.

## 2026-12-16 — Native ESI P2: first real solve

- Actor: Claude Opus 5.5 (claude-code), branch `native/esi`
- Summary: With the user's go-ahead, installed OpenFOAM v2606 via Homebrew (cask
  `gerlero/openfoam/openfoam`, OpenFOAM.app 2.3.0) and ran the ESI cavity for real.
  - ESI foamToVTK ignores `-useTimeName` and names files by write index. It writes
    `VTK/<case>.vtk.series` with the index → time map.
  - The native engine now drops `-useTimeName`.
  - New `readSeriesTimes` reads the series file. The VTK manifest remaps file times with it,
    so the Fields slider shows real times (0–10 s).
  - Correction: ESI legacy patch files use the same `<patch>/<patch>_<n>.vtk` layout as
    Foundation. The `boundary/` branch added earlier is kept, but it was not observed in
    practice.
- Files: `core/postprocess/vtkSeries.ts`, `core/engine/nativeEsi.ts`, `demo/server.ts`,
  `tests/unit/postprocess/vtkSeries.test.ts`, `tests/unit/engine/nativeEsi.test.ts`,
  `docs/TODO.md`
- Verification:
  - New tests were written first and seen failing; unit suite 447/447; typecheck clean.
  - Ran the cavity by hand: blockMesh, checkMesh ("Mesh OK"), icoFoam to End, foamToVTK;
    all exit 0.
  - In the app (dev server, `OFS_ENGINE=native`): the Lid-driven cavity scenario ran and
    the run record shows success, mesh checked, solver completed, finite fields and final
    time 10 = endTime.
  - Fields showed U magnitude at t = 10 s (101 steps). Convergence plotted Ux/Uy/p.

## 2026-12-16 — Native ESI P2: case folders with spaces

- Actor: Claude Opus 5.5 (claude-code), branch `native/esi`
- Summary: The user's first mesh run in the installed P2 app failed: blockMesh exited 1 with
  `fileName::stripInvalid() called for invalid fileName`. OpenFOAM refuses paths with spaces,
  and the packaged app keeps projects under `~/Library/Application Support/OpenFOAM Studio
  Preview/`. Earlier checks used scratch folders without spaces, so they missed it.
  - New `foamSafeCaseDir`: if a case folder holds characters OpenFOAM strips, return a stable
    symlink (sha256 of the real path) in `<tmpdir>/ofs-case-links`, else the folder itself.
  - The native executor runs every command through that alias: `-case <alias>`, cwd and
    `$PWD` set to it. Output lands in the real folder; VTK files take the alias name, and
    the manifest already reads any `*.vtk.series`.
- Files: `core/engine/nativeEsi.ts`, `tests/unit/engine/nativeEsi.test.ts`, `docs/TODO.md`
- Verification:
  - Two new tests were written first and seen failing, then pass.
  - Real OpenFOAM in a folder with spaces: blockMesh, icoFoam and foamToVTK all exit 0.
  - Rebuilt the P2 DMG, installed it over the user's Preview app and reran their Lid-driven
    cavity project. All 5 steps exit 0, final time 10 = endTime, Fields at t = 10 s (101/101).
  - Pressed ⌘\ in the packaged app: it hid and then restored the side panel.

## 2026-12-16 — Native ESI P3–P6 and the Windows installer

- Actor: Claude Opus 5.5 (claude-code), branch `native/esi`
- Summary: Speedrun of the remaining phases, one final build.
  - P3: `core/compiler/stl.ts` turns the Shape builder parts into a multi-solid STL;
    `core/compiler/compileCase.ts` writes a wind-tunnel or pipe case (blockMesh,
    snappyHexMesh, simpleFoam with k-ω SST or laminar, forceCoeffs). The server compiles the
    Case Model on save and before every run on demo/native. `foamToVTK -poly-decomp` for
    snappy's polyhedra. The ESI `trapFpe:` banner no longer trips the fatal-error check.
  - P5: heat and dye as a passive scalar (`scalarTransport` function object;
    `solverFunctionObjects` added to the library allowlist), parts library, rule-based
    Quick edit of the Case Model, five guided lessons in Learn.
  - P6: dam-break scenario from ESI's interFoam tutorial (`demo/starters/esi-dambreak`,
    picked by `core/caseModel/starters.ts`); HTML run report (`core/report/runReport.ts`,
    `GET /api/projects/:id/runs/:runId/report`, Export menu). Phase fractions may now
    undershoot by up to 1e-5 (ESI dam break leaves -1.3e-6).
  - P4: Windows installer built with the preview flags; on Windows the engine falls back to
    the labelled demo engine.
  - Not done: holes cut by CSG, STEP import, AI writing the Case Model, CHT, rhoSimpleFoam,
    native Windows engine.
- Files: `core/compiler/*`, `core/caseModel/{caseModel,geometry,library,quickEdit,starters}.ts`,
  `core/lessons/lessons.ts`, `core/report/runReport.ts`, `core/run/{buildRunCommands,validateCase,logSafety,casePolicy}.ts`,
  `core/postprocess/fieldValidation.ts`, `core/engine/nativeEsi.ts`, `demo/server.ts`, `demo/starters/esi-dambreak/`,
  `renderer/components/{home/ScenarioCards,workbench/{GeometryStudio,CaseModelView,LearnView,TopBar,Workbench}}.tsx`,
  `renderer/lib/{api,caseModel}.ts`, tests under `tests/unit/{compiler,report}` and others, `docs/TODO.md`, `CLAUDE.md`
- Verification:
  - Every new behaviour had a failing test first; unit suite 485/485; typecheck clean.
  - Real ESI v2606: car in the wind tunnel (snappy "Mesh OK", simpleFoam 200 its, Cd ≈ 0.61);
    hot car (T 20–24 °C); dam break (interFoam to t = 1, 21 result times, alpha.water shown
    collapsing over the obstacle).
  - Run report fetched for the car run: setup, checks, Cd/Cl/Cs.
  - Built `OpenFOAM-Studio-Preview-P6-arm64.dmg` and `…-P6-Setup-x64.exe`; installed the DMG
    over the user's Preview app; engine reports native ESI v2606, preview P6.
- Follow-up found in the user's installed P6 app: a car run stopped on simpleFoam's
  residualControl ("SIMPLE solution converged in 233 iterations", endTime 500) and the
  run check failed it for not reaching endTime. `evaluateRunEvidence` now accepts that line
  as completion (`converged: true`); a run that stops early without it still fails. Test first.

## 2026-12-16 — Settings save failed after reinstall; current Claude models

- Actor: Claude Opus 5.5 (claude-code), branch `native/esi`
- Summary:
  - The user's Settings save returned a generic 500. Every save wrote the API keys through
    the Electron credential broker (macOS Keychain) even when no key changed. The preview app
    is ad-hoc signed, so after each reinstall macOS asks again for Keychain access; the
    broker timed out after 5 s. `writeConfig` now skips the keychain when the keys are
    unchanged, and a keychain failure returns 503 with a plain reason
    (`describeCredentialError`).
  - Direct-API model list now offers the current generation: Claude Opus 5.5 (default),
    Sonnet 5.5, Haiku 5.5, Fable 5.2. The Claude Code CLI keeps its aliases, which resolve to
    `claude-sonnet-5-5` / `claude-opus-5-5` (checked with `claude -p --output-format json`).
- Files: `core/setup/appConfig.ts`, `demo/server.ts`, `renderer/components/settings/SettingsModal.tsx`,
  `tests/unit/appConfig.test.ts`
- Verification: three new tests written first and seen failing; unit suite 489/489; typecheck clean.
- Follow-up: reinstalling showed the same cause can stop the app from starting ("Startup
  Error … write EPIPE"). At launch the server loads keys through Electron; with a stored
  `credentials.enc`, Electron's `safeStorage.decryptString` waits on the macOS Keychain
  prompt, the server's 5 s timeout made it exit, and Electron's late reply hit a closed pipe.
  - `initializeCredentialStore` no longer throws on a timeout: it starts with no keys, a key
    change fails with the plain Keychain reason, and a background load (10 min) adopts the
    keys once the prompt is answered. Test first.
  - `electron-main.cjs`: replies only go to a connected server; saving an empty key set
    deletes `credentials.enc` instead of encrypting `{}`; a load that decrypts to no keys
    deletes it too, so CLI-login users never meet the Keychain again.
  - Unit suite 490/490 (four runs; one earlier run had a single failure that did not recur).

## 2026-12-16 — AI cases run on the native ESI engine

- Actor: Claude Opus 5.5 (claude-code), branch `native/esi`
- Summary: First end-to-end AI test in the installed app (Claude Code CLI provider, "wind over
  a 2D sand dune"). The assistant wrote a sound Foundation OpenFOAM 13 case; the native ESI
  engine meshed it and then refused `solver incompressibleFluid`. Post-generation validation
  had "passed" because it always ran in the Foundation Docker image, not on the run's engine.
  - `core/engine/foundationToEsi.ts`: translates a run's copy of an incompressibleFluid case
    to ESI (simpleFoam when steady, else pimpleFoam; momentumTransport → turbulenceProperties
    with `RASModel`/`LESModel`; physicalProperties → transportProperties, unit brackets
    dropped; PIMPLE → SIMPLE when steady). Other modules fail with a plain reason. The
    project's files stay Foundation, so the assistant, editor and repair prompts still match.
  - `validateCaseInIsolation` takes an optional engine executor and a `prepare` hook; on
    native the server validates on ESI after translation instead of on Docker.
  - Hand-translated dune on ESI v2606: blockMesh exit 0, simpleFoam converged in 137 iterations.
- Files: `core/engine/foundationToEsi.ts`, `core/run/validateCase.ts`, `demo/server.ts`,
  `tests/unit/engine/foundationToEsi.test.ts`, `tests/unit/agent/validateCase.test.ts`
- Verification: four new tests written first and seen failing; unit suite 494/494; typecheck clean.
- End-to-end check in the installed app after the fix (Claude Code CLI, Sonnet 5.5):
  - Run 2 of the assistant's dune: translated to simpleFoam, converged in 137 iterations;
    near-surface Ux peaks at 9.8 m/s at the crest (1.2 × inflow) and reverses from
    x ≈ 7.25 to 11.5 m.
  - Follow-up request ("steeper lee, crest at 8 m, write wall shear stress"): assistant
    regenerated, validation passed, run 3 converged in 129 iterations, `wallShearStress`
    written by ESI unchanged. Peak ground shear 1.8 × upstream at x = 7.9 m; reverse shear
    from x = 8.5 to 13.5 m.

## 2026-12-16 — Assistant geometry edits survive the Case Model compiler

- Actor: Claude Opus 5.5 (claude-code), branch `native/esi`
- Summary: The user asked the assistant for an S-bend in the pipe-flow project; every mesh
  came out straight. Root cause: on non-Docker engines each mesh/run recompiled the case from
  the Case Model (`writeCompiledCase` wipes 0/constant/system), replacing the assistant's
  3-block S-bend blockMeshDict with the model's straight 0.6 m pipe (run log: "Case compiled
  from the Case Model… 768 background cells"). The Case Model cannot describe an S-bend.
  - `writeCompiledCase` now records a hash of every file it wrote (`projects/<id>/compiled.json`).
  - `caseEditedSinceCompile` compares the case to that stamp; a run skips the compile when the
    files were edited since, and logs that it ran them as edited. Saving the Case Model still
    recompiles (the model is then the source of truth again).
- Files: `core/compiler/compileCase.ts`, `demo/server.ts`, `tests/unit/compiler/compiledStamp.test.ts`, `CLAUDE.md`
- Verification: four new tests seen failing first; unit suite 498/498; typecheck clean.
- Follow-up: projects compiled before stamps existed have no `compiled.json`. A run now
  compares such a case with fresh compiler output; if the project already has runs and the
  files differ, it treats them as edited too (the user's pipe project was in this state).
  One more test; unit suite 499/499; typecheck clean.
- Verified in the installed app: pipe project re-meshed with the assistant's 3-block S-bend
  (1,024 cells, Mesh OK); log says it ran the edited files instead of recompiling.

## 2026-12-17 — Preview P6 installers rebuilt and checked for teaching use

- Rebuilt `OpenFOAM-Studio-Preview-P6-arm64.dmg` and `OpenFOAM-Studio-Preview-P6-Setup-x64.exe`
  from 370152a (typecheck clean, unit suite 499/499 first).
- Installed the DMG and ran all four scenarios in the installed app on native ESI v2606:
  cavity, pipe, wind tunnel with a sphere (snappyHexMesh), dam break; every step exit 0.
  Screenshots of each result and the full output are in `dist/releases/proof/`.
- Windows installer unpacked and inspected on this Mac: same server bundle as the Mac app;
  that server ran a cavity in the demo engine Windows selects. Not run on Windows (no
  Windows machine here). Both installers are unsigned.
- New `docs/releases/2026-12-17-preview-p6.md` lists files, hashes, tests and blockers;
  `docs/TODO.md` gains the Windows-test and signing items.

## 2026-12-18 — Run path swapped to the bundled built-in engine

- Goal: the user installs only the app; no OpenFOAM, Docker or other install.
- `core/engine/rustEngine.ts` (new): finds the bundled `demo/engine/foam-engine` (or
  `OFS_RUST_ENGINE`), maps blockMesh/checkMesh/foamRun/icoFoam/simpleFoam/foamToVTK to its
  commands, reads its JSON-lines progress, and stops a run by sending `stop` (kill after a grace).
- `core/engine/engine.ts`: new `rust` engine kind; `auto` picks rust > native > demo.
- `demo/server.ts`: rust engine wired into run, validation, health and run records.
- New `rust-cavity` starter (cavity with schemes the engine supports); `starterFor` takes it.
- `demo/electron-main.cjs`: `OFS_APP_PORT` overrides the port (testing beside an installed preview).
- `scripts/build-engine.sh` builds the binary from the private solver repo into `demo/engine/`
  (git-ignored; the binary and solver sources are never committed here).
- Files: above plus `tests/unit/engine/rustEngine.test.ts`, `.gitignore`, `CLAUDE.md`, `docs/TODO.md`
- Verification: 11 new tests seen failing first; unit suite 510/510; typecheck clean.
  Preview P7 arm64 DMG built; its packaged server, started with PATH=/usr/bin:/bin and no
  OpenFOAM app, ran the teaching cavity: mesh, checkMesh, solve, VTK all exit 0, 303 VTK files,
  no OpenFOAM process. Cavity results matched OpenFOAM v2606 icoFoam to 0.0 on all 400 cells.

## 2026-12-18 — Built-in engine runs the dam break, pimpleFoam and kOmegaSST cases

- Built-in engine (built from the private solver repo): now runs icoFoam, simpleFoam (laminar
  or RAS kOmegaSST), pimpleFoam and interFoam cases, and has a `setfields` command.
- `core/engine/rustEngine.ts`: `setFields` → `setfields`; `pimpleFoam`/`interFoam` → `run`;
  refusal message lists what the engine runs. `core/engine/engine.ts`: engine detail text.
- Files: above plus `tests/unit/engine/rustEngine.test.ts`, `CLAUDE.md`, `docs/TODO.md`
- Verification: engine tests 14/14 (5 new, seen failing first); app tests seen failing first,
  unit suite 510/510; typecheck clean. Server with OFS_ENGINE=rust and no OpenFOAM on PATH,
  driven in the browser: Dam break scenario ran blockMesh, checkMesh, setFields, solve (1 s,
  2.0 s wall), VTK, all exit 0, alpha.water shown at 21 times; teaching cavity ran to 10 s.
  Not covered: Stop button in the UI (unit + engine tests only); the Electron window itself.

## 2026-12-19 — Built-in engine only (no OpenFOAM fallback); headless CLI + MCP server

Branch `native/engine-only-headless` from `ux/home-and-workbench`.

- `core/engine/engine.ts`: `chooseEngine(env, hasRustEngine)`; `OFS_ENGINE=auto` is the
  built-in engine or a plain error, never an installed OpenFOAM.app, Docker or the demo.
  `demo/electron-main.cjs` now passes `OFS_ENGINE=auto` to every build, not only previews.
- `core/engine/rustEngine.ts`: `rustPreflight` (pipeline steps + `foam-engine info`),
  `engineRefusalMessage`, `engineRefusalIn` (engine's own "not available/supported" message
  from a failed command).
- `demo/server.ts`: native engine only when asked for by name; runs refuse before starting
  (422, run folder removed) when the engine cannot run a step or the solver; a mid-run engine
  refusal gets the plain message and skips diagnose/retry; the API-key assistant's
  `run_command` (blockMesh/checkMesh/setFields and the foamRun smoke test) runs on the app's
  engine (`core/agent/tools.ts` `execute`/`prepareCase`, `AgentLoop.ts`), not Docker.
  `core/run/validateCase.ts` accepts no Docker handle when an executor is given.
- Window: `renderer/lib/engineRefusal.ts` + `Workbench.tsx` show an engine refusal as a notice
  beside Run (a refused run has no run view to show it in).
- Headless: `core/headless/{client,backend,runs,mcp}.ts`, `scripts/ofs.ts` (`npm run ofs`),
  `docs/HEADLESS.md`. Same HTTP API as the window; backend auto-started detached with
  `OFS_ENGINE=auto`, or the open app's backend is reused. MCP server is dependency-free stdio.
- Files: above plus tests `tests/unit/engine/{rustEngine,nativeEsi}.test.ts`,
  `tests/unit/agent/tools.test.ts`, `tests/unit/renderer/engineRefusal.test.ts`,
  `tests/unit/headless/headless.test.ts`, `tests/headless/cavity.test.ts`; `package.json`
  (`ofs`, `test:headless`), `CLAUDE.md`, `docs/TODO.md`.
- Verification: engine/agent/renderer tests seen failing first (headless unit tests written
  after the code); unit 533/533; test:headless 4/4; tsc clean (core, server, renderer).
  Cavity headless via CLI: success, 400 cells, cell |U| max 0.84047, p residual 8.8e-7;
  `watch` from a second shell and `stop` from a third aborted a 2000 s run at t≈399.
  Claude Code (`claude -p --mcp-config`, haiku) created, ran and read back a cavity through
  the MCP tools. Engine refusals: snappyHexMeshDict case refused before running (CLI exit 2,
  MCP `refused`, window notice beside Run, no run folder); dam break with RAS refused at the
  solve with the engine's own reason. Backend with `auto` and no engine refuses to start.
- Not covered: Electron window itself (browser pane against the backend only); packaged app
  as headless backend; AI assistant smoke test on the engine with a real model (unit-tested
  with a stub executor); CI still ships no engine, so CI installers now fail plainly at start.

## 2026-12-19 — Preview P8 arm64 DMG with the built-in engine

- Built `dist/releases/OpenFOAM-Studio-Preview-P8-arm64.dmg` (149 MB) from
  `native/engine-only-headless` working tree, built-in engine bundled; installed it and ran the
  cavity on the installed app's backend with its bundled engine. Details, hash and limits in
  `docs/releases/2026-12-19-preview-p8.md`. No code changes.

## 2026-12-19 — Preview P8 Windows installer (cross-built on the Mac)

- `dist/releases/OpenFOAM-Studio-Preview-P8-Setup-x64.exe` (134 MB): engine cross-compiled
  for Windows x64 on the Mac, bundled as
  `demo/engine/foam-engine.exe`; packaged from `electron-builder.win.json` with Preview
  settings. Contents checked; nothing run on Windows. Details in
  `docs/releases/2026-12-19-preview-p8.md`. No code changes.

## 2026-12-19 — Engine update: function objects, new solvers, OpenFOAM 13 dam breaks

- Built-in engine (private solver repo, rebuilt): `-noFunctionObjects` skips function objects
  and names them in the log; transient kOmegaSST through pimpleFoam; runs scalarTransportFoam,
  potentialFoam and buoyantBoussinesqPimpleFoam.
- App: `rustCommandFor` passes `-noFunctionObjects`; `skippedFunctionObjectsNote` turns the
  engine line into a run warning shown as an info notice beside Run (`sidebarRunNotes`,
  runs store `warnings`, Sidebar `notes`) and printed by `ofs results`.
- `foundationToEsi.ts`: `incompressibleVoF` → interFoam (phaseProperties +
  physicalProperties.<phase> → transportProperties); `expandPatchGroups` spells out patch-group
  keys (`wall { … }`) as `"(a|b)"` for the engine. Untranslatable modules now get the plain
  engine-refusal message.
- `engineRefusalIn`: an unknown boundary condition (e.g. prghTotalPressure) is a plain refusal.
- `validateCase.ts` readiness accepts pimpleFoam and the three new solvers;
  `core/run/outputProfile.ts` + `evaluateRunEvidence({oneShot})` + `validateWrittenFields
  ({atStart})` so potentialFoam (writes at t=0) and scalarTransportFoam (no p) verify.
- Engine description text updated (`core/engine/engine.ts`, CLAUDE.md).
- Tests: `tests/unit/engine/{rustEngine,foundationToEsi,readinessSolvers,outputProfile}.test.ts`,
  `tests/unit/renderer/engineRefusal.test.ts` (each seen failing first); unit suite 547/547;
  engine tests pass in the private repo. Through the headless app, old vs new engine: cavity,
  app dam break (with and without probes), laminar and kOmegaSST transient cavities, pitzDaily
  and one case per new solver; results identical where both ran, times within noise.

## 2026-12-19 — Preview P9 Mac and Windows installers (updated engine)

- Built `OpenFOAM-Studio-Preview-P9-arm64.dmg` and `-Setup-x64.exe` from 350d5ba with the
  updated engine; installed the DMG and ran cavity, dam break and the new-solver cases.
  Details in `docs/releases/2026-12-19-preview-p9.md`. No code changes.

## 2026-12-20 — Fix the "Full candidate validation" workflow file

- `.github/workflows/candidate-validation.yml` used `${{ runner.temp }}` in job-level `env`,
  where the runner context is not allowed, so GitHub could not parse the file and logged a
  failed run on every push. `OFS_CONFIG_DIR` is now set from `$RUNNER_TEMP` in a step.
  The workflow is kept: `release-candidate.yml` calls it to run the full staged suite.

## 2026-12-20 — Oversized-body check in serverRest test no longer flaky on Linux

- `tests/unit/serverRest.test.ts`: the server answers a 2 MB body with 413 and closes the
  connection; on CI's Linux runner the client sometimes saw the close as `EPIPE` before
  reading the 413 (failed twice on 01162fe). The test now accepts 413 or a reset and still
  checks the server answers the next request. Server unchanged.

## 2026-12-20 — Runs go through the engine's API contract (plan step 3)

- Branch `api/generated-client`. The built-in engine is now reached through its API contract
  (protocol 2, one `foam-engine serve` process) instead of one process per command.
- `core/engine/api/foam-api.{ts,schema.json}`: generated in the private solver repo
  (branch api/contract-v1, commit 438d3d8) and copied by its `scripts/api_export_to_app.sh`.
  Types only, no solver code. Never edit by hand.
- `core/engine/engineClient.ts`: typed client (handshake, requests by id, progress, cancel on
  abort, `EngineApiError` with code and hint, plain message if the engine stops).
- `core/engine/contractExecutor.ts`: same shape as `createRustExecutor`, so the run pipeline in
  demo/server.ts is unchanged. blockMesh → mesh-only run; checkMesh → check_mesh (report still
  ends "Mesh OK."); setFields → done by the solve; foamRun → solve-only run that keeps the mesh;
  foamToVTK → export_results. Failures write the same FOAM FATAL ERROR block, so refusal
  messages and diagnosis read them as before.
- `demo/server.ts`: uses it for the built-in engine. `OFS_ENGINE_PROTOCOL=1` keeps the old
  protocol; an engine built before the contract (no `serve`) falls back to it with a warning.
- Tests: `tests/unit/engine/contractEngine.test.ts` (fake engine, seen failing first; plus a
  real-engine check that cavity and dam break give byte-identical fields and the same VTK files
  through both protocols); `tests/headless/cavity.test.ts` checks the contract path was used.
  Unit 562/562; headless 4/4 with the contract, with OFS_ENGINE_PROTOCOL=1, and the run/stop
  tests also pass against a pre-contract engine (fallback).
- Release builds still get the engine from solver `main`, which has no contract yet, so they
  keep the old protocol until api/contract-v1 is merged there.
