# UI Spec — OpenFOAM Studio

> Read this before working on `renderer/`.
> After changes, update this doc and `wiki/project-log.md`.

## Design language

Ported from OpenFOAM Studio Classroom (`ofs-classroom/classroom/web`): a white
"sheet" divided by hairlines, square corners, flat fills, shadow only on floating
surfaces (`.pop`). The one brand device is a five-step viridis band
(`--v0..--v4`). Primary is teal `#177e7a`. IBM Plex Sans for interface text, IBM
Plex Mono for anything solver-ish (paths, values, units, eyebrows), both bundled
via `@fontsource`. Light theme only. Tokens live in `renderer/styles/globals.css`;
the old shadcn names (`--background`, `--muted-foreground`, ...) are aliased onto
them. Shared pieces are in `renderer/components/ui/primitives.tsx` (`Button`,
`Tag`, `Notice`, `Block`, `Readout`, `Segmented`, `Slider`, `Switch`,
`EmptyState`, `ViridisBand`, `Mark`, ...).

## Layout

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ viridis band · Mark  Projects › name  [solver]   status  Save N  Export ⚙ Assistant │
├────────────┬──────────────┬────────────────────────────────┬─────────────────┤
│ Sidebar    │ Inspector    │ Main                           │ Assistant       │
│ 256 px     │ 312 px       │                                │ 372 px          │
│ Geometry   │ setup forms, │ run header: Fields ·           │ conversation,   │
│ Setup tree │ file tree,   │ Convergence · Log · Commands   │ agent activity, │
│ Case files │ results      │ viewport with floating tools,  │ diagnosis,      │
│ Runs       │ pipeline     │ Monaco, log, residual chart    │ chat input      │
│ [Run]      │              │                                │ (closable)      │
└────────────┴──────────────┴────────────────────────────────┴─────────────────┘
```

Selection replaces the old activity bar and editor tabs: `useWorkbenchStore`
holds one `Selection` (`overview` | `geometry` | `setup` item | `files` path |
`run` + view) and `components/workbench/Workbench.tsx` renders the Inspector and
Main for it. File buffers still live in `useEditorStore`, so dirty tracking,
save-before-run and `UnsavedDialog` behave as before. Windows narrower than
1180 px open with the assistant closed.

The desktop window has no native title bar (`titleBarStyle: 'hiddenInset'` on
macOS, a caption-button overlay on Windows/Linux). `lib/windowChrome.ts` tags
`<html>` with `electron electron-mac|win`; headers carry `app-drag` and a
`titlebar-inset--start|end` spacer so the window controls sit on the 52 px header
row (see the end of `globals.css`). Controls inside a drag region are no-drag.

There is **no IPC layer and no terminal emulator.** The renderer talks to
`demo/server.ts` over HTTP + SSE (`renderer/lib/api.ts`, `backendUrl.ts`).
Routing is a hash router (`renderer/lib/router.ts`): `#/` is the project grid,
`#/project/<id>` a project.

## Workbench (`renderer/components/workbench/`)

