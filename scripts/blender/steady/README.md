# Blender render experiments 2 — streamlines, volumes, surface scalars

Exploratory only. Nothing here is wired into OpenFOAM Studio and no file in the
repo was touched. Follow-on to the `damBreak3D` free-surface PoC; this round
answers "what do the *other* three visualisations look like, and could a button
produce them with nobody tuning the scene".

Blender 5.2.1 LTS, Apple M4 (10-core GPU, Metal), Cycles.
OpenFOAM 13 Foundation via `microfluidica/openfoam:13`.

A peer review arrived after the first three heroes were rendered; everything
below is the state *after* acting on it. Section "What the review changed" at
the end records what it caught, including one real bug, and the two claims that
measurement did not support.

## Deliverables

| File | What it is |
|---|---|
| `out/01_streamlines_windAroundBuildings.png` | shot 1 still, 1920×1080 |
| `out/01_streamlines_buildon.mp4` | shot 1, 72-frame build-on |
| `out/02_volume_T_hotRoom.png` | shot 2 still, clipped scale with the clipping declared |
| `out/02_volume_T_orbit.mp4` | shot 2, 48-frame orbit |
| `out/02b_volume_T_hotRoom_fullrange.png` | shot 2 companion: full unclipped range, for the range-vs-transfer argument |
| `out/03_surface_Cp_windAroundBuildings.png` | shot 3 still, 1920×1080 |
| `out/03_surface_Cp_turntable.mp4` | shot 3, 48-frame turntable |
| `out/05_volume_k_wake.png` | the hard volume case, turbulent wake |
| `out/diag_cp_208.png`, `out/diag_cp_243.png` | raw mapped Cp, the two camera angles that were compared |
| `out/scratch/` | superseded iterations, kept only so the pass counts below can be checked |

## Files

| File | What it does |
|---|---|
| `vtkio.py` | legacy-VTK (ASCII) reader for `foamToVTK` output — UNSTRUCTURED_GRID and POLYDATA, CELL_DATA/POINT_DATA, SCALARS/VECTORS/FIELD. numpy only |
| `grid.py` | trilinear scatter of cell-centred data onto a uniform grid, hole fill from a coarser pyramid, box blur, `occupancy()` solid mask, trilinear sampler |
| `tube.py` | polylines → tube mesh with a rotation-minimising frame. No geometry nodes |
| `blib.py` | shared scene language: GPU setup, cameras, studio lights, ramps, **auto legend**, shared world and ground, mesh-from-arrays |
| `export_streamlines.py` | VTK → RK4 pathlines → `.npz`, with a wall-penetration self-check |
| `export_vdb.py` | VTK → OpenVDB `.vdb` + `.json` sidecar of bounds, percentiles **and measured path integrals** |
| `blender_streamlines.py` | shot 1 — tubes, speed-coloured emission, build-on animation |
| `blender_volume.py` | shot 2 — Principled Volume, auto-calibrated density/emission, ramp (blackbody opt-in) |
| `blender_surface.py` | shot 3 — patch scalar as a per-vertex attribute, studio lighting, turntable |
| `diag_cp.py`, `diag_hist.py` | diagnostics: render the raw mapped scalar and histogram the pixels, to check what the *viewer* actually sees |
| `run_anims.sh` | the three animations + ffmpeg mux |

Run the exporters with **Blender's own Python** — it is the interpreter that
ships both numpy and the `openvdb` bindings:

    /Applications/Blender.app/Contents/Resources/5.2/python/bin/python3.13

## Cases

Chosen for solve time, not for prettiness. The earlier `damBreak3D` run took
75 minutes and made every iteration painful.

