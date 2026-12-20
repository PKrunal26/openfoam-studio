# Blender render experiments 3 — Eevee, vortex street, Taylor–Green, Rayleigh–Bénard

Companion to `README.md` (batch 2: streamlines, volume, surface scalar).
Everything here is in the same scratchpad and nothing in the repo was touched.

## Deliverables

| file | what | cost |
|---|---|---|
| `out/01_vortex_street.png` | von Karman street, Re=150, tracers over vorticity | 0.9 s |
| `out/01_vortex_street_loop.mp4` | seamless 6-period loop, 180 frames @30 fps | 74 s |
| `out/02_rayleigh_benard.png` | convection cells, Ra=2.6e5 | 0.6 s |
| `out/02_rayleigh_benard.mp4` | 96 frames @24 fps, t = 16.2-40 s | 59 s |
| `out/engine/cmp_surface.png` | Cycles vs Eevee, surface scalar | - |
| `out/engine/cmp_streamlines.png` | Cycles vs Eevee shadows on/off | - |
| `out/engine/cmp_volume.png` | Cycles vs Eevee, volume | - |
| `out/engine/cmp_surface_sr.png` | the shadow-ray ladder, 4/8/16 vs Cycles | - |

New scripts: `export_tracers.py`, `blender_tracers.py`, `grid2.py`,
`export_vdb_box.py`, `mkfield.py`, `period.py`, `imgdiff.py`, `engine_test*.sh`,
`eevee_diag.sh`. Changed: `blib.py` (Eevee, VORT ramp, font clamp),
`blender_volume.py` (diverging fields, VDB sequences).

---

## Measurement first — Eevee versus Cycles

The question that governs the rest of the batch: a 10 s clip at 24 fps is 240
frames, so a second per frame is four minutes of machine and ten seconds per
frame is forty. Eevee is a rasteriser and should be far cheaper. Measured
rather than assumed, on the two shots already delivered, same `.blend` build,
same lights, same legend, same camera.

### Per-frame wall clock, M4 / Metal

Timings are the `bpy.ops.render.render` call only, steady state. The **first**
frame of any Eevee run carries 0.4–1.4 s of shader compilation, which is why
these were taken over three frames and the first discarded — a single-frame
comparison overstates Eevee's cost by up to 2×, and on the volume shot it
overstated it by 2.4×.

| shot | resolution | Cycles 48 spp | Eevee, as configured | Eevee, tuned | speed-up |
|---|---|---|---|---|---|
| Surface Cp on buildings | 1024×576 | **4.4 s** | 1.1 s (speckled) | **1.4 s** (16 shadow rays) | **3.1×** |
| Streamline tubes | 1280×720 | **5.5 s** | 5.0 s | **0.41 s** (shadows off) | **13×** |
| Volume T, hotRoom | 1024×576 | **11.4 s** | — | **1.0 s** | **11×** |

### What Eevee actually costs in quality

Pixel differences against the Cycles frame, measured with `imgdiff.py` (which
runs inside Blender because that is where numpy lives):

| shot | mean abs RGB | pixels >0.05 | pixels >0.20 | luma shift |
|---|---|---|---|---|
| Surface | 0.036 | 18.3% | 1.2% | −0.034 |
| Streamlines, Eevee shadows on | 0.023 | 12.3% | 0.9% | −0.024 |
| Streamlines, Eevee shadows off | 0.020 | **8.7%** | 0.9% | −0.015 |
| Volume | 0.035 | 46.5% | **0.0%** | −0.030 |

Three things in that table are worth more than the headline speed-up.

**Eevee renders everything slightly darker** — 0.015 to 0.034 of luminance,
consistently, in every shot. That is an ambient-light difference, not noise.
It does not move a single mapped colour: the Cp ramp, the tick values and the
legend are pixel-identical, because they are emissive and unlit. So the
quantitative content of these images is engine-independent and only the
lighting around it shifts. For an engineering deliverable that is the right
place for the error to land.

**The volume differs on 46% of pixels but on none by more than 0.2.** A
near-uniform small offset across a large soft gradient. Visually the plume,
the stratification and the clipped-scale arrowheads all read the same.

**Turning Eevee's shadows OFF made the streamline frame *closer* to Cycles**,
not further — 8.7% of pixels against 12.3%. Eevee spent 4.3 s per frame on a
shadow pass whose result was less accurate than having no shadows at all, in a
scene of emissive tubes over a dark ground.

### Two failure modes, and the one that matters

**Eevee speckles on shadowed surfaces.** Clearly visible on the courtyard and
the shaded faces in the Cp shot. The instinct is to raise samples. Measured
instead:

| Eevee setting | per frame | speckle |
|---|---|---|
| 48 TAA samples | 1.37 s | heavy |
| 128 TAA | 2.51 s | reduced, still visible |
| 256 TAA | 4.73 s | clean — **and as slow as Cycles** |
| 48 TAA, raytracing off | 0.88 s | **unchanged** — so it is not GI noise |
| 48 TAA, `shadow_ray_count` 4 | 1.48 s | much reduced |
| 48 TAA, `shadow_ray_count` 8 | 1.48 s | nearly clean |
| 48 TAA, `shadow_ray_count` **16** | **1.41 s** | **clean** |

The noise is soft-shadow sampling, not global illumination, and raising
`shadow_ray_count` fixes it **for free** — 16 rays cost less than 2 did, inside
timing noise, while 256 TAA samples cost 3.4× and throw away the whole reason
to use Eevee. A product that renders unattended has to know this, because the
obvious knob is the wrong one.

**Eevee's shadow pass is pathological for thin-tube geometry.** The streamline
bundle is ~1 M thin triangles across 32 tubes, and Eevee rasterises one shadow
map per light:

| streamline scene | per frame |
|---|---|
| Cycles 48 spp | 5.5 s |
| Eevee, shadows on, 16 rays | 6.4 s — *slower than Cycles* |
| Eevee, shadows on, 2 rays | 5.0 s |
| Eevee, tubes excluded from casting, 2 rays | 2.7 s |
| Eevee, shadows off | **0.41 s** |

So for this shot the shadows cost 92% of the frame and, as the table above
shows, buy a *worse* match to Cycles. Excluding the tubes from shadow casting
(`object.visible_shadow = False`) recovers half of it while keeping the
buildings' cast shadows; turning shadows off entirely recovers all of it.

### Verdict

**Eevee for this batch, with a per-shot shadow rule.** The peer expectation —
that everything except water survives Eevee — holds, and the volume, which
looked like the risky one because Eevee marches volumes in screen space, was
the biggest win of the three at 11×. But "use Eevee" is not the finding. The
finding is that Eevee's cost is almost entirely its shadow pass, and the right
setting is a property of the subject:

- **Lit solid geometry** (surface scalars, bodies): shadows on,
  `shadow_ray_count = 16`. 3× faster than Cycles, visually equivalent.
- **Emissive subjects over dark ground** (streamlines, tracers, Q isosurfaces
  lit by emission): shadows off. 13× faster, and a closer match to Cycles.
- **Volumes**: Eevee as-is. 11× faster. `volumetric_samples` is not binding —
  96 and 256 produced images differing by 0.0002 mean RGB.

A Studio button can decide this from what it is drawing, which is the test
that matters. It cannot decide it from a quality slider.

Defaults now in `blib.setup_eevee`; every script takes `--engine eevee`, and
`OFS_EEVEE_SHADOWS`, `OFS_EEVEE_SHADOWRAYS`, `OFS_EEVEE_RT`,
`OFS_EEVEE_VOLSAMP` exist so the costs can be re-measured without editing a
call site.

Images: `out/engine/cmp_surface.png`, `cmp_streamlines.png`, `cmp_volume.png`,
`cmp_surface_sr.png` (the shadow-ray ladder).

---

## Case 1 — von Kármán vortex street

`incompressibleFluid/cylinder`, the OpenFOAM 13 tutorial, re-pointed. It ships
at Re = 1 and steady-state, and its own README says how to make it transient;
all that was needed was `Uinlet 2.25` (Re = U·D/ν = 150), `ddtSchemes/default
backward`, and an initial transverse velocity to break the symmetry. The mesh
is `blockMesh` + `mirrorMesh`, 14,860 cells, no snappyHexMesh.

**Cost.** Mesh 2 s. Spin-up to t = 0.04 s (16 shedding periods) 430 s. One more
period at 30 writes, 30 s. The tutorial's `PCG`/`DIC` pressure solver needed
~140 iterations per solve on this graded 200-diameter domain and projected to
**40 minutes**; `GAMG`/`GaussSeidel` on the identical case took 7 minutes.
That was the single biggest saving in the batch and it is a one-line change.

**The period, from the lift signal.** `forceCoeffsIncompressible` writes Cl
every time step. Three independent estimates on the last 8 periods:

| method | T (s) |
|---|---|
| FFT peak, parabolic interpolation on the log spectrum | 2.45922e-3 |
| mean interval between upward zero crossings (8 periods) | 2.46132e-3 ± 1.0e-5 |
| first autocorrelation peak | 2.45390e-3 |