| File | Role |
|------|------|
| `TopBar.tsx` | Breadcrumb with inline rename, solver tag, status, Save N files, Export menu (project / support bundle), settings, assistant toggle |
| `Sidebar.tsx` | Geometry, Setup (derived items from `hooks/useSetup.ts`, which re-reads the dictionaries whenever its store does not hold them for the current file list; a read error shows with Retry; yellow mark on changed fields), Case files, Runs (status block, duration, live progress bar; mesh-only runs are numbered Mesh N, solves Run N); Run / Save and run / Stop button, Generate mesh (outline, hidden while stopping) and a one-line readiness note |
| `Frame.tsx` | The Inspector column shell. It hides entirely, like the assistant panel: header button, the top-bar panel toggle beside the Mark, or ⌘\ / Ctrl+\ (wired in `Workbench.tsx`); `useWorkbenchStore.inspectorOpen` keeps the choice in localStorage across projects |
| `CaseModelView.tsx` | Case Model forms in the Inspector (`Block`, `Readout`, `Segmented`, mono inputs that commit on blur/Enter), read-only `project.json` in Main; edits go through `store/useCaseModelStore.ts` (debounced save) |
| `GeometryStudio.tsx` + `ShapeViewport.tsx` | Shape builder: parts list and exact-value inspector; three.js viewport (z up, flow +x) with move/turn/size gizmo and the auto-sized wind tunnel |
| `LearnView.tsx` | Placeholder lesson list (phase 5) |
| `SetupInspector.tsx` | Forms for one setup item; commit on blur/Enter, Escape reverts, inline validation, Revert/Save bar |
| `GeometryView.tsx` | `GeometryViewport` (boundary patches, `highlight` dims the rest; faces no patch file covers, i.e. a 2D case's `empty` sides, rebuilt from the internal mesh by `lib/vtk/uncoveredFaces.ts` and named after the unwritten boundary keys; camera fit allows for narrow viewports) and `GeometryWorkspace` (mesh summary + patch list); empty state offers Generate mesh through `MeshActionContext` |
| `CaseFilesView.tsx` | File tree + Monaco with the `ofs-light` theme. While the assistant works, files it wrote to its staging copy appear as read-only drafts (`useChatStore.streaming.drafts`, fed by `draft-file` events) until the case is applied |
| `ResultsWorkspace.tsx` | Results pipeline + properties in the Inspector; viewport with floating camera/probe/compare/screenshot tools and the time bar |
| `RunViews.tsx` | `RunHeader`, `LogView`, `ConvergenceView`, `CommandsView` |
| `icons.tsx` | Setup item icons and the run `StatusBlock` |

Selecting a run calls `useRunsStore.viewHistoricalRun` (or `viewLiveRun` for the
run this window started), so fields, residuals and log all follow the selected
run. Starting a run selects its log; when it succeeds the view switches to Fields.
Generate mesh posts `{stage: 'mesh'}` to the run route (blockMesh, checkMesh,
mesh export; needs only `blockMeshDict` and `controlDict`); the record carries
`kind: 'mesh'`, success ends on Geometry, and the default selection and the
thumbnail skip mesh-only runs (`latestSolvedRun`).
A solver prints hundreds of lines a second, so `useRunsStore` queues log and
residual events and applies them together every 100 ms (any other event flushes
the queue first), and `LogView` renders the last 2,000 lines with a Show all
link. Residuals are one point per field per time step, the first initial
residual (`lib/residuals.ts`, same rule as the server's `createResidualReader`):
PIMPLE solves `p` once per corrector and plotting every solve draws a band.
Selecting a boundary-condition item shows the mesh with that patch highlighted.

## Setup tree (`renderer/lib/foam/`)

`foamDict.ts` parses OpenFOAM dictionaries with source spans; `setEntry` rewrites
one value byte-exactly or inserts a missing entry. `deriveSetup.ts` maps the case
files to Classroom's sections: Model (controlDict solver, momentumTransport,
`g`), Materials (physical/thermophysical/transport properties), Initial
conditions, Boundary conditions (one item per patch across `0/*`, patch type from
blockMeshDict), Numerics (fvSchemes/fvSolution), Simulation control
(controlDict), Mesh (blockMeshDict). blockMesh's `defaultPatch` counts as a patch
and its `type` is editable on that boundary item. Values it cannot edit safely are read-only;
every item links to its raw files. `hooks/useSetup.ts` overlays unsaved editor
buffers on the disk text.

## Results (`renderer/components/results/`)

`PipelineTree`, `PropertiesPanel`, `TimeTransport`, `ResidualChart`. All vtk.js
use is confined to `renderer/lib/vtk/`; React components never import vtk.js
directly. The viewport background defaults to the `--wash` colour.
`PipelineTree` lists Mesh, Boundaries and Objects, then an always-visible "Add to
the view" grid (Slice, Clip, Vector glyphs, Streamlines, Iso-surface), disabled
until results load. Streamlines seed across the patch named like `inlet`/`inflow`
(`inletRake` in `lib/vtk/streamlines.ts`), else on a line through the domain
centre. The colour legend's title is IBM Plex Sans and its numbers IBM Plex Mono
(`lib/vtk/legendStyle.ts`; vtk.js defaults to serif).

## Assistant (`renderer/components/ai/`)

`AIPanel.tsx` + `ChatInput.tsx` (Change the case / Ask a question), `Markdown.tsx`
(`.prose-sheet`). `ThinkingBlock` keeps its own ticking clock and shows the
latest `status` event; the Claude CLI runner turns partial stream events into
those (`Thinking through the setup · 2.6k tokens`, `Writing system/blockMeshDict…`),
because a single model turn can be silent for minutes. Blocks in `ai/blocks/`: `MessageBlock`, `ThinkingBlock`,
`AgentStepsBlock`, `FilesWrittenBlock`, `DiagnosisDiffBlock`. File chips open the
file in Case files. Generation streams from `POST /api/projects/:id/generate`.

## Home and modals

`home/ProjectGrid.tsx`: Classroom dashboard layout, a "Start from a scenario" row
(`home/ScenarioCards.tsx`, styled like the project cards), numbered project cards with a
16:10 thumbnail. `ui/PreviewBadge.tsx` is a `Tag` naming the preview milestone and engine. The thumbnail is captured from the
newest solved run's Fields view (`ResultsWorkspace`, `lib/thumbnail.ts`) and
stored by `PUT /api/projects/:id/thumbnail`. `settings/CliSignIn.tsx` opens a
terminal running `claude auth login` / `codex login` (Settings and Setup). `setup/SetupModal.tsx` gates the app when health checks
fail (full-screen checklist + next step). `settings/SettingsModal.tsx` is the BYOK
provider editor; its form stays hidden and Save disabled until `GET /settings`
answers, so the placeholder state can never be saved. `editor/UnsavedDialog.tsx` lists the files it would save.

## State (Zustand, `renderer/store/`)

| Store | Owns |
|-------|------|
| `useProjectStore` | Active project meta, files, load/clear |
| `useEditorStore` | File buffers, dirty state, save, unsaved-changes guard |
| `useWorkbenchStore` | Selection, assistant open, run history |
| `useChatStore` | Message history, streaming |
| `useRunsStore` | Live run, historical run log, diagnosis, cancel |
| `useResultsStore` | Pipeline items, time step, colour maps, compare, background |

Per-project state is reset on route change so switching projects never leaks the
previous project's buffers, chat, runs or selection.

## Conventions

- Path alias `@/` → `renderer/`
- Style through tokens (`text-ink-3`, `bg-wash`, `border-line`), not raw colours
- `lucide-react` for icons; `components/ui/select.tsx` is the only dropdown
  (native `<select>` popups cannot be themed)
- Anything the renderer needs from disk goes through the HTTP API