| Case | Cells | Solve | Why |
|---|---|---|---|
| `incompressibleFluid/windAroundBuildings` | 185 237 | snappyHexMesh 20 s + foamRun **149 s** | steady RANS, 3D external flow, closest tutorial to the app's likely users. Shots 1 and 3 |
| `fluid/hotRoom`, refined 20×10×20 → **60×30×60** | 108 000 | foamRun **352 s** | 10×5×10 m room, 1 m² of floor at 600 K. A compact thermal plume — the right shape for a volume. Shot 2 |
| `fluid/buoyantCavity` | 78 750 | foamRun **95 s** | solved, then rejected: 0.076 × 2.18 × 0.52 m is a tall thin slab and T spans only 19 K. Kept as a counter-example |

Refining `hotRoom` needs `adjustTimeStep yes; maxCo 3;` — the tutorial's fixed
`deltaT 2` is tuned to the 4 000-cell mesh and diverges immediately at 108 000
(`Courant Number mean: 18013`, then a thermo `FOAM FATAL ERROR`). The tutorial
already contains `adjustTimeStep no;` further down the file, so *edit the
existing keys*; appending leaves OpenFOAM reading the later one.

## Shot 1 — streamlines / pathlines

`out/01_streamlines_windAroundBuildings.png`, `out/01_streamlines_buildon.mp4`

32 pathlines: a 9×3 rake 20 m upstream, plus a 3×3×2 lattice seeded *inside the
wake* and integrated in both directions so the recirculation reads. `U` is
scattered from 383 086 VTK cells onto a 1.5 m uniform grid, RK4-integrated with
`dt = 0.75 m / |U|`, tubed in numpy with a `(4s(1−s))^0.3` taper.
Colour: **viridis**, sequential and perceptually uniform — speed is a magnitude,
and turbo (the first version) is ordered but neither uniform nor safe for
colourblind viewers.

**Honest assessment.** Export 9.4 s end to end (1.6 s to parse 53 MB of ASCII
VTK, 1.6 s occupancy, 3.0 s resample, ~3 s integration), output 330 KB.
Render 29 s at 1920×1080 / 256 samples; the 72-frame build-on 5 min 46 s at
1280×720 / 48 samples. Hand art-direction: **10 look passes**, nearly all
framing and seed placement — the single most expensive thing in the shot, and
the least transferable.

Driven from a button I would call this safe *given one written rule*: seed a
rake over the bounding box of the wall patches, add a lattice in the wake behind
them, cap at ~30–40 lines. Seeding the whole inlet gave 360 lines and a flat
carpet with no readable structure, and even 86 lines hid the buildings. Fewer,
better-placed lines beat more lines. That rule generalises but it is a rule
somebody has to write; it does not fall out of the data.

Everything else *is* derivable: camera target = bbox centre of the wall patches;
camera distance ≈ 1.35 × domain extent; colour range = 0 … P99(speed).
The build-on costs nothing: no geometry changes between frames, a single Value
node is compared against a per-vertex normalised arclength and mixed to a
Transparent BSDF.

**The solid mask is not optional, and testing it only at the start of a step is
not enough.** Without `grid.occupancy()` the pyramid hole fill invents velocity
inside the buildings and lines pass straight through. With it but testing only
the step's start point, 13 of 37 716 integration points still landed inside
solids — RK4 steps were cutting corners, entering a building and coming out the
far side. Testing the step's **end and midpoint** as well brings it to **0 of
16 868**, and `export_streamlines.py` now prints that count on every run:

    WALL CHECK: 0 of 16868 integration points land in SOLID voxels strictly
    inside the domain (0.0000%); 0 more are on the domain boundary
    WALL CHECK: 0 of those are mid-line

The mask itself is built from per-cell bounding boxes — the fluid mesh *is* the
fluid domain, so whatever it does not cover is solid. 5.3 % of the box here. It
is conservative (solids shrink by up to half a cell), which is the right way
round.

## Shot 2 — volumetric scalar

`out/02_volume_T_hotRoom.png`, `out/02_volume_T_orbit.mp4`,
hard case `out/05_volume_k_wake.png`

T resampled to a 126×64×126 OpenVDB `FloatGrid`, Principled Volume, magma ramp.

