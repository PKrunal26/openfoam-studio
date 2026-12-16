# ofs-probe: what can a Claude Code plugin show?

A throwaway plugin. It does no CFD. It finds out which visual outputs each
Claude Code surface (terminal, desktop Code tab, VS Code / JetBrains) shows,
before we design the real OpenFOAM Studio plugin. Not packaged with the app.

| Check | How | What it tests |
|---|---|---|
| Image result | tool `mesh_image` | A PNG returned by an MCP tool |
| MCP App | tool `mesh_view_app` | An interactive `ui://` HTML viewer rendered by the host |
| Browser pane | tool `mesh_browser_page` | A local HTML page opened by clicking its path (desktop) |
| Side pane | `/ofs-probe-pane` | A mod pane: SVG on desktop/VS Code, PNG on terminal |
| Progress | tool `slow_run` | MCP progress notifications during a 10 s tool call |
| Elicitation | tool `confirm_run` | The server asking the person to confirm |

Needs Node on PATH (the MCP server runs `node`).

## Install (any surface)

In Claude Code, run these two commands. The marketplace path is this folder.

```
/plugin marketplace add /Users/krunal/Projects/openfoam-studio/.claude/worktrees/classroom-ui/spikes/claude-plugin-probe
/plugin install ofs-probe@ofs-spikes
```

Restart the session if it asks, then say: **run the ofs-probe**. The
`probe-visuals` skill walks through the six checks and asks what you saw.
Results go in `RESULTS.md`.

Remove it afterwards:

```
/plugin uninstall ofs-probe@ofs-spikes
/plugin marketplace remove ofs-spikes
```

## Files

- `ofs-probe/server/server.mjs`: dependency-free stdio MCP server (tests: `tests/unit/pluginProbe.test.ts`)
- `ofs-probe/server/mesh.mjs`: the test mesh as PNG, SVG and an interactive canvas page
- `ofs-probe/hooks/register.tsx`: the side-pane mod
- `ofs-probe/skills/probe-visuals/SKILL.md`: the guided check
- `ofs-probe/scripts/make-assets.mjs`: regenerates `assets/mesh.{png,svg}`