**St = f·D/U = 0.1807**, against about 0.183 in the literature at Re = 150 —
1.2% low, which is what a 14,860-cell mesh should give. The zero-crossing
figure was used. Quoting three methods is not decoration: a loop cut on the
wrong period shows a jump, and one estimate gives nothing to disagree with.

**Writes have to land on exact times.** `writeControl runTime` with
`adjustTimeStep yes` writes at the first step *past* each multiple, so the 30
writes came out with **61% jitter** in spacing — a visible stutter and a
broken loop. `writeControl adjustableRunTime` shortens the step to land on the
write time exactly: jitter fell to **0.12%** and 30 writes spanned 2.4614e-3 s
against a period of 2.4613e-3 s.

**How the loop is made seamless.** The *field* is periodic; tracers are not,
because they translate downstream and leave. So they are made periodic by
construction: every tracer has a fixed seed point and a fixed birth phase,
lives exactly `loop` frames (6 field periods here), and at age 0 is put back
on its seed. Frame *f* and frame *f+loop* then hold the same tracers at the
same ages in the same field. The advection runs for 2·loop frames and the
second half is written, so every tracer has lived a full life.

Measured rather than asserted, twice:

- in the data: max tracer displacement across the wrap = **4.7e-10 m**, which
  is float32 round-off on a 19 mm frame;
- in the pixels: the wrap step (frame 179 → 0) changes **0.0379** of mean RGB,
  against **0.0375–0.0382** for ordinary consecutive frames. The seam is
  indistinguishable from any other step.

**Presentation.** The case is 2D, so it is shown as a flat emissive plane of
vorticity seen square-on through a 180 mm lens, with the tracers as comets a
hair in front. Extruding the slab and lighting it in 3D would add a reading of
depth the data does not have and tilt the most recognisable image in fluid
dynamics off its familiar axis.

**Two things that had to be fixed, both generic:**

*Do not difference the render grid.* The first attempt computed vorticity as
`∂v/∂x − ∂u/∂y` on the resampled grid and drew **a lattice of the mesh across
the whole frame**. The render grid is ~10× finer than the mesh out in the
wake, so the scatter leaves plateaus, and differencing plateaus turns every
step into a line. Two changes: the pyramid hole-fill now upsamples
**bilinearly** instead of nearest (nearest is what creates the plateaus at
all), and the vorticity comes from `foamPostProcess -func vorticity`, computed
by the solver on its own cells. There is no derivative information at the
render spacing to recover, and pretending otherwise draws the mesh.

*A diverging ramp with a white centre is wrong for an emissive field.*
`coolwarm` turns a mostly-irrotational frame into a white page. Added `VORT`:
dark at zero, blue one way, orange the other, so an irrotational region emits
nothing and the two signs separate by hue.

**Pass counts: 2 exploratory renders at 480p-equivalent, 5 look passes.** The
look passes were: too-thick tubes and a white background; the mesh lattice;
the legend missing entirely; the legend six times too large; final.

**Would it survive an unattended button?** Yes, with one caveat that is worth
stating plainly. Everything in the chain is already decided by a measurement:
the period from the lift trace, the clip from a percentile, the density of the
tracer seeding from a parameter, the loop length from the period. What a
button cannot do is *know that the case sheds*. The whole shot presupposes a
periodic signal, so the honest product shape is "offer a seamless loop when
the lift trace has a dominant frequency with a clean autocorrelation peak, and
fall back to a plain clip when it does not" — and the autocorrelation peak
height (0.896 here) is the number to threshold on.

**Deliverables:** `out/01_vortex_street.png`, `out/01_vortex_street_loop.mp4`
(180 frames, 30 fps, 74 s to render — **0.41 s/frame** at 1600×1000 in Eevee).

## Case 2 — Rayleigh–Bénard convection

Built from `fluid/hotRoomBoussinesq`: a 0.30 × 0.10 × 0.05 m layer, periodic
in both horizontal directions so no side wall pins the cells, hot plate 305 K
below, cold plate 295 K above, laminar. **Ra = gβΔT·H³/(να) = 2.6e5** — well
clear of the 1708 onset and well short of needing a turbulence model.
120 × 40 × 24 = 115,200 cells.

**Cost.** blockMesh 1 s, `checkMesh` clean with matched cyclics. Solve to
t = 40 s: **9 minutes**. VDB export of 96 frames: **0.5 s** (see below).

**Three things this case taught that the earlier batch did not:**

**`#codeStream` does not work in `microfluidica/openfoam:13`.** The documented
way to set an analytic initial condition fails at compile time —

    /case/rb/0/T/#codeStream:20:18: fatal error: fvCFD.H: No such file or directory