**Honest assessment.** Export 0.8 s, 4.9 MB. Render 44 s at 1920×1080 / 192
samples; the 48-frame orbit 7 min 23 s. Hand art-direction: **11 look passes**
on this shot and 7 more on the turbulent-wake companion — the most of the
three, and all of them calibration rather than composition. The *mechanics* are
the easiest of the three, exactly as predicted — no topology, no surfacing, one
`bpy.ops.object.volume_import` call. The *calibration* is the hardest thing in
the session, and it was the only genuine blocker to automation until it was
measured.

### Blackbody is wrong for this kind of CFD and is no longer the default

The interior of `hotRoom` spans 300.07 – 303.6 K; `buoyantCavity` spans
288 – 308 K. A real blackbody at 300 K emits nothing visible, so a "blackbody"
image here is a false-colour map in costume: the normalised field is remapped to
1100 – 3000 K before the Blackbody node sees it. The first version of this shot
looked like a flame jet on the floor of a room — for an HVAC reader that is the
opposite of the intended read, and in domains where CFD carries liability it is
the misleading-render problem that matters most. `blender_volume.py` now
defaults to `--mode ramp`; blackbody stays available for combustion.

### Density and emission are computed, not chosen

Beer–Lambert is exponential in path length, so the right density depends on how
much normalised field a ray actually crosses. `export_vdb.py` now measures and
stores that, per axis:

| grid | P90(∫ d·dl) along the camera axis | hand-picked density | resulting τ |
|---|---|---|---|
| `hotroom_T` (the shot that worked) | 1.67 m | 2.5 | 4.2 |
| `bcav_T` (the slab) | 1.59 m (long axis) | 8.0 | 12.7 — solid bar |
| `wab_k` (the wake) | 37.2 m | 1.2 | **44.6** — pure white |

`blender_volume.py` now reads those and sets

    density  = tau_target / P90( ∫ d·dl )            tau_target ≈ 3–4.5
    emission = R_target   / P90( ∫ d^n·dl )          R_target  ≈ 0.35–0.9

calibrated once against the `hotRoom` shot that worked. On `wab_k`, which had
defeated five hand passes, the computed numbers produced a usable image in
**one**; the eyeballed emission had been **80×** too high. This is the same
lesson the free-surface PoC paid for with its foam threshold, in a new place.
With this in the exporter I would trust the volume unattended.

### A clipped scale must declare its clipping

The first version of this shot normalised T on P1–P99, which is 300.077 –
300.368 K. The field actually runs to **303.519 K**. The bar therefore claimed
a 0.29 K spread for a 3.44 K field, everything above 300.37 K was pinned white
— and that pinned region *is* the plume. The one quantity a thermal reader
wants could not be read off the image, and the scale implied a nearly
isothermal room. Same failure mode as the blackbody read: a confident, wrong
story.

The fix is structural, not per-case prose. `blib.legend()` now takes
`clip=(lo, hi)` and `true_range`, draws an **arrowhead** past whichever end is
saturated, and prints the true min/max in the caption:

    field 300.065 to 303.519 K  -  scale clipped

All three shots pass it (Cp reads `field -2.2235 to 4.13862  -  scale
clipped`). A clipped scale can then never silently misrepresent the field, the
rule is generic across the three visualisations, and it belongs in a product's
export path rather than in a human's judgement.

### Range versus transfer, measured

The reviewer's alternative was to keep the full range and put a non-linear
transfer on the ramp instead of clipping. I built that — `blender_volume.py`
has `--transfer` (shapes colour and emission) and `--dtransfer` (shapes
density), applied through the shader so the numbers on the bar stay factual —
and rendered it: `out/02b_volume_T_hotRoom_fullrange.png`, full range 300.07 … 303.52 K, no clipping.

It does make the plume temperature readable. It also **loses the
stratification**, which is the thing an HVAC reader is there for. The reason is
arithmetic: the ambient layering spans 0.3 K, 9 % of the full range, so any
transfer strong enough to lift it off the floor of the ramp also lifts the
ambient *opacity*, and the room fills with haze that buries the plume. Swept
`transfer` from 0.5 down to 0.15 and `dtransfer` from 0.6 to 1.6; the two
features trade against each other monotonically and there is no setting that
shows both.

