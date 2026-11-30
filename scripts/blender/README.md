# Blender render pipelines

Offline photorealistic rendering of OpenFOAM results. **Developer tooling only** — nothing
here is read by the app at runtime, nothing is listed in electron-builder `files`, and
nothing ships in a packaged build. Blender is not a dependency of the app.

These exist because Cycles renders at roughly 4 s/frame on an M-series GPU. That is never
interactive, so this is not a replacement for the Results tab (`renderer/lib/vtk/`, vtk.js).
It is the export/publication path: videos, hero stills, report figures.

## The two pipelines

| Directory | Solver type | Produces |
|---|---|---|
| `steady/` | steady RANS (`foamRun -solver incompressibleFluid`) | streamlines, volumetric scalars, surface scalars on geometry |
| `vof/` | transient VoF (`incompressibleVoF`) | free-surface water, marching cubes per write |

`steady/` is the newer and better-developed of the two. Prefer it when starting something new;
`vof/` is specific to a moving interface and carries machinery (component culling, field-space
temporal interpolation) that a steady solve does not need.

Each directory has its own README with the full findings, measurements and per-script usage.

## Prerequisites

- Blender 5.2.1 LTS, invoked as `blender --background --python <script> -- <args>`
- Python with `numpy`, `scipy`, `scikit-image`; `openvdb` for `steady/export_vdb.py`
- A solved OpenFOAM case with `foamToVTK` already run

Case data is **not** in the repo. Both pipelines read a case directory you point them at.

## Rules that apply to both

These were each arrived at by measurement, and the reasoning is in the per-directory READMEs.
They matter more than the code, because they are what a `core/` export module would have to
enforce if this ever became a product feature rather than a script.

1. **A clipped colour scale must declare its clipping.** Every legend draws an arrowhead at a
   saturated end and prints the field's true min/max. A scale that silently clips makes a
   confident, wrong picture — `hotRoom` showed a 0.29 K spread on a field that reaches 3.44 K
   until this was added.
2. **Diverging ramps take a range symmetric about zero** (`blib.symmetric_range`), or the white
   point lands somewhere that is not zero and the sign of the field cannot be read.
3. **Per-field clip rules, not a generic percentile.** Cp → the physical ±1; temperature →
   percentile; `|U|` → 0…P99. A P2–P98 clip lets an under-convergence artefact set the scale.
4. **Never choose a render constant by eye.** Volume density and emission are solved from path
   integrals measured at export and stored in the VDB sidecar; the spread across three grids was
   22×, which is why hand-tuning kept failing. Colour ranges come from measured percentiles.
5. **Blackbody emission is for flames only.** On a room-temperature field it reads as fire,
   which is the most dangerous kind of wrong in exactly the domains where CFD carries liability.
6. **Verify the integrator respects solid walls.** `steady/export_streamlines.py` probes the
   solid mask at the end and midpoint of every RK4 step and prints the count on each run;
   testing only at the step start let lines cut building corners and pass through walls.

## OpenVDB as the interchange format

`steady/export_vdb.py` writes `.vdb` plus a `.json` sidecar (bounds, percentiles, measured path
integrals). VDB was chosen over a bespoke format because Blender imports it natively and so do
Houdini, Maya, Unreal and Omniverse — one export serves many tools. The sidecar is what makes
the scene scripts able to compute their own constants instead of being told them.

## What is deliberately not here

One-off diagnostics that were hard-wired to a specific case layout and specific write times
(the scripts that located a `blockMeshDict` outlet on the wrong face, and the Blender API probes
that established the `prefs.refresh_devices()` and `Subsurface Radius` gotchas). Their findings
are recorded in the per-directory READMEs; the scripts themselves would not run anywhere else.