The image ships `src/` but not the headers. (`#calc` still works: its template
needs no OpenFOAM headers, which is why `blockMeshDict` arithmetic is fine.)
The workaround — `mkfield.py` — writes the field from outside:
`foamPostProcess -func writeCellCentres` emits `0/C` **in the solver's own
cell order**, so a field written in that order lines up with no assumption
about how blockMesh numbers anything. This matters for any Studio feature that
wants a non-uniform initial condition on this image.

**foamToVTK is the wrong link for a box mesh.** 160 ASCII writes of this case
would have been about **2.4 GB** and would have re-meshed an unchanging mesh
160 times. `export_vdb_box.py` reads the binary time directories directly —
8 bytes per cell — and wrote 96 VDBs in **0.5 s**. It is safe because the cell
order is *checked* on every run against `0/C`, not assumed; the check prints
its worst mismatch (3.3e-8 m against a 2.5e-6 m tolerance here) and the script
refuses to reshape if it fails.

**A diverging field needs opacity from the deviation, not the value.** T is
diverging about 300 K, so the normalised value is 0.5 where nothing is
happening. Driving Principled Volume's density with it fogged the entire box
uniformly and hid the structure. The shader now takes **colour from the signed
value and opacity from |2u−1|**, and the path-integral calibration integrates
the same quantity the shader will, or the measured density is for the wrong
field. One consequence for honesty: in diverging mode the colour ramp reads
the raw value, so the legend's tick values must stay **linear** — passing the
opacity transfer into the legend made the ticks non-linear and misstated where
each colour sat.

**The normalisation range is computed once over all 96 frames**, not per
frame. A per-frame range is the animated version of the clipped-scale problem:
the bar would be a factual claim that changes while the field does.

**Pass counts: 3 look passes, all at 700×440.** Washed-out `coolwarm`;
non-linear ticks plus too much fog; final. No full-resolution iteration.

**Would it survive an unattended button?** Yes, and more easily than the
vortex street, because nothing about it depends on recognising a regime. The
one judgement left is the ramp, and that follows from a property the exporter
already knows: whether the field straddles a physically meaningful midpoint.
It has no natural loop — convection drifts and never repeats — so it is a
clip, not a loop, which is the honest presentation.

**Deliverables:** `out/02_rayleigh_benard.png`,
`out/02_rayleigh_benard.mp4` (96 frames, 24 fps).

## Case 3 — Taylor–Green vortex: not attempted, and why

Dropped on budget, deliberately, rather than half-built. The solve is the
cheap part: a periodic 64³ box is about 262k cells and ~400 steps, and
`mkfield.py` (written for case 2) can already write the analytic initial
condition without `#codeStream`, which was the risk I expected. No OpenFOAM 13
tutorial ships a Taylor–Green case — checked, not assumed.

The expensive part is the Q-criterion isosurface, and the estimate comes from
the repo's own `scripts/blender/vof/preprocess_surface2.py`, which solves the
same problem for a water surface. Its header documents three defects that all
had to be measured frame by frame: stray components popping in and out (1 at
t = 0.26 rising to 62 at t = 0.62, 57 of them under 50 vertices), plateau
sheets flipping between frames where the coarse fill left values sitting
exactly on the isolevel, and motion too fast for frame interpolation. A Q
isosurface has every one of those problems and worse — Q has no bounded range
to pick a level from, so the level itself has to come from a percentile, and
turbulent breakdown produces far more small components than a water surface
does. It also needs `scipy` and `scikit-image`, which Blender's bundled Python
does not have, so it needs a virtual environment as well.

That is a pipeline, not a look pass, and the only way to tell whether it is
stable is to look at every frame — exactly the thing the budget says not to
spend on. **Two finished cases beat three abandoned ones**, so it stops here.
If it is picked up later, the order is: solve first (cheap, can run
unattended), then reuse `preprocess_surface2.py`'s component culling and
field-space subframe blending with a percentile-derived level, and budget for
the per-frame stability check from the start.

## Things that bit, that any millimetre-scale case will hit

**Blender silently clamps font size at 1e-4.** The legend sizes its text as a
fraction of the camera frame. On a 19 mm case that came out at 1.6e-5, Blender
clamped it to 1e-4 **without an error**, and every label rendered six times
too large, overlapping the picture. Object *scale* is not clamped, so `_text`
now takes the shortfall there. Any case measured in millimetres hits this, and
nothing warns you.

**Blender's default near clip is 0.1 m.** The same 19 mm case puts the camera
0.098 m away, so with the default `clip_start` the entire scene rendered black
— a correct, empty frame. And the camera-parented legend sits at a fixed
distance in front of the camera, which has to be inside the clip range too.
Both are now set from the camera distance.