So the conclusion is not "range beats transfer" or the reverse — it is that one
volume image cannot carry two features three orders of magnitude apart in
extent, and the honest resolution is the clipped scale **plus** the declaration.
The hero is clipped with arrowheads and the true range in the caption; `02c.png`
is kept as the unclipped companion. Two separate grids written with different
`--pct` is also a legitimate product answer: one image per feature, each
declaring its own scale.

Two things are still judgement: the normalisation percentile (`k` needed
P88–P99.8, not P1–P99, because it is a diffuse field that fills the domain),
and the fact that the **wireframe domain box is load-bearing** — without it the
plume floats in black and reads as nothing, the same lesson the water shot
learned about drawing the tank.

## Shot 3 — surface scalar on a solid body

`out/03_surface_Cp_windAroundBuildings.png`, `out/03_surface_Cp_turntable.mp4`

Cp = p / (½U∞²) from the `buildings` patch POLYDATA, stored as a per-vertex
`FLOAT` attribute, read by a shader Attribute node, through a diverging coolwarm
ramp on the physical range −1 … +1.

**Honest assessment.** Export: **none**. Blender reads the patch VTK directly in
0.2 s — `foamToVTK` already writes every boundary patch as its own POLYDATA file
with the field on it. Render 28 s at 1920×1080 / 256 samples; the 48-frame
turntable 3 min 21 s. Hand art-direction: **6 look passes**, all of them colour
scale and camera, and both decisions turned out to be computable. This is the
one I would ship first and the one I trust most unattended.

Two rules it needs, neither of which is a generic percentile:

- **Per-field clip.** Raw Cp here runs −2.2 … **+4.1**, and Cp > 1 is impossible
  for incompressible flow — 12.4 % of the patch *area* exceeds it, which is
  under-convergence at 400 iterations on a 185k-cell snappy mesh, not a handful
  of corner points. A P2–P98 clip lets that artefact set the scale. The right
  answer for Cp is the physical fixed range ±1 (T → percentile, |U| → 0…P99).
- **Symmetric range for any diverging ramp.** A diverging ramp's white point is
  its midpoint, so an asymmetric range puts white somewhere that is not zero.
  `blib.symmetric_range()` takes `m = max(|P_lo|, |P_hi|)` and returns
  `(−m, +m)`; `blender_surface.py` applies it automatically whenever the ramp is
  in `blib.DIVERGING`, opt-out with `--symmetric 0`.

**Camera choice is a quantitative decision, not taste.** The first version
pointed at the stagnation side and read as a solid wall of crimson. Rendering
the raw mapped value and histogramming the pixels (`diag_cp.py`,
`diag_hist.py`):

| camera | median visible Cp | pinned at the clip (Cp ≥ +0.98) | Cp < −0.5 |
|---|---|---|---|
| azim 208°, elev 14° (first version) | +0.82 | **41.8 %** | 18.6 % |
| azim 243°, elev 24° (shipped) | +0.45 | **15.4 %** | 15.1 % |

So "fraction of body pixels pinned at either end of the scale" is a camera
objective a script can optimise — try a handful of azimuths, keep the one with
the least clipping. That removes the last human decision from this shot.

Rounded building edges are snappyHexMesh's surface snapping, not a shading
artefact; flat shading, no modifiers.

## Legends

All three shots now carry a generated colour bar: the ramp itself, five tick
values, field name, units, and a caption naming the case, solver, time and mesh
size. `blib.legend()` builds it from geometry **parented to the camera**, so it
sits at a fixed place in frame and renders in the same pass — no compositor, no
post-production, no font files beyond Blender's own.

Every bar also declares its own clipping: an arrowhead past any saturated end,
and the field's true min/max in the caption. Without that a clipped scale
silently misstates the field — which is exactly what the first version of the
volume shot did, claiming 0.29 K for a 3.44 K field.

