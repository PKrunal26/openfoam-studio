# Blender PoC — rendering OpenFOAM Studio results

Proof of concept only. Nothing here is wired into the app, and Blender is not a
runtime dependency of OpenFOAM Studio.

## Files

| File | What it does |
|---|---|
| `vtkfield.py` | Parses the ASCII legacy VTK that `foamToVTK` writes, collapses the one-cell-thick mesh to a 2D grid, bilinear sampling, RK2 particle advection with respawn |
| `shot_tracers.py` | Shot A — tracer streaks in the converged velocity field, tube geometry via geometry nodes, colour and emission driven by speed |
| `shot_surface.py` | Shot B — pressure as a relief surface, animated across every stored time step |
| `render_all.sh` | Renders both shots and muxes them into one mp4 with ffmpeg |

## Run

```bash
bash render_all.sh
```

Points at `demo/projects/39b75736/runs/328469c1/case/VTK` (lid-driven cavity,
20x20 mesh, 101 time steps). Change `VTK` in the script for another run.

## Blender 5 API notes

Three things differ from Blender 4 and cost real debugging time:

- **Curve to Mesh takes a `Scale` input.** The curve `radius` attribute is no
  longer applied implicitly, so a profile circle of radius 1 stays radius 1.
- **The scene compositor is a node group** (`scene.compositing_node_group`), and
  the render reaches it through a `CompositorNodeRLayers` node inside the group.
  Wiring the group's own input socket yields a black frame.
- **`Glare` settings are sockets, not properties**, and the enum values are
  title case (`"Bloom"`, `"High"`), not upper case.

Two more that are not version-specific but bite:

- **AgX is the default view transform** and desaturates emissive colour to
  near-white. Any field colour map needs `view_transform = "Standard"`.
- **Inserting a colour-ramp stop renumbers the collection.** Build the ramp from
  a sorted list; never hold an index across a `.new()` call.

## Physics caveats

- Streak length is proportional to local speed, so the slow interior shows short
  dashes and the lid shows long streaks. That is the data, not a render setting.
- The surface shot clamps `p` to its 99th percentile. The lid's downstream corner
  is a pressure singularity on this mesh; normalising by it flattens everything.
- Tracers are advected in the converged field, so the motion loops. It is not a
  transient.

## damBreak3D shot (the second PoC)

`incompressibleVoF` tutorial `damBreak3D`: a water column in a unit cube
collapses onto a square pillar cut out of the middle by `subsetMesh`.
Solved 0 -> 1.0 s, `writeInterval 0.02` (51 writes). Adaptive refinement takes
the mesh from 32^3 to ~250k cells, so a full `endTime 2` serial run is ~4 h;
1.0 s covers the collapse, the pillar impact and the backwash, which is the
whole of the interesting motion.

Pipeline:

1. `foamToVTK -ascii -useTimeName -fields "(alpha.water U)"` -> 2.2 GB of ASCII.
2. `preprocess_water.py <vtk_dir> <npz_dir>` keeps only the mesh points with
   interpolated `alpha.water > 0.5`, plus `|U|`, as float32 `.npz`.
   42 MB per frame becomes well under 1 MB.
3. `shot_water.py <npz_dir> <out_dir> [orbit|pillar]` surfaces and renders.