**`runTimeModifiable` is the cancel button, and it is clean.** A 40-minute run
was stopped by editing `stopAt` to `noWriteNow` in the case's own
`controlDict` while it ran; the solver finished its step and exited `End` with
the case intact. No signal, no kill, no half-written time directory. For a
product that has to let a user stop a solve, this is the mechanism — and it
costs nothing, unlike killing a renderer, which on macOS sets off ten minutes
of `ReportCrash` and `spindump`.

**Legend text does not occlude; the legend bar does.** Corrected after review
— my first reading of this was wrong and is worth recording as a wrong turn.
I saw tracers drawn over the legend in a Cycles frame and not in an Eevee one,
measured the depths (legend 0.0042 m, tracers 0.0839 m in camera space, so the
legend is twenty times nearer), found moving the legend to 0.029 m changed
nothing, and filed it as an unexplained engine difference.

It is not an engine difference. The delivered **Eevee** still has tracers
across the label and the tick numbers too; the Eevee crop I compared happened
to fall in a band the seeding had left sparse. Cropping the delivered frame
shows what is actually going on: the dashes cross the *text* and stop dead at
the *colour bar* and the *arrowhead*. The bar and the arrowhead are meshes.
The text objects are FONT curves — and they are emitting without occluding.

So the rule is `blib.legend()`'s, not Cycles': **generated text cannot be
relied on to hide what is behind it.** The fix is a backing plate — an opaque
quad behind the whole legend block, sized from the same frame fractions the
bar already uses — which removes the problem whatever its cause and is a
generic improvement to every shot that carries a legend. Not done here; the
batch stopped on budget first.

The method failure is the one worth remembering: a single crop of a frame with
non-uniform content is not a control. I compared one region of one frame and
concluded something about two renderers.

## Review: what to fix when this resumes

Reviewed after delivery; none of it acted on, because the budget window ran
out first. In priority order:

1. **The tracers bury their subject.** The white dashes form a curtain across
   the whole frame and the vortex street reads *through* them rather than
   being the subject. Same failure as the 86 streamlines in the previous
   batch, in new clothes. Cut the count hard and shorten the trail; a
   side-by-side at a quarter of the seed count, one frame each, decides it
   cheaply. Note that `--seedbias 0.62` is already in the delivered frame, so
   placement alone is not the remaining lever — count and trail length are.
2. **The tracers are full white and encode nothing**, while being the
   brightest thing in the frame. Either dim them, or give brightness a
   meaning — speed on the same ramp the field uses.
3. **The legend backing plate**, above. Generic to `blib.legend()`.

In motion some of (1) and (2) forgive themselves, because dashes that move
read as flow where dashes that sit read as noise. The still gets no such
forgiveness and the still is a deliverable.


## Where this batch stopped

Two cases finished, one dropped with its reasons. The Eevee measurement that
opened the batch is what made the rest affordable: every frame here was
rendered in Eevee, at 0.41 s and 0.61 s per frame against roughly 5 s and 11 s
for the same shots in Cycles. Total GPU for all 276 delivered frames: **133
seconds**. The look passes, not the renders, remain the expensive part — 5 on
the vortex street and 3 on the convection, against 6/10/11 in the previous
batch, with all of the convection passes at 700×440.

---

# Round 4 — after review

The review was right that batch 2 did not compose, and right on most
specifics.  Every claim was measured before acting; three of them turned out
to have a different cause from the one proposed, recorded below each.

## Vortex street

**(a)+(b) staircase and flat cuts: real, but the cause was the MESH.**  The
render grid was 420 wide (≈4.7 px per grid cell), and the exported field had
no holes at all (0.0 % exact zeros inside the fluid), so neither "nearest
neighbour" nor "the box is short" was it.  Measuring cell size in screen
pixels did it: the tutorial's wake block has 25 cells over 16 D with grading
2.6, i.e. **44–69 px wide × 18–25 px tall** on the 1600 px frame (median 3 px
near the body).  The scatter + pyramid fill then made plateaus of those cells
and filled between them in 16-cell blocks — rectangles and straight vertical
edges that were neither the mesh nor the flow.

Two fixes, both needed:

* `cases/vks2`: the same case with the wake block at 80 cells, grading 1.3
  (20,910 cells, 1.41×; checkMesh OK).  The coarse solution was mapped onto it
  (`mapFields -consistent`) so there was no spin-up: Cl amplitude was
  0.4435 / 0.4431 / 0.4432 / 0.4434 over the four periods after mapping.
  **St went from 0.1807 to 0.1825** (literature 0.183): the refinement
  improved the physics, not just the picture.  T = 2.43576e-3 s (zero
  crossings, ±1.7e-6), written at T/30 with `adjustableRunTime`.