This is the part that most needed to be automatic. Under shape (A) the user
runs the script themselves and under shape (B) Studio runs it headless; in
neither case is there anybody to add a colour bar afterwards. Without one these
are decoration, not engineering output.

The three also share one background, one ground material, one lighting rig and
one legend layout (`blib.studio_world()`, `blib.ground_plane()`,
`blib.three_point()`), with a fixed ramp convention: **sequential for
magnitudes, diverging-and-symmetric for signed fields.** The shared treatment is
not cosmetic — it is what makes the thing automatable at all.

## Animations

All three carry the full final treatment, legend included. An animation without
a scale is worse than a still without one: it is the artefact most likely to be
shown on its own. The legend is parented to the camera, so it holds its place
and stays legible through an orbit or a turntable without any per-frame work.

| | frames | resolution / samples | per frame | total |
|---|---|---|---|---|
| Streamline build-on | 72 | 1280×720 / 48 | 4.8 s | 5 min 46 s |
| Cp turntable | 48 | 1024×576 / 48 | 4.2 s | 3 min 21 s |
| T orbit | 48 | 1024×576 / 64 | 9.2 s | 7 min 23 s |

A volume costs roughly 2× a surface at the same settings. For the
automatability judgement: a 5-second 24 fps clip of any of these is 3–20 minutes
of GPU on one M4, unattended, with no per-frame decisions.

### The operational cost, which the timing table hides

"3–20 minutes of unattended GPU" is only true if nobody needs the machine.
Measured during this session:

- **One render at a time.** Three Blender processes on one GPU serialise
  against each other: the wall clock is the same as running them in sequence,
  but the machine becomes unusable for the person sitting at it. Load average
  hit 9.
- **Killing the shell does not kill Blender.** Blender outlives the shell that
  launched it and reparents to `launchd`, still at full speed. Two orphans
  survived here. `pkill -f blender_streamlines.py`, then confirm with
  `pgrep -f MacOS/Blender`, before relaunching into the same frame directory —
  two processes racing on the same filenames will silently mix frames from two
  runs into one video.
- A `pkill` pattern that does not match is indistinguishable from a successful
  kill. Mine was `blender.*blender_streamlines`, and the only lowercase
  "blender" in `/Applications/Blender.app/Contents/MacOS/Blender ... --python
  blender_streamlines.py` *is* `blender_streamlines.py`, so there was nothing
  left for `.*` to match. It reported success and killed nothing. Always verify
  with `pgrep`.
- **Cancelling is not free.** Killing Blender mid-render triggers macOS's
  crash-diagnostic chain: `ReportCrash`, `spindump` and `coresymbolicationd`
  then burn 60–100 % CPU for upwards of ten minutes, and `spindump` ignores
  SIGTERM from an unprivileged process. An abandoned render costs more than the
  frames it wasted.

For shape (B) — Studio driving a local Blender headless — this is the part that
needs design, not the rendering: one job at a time, a process handle rather than
a shell, a kill that is verified, and a UI that tells the user the machine will
be busy.

### Can a turntable honestly use one fixed clip?

Measured, not assumed. `diag_clip_sweep.py` renders the raw mapped Cp at 48
azimuths and counts the fraction of body pixels pinned at either end of the
fixed ±1 scale:

| | pinned at either end |
|---|---|
| best azimuth (326°, downstream quarter) | **10.5 %** |
| the still's azimuth (243°) | 28.3 % (14.4 % high, 13.9 % low) |
| worst azimuth (183°, straight upstream) | **48.9 %** |
| mean over the turn | 23.6 % |

So yes, the stagnation side reads saturated for roughly a third of the turn, and
no single azimuth-independent clip avoids it. The low end is pinned 10–14 % at
*every* angle, nearly independent of camera — that is separated flow genuinely
below Cp = −1, not a scale artefact.