Run it with Blender's own Python, not the system one - it is the interpreter
that ships with numpy:

    /Applications/Blender.app/Contents/Resources/*/python/bin/python3.13

### Surfacing

Mesh to Points -> Points to Volume -> Volume to Mesh. No marching cubes written
by hand, no addon. Two things that cost time:

- `Resolution Mode` is a MENU socket; the items are title case (`"Size"`, not
  `"SIZE"`). An unknown item raises, so `set_menu()` reports instead of dying.
- `Volume to Mesh` builds a new mesh and carries **no** attributes across, so
  `|U|` has to be sampled back off the original point cloud: Sample Nearest ->
  Sample Index -> Store Named Attribute, then a shader Attribute node reads it.
- `Adaptivity` above 0 facets the sheet badly at this voxel size. Keep it at 0.

### Other things that bit

- Area lights at this distance fill a third of the frame. Set `visible_camera`
  and `visible_glossy` to False on the light objects.
- `Transmission Weight 1.0` renders near-black in EEVEE here - there is no
  environment behind the sheet to refract. 0.30 keeps the colour.
- The free surface stops dead at the domain walls, so the tank is drawn
  explicitly (cube + Wireframe modifier) or the result looks like a floating
  block of jelly.

### Physics caveats

The colour is `|U|` interpolated to mesh points, clamped to 3.2 m/s; it is a
look, not a calibrated scale. The surface is the `alpha.water = 0.5` isovalue
rebuilt through a voxel grid, so it is smoother than the VoF field really is.
Playback is 12 fps of solver writes interpolated to 30 by `ffmpeg minterpolate`
- the in-between frames are synthesised by motion estimation, not solved.

## Realistic water pass (what the earlier versions got wrong)

Final pipeline for damBreak3D:

1. `foamToVTK -ascii -useTimeName -time "0:1" -fields "(alpha.water U)"`
2. `preprocess_surface.py <vtk_dir> <out_dir> 128` - resamples alpha onto a
   128^3 grid and runs marching cubes at alpha = 0.5. Needs the venv
   interpreter (scikit-image): `<scratch>/venv/bin/python`.
3. `shot_water_real.py <surf_dir> <out_dir> [orbit|pillar] [samples]` - Cycles.

### The four real bugs, in order of how much damage they did

**Sphere-union surfacing.** The first versions kept mesh points with
alpha > 0.5 and unioned spheres around them. A binary threshold throws away
the alpha gradient, so the surface snapped to vertex positions and fused into
blobs. Marching cubes places each vertex by interpolation and the thin sheets,
droplets and the crown around the pillar all appear. This was most of it.

**Inverted winding.** `skimage.measure.marching_cubes` winds triangles so the
normals point into the high-value side - into the water. Cycles then treats
every hit as *leaving* the medium, volume absorption never runs, and the
surface can only reflect: the mercury look. Fix is `faces[:, [0, 2, 1]]`.
Check it with the signed volume, which must be positive and should match the
initial water volume (0.6 * 0.1875 * 0.75 = 0.084).

**Material never assigned.** A rewrite dropped `obj.data.materials[0] = water`,
so the object rendered with Blender's default grey - the "milk" look. Two
diagnostic renders were measuring nothing before this was spotted. There is an
assert on it now.

**Emission instead of absorption.** Driving the speed colormap through
Emission erases every shading cue. Water is colourless at the surface; its
colour is Beer-Lambert absorption through depth. Base Color is white and a
Volume Absorption node does the tinting, so thin sheets stay clear and only
deep water goes blue.

### Look notes

- Foam is its own shader mixed in by speed. Detuning the glass shader's
  transmission instead reads as brushed metal. `FOAM_FROM` must be tuned
  against an *early* frame: the collapse front is fast, and a threshold set on
  a late slow frame turns the whole front into an opaque white drift.
- No glass anywhere. A wireframe tank read as glass panes, and the water's own
  flat faces at the domain walls then read as more glass, so the two could not
  be told apart. A solid plinth defines the container instead.
- A checker basin under the water matters more than it sounds: seeing the grid
  bend through the surface is a large part of what reads as liquid.
- A near-black floor still reflects the environment through Principled's
  default specular. `Specular IOR Level` has to come down, not just Base Color.
- Camera rays are split from lighting rays with a Light Path node, so the
  backdrop can be graded while the lighting stays neutral.
- Coloured area lights left over from an earlier look were casting tan over
  the whole set. The environment was blamed first; it was the lights.

### Gotchas that cost time

- `TaskStop` kills the shell but **not** the Docker container. A stopped
  export chain carried on and overwrote the time-named VTK with index-named
  files. Use `docker run --name ...` and `docker stop` it.
- MNEE shadow caustics need the flag on light, caster and receiver, only work
  inside shadows, and are unsupported on the Metal backend.
- `prefs.devices` is empty unless refreshed, so Cycles silently stayed on CPU
  (~13 s/frame at 720p, 64 samples - acceptable, so it was left alone).

### Physics caveats

32^3 base mesh with `maxRefinement 2`, so interface detail bottoms out at
1/128 - there is no spray finer than that in the data, whatever the renderer
does. Foam is a speed proxy, not a resolved air fraction. Playback is 12 fps
of solver writes interpolated to 30 by `ffmpeg minterpolate`; the in-between
frames are motion-estimated, not solved. The solver did run to t = 2.0, so
1.0-2.0 s is available without re-solving.

## Temporal pass: popping, vanishing water, jitter

The first full video had three faults the user named ("drops or edges suddenly
spawn or disappear", "also jittery"). All three were measured, not guessed, and
two of them were defects I had introduced.

### 1. Half the water drained out of an invisible wall

`measure_pop.py` integrates the signed volume of each isosurface. Over
0 -> 1.0 s it fell from 0.0833 to 0.0379, a 54% loss. `incompressibleVoF`
conserves volume, so that is not physics.

The reconstruction was innocent: integrating alpha on the grid gave the same
0.049 at t=0.76 that the isosurface enclosed, and refining 64 -> 256 moved it
by under 4%, so no water was being lost to resampling.

It was the case. `blockMeshDict` put the `atmosphere` patch on face
`(3 7 6 2)` - every one of those four vertices has y = 1, so the OUTLET was a
full-height SIDE WALL, and the top `(4 5 6 7)` was a solid wall. Confirmed by
`diag_outlet.py`: mean alpha on the y=1 face goes 0.00 -> 0.148 at t=0.4 with
an outward Uy of +2.87 m/s, and the volume curve starts falling at exactly
that time. The z=1 top reads 0.000 throughout - nothing ever splashed out of
the top. Water was pouring sideways out of nothing.

Fixed by swapping the two faces. Patch names are unchanged, so no boundary
condition files needed editing. Needs a re-solve.

### 2. Specks popping in and out

Component count per frame, from `measure_pop.py`: 1 at t=0.26, rising to 62 at
t=0.62, of which 57 were under 50 vertices. Those sit right on the 0.5
isolevel, so a cell whose averaged alpha wobbles across 0.5 makes a whole
closed blob appear for one frame and vanish the next.

Fixed in `preprocess_surface2.py` by labelling the grid with
`scipy.ndimage.label` and zeroing regions under `MIN_CELLS` BEFORE marching
cubes, so they leave no surface at all. Measured after: 3-5 components, 0-1
under 50 vertices.

### 3. Jitter

Two causes, both in v1's `resample()`. It filled holes by upsampling the next
coarser scatter and overwriting wherever finer data existed, which leaves a
step at every level boundary; and an upsampled coarse cell that averaged near
0.5 handed all 8 of its children exactly 0.5 - a plateau sitting on the
isolevel, which marching cubes turns into a sheet that flips between frames.

Fixed with a mild Gaussian (`SMOOTH = 0.75` cells) after the fill. It breaks
the plateaus and rounds the level steps. Costs about 5% of the enclosed
volume, almost all of it sheets under a cell thick - which were the flickering
ones. Vertex counts went from jumping by thousands between neighbours to
varying by a few hundred.

Temporal smoothing was considered and rejected: at ~2 m/s the interface
crosses ~5 cells per 0.02 s write, so a 3-frame average would smear it over
10 cells.

### 4. ffmpeg was inventing the frames between solver writes

v1 rendered the 51 writes at 12 fps and let `minterpolate=mi_mode=mci` reach
30. Block matching cannot track a drop a few cells across that moves 5 cells
between frames, so it ghosted or dropped them - a second, separate source of
things appearing and vanishing.

v2 builds the in-between frames from the alpha FIELDS instead: it blends two
consecutive writes' grids and runs marching cubes on each blend. For a
translating front the 0.5 level of the blend lands where the front actually
is, so the motion is interpolated in space. `mux_v2.sh` then muxes at a
straight 30 fps with no interpolation filter.

`SUBFRAMES = 3` rather than 2 on purpose: a drop present in one write and gone
in the next averages to exactly 0.5 at w=0.5, landing degenerate on the
isolevel. Thirds never evaluate there.

### 5. Cycles had been on the CPU the whole time

`prefs.devices` is lazily populated and reads as empty until
`prefs.refresh_devices()` is called. The device loop therefore iterated over
nothing, `gpu` stayed False, and every earlier render ran on the CPU at
~13 s/frame. Fixed, and the CPU device is now left disabled when a Metal one
is present, since hybrid rendering on shared Apple Silicon memory is slower
than the GPU alone.
