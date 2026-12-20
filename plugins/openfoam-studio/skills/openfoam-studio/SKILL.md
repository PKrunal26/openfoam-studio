---
name: openfoam-studio
description: Use when the person wants to set up, run, change or read a CFD simulation (fluid flow, OpenFOAM case, mesh, solver, residuals, velocity or pressure results) with OpenFOAM Studio. Covers the studio tools (create_project, read/write_case_file, run_project, run_status, get_results), the built-in engine's limits, and how to report results.
---

# Running CFD with OpenFOAM Studio

OpenFOAM Studio's tools come from this plugin's `studio` MCP server. Projects made here also
show up in the OpenFOAM Studio desktop app (they share one project folder unless the person
set another), so tell the person they can open the same project in the app to see it in 3D.

Every run uses OpenFOAM Studio's **built-in engine**. OpenFOAM itself is never used and there
is no fallback to it.

## If the tools say the app can't start

If the only tool is `studio_status`, or a call says "OpenFOAM Studio can't start", call
`studio_status` and pass its message on to the person in plain words. Don't try to work around
it (no installing, no building, no running OpenFOAM yourself) unless they ask.

## The usual flow

1. `studio_status` once, to confirm the backend and engine are healthy.
2. `list_projects` to see what exists; reuse a project the person names.
3. New work: `create_project` with `starter: "cavity"` gives a ready, known-good case (lid-driven
   cavity, Re = 100, icoFoam). Use it as the template for anything new: read its files with
   `read_case_file` before writing your own, and keep its dictionary style.
4. Change the case with `write_case_file` (files under `0/`, `constant/`, `system/`). Read a
   file before replacing it; write the whole file. Writes are refused while a run is going.
5. `run_project` starts the run and returns at once. Then call `run_status` with
   `wait_seconds` (up to 600) until `state` is final. Use `stage: "mesh"` to mesh and check the
   mesh only, which is quick and worth doing first after editing `blockMeshDict`.
6. `get_results` for the outcome; `get_run_log` with a `tail` when something failed.

A run belongs to this server: it keeps going after `run_project` returns, and stops if Claude
Code closes. `stop_run` stops it early and keeps the fields reached.

## What the built-in engine can run

- **Mesh:** `blockMesh` only. No snappyHexMesh, no STL geometry, no imported meshes yet.
- **Fields:** `setFields` (for example the water column of a dam break).
- **Solvers** (set by `application` in `system/controlDict`):
  - icoFoam (transient, laminar, incompressible)
  - simpleFoam (steady; laminar or kOmegaSST)
  - pimpleFoam (transient; laminar only, transient kOmegaSST is refused)
  - interFoam (two-phase VOF, laminar)
  - scalarTransportFoam, potentialFoam
  - buoyantBoussinesqPimpleFoam (laminar)
- **Case layout:** the classic OpenFOAM (openfoam.com, v2xxx) layout, as in the cavity starter:
  `constant/transportProperties` for viscosity, `application <solver>;` in controlDict. Not the
  OpenFOAM Foundation v11+ layout (`physicalProperties`, `foamRun` with `solver`).
- **Function objects** (probes, forces, sampling) are skipped, and the run log names them.
  Source terms (fvOptions), MRF and moving meshes are refused.
- **Parallel runs** are not supported.

Before a run, the engine checks the case. If it can't run it, `run_project` comes back with
`state: "refused"` and a message that starts "The built-in engine can't run this case". Tell
the person what is unsupported and offer a change that fits the list above. Don't retry the
same case.

## Reporting results

Results are text only: final residuals, written times, cell count and the min/max of each
field at the last time, plus checks (mesh checked, solver finished, fields finite). There are
no pictures from these tools.

- Lead with whether it worked, then the numbers that matter for what they asked (for example
  the peak velocity, the pressure drop, or how far residuals fell), with units where the case
  makes them clear.
- Say what the numbers can't show (no plots or field pictures; open the project in the app's
  Runs and results view for those).
- Don't claim validation against experiments or references unless the person gave you one to
  compare against.
- Use plain words. Explain CFD terms the first time if the person seems new to them.