The conclusion is **keep the fixed physical clip**: ±1 is a constant of the
quantity, and a clip that moved with the camera would make the same colour mean
different pressures at different moments of the same clip, which is worse.
What makes it honest is the arrowhead and the true range in the caption, which
are on every frame. The "minimise pinned pixels" camera objective is right for
choosing a *still*; it cannot be applied to a turn.

### Does the build-on pop?

That was the defect that started this line of work on the water pipeline, so it
is measured rather than eyeballed. `diag_pop.py` counts saturated (tube) pixels
per frame across all 72:

    per-frame growth: mean 2100  median 2098  max 4413  min -1
    largest jump 2.10x the median, at frame 11
    frames where the count decreases: 0
    frames growing >4x median (a pop): []

Monotone, no line appears or disappears. But looking at the frames rather than
only the statistic turned up **two** real faults the pop metric could not see.

**1. Every line grew from its own seed.** Driven by per-line arclength, the
wake-lattice lines begin in open air mid-frame instead of sweeping in with the
flow. Fixed with `--growaxis x`, which drives the build-on from normalised
streamwise position, so one front moves downstream. Physically the right
choice, and free — still one Value node against one per-vertex attribute.

**2. A solid black blob on the ground, in every frame.** It looked like a
shadow or a hole. Measured instead of guessed: shrinking the tube radius to
0.0005 made it vanish and the ground read its normal 0.232, so it was tube
geometry. The cause is that a build-on hides un-grown tube behind a Transparent
BSDF, and where a coiled recirculating line stacks many tube walls along one
ray, the ray exceeds `cycles.transparent_max_bounces` — **and Cycles then
returns black.** Not a shading bug, an exhausted ray budget that looks exactly
like geometry. 16 was the default and was not enough; at 128 the patch reads
0.2307 against the 0.232 control.

This one only exists in the animation. The still has everything grown, so
nothing is transparent and the blob never appears — which is precisely why it
survived to this point. Any build-on, fade or cutaway driven by a Transparent
BSDF needs the bounce limit raised; it belongs in the scene-builder defaults,
not in a per-case fix.

## Is OpenVDB the right interchange format?

**For volumes, yes, with one caveat that changes the architecture.**

What is good: one `openvdb.write()` call; 126×64×126 → 4.9 MB; Blender imports
it natively with no addon; Houdini, Maya, Unreal, Omniverse and ParaView all
read it. Sparse storage means a tight normalisation clip also shrinks the file.

The caveat: **there is no usable OpenVDB binding for Node.** The binding used
here is the one bundled inside Blender — and note it is imported as `openvdb`,
not `pyopenvdb`; the module was renamed. There is no maintained npm package and
no prebuilt Python wheel for macOS arm64 either, so a `core/` module written in
TypeScript cannot produce a `.vdb` without bundling a native library.

The way out keeps Studio free of the dependency: **Studio emits a raw float
grid** (`grid.bin` + `grid.json` with dims, voxel size, origin, field name,
percentiles and path integrals) **and the generated Blender script converts it
to a VDB on the way in**, since Blender always has `openvdb`. A user who opens
the export in Houdini instead gets the same raw grid plus a six-line converter.
A `.vdb` can be written alongside *if* Blender is present, as shape (B) would
have it.

For the other two visualisations VDB is simply the wrong tool, and the
recommendation that "one export serves many tools" does not survive contact:
**three visualisations need three formats.**

## What a `core/` export module would have to emit

Common to every export: `scene.json` (bounds, up-axis, length unit, field name
and units, measured percentiles **and path integrals**, suggested camera,
suggested colour range, legend caption text), a generated `scene.py`, and a
`README` with the one-line Blender command. The `.py` is the deliverable under
shape (A); under shape (B) Studio runs the same script itself.

