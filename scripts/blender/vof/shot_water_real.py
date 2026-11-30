"""damBreak3D rendered as real water from a true alpha=0.5 isosurface.

Two things were wrong with the earlier passes. The EEVEE one drove the speed
colormap through Emission, which wipes out every shading cue and reads as
glowing plastic. Both of them then built the surface by unioning spheres
around the mesh points with alpha > 0.5 - a binary threshold that throws the
alpha gradient away and fuses everything into blobs.

The surface arrives as finished triangles from preprocess_surface.py
(marching cubes on a 128^3 resample, vertices placed by interpolation), so
Blender does no surfacing at all.

What still read as mercury after that was the shading, for two reasons:

  * The colour was on the surface. Water is colourless at the surface - its
    colour is absorption through depth (Beer-Lambert). A tinted shell with no
    volume is how you shade liquid metal. The surface is white here and a
    Volume Absorption node does the colour, so thin sheets come out clear and
    only deep water goes teal.
  * Every reflection was a featureless grey sky, which is exactly how polished
    metal reads. A real HDRI gives the surface structured things to reflect.

Foam is now its own shader mixed in by speed, not the glass shader with its
transmission turned down - detuned glass reads as brushed metal.

Refractive caustics come from MNEE (Cycles "Shadow Caustics"), which needs the
flag on the light, the caster and the receiver, only works inside shadows, and
is unsupported on the Metal backend - fine here, this renders on CPU.

Run:
  blender --background --python shot_water_mc.py -- <surf_dir> <out_dir> [shot] [samples] [limit]
"""
import glob
import math
import os
import sys

import bpy
import numpy as np

argv = sys.argv[sys.argv.index("--") + 1 :]
NPZ_DIR, OUT_DIR = argv[0], argv[1]
SHOT = argv[2] if len(argv) > 2 else "orbit"
SAMPLES = int(argv[3]) if len(argv) > 3 else 48
LIMIT = int(argv[4]) if len(argv) > 4 else 0

CELL = 1.0 / 32.0
SPEED_MAX = 3.2
# 0.60 (= 1.92 m/s) was set against a late, slow frame and classified 34% of
# the surface as foam during the collapse, which rendered as an opaque white
# drift. Measured on the v2 surfaces, 2.6 m/s picks 16% at the violent peak
# (t=0.4) and 1-2% once it settles, which is what aerated water should be.
FOAM_FROM = 2.6 / SPEED_MAX
OBSTACLE = ((0.375, 0.375, 0.0), (0.625, 0.625, 0.25))

paths = sorted(glob.glob(os.path.join(NPZ_DIR, "s*.npz")))
assert paths, "no npz frames in %s" % NPZ_DIR
if LIMIT:
    paths = paths[:LIMIT]
