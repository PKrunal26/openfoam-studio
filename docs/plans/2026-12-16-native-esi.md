# Native ESI OpenFOAM Studio — phased plan (2026-12-16)

Goal: a Mac (then Windows) app that installs from a DMG and runs CFD with no Docker and
no other install. ESI OpenFOAM (openfoam.com) is the engine, because openfoam-app already
ships native Apple-silicon builds of it. AI is an optional add-on over a JSON Case Model.
Every phase ends with a DMG you can open and check by eye. Stand-ins (canned logs,
recorded results, placeholder screens) are allowed and are always labelled "Demo".

Architecture: docs artifact https://claude.ai/artifact/SA1GRw43AnG71rJrcF74gF

| Phase | What you see in the DMG | What is real | Stand-in |
|---|---|---|---|
| P0 | Scenario picker, Case Model editor (Re readout, live JSON), Learn page, "Preview P0 · Demo engine" badge; Run streams a log and residuals, Results shows a cavity field | UI, Case Model storage, run pipeline, Results viewer | Demo engine replays recorded cavity output |
| P1 | Shape builder: drop boxes, cylinders and spheres, move, turn and size them, mark holes; wind tunnel sizes itself around them | three.js editor, geometry ops in `core/caseModel/geometry.ts`, saved to the Case Model | Run still the demo; holes are drawn, not cut (Manifold CSG moves to P3) |
| P2 | Same app, real solve on Mac: cavity runs through the bundled ESI OpenFOAM | Native engine via the openfoam-app bundle | Only the cavity case is compiled |
| P3 | Your own shape: auto-mesh, simpleFoam, real velocity and pressure | Case compiler, snappyHexMesh with checkMesh retries | — |
| P4 | Windows installer: demo first, then native ESI (MinGW build) | Windows shell | Native Windows engine unproven |
| P5 | Heat and mixing, parts library, STEP import, AI edits the Case Model, guided lessons | — | — |
| P6 | interFoam, CHT, rhoSimpleFoam, reports | — | — |

Engine seam: `core/engine/engine.ts` `CommandExecutor`. The demo executor
(`core/engine/demoExecutor.ts`) answers blockMesh, checkMesh, solvers and foamToVTK
from `demo/starters/solved-cavity`. The native ESI executor slots in beside it in P2.

Open risks: openfoam-app needs macOS 15+, is GPL-3 and un-notarized; bundling it means
shipping source and our own notarization. ESI on Windows native is unconfirmed.