| Visualisation | Payload | Format | Size here |
|---|---|---|---|
| Streamlines | per-vertex position + speed + normalised arclength, plus line offsets | binary blob + json manifest, tubed in the script. USD `BasisCurves` + primvars as the portable secondary; glTF has no first-class polyline-with-attributes | 330 KB for 32 lines |
| Volume | normalised `density` grid + raw field grid + validity mask + path integrals | raw float grid + json, converted to `.vdb` in-script | 4.9 MB |
| Surface | boundary-patch triangles + one per-vertex scalar | PLY with a named scalar property (ParaView and MeshLab read it) or glTF with a custom `_FIELD` attribute. Studio can also just copy the `foamToVTK` patch file — it already *is* a valid interchange file | 2.5 MB raw patch |

Plus, for all three, **the solid geometry**: the wall patches as a plain mesh.
Every one of these shots needs it. And for all three, the **legend data** —
range, units, field name, case caption — because the script has to draw the bar.

## Verdict on "could a button do this"

"Worked" is not the bar. The bar is "would survive being generated unattended".

| | unattended? | the decisions a human was making, and how each is removed |
|---|---|---|
| Surface scalar | **yes** | per-field clip table (Cp → ±1, T → percentile, \|U\| → 0…P99); symmetric range forced for diverging ramps; for a *still*, camera chosen by minimising the fraction of pixels pinned at the clip (for a turntable there is no such choice — see the azimuth sweep); legend generated |
| Streamlines | **yes, with a seeding rule** | seed a rake over the wall patches' bbox plus a wake lattice, cap ~35 lines; sequential ramp by convention; wall-penetration self-check in the exporter; legend generated |
| Volume | **yes, now that density and emission are computed** | density and emission from measured path integrals; ramp not blackbody unless the field really is a flame temperature; domain box always drawn; legend generated **with clip arrowheads and the true min/max**. Remaining judgement: the normalisation percentile, which decides *which feature* the image is about |

Ranked by impact per unit of engineering: **surface scalar, then streamlines,
then volume.** Surface scalar is nearly free — `foamToVTK` already writes the
data in a directly usable form and the shot needs no resampling at all. The
hand-tuning each one cost here, which is the best proxy for how much judgement
an exporter has to replace: 6 passes for the surface, 10 for the streamlines,
11 (plus 7 on the companion) for the volume.

None of that is the limiting factor for shape (B), though. The limiting factor
is process management — one job at a time, a verified kill, and a machine the
user can still work on. See "The operational cost" above.

## What the review changed

Acted on:

- **Symmetric range for diverging ramps** — added `blib.symmetric_range()` and
  made it the default whenever the ramp is diverging. (The shipped Cp images
  already used a symmetric ±1 clip, so this changed no picture; it closed a real
  hole in the default path.)
- **Blackbody is no longer the default** for volumes. The "room on fire" read
  was correct and is the kind of mistake that matters most in liability domains.
- **Legends on all three**, generated by the scene builder.
- **One shared treatment** across the three shots.
- **Turbo → viridis** for speed.
- **Fewer streamlines, seeded where the physics is** — 86 → 32, with a wake
  lattice integrated in both directions.
- **Volume composition** — three-quarter camera, and a density that makes the
  stratification legible rather than a nearly edge-on view of a dark room.
- **Wall-penetration check** — and it found a **real bug**: the solid test ran
  only at the start of each RK4 step, so steps were cutting building corners.
  13 of 37 716 points were inside solids mid-line. Fixed by testing the step's
  end and midpoint; now 0, and the check runs on every export.

Second round:

- **The volume legend understated the field by 12×** — caught, and correct.
  P1–P99 discarded the plume, which is the signal. Fixed structurally with clip
  arrowheads and the true range in the caption, applied to all three shots.
- **"Full range plus a non-linear transfer instead of clipping"** — built it
  (`--transfer` / `--dtransfer`), rendered it, and measured the trade. It
  recovers the plume temperature and loses the stratification; no setting shows
  both, because the two features differ by an order of magnitude in extent. Kept
  as `out/02b_volume_T_hotRoom_fullrange.png` alongside the clipped hero rather than replacing it.

Third round — "check the animations rather than assuming":