* `grid2.mesh_raster` / `mesh_gather`: every render pixel finds its own mesh
  cell and inverts that cell's bilinear map, then interpolates the solver's
  POINT values.  Reproduces a linear field to 1.2e-7 (float32); covers 99.66 %
  of the box, the 0.34 % being the cylinder (π·0.5²/(19.5×12) = 0.34 %), so
  the body needs no mask.  The render grid is now 1600 wide (1.23 px per
  sample in view).

**Field periodicity, measured:** writes 0.0125036 and 0.0149393 are exactly T
apart; |U(t+T) − U(t)| rms = 9.6e-3 m/s = 0.4 % of U∞, which is 16 % of one
frame-to-frame step.  The field seam is smaller than any step inside the loop.

**A bug the review did not see: the tracers were one frame ahead of the
field.**  RK2 advects across frame f, so the stored positions are at f+1, and
they were drawn over field frame f — 12° of shedding phase, ~19 px.  Now the
npz carries `lag=1` and the renderer draws W[(g+1) % period].

**(c) tracers.**  400 (was 1500), 80 % seeded within ±0.7 D of the centreline
(the streamlines that pass through the shear layers), 20 % across the span.
Brightness is the |ω| under each tail point, sampled at the frame's own
field: floor 5 %, full at 0.6 × the colour clip.  Freestream tracers sit at
|ω| ≈ 144 1/s, wake tracers P90 ≈ 1900, so the free stream is a faint drift and
the vortices are lit.  Trail 6 frames (was 9).

**(d) ramp.**  Measured: the old VORT ran to L* 89.9 on the positive arm and
81.3 on the negative; at the quarter points 67.9 vs 57.4.  Worst arm
mismatch 10.47 L*.  New VORT: 9 stops, both arms linear in |s| from L* 4 to
80, **mismatch 0.02 L*** (`blib.ramp_lightness`).

**Clip, from measurement:** |ω| core peaks in the 3–12 D wake have median
4299 1/s over the period; P99 of |ω| over the box is 4055.  Clip at P99: the
near-body cores saturate (arrowheads declare it, caption prints the true
−61765 … 60958), far-wake cores still reach ~70 % of the ramp.

**(e) body.**  The disc is the cylinder wall patch's own polygon (the
64-gon of nominal diameter left a dotted ring of background between two
polygons), with a rim band lit from the upper left.

**(f) legend plate**, generic in `blib.legend(plate=True)`: an opaque panel
sized from the evaluated bounds of every legend object.  **(g)** `headline=`
puts "St = 0.1825 from the lift signal — published 0.183" above everything
else in the block.

**Result:** `out/r4/01_vortex_street.png`, `out/r4/01_vortex_street_loop.mp4`
(180 frames = 6 periods, 0.97 s/frame Eevee, 2.9 min).  Pixel seam: mean
|Δ| 4.35 at the wrap against 4.25–4.38 for ordinary steps.  Solve cost of the
refinement: 6 min mapped spin-up + 1.3 min for the written period.

## Rayleigh–Bénard

**(k) measured, and the proposed mechanism is mostly wrong.**  Std of T−300
on the mid-depth x–z slice is 1.70 K.  Averaging straight through the depth
keeps 1.49 K (88 %); along oblique lines at 45°/63°/72° azimuth it keeps
78/74/72 %.  Top-down, the column mean (0.96 K) equals the mid-height plane
(0.91 K).  So line-of-sight averaging was NOT what turned the batch-2 volume
into fog; the volume's own mapping was (opacity from |2u−1| makes the
near-mean bulk transparent, on a 2.5 mm grid).  The recommendation stands
anyway, for a better reason: a slice is exact and needs no transfer function.

**What it is now:** two exact sections of the same field on one scale —
vertical (x–z) at mid-depth over horizontal (x–y) at mid-height — stacked so
the 6:1 and 3:1 strips fill a 16:10 frame (fixes (i)); no wireframe (j).
Scale ±5 K, i.e. the wall temperatures: nothing in either section exceeds it
(−4.86 … +4.83), so nothing is clipped and the ends of the bar mean "as hot /
cold as the wall".  The run was continued 40 → 46 s writing every 0.05 s
(was 0.25 s, ~90 px of plume travel per frame): 120 frames, 108 s of solve.
Headline claim measured over the clip: mid-height T spectrum dominant at
k = 2 (λ = 0.15 m = 3 H) in **all 120 frames**, 2.7× the next mode.

`out/r4/02_rayleigh_benard.png`, `.mp4` (0.34 s/frame).
`export_field2d.py` reads binary time dirs directly with the 0/C order check.