print("frames:", len(paths), "shot:", SHOT, "samples:", SAMPLES, flush=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def load(path):
    with np.load(path) as d:
        verts = d["verts"].astype(np.float64)
        faces = d["faces"].astype(np.int32)
        speed = d["speed"].astype(np.float64)
        t = float(d["t"])
    verts[:, 0] -= 0.5
    verts[:, 1] -= 0.5
    return verts, faces, speed, t


# ------------------------------------------------------------------ water obj
mesh = bpy.data.meshes.new("water")
obj = bpy.data.objects.new("water", mesh)
scene.collection.objects.link(obj)


def write_frame(path):
    """The isosurface changes vertex and triangle count every frame, so the
    mesh is rebuilt rather than updated in place."""
    verts, faces, speed, t = load(path)
    mesh.clear_geometry()
    if len(faces):
        mesh.from_pydata(verts.tolist(), [], faces.tolist())
        attr = mesh.attributes.new("speed", "FLOAT", "POINT")
        attr.data.foreach_set("value", speed)
        mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.update()
    return t


obj.data.materials.append(None)  # slot filled once the material exists

# ------------------------------------------------------------------ water mat
water = bpy.data.materials.new("water")
water.use_nodes = True
wt = water.node_tree
out_node = wt.nodes["Material Output"]

attr = wt.nodes.new("ShaderNodeAttribute")
attr.attribute_type, attr.attribute_name = "GEOMETRY", "speed"

norm = wt.nodes.new("ShaderNodeMapRange")          # |U| -> 0..1
norm.clamp = True
norm.inputs["From Min"].default_value = 0.0
norm.inputs["From Max"].default_value = SPEED_MAX

foamf = wt.nodes.new("ShaderNodeMapRange")         # how aerated is this patch
foamf.clamp = True
foamf.inputs["From Min"].default_value = FOAM_FROM
foamf.inputs["From Max"].default_value = 1.0
foamf.inputs["To Min"].default_value = 0.0
foamf.inputs["To Max"].default_value = 0.70   # breaking water keeps some transmission

# clear water: white surface, all colour from the volume below
glass = wt.nodes["Principled BSDF"]
glass.inputs["Base Color"].default_value = (1.0, 1.0, 1.0, 1.0)
glass.inputs["Roughness"].default_value = 0.015
glass.inputs["IOR"].default_value = 1.333
glass.inputs["Transmission Weight"].default_value = 1.0

# foam: opaque, rough, and scattering - not glass with the transmission down
foam = wt.nodes.new("ShaderNodeBsdfPrincipled")
foam.inputs["Base Color"].default_value = (0.95, 0.97, 1.0, 1.0)
foam.inputs["Roughness"].default_value = 0.60
foam.inputs["Transmission Weight"].default_value = 0.0
foam.inputs["Subsurface Weight"].default_value = 0.45
foam.inputs["Subsurface Scale"].default_value = 0.02
# Principled ships Subsurface Radius at (1.0, 0.2, 0.1) - the skin preset, so
# red travels ten times further than blue and white foam comes out salmon.
# Measured, not guessed: probed the node defaults.
foam.inputs["Subsurface Radius"].default_value = (1.0, 1.0, 1.0)
foam.inputs["Specular IOR Level"].default_value = 0.35

mix = wt.nodes.new("ShaderNodeMixShader")          # both inputs are named "Shader"
wt.links.new(attr.outputs["Fac"], norm.inputs["Value"])
wt.links.new(norm.outputs["Result"], foamf.inputs["Value"])
wt.links.new(foamf.outputs["Result"], mix.inputs[0])
wt.links.new(glass.outputs[0], mix.inputs[1])
wt.links.new(foam.outputs[0], mix.inputs[2])
wt.links.new(mix.outputs[0], out_node.inputs["Surface"])

# Beer-Lambert: transmittance is exp(-density * (1 - colour) * distance), so a
# 1 m tank needs an exaggerated density for the tint to show at all
absorb = wt.nodes.new("ShaderNodeVolumeAbsorption")
absorb.inputs["Color"].default_value = (0.16, 0.66, 0.86, 1.0)
# 12 was tuned when the case was leaking half its water out of a side wall,
# so the camera was looking through half the depth it now is. Beer-Lambert is
# exponential in path length: with the box closed the same 12 crushes the body
# of the water to black.
absorb.inputs["Density"].default_value = 7.0
wt.links.new(absorb.outputs[0], out_node.inputs["Volume"])

# the object carries one empty slot created before the material existed; without
# this it renders with Blender's default grey, which is what looked like milk
obj.data.materials[0] = water
assert obj.data.materials[0] is water

# ------------------------------------------------------------------ set
bpy.ops.mesh.primitive_plane_add(size=16.0, location=(0, 0, 0))
floor = bpy.context.active_object
fm = bpy.data.materials.new("floor")
fm.use_nodes = True
fb = fm.node_tree.nodes["Principled BSDF"]
fb.inputs["Base Color"].default_value = (0.007, 0.009, 0.012, 1)
fb.inputs["Roughness"].default_value = 0.42
fb.inputs["Specular IOR Level"].default_value = 0.06
fb.inputs["Metallic"].default_value = 0.0
floor.data.materials.append(fm)

bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0, 0, -0.035))
tank = bpy.context.active_object
tank.scale = (1.06, 1.06, 0.07)
tkm = bpy.data.materials.new("plinth")
tkm.use_nodes = True
tb = tkm.node_tree.nodes["Principled BSDF"]
tb.inputs["Base Color"].default_value = (0.045, 0.050, 0.058, 1)
tb.inputs["Metallic"].default_value = 0.55
tb.inputs["Roughness"].default_value = 0.34
tank.data.materials.append(tkm)