- **Does the build-on pop?** No: growth is monotone, zero frames where the tube
  pixel count falls. But looking at the frames instead of only the statistic
  found two things the statistic could not see — every line growing from its own
  seed (fixed with `--growaxis x`) and the **transparent-bounce black blob**,
  which is the best find of the whole session and is written up under "Does the
  build-on pop?" above.
- **Can a turntable use one fixed clip?** Swept 48 azimuths: 10.5 % – 48.9 %
  of body pixels pinned, mean 23.6 %. Yes, keep the fixed physical clip, because
  a clip that moved with the camera would make one colour mean different
  pressures at different moments of the same clip.
- **The operational cost** — three Blender processes on one GPU, orphaned
  renders surviving a killed shell, a `pkill` pattern that matched nothing and
  reported success, and macOS's crash-diagnostic chain burning CPU for ten
  minutes after a cancel. All of it under "The operational cost" above. This is
  the part of shape (B) that actually needs designing.

Measured and *not* supported:

- **"The Cp range is off-centre and too narrow."** It was already symmetric at
  the physical ±1. Rendering the raw mapped value and histogramming the pixels
  showed the real cause was the **camera**: it pointed at the stagnation side,
  so 41.8 % of body pixels were legitimately pinned at Cp ≈ +1. The fix was a
  camera, not a range — and the diagnostic is now a reusable tool.
- **"The building at back right has no field variation — check for a dropped
  patch."** Checked. It is one patch, nothing is dropped. That block carries
  Cp from −1.57 to +2.21 with an area-weighted standard deviation of 0.48; on
  the faces visible from that camera its area-mean is +0.02, because it is the
  sheltered downwind block. White was the correct answer.

## Blender 5.2 API notes (new since the earlier PoC)

- **Principled Volume's attribute slots are STRING sockets now, not node
  properties.** `pv.density_attribute = "density"` raises `AttributeError`;
  it is `pv.inputs["Density Attribute"].default_value = "density"`. Same for
  Color Attribute and Temperature Attribute.
- **The OpenVDB module is `openvdb`, not `pyopenvdb`.** Grid transforms are
  settable (`grid.transform = openvdb.createLinearTransform(voxelSize=r)`) and
  `copyFromArray` takes a plain `(nx,ny,nz)` float32 array. VDB index space
  starts at 0, so the case origin goes on the object's `location`.
- Legend objects parented to the camera need
  `obj.matrix_parent_inverse.identity()`, after which `obj.location` is in
  camera-local space; the frame half-width at distance `d` is
  `d·tan(cam.data.angle/2)`.
- `bpy.types.Material.use_nodes` is deprecated and will go in Blender 6.0.
- **`cycles.transparent_max_bounces` defaults to 16 and that is too low for a
  build-on.** Stacked Transparent BSDFs past the limit render black, not
  transparent. 128 here.
- Carried over and still true: `prefs.refresh_devices()` before reading
  `prefs.devices` or Cycles silently renders on the CPU; disable the CPU device
  when a GPU is present; `Subsurface Radius` ships as the skin preset
  `(1.0, 0.2, 0.1)` and must be set to `(1,1,1)`; AgX desaturates false colour,
  so `view_transform = "Standard"`; never hold a colour-ramp element index
  across a `.new()`.

## Physics caveats

- `windAroundBuildings` is 400 SIMPLE iterations on a 185k-cell snappy mesh.
  Converged enough for a picture, not for a report; 12.4 % of the patch area
  reading Cp > 1 is the tell.
- `hotRoom` is a *transient* run stopped at 400 s, not a steady state. The plume
  is still developing and would wander if it ran on.
- Streamlines are integrated through a resampled uniform grid, not the original
  mesh. The 1.5 m voxel is finer than the background cells (14 m) and coarser
  than the refined region, so near-wall detail is smoothed. Fine for a picture;
  do not measure off it.
- Tube radius is constant along a line except for the end taper. It encodes
  nothing. Colour is the only channel carrying data.