## Kelvin–Helmholtz (third case)

Chosen over Q-criterion on windAroundBuildings: it exercises the new 2D
pipeline a second time, the IC is analytic (mkfield.py), and it has a
validation number of its own.  `cases/kh`: one tanh layer δ = 1 mm,
U0 = 0.5 m/s, Re 400, cyclic x, slip walls, Lx = 4 most-unstable wavelengths
(kδ = 0.4446), Ly = Lx·10/16 so the domain IS the frame; 340×212 uniform,
LUST, perturbation at k, k/2, k/4 to seed pairing.  Closed domain needs
`pRefCell` (first launch failed without it).  Solve 19.6 min for 0.32 s.

**Measured growth rate:** max|v| doubles every 8 ms in the linear phase,
σ = 82.8 / 83.3 s⁻¹ in consecutive windows; inviscid theory for tanh is
0.1897 U0/δ = 94.9 s⁻¹, and viscosity at Re 400 lowers it — 0.87 of
inviscid is the expected direction and size.  Initial −ω peak 494.6 vs
U0/δ = 500.

No tracers: KH is a one-shot evolution, so there is no loop for them to be
periodic in.  −ω is single-signed, so a sequential ramp (inferno) from 0 to
the true peak (495; only the −9.2 tail clips, declared).
`out/r4/03_kelvin_helmholtz.png` (t = 0.2 s, after pairing), `.mp4`
(160 frames, 0.37 s/frame).

## Cost summary, round 4

| shot | solve | render | look passes |
|---|---|---|---|
| vortex street | 7.3 min (refined, mapped) | 2.9 min / 180 fr | 2 |
| Rayleigh–Bénard | 1.8 min (continuation) | 0.7 min / 120 fr | 1 |
| Kelvin–Helmholtz | 19.6 min | 1.0 min / 160 fr | 2 |

Generic changes that affect batch-1 scripts on their next run:
`blib.legend(plate=True)` is the default, and `blib.VORT` is the L*-matched
ramp.

---

# Round 5

## Ramp symmetry — measured on the rendered PNG, then on the definition

Sampling the delivered legend bars (8-bit sRGB → CIE L*, exact bar extents
found from the plate colour) at mirrored positions: **L* already matched to
≤ 0.5 everywhere** (ends 79.3 / 79.2), i.e. 8-bit quantisation.  The review
was not reading artefacts, though — it was reading **chroma**: at the light
end the warm arm had C* 42.9 against 18.9, ~1.3–2× along the whole arm, and
a more saturated colour at equal L* looks brighter (Helmholtz–Kohlrausch).
"Luminance-matched" was the wrong target; "mirrored" is the right one.

`mkramp.py` now builds `blib.VORT` in CIE LCh: at every |s| both arms have
the same L* (4 → 80, linear) and the same C* (92 % of whichever hue's sRGB
gamut is tighter at that L*); only the hue flips, 250° ↔ 68°.  31 stops,
because ColorRamp interpolates in linear RGB and 9 stops left a 5.7 C*
mismatch between stops; the zero stop is neutral grey, because a tinted
zero bends only one arm (that was the last 5.07 C*, all within |t−0.5|<0.03).
Result: **L* mismatch 0.02, C* mismatch 0.62** (`ramp_lightness`,
`ramp_chroma`, 257 samples).

Proposed rule for scripts/blender/README.md (cross-cutting):

> **Diverging ramps are mirrored, not just range-symmetric.**  The numeric
> range is symmetric (`symmetric_range`); the ramp must be too: equal CIE L*
> AND equal C* at equal |s| on both arms, zero stop neutral.  Generate with
> `mkramp.py`, verify with `blib.ramp_lightness` / `blib.ramp_chroma`
> (both mismatches < 1), never hand-edit a stop.

## Letterbox instead of overlay

`blender_tracers.py --band F` reserves the bottom F of the frame: the view
box is fitted to the region above it, an opaque background-coloured strip
covers the band (so tracers and the oversized field plane cannot draw into
it), and the legend is laid out compactly inside it (F = 0.21 holds headline,
label, bar, ticks and caption).  The plate now sits over nothing.  Cost: the
vortex street shows ±3.9 mm instead of ±5.2 mm (the wake is ±2.5 D); KH
shows ±14 mm of its ±17.7 mm slip-wall domain (the paired billows reach
±11.3 mm); the x extent of both is unchanged.

## Rayleigh–Bénard layout

