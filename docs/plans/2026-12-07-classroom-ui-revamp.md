# Desktop UI revamp to the Classroom design — plan

Branch `ui/classroom-revamp` (worktree off local `main` 2358c82). Source design:
`classroom/web/` on branch `claude/lucid-dirac-c6a6ct` (not merged). Decisions taken
with the user on 2026-12-07:

| Question | Decision |
|---|---|
| Depth | Full layout port of the Classroom workbench, Assistant in the right column where Classroom has its Guide |
| Setup tree | Derived from the case dictionaries; each item opens an Inspector form, raw file as fallback |
| Results | Keep the desktop pipeline (slice, clip, glyphs, streamlines, iso); restyle into the Inspector column |
| Where | New worktree off `main`; uncommitted Blender work on the other branch untouched |

## Target layout (project page)

```
┌ viridis band (4px) ─────────────────────────────────────────────────────────────┐
│ [mark] Projects › <name>          status · Export ▾ · Settings · Assistant      │  52px
├──────────────┬────────────────┬──────────────────────────────────┬──────────────┤
│ GEOMETRY     │ Inspector      │ Run header: Run 3 · Fields │ Conv│ ASSISTANT    │
│  Mesh        │ (contextual:   │ │ Log │ Commands                │ chat stream  │
│ SETUP        │  geometry,     │ viewport / log / chart / editor  │              │
│  Model …     │  setup form,   │                                  │              │
│  Mesh        │  results       │                                  │              │
│  Case files  │  pipeline)     │                                  │ input        │
│ RUNS         │                │                                  │              │
│  Run 3 ✓     │                │                                  │              │
│ [Run]        │                │                                  │              │
└──────────────┴────────────────┴──────────────────────────────────┴──────────────┘
  272px          328px             flex                               380px
```

Navigation is a single `selection` (geometry · setup item · case files · run+view),
replacing the activity bar and editor tabs. File buffers stay in `useEditorStore`, so
dirty tracking, save-before-run and the unsaved dialog keep working unchanged.

## Work items

1. **Tokens and type.** `renderer/styles/globals.css` takes the Classroom tokens (paper,
   wash, line, ink 1–4, teal primary, ok/warn/bad, viridis v0–v4), IBM Plex Sans/Mono via
   `@fontsource`, square corners (`--radius: 0`). The existing shadcn variable names are
   aliased onto the new tokens so components not yet rewritten adopt the look at once.
2. **Primitives.** `renderer/components/ui/primitives.tsx`: Mark, ViridisBand, Button,
   IconButton, Spinner, Tag, Notice, Segmented, Switch, Slider, formatters. Restyle
   `components/ui/select.tsx` in place (keeps its `<option>` call-site API).
3. **Shell.** `store/useWorkbenchStore.ts` (selection, assistant open), and
   `components/workbench/{Workbench,TopBar,Sidebar,RunHeader}.tsx`. Remove ActivityBar,
   EditorTabs, old Sidebar/Files panels, TopBar, `useLayoutStore`.
4. **Setup from dictionaries (TDD).** `lib/foam/foamDict.ts` — nested dictionary parser
   with source spans and `setEntry(text, path, value)`; `lib/foam/deriveSetup.ts` — maps
   case files to Model, Materials, Initial conditions, Boundary conditions (one item per
   patch), Numerics, Simulation control, Mesh. Tests first in `tests/unit/renderer/`.
   `components/workbench/SetupInspector.tsx` renders the forms; edits go through
   editor-store buffers (same path the Parameters tab used), raw-file link per item.
5. **Results.** Pipeline tree + properties move into a Results Inspector; viewport gets a
   floating toolbar (camera presets, probe, compare, background, screenshot) and the time
   transport as a floating bar. Run selection drives `viewHistoricalRun` / `viewLiveRun`.
6. **Other views.** Geometry (viewport + patch Inspector), Case files (file list + Monaco),
   Log, Convergence (residual chart), Commands (filtered to the selected run).
7. **Assistant.** Right column in the Guide's position; restyled blocks and input.
8. **Home, settings, setup.** Project cards in the Classroom tutorial-card style; modals
   restyled through tokens plus primitives.
9. **Verify.** `npm run test:unit`, `npm run typecheck:renderer`, `npm run build:renderer`,
   then drive the real app (server + Vite) in the browser pane and screenshot every view.
10. **Docs.** `docs/UI_SPEC.md`, `CLAUDE.md`, `docs/TODO.md`, `docs/AGENT_CHANGES.md`.

## Out of scope

Classroom-only features (tutorial guide, class roster, queue, derived Re/Co read-outs,
reference-vs-run settings diff). Dark theme: Classroom is light-only, and the desktop
app never exposed its `.dark` tokens, so they are dropped.