bpy.ops.mesh.primitive_plane_add(size=1.0, location=(0, 0, 0.0005))
basin = bpy.context.active_object
bm = bpy.data.materials.new("basin")
bm.use_nodes = True
bbs = bm.node_tree.nodes["Principled BSDF"]
chk = bm.node_tree.nodes.new("ShaderNodeTexChecker")
chk.inputs["Color1"].default_value = (0.46, 0.49, 0.53, 1)
chk.inputs["Color2"].default_value = (0.30, 0.33, 0.37, 1)
chk.inputs["Scale"].default_value = 16.0
bm.node_tree.links.new(chk.outputs["Color"], bbs.inputs["Base Color"])
bbs.inputs["Roughness"].default_value = 0.42
basin.data.materials.append(bm)

(ox0, oy0, oz0), (ox1, oy1, oz1) = OBSTACLE
bpy.ops.mesh.primitive_cube_add(size=1.0)
pillar = bpy.context.active_object
pillar.scale = ((ox1 - ox0) / 2, (oy1 - oy0) / 2, (oz1 - oz0) / 2)
pillar.location = ((ox0 + ox1) / 2 - 0.5, (oy0 + oy1) / 2 - 0.5, (oz0 + oz1) / 2)
pm = bpy.data.materials.new("pillar")
pm.use_nodes = True
pb = pm.node_tree.nodes["Principled BSDF"]
pb.inputs["Base Color"].default_value = (0.085, 0.090, 0.105, 1)
pb.inputs["Roughness"].default_value = 0.30
pb.inputs["Metallic"].default_value = 0.7
pillar.data.materials.append(pm)

# A real HDRI, not a flat sky: the reflections are most of what sells water,
# and a featureless gradient reflects like polished metal. Blender ships these.
# The background is split from the lighting with a Light Path node: camera
# rays see the HDRI in full colour so there is something behind the tank,
# while every other ray sees a desaturated copy. That keeps the structured
# reflections water needs without the environment tinting the whole set,
# which is what the coloured lights were doing earlier.
HDRI = "/Applications/Blender.app/Contents/Resources/5.2/datafiles/studiolights/world/courtyard.exr"
world = bpy.data.worlds.new("w")
scene.world = world
world.use_nodes = True
wn = world.node_tree
bg_light = wn.nodes["Background"]          # non-camera rays: neutral
wout = wn.nodes["World Output"]

