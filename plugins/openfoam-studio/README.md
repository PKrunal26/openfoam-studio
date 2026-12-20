# OpenFOAM Studio plugin for Claude Code (v0)

Lets Claude Code set up, run and read CFD simulations on OpenFOAM Studio's built-in engine.
It packages the app's existing MCP server (`scripts/ofs.ts mcp`, see `docs/HEADLESS.md`) with
a skill that tells Claude when and how to use it. Projects it makes show up in the desktop app.

## What's inside

- `.claude-plugin/plugin.json`: the manifest. Registers one MCP server, `studio`, and three
  optional settings (app folder, engine path, projects folder).
- `server/launch.mjs`: plain Node, no dependencies. Finds the app folder and the engine, then
  runs the app's own MCP server. If either is missing, the plugin still loads and its only
  tool, `studio_status`, says what's missing and how to fix it.
- `skills/openfoam-studio/SKILL.md`: when to use the tools, the usual flow, and the engine's
  limits in plain words.

The plugin contains no solver code and no engine binary. The engine stays where the app
build puts it.

## What it needs

- An OpenFOAM Studio source checkout with `npm install` done (default `~/Projects/openfoam-studio`,
  or the checkout this plugin was added from).
- The engine binary, found in this order: the plugin's "Built-in engine" setting,
  `OFS_RUST_ENGINE`, `<checkout>/demo/engine/foam-engine` (built by `scripts/build-engine.sh`),
  then the one inside an installed OpenFOAM Studio app in `/Applications` (macOS).
- Node on PATH (Claude Code runs `node`).

## Install (from this checkout)

In Claude Code (terminal or the desktop app's Code tab):

```
/plugin marketplace add /Users/<you>/Projects/openfoam-studio
/plugin install openfoam-studio@openfoam-studio
```

Skip the settings it offers (leave them empty) unless your checkout or engine is somewhere
else. Restart the session or run `/reload-plugins`. Because the marketplace is a local folder,
the plugin runs in place from the checkout: pulling new commits updates it at the next session.

From a shell instead: `claude plugin marketplace add ~/Projects/openfoam-studio` (the shell expands `~`) and
`claude plugin install openfoam-studio@openfoam-studio`.

Remove it with `/plugin uninstall openfoam-studio@openfoam-studio` and
`/plugin marketplace remove openfoam-studio`.

## Try it

> Create a cavity project with OpenFOAM Studio, run it and tell me the peak velocity.

Then: "double the lid speed and run it again", or "mesh it 40 by 40 and compare".

## Limits (v0)

- blockMesh only; solvers icoFoam, simpleFoam (laminar or kOmegaSST), pimpleFoam (laminar),
  laminar interFoam, scalarTransportFoam, potentialFoam, laminar buoyantBoussinesqPimpleFoam.
- Results are text (residuals, times, field min/max). No pictures yet; open the project in the
  app for those.
- A run stops if Claude Code closes.
- If the desktop app is open, the plugin uses the app's own backend and engine.
- Needs the source checkout: the installed app alone isn't enough to run the server yet.
