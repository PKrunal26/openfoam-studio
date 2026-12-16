# ofs-probe results

One row per surface. seen / not seen / partly, with notes.

| Surface | Image result | MCP App | Browser pane | Side pane | Progress | Elicitation | Notes |
|---|---|---|---|---|---|---|---|
| Headless `claude -p` 2.1.332 (2026-12-08, automated) | seen: PNG reached the model as an image | n/a (no UI) | page written to `~/.claude/plugins/data/ofs-probe-inline/` | n/a: pane registered (`ui_panes` event), command says "did not place the pane" | run finishes; progress not visible headless | auto-answered `cancel`, tool reports it cleanly | Tools are deferred (model calls ToolSearch first). "run the ofs-probe" with Haiku called the tools directly without loading the skill; `/ofs-probe:probe-visuals` runs check 1 and stops to ask. |
| Desktop Code tab | | | | | | | |
| Terminal (app: ) | | | | | | | |
| VS Code | | | | | | | |

## Automated checks (2026-12-08)

| Scenario | Result |
|---|---|
| `claude plugin validate` (marketplace + plugin) | pass; warnings: no icon, no author, no `network.hosts` |
| Marketplace add → install → list → uninstall → remove (isolated `CLAUDE_CONFIG_DIR`) | pass; cached copy has every file |
| MCP server: path with spaces run as `.mcp.json` says, no `CLAUDE_PLUGIN_DATA`, garbage input, unknown method/tool, declined confirm, requests during a slow run, exit on stdin close | pass (`tests/unit/pluginProbe.test.ts`, 11 tests) |
| Headless Claude Code, plugin loaded via `--plugin-dir`: server connects, 5 tools + skill + `/ofs-probe-pane` registered, all tools called | pass (Haiku, about $0.015 a run) |
| Side-pane mod against the engine: command registered, placed/unplaced reply, PNG on terminal, SVG on desktop/VS Code/mobile | pass (`claude plugin test`, 3 tests) |
| Not checked: a machine without `node` on PATH (the server needs it) | open |