if os.path.exists(HDRI):
    env = wn.nodes.new("ShaderNodeTexEnvironment")
    env.image = bpy.data.images.load(HDRI)
    coord = wn.nodes.new("ShaderNodeTexCoord")
    mapn = wn.nodes.new("ShaderNodeMapping")
    mapn.inputs["Rotation"].default_value = (0.0, 0.0, math.radians(232.0))
    wn.links.new(coord.outputs["Generated"], mapn.inputs["Vector"])
    wn.links.new(mapn.outputs["Vector"], env.inputs["Vector"])

    desat = wn.nodes.new("ShaderNodeHueSaturation")
    desat.inputs["Saturation"].default_value = 0.10
    wn.links.new(env.outputs["Color"], desat.inputs["Color"])
    wn.links.new(desat.outputs["Color"], bg_light.inputs["Color"])
    bg_light.inputs["Strength"].default_value = 0.40

    # Camera rays get a graded backdrop rather than the HDRI itself: the
    # bundled environments are low resolution and read as flat grey mush
    # behind the tank.
    sep = wn.nodes.new("ShaderNodeSeparateXYZ")
    wn.links.new(coord.outputs["Generated"], sep.inputs["Vector"])
    hgt = wn.nodes.new("ShaderNodeMapRange")       # view Z (-1..1) -> 0..1
    hgt.clamp = True
    hgt.inputs["From Min"].default_value = -0.45
    hgt.inputs["From Max"].default_value = 0.55
    wn.links.new(sep.outputs["Z"], hgt.inputs["Value"])
    grad = wn.nodes.new("ShaderNodeValToRGB")
    GRAD_STOPS = [
        (0.00, (0.010, 0.013, 0.018)),
        (0.35, (0.020, 0.035, 0.055)),
        (0.62, (0.040, 0.085, 0.130)),
        (0.84, (0.075, 0.145, 0.200)),
        (1.00, (0.020, 0.030, 0.045)),
    ]
    gcr = grad.color_ramp
    while len(gcr.elements) > 1:                   # inserting renumbers the collection
        gcr.elements.remove(gcr.elements[len(gcr.elements) - 1])
    gcr.elements[0].position = GRAD_STOPS[0][0]
    gcr.elements[0].color = (*GRAD_STOPS[0][1], 1.0)
    for pos, col in GRAD_STOPS[1:]:
        gcr.elements.new(pos).color = (*col, 1.0)
    wn.links.new(hgt.outputs["Result"], grad.inputs["Fac"])

    bg_cam = wn.nodes.new("ShaderNodeBackground")
    wn.links.new(grad.outputs["Color"], bg_cam.inputs["Color"])
    bg_cam.inputs["Strength"].default_value = 1.0

    lp = wn.nodes.new("ShaderNodeLightPath")
    mixw = wn.nodes.new("ShaderNodeMixShader")   # both shader sockets share a name
    wn.links.new(lp.outputs["Is Camera Ray"], mixw.inputs[0])
    wn.links.new(bg_light.outputs[0], mixw.inputs[1])
    wn.links.new(bg_cam.outputs[0], mixw.inputs[2])
    wn.links.new(mixw.outputs[0], wout.inputs["Surface"])
else:
    print("HDRI missing, falling back to flat colour:", HDRI, flush=True)
    bg_light.inputs["Color"].default_value = (0.05, 0.07, 0.10, 1)
    bg_light.inputs["Strength"].default_value = 0.8

# Softboxes: big, soft, and hidden from camera so they only show as highlights
# in the water. An area light this close fills a third of the frame otherwise.
for loc, energy, size, color in (
    ((2.4, -2.6, 2.6), 560, 4.0, (1.00, 0.99, 0.97)),
    ((-3.0, 1.4, 1.9), 260, 5.0, (0.93, 0.96, 1.00)),
    ((0.5, 3.2, 1.2), 120, 4.0, (1.00, 0.98, 0.96)),
):
    light = bpy.data.lights.new("l", "AREA")
    light.energy, light.size, light.color = energy, size, color
    lo = bpy.data.objects.new("l", light)
    lo.location = loc
    lo.rotation_euler = (
        math.atan2(math.hypot(loc[0], loc[1]), loc[2]),
        0,
        math.atan2(loc[1], loc[0]) + math.pi / 2,
    )
    scene.collection.objects.link(lo)
    if hasattr(lo, "visible_camera"):
        lo.visible_camera = False

# MNEE shadow caustics: the flag is needed on all three of light, caster and
# receiver, and it lives under .cycles, not on the object itself
if hasattr(obj, "cycles"):
    obj.cycles.is_caustics_caster = True
for recv in (floor, pillar, tank, basin):
    if hasattr(recv, "cycles"):
        recv.cycles.is_caustics_receiver = True
for lo in [o for o in scene.collection.objects if o.type == "LIGHT"]:
    if hasattr(lo.data, "cycles"):
        lo.data.cycles.is_caustics_light = True

