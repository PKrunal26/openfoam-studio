---
name: probe-visuals
description: Run the ofs-probe checks to learn which visual outputs this Claude Code surface shows (image results, MCP App, Browser pane, side pane, progress, elicitation). Use when the person asks to run the ofs-probe, the plugin probe, or the visual probe.
---

# ofs-probe: which visuals does this surface show?

Throwaway test for OpenFOAM Studio's Claude Code plugin. Nothing here runs CFD.
Run the checks one at a time. After each, ask the person what they saw and wait.
Do not guess what they saw.

1. **Image result.** Call `mesh_image`. Ask: did a picture of a stepped channel
   mesh appear in the transcript, or only text?
2. **MCP App.** Call `mesh_view_app`. Ask: did an interactive 3D viewer appear
   under the tool call? Can they drag it to rotate? What does its status line
   say (it reports whether the host answered)?
3. **Browser pane / file.** Call `mesh_browser_page`. Show the path it returns.
   Ask them to click it. Did it open in the desktop Browser pane, in their
   browser, or nowhere? Can they rotate the view?
4. **Side pane.** Ask them to type `/ofs-probe-pane`. Did a pane with the mesh
   open beside the chat? Was it a picture, or only text?
5. **Progress.** Call `slow_run` (about 10 s). Ask: did they see a progress
   indicator or messages during the run, or only the final result?
6. **Elicitation.** Call `confirm_run`. Ask: did a confirm dialog appear? Have
   them answer it, and report what the tool returned.

Then write the results as one row per check (seen / not seen / partly, with
their words) and give the surface: terminal (and which terminal app), desktop
Code tab, or VS Code / JetBrains. Append the row to
`spikes/claude-plugin-probe/RESULTS.md` if that file exists in the working
directory; otherwise show it for the person to copy.