Panels span the full width (0.4 % margin each side), a labelled row above
each panel (1.25× label size, near-white), a thin outline round each panel
(`--outline 1`) so neither dissolves into the background, and the legend in
its band.  Frame 1600×1104: the two strips plus two label rows plus the band
do not fit 16:10 at full width, and full width was the point.  Slice
positions are stated exactly: mid-depth is the j = 20 cell centre
(y = 51 mm), mid-height k = 12 (z = 26 mm).

## How the vortex-street clip of 4055 1/s was chosen

It is **P99 of |ω| over every fluid pixel of the 19.5 × 12 mm export box
over one full period, boundary layer included** — computed in
`export_tracers.py`, applied with `--wclip 1.0`, not tuned by eye.  It is
not a wake-only percentile: wake-only (x > 2 D) P99 is 3194 and P99.9 is
5268; excluding the 0.1 D wall shell (0.15 % of pixels) gives 3849.  The
cross-check that made it acceptable: the median over the period of the
vortex-core peak in the 3–12 D wake is 4299, i.e. the clip sits at the
typical core strength; near-body cores and the wall shear layer saturate,
which the arrowheads and the true range (−61765 … 60958) declare.

---

# Round 5b — vortex-street tracers rebuilt

Checked against the uncompressed PNG of frame 60 (2× nearest), not the mp4:

| # | review point | on the PNG | action |
|---|---|---|---|
| 1 | square-cut head | real: 4-sided tube, flat end cap | ribbons that taper to a point at the head (last 12 % of arc) |
| 2 | opaque white erases field | real | additive (Transparent + Emission), peak 0.95, warm tint (1, .93, .82) |
| 3 | constant width | real (radius rose toward the head, then a flat cap) | width 0 at tail → max behind head → point |
| 4 | too fat | real, 3–4 px solid | 3 px ribbon with soft cross-falloff ((1−|v|)^1.6): ~1.5 px core |
| 5 | aliasing | mostly NOT in the PNG — the blunt caps read as steps; edges were AA'd (64 TAA samples, filter 1.5 px) | gone with the caps and soft edges; encoder now crf 16 |
| 6 | clumping | real | greedy declump: a trail is faded when head AND midpoint are within 7 px of a kept trail; box-smoothed over 11 frames *cyclically*, so the loop stays exact. 21.8 % of visible trail-frames faded. No respawn: a respawn would have to be periodic too, and births are already staggered every 0.45 frame |
| 7 | uniform brightness | data NOT uniform (head factor P10/P50/P90 = 0.05/0.40/1.00), but emission ×6 clipped every streak to white | peak capped below white, ref = full colour clip, so brightness now reads |
| 8 | uniform length | wrong in principle: a trail IS the last 6 frames of path, so length = speed × 6 frames already; measured 58/86/105 px (P10/P50/P90), 1.8× spread = this wake's speed range | unchanged — exaggerating it would misstate velocity |

Catmull–Rom ×4 smoothing along each trail (6 frame points were visibly
polygonal on curved paths).

**Still vs loop:** side-by-side `out/r6/side_by_side.png` (clean | tracers).
The clean one wins: the street reads as shapes, and in a still the streaks
are texture without the motion that is their reason to exist.  The still
ships without tracers (`--tracers 0`); the loop keeps them.

Loop: 180 frames, 0.80 s/frame; pixel seam 2.749 vs ordinary steps
2.67–2.77 (13 sampled).  Deliverables: `out/r6/01_vortex_street.png`,
`out/r6/01_vortex_street_loop.mp4`.

---

# Round 5c — final

* **Plate step removed.** With `--band`, the band strip itself is the plate:
  full frame width, `blib._LEGEND_BG`, and `legend(plate=False)`.  Measured on
  the band row of all three stills at x = 30 / 1000 / 1580: RGB 33,35,41 /
  32,35,40 / 33,35,41 — uniform to the 8-bit dither.
* **Vortex-street crop, from data** (frame shown in the still): wake |ω| above
  10 % of the clip spans y = ±2.25 mm; the column-max profile has gaps at
  x ≈ 8.6 and 11.0–11.25 mm.  View is now x −1.81 … 11.15 mm, y ±3.2 mm:
  the right edge falls in the 11.15 mm gap instead of mid-vortex, the wake
  fills ~70 % of the field height, the cylinder keeps 1.3 mm upstream.  Same
  view for the loop (vortices travel, so the loop's edge necessarily cuts
  some of them as they leave).
* Loop seam 3.554 vs ordinary steps 3.41–3.59.

Finals: `out/r7/` — `01_vortex_street.png` (no tracers),
`01_vortex_street_loop.mp4`, `02_rayleigh_benard.{png,mp4}`,
`03_kelvin_helmholtz.{png,mp4}`.  Exact commands: `out/r7/run.sh`.