cam_data = bpy.data.cameras.new("cam")
cam = bpy.data.objects.new("cam", cam_data)
scene.collection.objects.link(cam)
scene.camera = cam
target = bpy.data.objects.new("t", None)
scene.collection.objects.link(target)
con = cam.constraints.new("TRACK_TO")
con.target = target
con.track_axis = "TRACK_NEGATIVE_Z"
con.up_axis = "UP_Y"

# ------------------------------------------------------------------ render
r = scene.render
r.engine = "CYCLES"
assert r.engine == "CYCLES", "Cycles did not take - engine is %r" % r.engine
r.resolution_x, r.resolution_y = 1280, 720
r.image_settings.file_format = "PNG"
r.use_persistent_data = True          # keeps world/lights/BVH between frames
r.film_transparent = False

prefs = bpy.context.preferences.addons["cycles"].preferences
try:
    prefs.compute_device_type = "METAL"
except (TypeError, ValueError) as exc:
    print("METAL unavailable:", exc, flush=True)
# prefs.devices is lazily populated and reads as EMPTY until this call, so the
# loop below used to iterate over nothing, gpu stayed False, and every earlier
# render silently ran on the CPU.
prefs.refresh_devices()
gpu = any(d.type == "METAL" for d in prefs.devices)
for d in prefs.devices:
    # with a GPU present, leaving the CPU device enabled makes Cycles render
    # hybrid, which on shared Apple Silicon memory is slower than GPU alone
    d.use = (d.type == "METAL") if gpu else True
cy = scene.cycles
cy.device = "GPU" if gpu else "CPU"
print("CYCLES device:", cy.device, [(d.name, d.type, d.use) for d in prefs.devices], flush=True)

cy.samples = SAMPLES
cy.use_adaptive_sampling = True
cy.adaptive_threshold = 0.03
cy.use_denoising = True
cy.denoiser = "OPENIMAGEDENOISE"
cy.denoising_use_gpu = True
# glass is what costs here: caustics are the single biggest saving, and deep
# bounce counts buy almost nothing on a sheet this thin
cy.caustics_reflective = False
cy.caustics_refractive = False
cy.max_bounces = 6
cy.transmission_bounces = 6
cy.diffuse_bounces = 2
cy.glossy_bounces = 3
cy.transparent_max_bounces = 6
cy.volume_bounces = 0
cy.blur_glossy = 1.0
cy.sample_clamp_indirect = 8.0
cy.use_fast_gi = True
cy.ao_bounces_render = 2
cy.use_light_tree = False             # three lights; the tree is pure overhead

scene.view_settings.view_transform = "AgX"
scene.view_settings.exposure = 0.5    # AgX holds the highlights; the body of
                                      # the water needs the lift
scene.view_settings.look = "AgX - Punchy" if "AgX" in scene.view_settings.view_transform else "None"

SHOTS = {
    # name: (start deg, sweep deg, radius, height, target z, lens)
    "orbit": (-122.0, 64.0, 2.35, 1.34, 0.30, 43.0),
    "pillar": (-38.0, -52.0, 1.85, 1.85, 0.08, 46.0),
}
a0, sweep, rad, height, tz, lens = SHOTS[SHOT]
cam_data.lens = lens
target.location = (0, 0, tz)

os.makedirs(OUT_DIR, exist_ok=True)
n = len(paths)
for f, path in enumerate(paths):
    t = write_frame(path)
    ang = math.radians(a0 + sweep * f / max(n - 1, 1))
    cam.location = (rad * math.cos(ang), rad * math.sin(ang), height)
    scene.frame_set(f + 1)
    r.filepath = os.path.join(OUT_DIR, "%s_%04d.png" % (SHOT, f))
    bpy.ops.render.render(write_still=True)
    print("PROGRESS %s %d/%d t=%.3f" % (SHOT, f + 1, n, t), flush=True)
print("DONE", SHOT, n, flush=True)
