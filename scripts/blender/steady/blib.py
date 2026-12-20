"""Shared Blender scene helpers for the OpenFOAM render experiments.

Run only inside Blender (`blender -b --python ...`).
"""
import math
import bpy
import mathutils as mu


# --------------------------------------------------------------------- engine
def setup_cycles(samples=128, res=(1920, 1080), denoise=True, transparent=False,
                 view_transform="Standard", max_bounces=8, volume_steps=None):
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.samples = samples
    sc.cycles.use_denoising = denoise
    sc.cycles.max_bounces = max_bounces
    # A build-on hides un-grown tube with a Transparent BSDF. Where many
    # tubes stack (a coiled recirculating line) a ray can cross more than the
    # bounce limit of transparent surfaces, and Cycles then returns BLACK --
    # a solid dark blob that looks like geometry but is an exhausted ray
    # budget. 16 was not enough; measured as a black patch that vanished when
    # the tube radius was shrunk to nothing.
    sc.cycles.transparent_max_bounces = 128
    sc.cycles.transmission_bounces = 8
    if volume_steps:
        sc.cycles.volume_step_rate = volume_steps
        sc.cycles.volume_preview_step_rate = volume_steps
        sc.cycles.volume_max_steps = 1024
    sc.render.resolution_x, sc.render.resolution_y = res
    sc.render.resolution_percentage = 100
    sc.render.film_transparent = transparent
    sc.view_settings.view_transform = view_transform
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGBA" if transparent else "RGB"
    return gpu_on()


def gpu_on():
    """Enable the Metal GPU. prefs.devices is LAZY -- refresh_devices() first
    or the list reads empty and Cycles silently renders on the CPU."""
    prefs = bpy.context.preferences.addons["cycles"].preferences
    picked = None
    for backend in ("METAL", "CUDA", "OPTIX", "HIP", "ONEAPI"):
        try:
            prefs.compute_device_type = backend
        except TypeError:
            continue
        prefs.refresh_devices()                    # <-- the whole trick
        devs = [d for d in prefs.devices if d.type == backend]
        if devs:
            picked = backend
            break
    if not picked:
        print("GPU: none found, CPU render")
        return False
    for d in prefs.devices:
        d.use = (d.type == picked)                 # CPU off: hybrid is slower
    bpy.context.scene.cycles.device = "GPU"
    print(f"GPU: {picked} -> " + ", ".join(d.name for d in prefs.devices if d.use))
    return True


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


# ---------------------------------------------------------------------- camera
def add_camera(target, dist, azim=45.0, elev=20.0, focal=50.0, name="Cam"):
    t = mu.Vector(target)
    a, e = math.radians(azim), math.radians(elev)
    loc = t + mu.Vector((math.cos(a) * math.cos(e),
                         math.sin(a) * math.cos(e),
                         math.sin(e))) * dist
    cam = bpy.data.objects.new(name, bpy.data.cameras.new(name))
    cam.data.lens = focal
    cam.location = loc
    bpy.context.collection.objects.link(cam)
    aim(cam, t)
    bpy.context.scene.camera = cam
    return cam


def aim(obj, target):
    d = mu.Vector(target) - obj.location
    obj.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()


# ----------------------------------------------------------------------- world
def world_gradient(top=(0.02, 0.025, 0.035), bottom=(0.005, 0.005, 0.007),
                   strength=1.0):
    w = bpy.data.worlds.new("W")
    bpy.context.scene.world = w
    w.use_nodes = True
    nt = w.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    bg.inputs["Strength"].default_value = strength
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (*bottom, 1)
    ramp.color_ramp.elements[1].color = (*top, 1)
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    tex = nt.nodes.new("ShaderNodeTexCoord")
    mr = nt.nodes.new("ShaderNodeMapRange")
    mr.inputs["From Min"].default_value = -0.4
    mr.inputs["From Max"].default_value = 0.6
    nt.links.new(tex.outputs["Generated"], sep.inputs["Vector"])
    nt.links.new(sep.outputs["Z"], mr.inputs["Value"])
    nt.links.new(mr.outputs["Result"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bg.inputs["Color"])
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])
    return w


def world_flat(color=(0.03, 0.035, 0.045), strength=1.0):
    w = bpy.data.worlds.new("W")
    bpy.context.scene.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (*color, 1)
    bg.inputs["Strength"].default_value = strength
    return w


# ---------------------------------------------------------------------- lights
def area_light(loc, target, size, energy, color=(1, 1, 1), name="L",
               cam_visible=False):
    lt = bpy.data.lights.new(name, "AREA")
    lt.size = size
    lt.energy = energy
    lt.color = color
    ob = bpy.data.objects.new(name, lt)
    ob.location = loc
    bpy.context.collection.objects.link(ob)
    aim(ob, target)
    if not cam_visible:
        ob.visible_camera = False
        ob.visible_glossy = False
    return ob


def three_point(target, scale, key=600.0, fill=150.0, rim=400.0):
    """Studio key/fill/rim sized relative to the subject's extent `scale`."""
    t = mu.Vector(target)
    area_light(t + mu.Vector((1.3, -1.1, 1.5)) * scale, t,
               scale * 1.6, key * scale * scale, name="Key")
    area_light(t + mu.Vector((-1.5, -0.6, 0.5)) * scale, t,
               scale * 2.2, fill * scale * scale, (0.85, 0.9, 1.0), name="Fill")
    area_light(t + mu.Vector((-0.8, 1.6, 1.1)) * scale, t,
               scale * 1.4, rim * scale * scale, (1.0, 0.95, 0.9), name="Rim")


# ------------------------------------------------------------------- materials
def ramp_nodes(nt, stops):
    """Colour ramp from a SORTED list of (pos, (r,g,b)). Never hold an index
    across a .new() call -- the collection renumbers."""
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    cr = ramp.color_ramp
    while len(cr.elements) > 1:
        cr.elements.remove(cr.elements[-1])
    cr.elements[0].position = stops[0][0]
    cr.elements[0].color = (*stops[0][1], 1)
    for pos, col in stops[1:]:
        el = cr.elements.new(pos)
        el.color = (*col, 1)
    return ramp


# turbo-ish and inferno-ish ramps, sampled
TURBO = [(0.00, (0.19, 0.07, 0.23)), (0.25, (0.10, 0.60, 0.90)),
         (0.50, (0.20, 0.90, 0.35)), (0.75, (0.98, 0.76, 0.10)),
         (1.00, (0.85, 0.10, 0.05))]
INFERNO = [(0.00, (0.001, 0.000, 0.014)), (0.25, (0.258, 0.039, 0.406)),
           (0.50, (0.578, 0.148, 0.404)), (0.75, (0.865, 0.317, 0.226)),
           (1.00, (0.988, 0.998, 0.645))]
COOLWARM = [(0.00, (0.19, 0.27, 0.70)), (0.25, (0.50, 0.66, 0.98)),
            (0.50, (0.88, 0.88, 0.88)), (0.75, (0.96, 0.58, 0.45)),
            (1.00, (0.66, 0.02, 0.13))]
# Diverging with a DARK centre, for a signed field rendered as emission on a
# black background: an irrotational region then emits nothing instead of
# glowing white, and the two signs of vorticity separate by hue.
# Diverging, dark at zero (zero is the background), MIRRORED IN CIE LCh:
# at every |s| both arms have the same L* (linear in |s|, 4 -> 80) and the
# same C* (92 % of whichever hue's sRGB gamut is tighter there); only the hue
# flips, 250 (blue) <-> 68 (orange).  Round 3 matched nothing (arms 10.5 L*
# apart); round 4 matched L* only, and the warm arm still had ~2x the chroma
# (C* 42.9 vs 18.9 at the light end), which reads as brighter.  Check with
# ramp_lightness() and ramp_chroma(); regenerate with mkramp.py, never hand-edit a stop.
VORT = [
    (0.0000, (0.2868, 0.6149, 0.9149)),
    (0.0333, (0.1493, 0.5378, 0.9053)),
    (0.0667, (0.0368, 0.4666, 0.8871)),
    (0.1000, (0.0307, 0.3888, 0.7392)),
    (0.1333, (0.0253, 0.3201, 0.6087)),
    (0.1667, (0.0205, 0.2601, 0.4945)),
    (0.2000, (0.0164, 0.2081, 0.3956)),
    (0.2333, (0.0129, 0.1635, 0.3108)),
    (0.2667, (0.0099, 0.1258, 0.2391)),
    (0.3000, (0.0075, 0.0944, 0.1794)),
    (0.3333, (0.0054, 0.0687, 0.1305)),
    (0.3667, (0.0038, 0.0481, 0.0915)),
    (0.4000, (0.0025, 0.0321, 0.0611)),
    (0.4333, (0.0016, 0.0202, 0.0383)),
    (0.4667, (0.0009, 0.0116, 0.0221)),
    (0.5000, (0.0112, 0.0112, 0.0112)),
    (0.5333, (0.0182, 0.0085, 0.0017)),
    (0.5667, (0.0305, 0.0149, 0.0053)),
    (0.6000, (0.0486, 0.0237, 0.0088)),
    (0.6333, (0.0727, 0.0355, 0.0132)),
    (0.6667, (0.1037, 0.0507, 0.0188)),
    (0.7000, (0.1425, 0.0697, 0.0258)),
    (0.7333, (0.1900, 0.0929, 0.0344)),
    (0.7667, (0.2470, 0.1208, 0.0447)),
    (0.8000, (0.3143, 0.1537, 0.0569)),
    (0.8333, (0.3929, 0.1921, 0.0712)),
    (0.8667, (0.4836, 0.2365, 0.0876)),
    (0.9000, (0.5873, 0.2872, 0.1064)),
    (0.9333, (0.7049, 0.3447, 0.1277)),
    (0.9667, (0.7661, 0.4249, 0.2069)),
    (1.0000, (0.8186, 0.5174, 0.3145)),
]
def ramp_chroma(stops, n=33):
    """CIE C* along a ramp (linear-RGB interpolation, as ColorRamp does) and
    the worst mirrored-arm mismatch.  The partner of ramp_lightness."""
    import numpy as np
    t = np.array([s[0] for s in stops]); C = np.array([s[1] for s in stops])
    x = np.linspace(0, 1, n)
    rgb = np.stack([np.interp(x, t, C[:, i]) for i in range(3)], 1)
    M = np.array([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722],
                  [0.0193, 0.1192, 0.9505]])
    X = rgb @ M.T / np.array([0.95047, 1.0, 1.08883])
    f = np.where(X > 0.008856, np.cbrt(X), 7.787 * X + 16 / 116)
    ch = np.hypot(500 * (f[:, 0] - f[:, 1]), 200 * (f[:, 1] - f[:, 2]))
    return x, ch, float(np.abs(ch - ch[::-1]).max())


def ramp_lightness(stops, n=33):
    """CIE L* along a ramp sampled the way ColorRamp interpolates (linear
    RGB between stops).  For a diverging ramp, returns the worst |L*(0.5-d) -
    L*(0.5+d)| too: the number that says whether the arms are matched."""
    import numpy as np
    t = np.array([s[0] for s in stops]); C = np.array([s[1] for s in stops])
    x = np.linspace(0, 1, n)
    rgb = np.stack([np.interp(x, t, C[:, i]) for i in range(3)], 1)
    Y = rgb @ np.array([0.2126, 0.7152, 0.0722])
    L = np.where(Y > 0.008856, 116 * np.cbrt(Y) - 16, 903.3 * Y)
    return x, L, float(np.abs(L - L[::-1]).max())


ICEFIRE = [(0.00, (0.03, 0.09, 0.30)), (0.35, (0.10, 0.55, 0.85)),
           (0.55, (0.92, 0.94, 0.96)), (0.75, (0.95, 0.55, 0.15)),
           (1.00, (0.75, 0.05, 0.03))]


def principled(mat_name, base=(0.8, 0.8, 0.8), rough=0.4, metallic=0.0):
    m = bpy.data.materials.new(mat_name)
    m.use_nodes = True
    p = m.node_tree.nodes["Principled BSDF"]
    p.inputs["Base Color"].default_value = (*base, 1)
    p.inputs["Roughness"].default_value = rough
    p.inputs["Metallic"].default_value = metallic
    # ships as the SKIN preset (1.0, 0.2, 0.1): white turns salmon
    if "Subsurface Radius" in p.inputs:
        p.inputs["Subsurface Radius"].default_value = (1.0, 1.0, 1.0)
    return m, p


# ----------------------------------------------------------------------- mesh
def mesh_from_arrays(name, verts, faces, attrs=None):
    """verts (N,3) float, faces (M,K) int (uniform K). attrs: {name: (domain, array)}"""
    import numpy as np
    me = bpy.data.meshes.new(name)
    verts = np.ascontiguousarray(verts, dtype=np.float32)
    faces = np.ascontiguousarray(faces, dtype=np.int32)
    nv, nf, k = len(verts), len(faces), faces.shape[1]
    me.vertices.add(nv)
    me.vertices.foreach_set("co", verts.ravel())
    me.loops.add(nf * k)
    me.loops.foreach_set("vertex_index", faces.ravel())
    me.polygons.add(nf)
    me.polygons.foreach_set("loop_start", np.arange(nf, dtype=np.int32) * k)
    me.polygons.foreach_set("loop_total", np.full(nf, k, dtype=np.int32))
    me.update()
    me.validate()
    for an, (domain, arr) in (attrs or {}).items():
        arr = np.ascontiguousarray(arr, dtype=np.float32)
        a = me.attributes.new(an, "FLOAT", domain)
        a.data.foreach_set("value", arr.ravel())
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    return ob


def shade_smooth(ob):
    me = ob.data
    import numpy as np
    me.polygons.foreach_set("use_smooth", np.ones(len(me.polygons), dtype=np.int32))
    me.update()


_EEVEE_FIXED = [False]


def render(path, frame=None):
    sc = bpy.context.scene
    if sc.render.engine == "BLENDER_EEVEE" and not _EEVEE_FIXED[0]:
        eevee_fix_materials()          # needs the finished material set
        _EEVEE_FIXED[0] = True
    if frame is not None:
        sc.frame_set(frame)
    sc.render.filepath = path
    import time as _t
    t0 = _t.time()
    bpy.ops.render.render(write_still=True)
    print(f"RENDERED {path}  {_t.time() - t0:.2f}s  [{sc.render.engine}]")


def mesh_from_polys(name, verts, polys, attrs=None):
    """Mixed-size polygons (foamToVTK patches are tris + quads)."""
    import numpy as np
    me = bpy.data.meshes.new(name)
    verts = np.ascontiguousarray(verts, dtype=np.float32)
    counts = np.array([len(p) for p in polys], dtype=np.int32)
    flat = np.concatenate([np.asarray(p, dtype=np.int32) for p in polys])
    starts = np.r_[0, np.cumsum(counts)[:-1]].astype(np.int32)
    me.vertices.add(len(verts))
    me.vertices.foreach_set("co", verts.ravel())
    me.loops.add(len(flat))
    me.loops.foreach_set("vertex_index", flat)
    me.polygons.add(len(counts))
    me.polygons.foreach_set("loop_start", starts)
    me.polygons.foreach_set("loop_total", counts)
    me.update()
    me.validate()
    for an, (domain, arr) in (attrs or {}).items():
        arr = np.ascontiguousarray(arr, dtype=np.float32)
        a = me.attributes.new(an, "FLOAT", domain)
        a.data.foreach_set("value", arr.ravel())
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    return ob


# perceptually-uniform sequential, colourblind-safe (matplotlib viridis, 5 stops)
VIRIDIS = [(0.00, (0.267, 0.005, 0.329)), (0.25, (0.229, 0.322, 0.545)),
           (0.50, (0.128, 0.567, 0.551)), (0.75, (0.369, 0.789, 0.383)),
           (1.00, (0.993, 0.906, 0.144))]
MAGMA = [(0.00, (0.001, 0.000, 0.014)), (0.25, (0.232, 0.059, 0.437)),
         (0.50, (0.550, 0.161, 0.506)), (0.75, (0.919, 0.411, 0.374)),
         (1.00, (0.987, 0.991, 0.750))]

DIVERGING = {"coolwarm", "vort"}  # ramps whose midpoint means "zero"


def symmetric_range(values, pct=(1.0, 99.0)):
    """Robust range centred on zero: m = max(|P_lo|, |P_hi|) -> (-m, +m).
    A diverging ramp's white point is its midpoint, so an asymmetric range
    puts white somewhere that is not zero."""
    import numpy as np
    lo, hi = np.percentile(np.asarray(values), pct)
    m = float(max(abs(lo), abs(hi)))
    return -m, m


# ------------------------------------------------------------------- legend
_LEGEND_BG = (0.015, 0.017, 0.022)


def _emit_mat(name, color=(0.9, 0.91, 0.93), strength=1.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    o = nt.nodes.new("ShaderNodeOutputMaterial")
    e = nt.nodes.new("ShaderNodeEmission")
    e.inputs["Color"].default_value = (*color, 1)
    e.inputs["Strength"].default_value = strength
    nt.links.new(e.outputs["Emission"], o.inputs["Surface"])
    return m, nt, e


# Blender clamps Curve.size at 1e-4 and does it SILENTLY -- a legend sized
# for a 19 mm case asked for 1.6e-5 and got 1e-4, so every label came out 6x
# too large and overlapped the picture.  Object scale is not clamped, so the
# shortfall is taken there.  Any case measured in millimetres hits this.
MIN_FONT = 1e-4


def _text(cam, body, loc, size, align="LEFT", color=(0.88, 0.90, 0.94)):
    k = 1.0
    if size < MIN_FONT:
        k = size / MIN_FONT
        size = MIN_FONT
    cu = bpy.data.curves.new(f"T{body}", type="FONT")
    cu.body = body
    cu.size = size
    cu.align_x = align
    cu.align_y = "BOTTOM"
    ob = bpy.data.objects.new(f"T{body}", cu)
    bpy.context.collection.objects.link(ob)
    ob.parent = cam
    ob.matrix_parent_inverse.identity()
    ob.location = loc
    ob.scale = (k, k, k)
    m, _, _ = _emit_mat(f"TM{body}", color)
    ob.data.materials.append(m)
    return ob


def legend(cam, stops, vmin, vmax, label, unit="", sub="", fmt="{:+.2f}",
           dist=1.0, width=0.32, margin=(0.050, 0.115), bar_h=0.019,
           text_h=0.026, ticks=5, transfer=1.0, clip=(False, False),
           true_range=None, headline="", plate=True):
    """A colour bar with numbers, parented to the camera so it sits at a fixed
    place in frame. Generated from the same ramp the shader uses -- nothing to
    draw by hand, which is the point: under shapes (A) and (B) nobody is there
    to add one in post.

    transfer   the exponent the SHADER applies (ramp Fac = u**transfer). Bar
               position x therefore means u = x**(1/transfer), so the tick
               VALUES are spaced non-linearly while the bar stays a straight
               gradient. The ramp shape is a visual choice; the range printed
               on the bar is a factual claim, so the transfer must never be
               allowed to move the end values.
    clip       (lo, hi) -- draw an arrowhead past that end of the bar to say
               "the field continues past this value". A clipped scale that
               does not declare its clipping misstates the field.
    true_range (min, max) of the actual field, printed in the caption whenever
               it reaches past the bar.
    headline   an optional larger first line -- for the one measured number
               the frame exists to show (e.g. a Strouhal number).
    plate      an opaque panel behind the whole block.  FONT curves emit but
               do NOT occlude in either engine, so without it anything in the
               scene draws straight across the label and tick numbers; only
               the mesh bar and arrowheads hid what was behind them."""
    sc = bpy.context.scene
    aspect = sc.render.resolution_x / sc.render.resolution_y
    half_w = dist * math.tan(cam.data.angle / 2.0)
    half_h = half_w / aspect
    W, H = 2 * half_w, 2 * half_h

    x0 = -half_w + margin[0] * W
    y0 = -half_h + margin[1] * H
    bw, bh = width * W, bar_h * H

    # the bar
    me = bpy.data.meshes.new("LegendBar")
    me.from_pydata([(x0, y0, -dist), (x0 + bw, y0, -dist),
                    (x0 + bw, y0 + bh, -dist), (x0, y0 + bh, -dist)],
                   [], [(0, 1, 2, 3)])
    bar = bpy.data.objects.new("LegendBar", me)
    parts = [bar]
    bpy.context.collection.objects.link(bar)
    bar.parent = cam
    bar.matrix_parent_inverse.identity()
    m, nt, em = _emit_mat("LegendBarMat", strength=1.0)
    tex = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    rp = ramp_nodes(nt, stops)
    nt.links.new(tex.outputs["Generated"], sep.inputs["Vector"])
    nt.links.new(sep.outputs["X"], rp.inputs["Fac"])
    nt.links.new(rp.outputs["Color"], em.inputs["Color"])
    bar.data.materials.append(m)

    th = text_h * H
    parts.append(_text(cam, f"{label}" + (f"  [{unit}]" if unit else ""),
                       (x0, y0 + bh + 0.45 * th, -dist), th))
    if headline:
        parts.append(_text(cam, headline, (x0, y0 + bh + 2.0 * th, -dist),
                           th * 1.25, color=(0.95, 0.96, 0.98)))
    for i in range(ticks):
        f = i / (ticks - 1)
        u = f ** (1.0 / transfer) if transfer != 1.0 else f
        v = vmin + u * (vmax - vmin)
        al = "LEFT" if i == 0 else ("RIGHT" if i == ticks - 1 else "CENTER")
        parts.append(_text(cam, fmt.format(v), (x0 + f * bw, y0 - 1.35 * th, -dist),
                           th * 0.85, align=al, color=(0.72, 0.75, 0.80)))
    # arrowheads: "the field continues past this end of the scale"
    ah = bh * 0.95
    for end, is_clipped in enumerate(clip):
        if not is_clipped:
            continue
        sgn = -1.0 if end == 0 else 1.0
        xb = (x0 - 0.012 * W) if end == 0 else (x0 + bw + 0.012 * W)
        tip = xb + sgn * ah
        tm = bpy.data.meshes.new(f"LegendArrow{end}")
        tm.from_pydata([(xb, y0, -dist), (xb, y0 + bh, -dist),
                        (tip, y0 + bh / 2, -dist)], [], [(0, 1, 2)])
        ao = bpy.data.objects.new(f"LegendArrow{end}", tm)
        bpy.context.collection.objects.link(ao)
        ao.parent = cam
        ao.matrix_parent_inverse.identity()
        am, _, _ = _emit_mat(f"LegendArrowMat{end}",
                             stops[0][1] if end == 0 else stops[-1][1])
        ao.data.materials.append(am)
        parts.append(ao)

    cap = sub
    if true_range is not None:
        a, b = true_range
        if a < vmin - 1e-9 or b > vmax + 1e-9:
            cap = (cap + "   " if cap else "") + \
                  f"field {a:.6g} to {b:.6g}" + (f" {unit}" if unit and unit != "-" else "") + \
                  "  -  scale clipped"
    if cap:
        parts.append(_text(cam, cap, (x0, y0 - 2.85 * th, -dist), th * 0.78,
                           color=(0.50, 0.53, 0.58)))
    if plate:
        # bounds of everything just made, measured in camera space from the
        # evaluated objects rather than guessed from a character width
        bpy.context.view_layer.update()
        lo = [1e30, 1e30]; hi = [-1e30, -1e30]
        for ob in parts:
            for c in ob.bound_box:
                x = ob.location.x + c[0] * ob.scale.x
                y = ob.location.y + c[1] * ob.scale.y
                lo = [min(lo[0], x), min(lo[1], y)]
                hi = [max(hi[0], x), max(hi[1], y)]
        pad = 0.9 * th
        z = -dist * 1.002                       # just behind the legend
        pm = bpy.data.meshes.new("LegendPlate")
        pm.from_pydata([(lo[0] - pad, lo[1] - pad, z), (hi[0] + pad, lo[1] - pad, z),
                        (hi[0] + pad, hi[1] + pad, z), (lo[0] - pad, hi[1] + pad, z)],
                       [], [(0, 1, 2, 3)])
        po = bpy.data.objects.new("LegendPlate", pm)
        bpy.context.collection.objects.link(po)
        po.parent = cam
        po.matrix_parent_inverse.identity()
        pmat, _, _ = _emit_mat("LegendPlateMat", _LEGEND_BG)
        po.data.materials.append(pmat)
    return bar


def studio_world():
    """One background for every shot so the three read as one family."""
    return world_gradient((0.016, 0.018, 0.024), (0.004, 0.004, 0.006), 1.0)


def ground_plane(centre, z, size, base=(0.085, 0.09, 0.105), rough=0.8):
    import numpy as np
    me = bpy.data.meshes.new("Ground")
    cx, cy = float(centre[0]), float(centre[1])
    me.from_pydata([(cx - size, cy - size, z), (cx + size, cy - size, z),
                    (cx + size, cy + size, z), (cx - size, cy + size, z)],
                   [], [(0, 1, 2, 3)])
    ob = bpy.data.objects.new("Ground", me)
    bpy.context.collection.objects.link(ob)
    m, _ = principled("GroundMat", base=base, rough=rough)
    ob.data.materials.append(m)
    return ob

# ------------------------------------------------------------------ eevee
EEVEE = "BLENDER_EEVEE"            # Blender 5.2: "Next" dropped from the id


def setup_eevee(samples=64, res=(1920, 1080), transparent=False,
                view_transform="Standard", raytracing=True, volumes=64,
                motion_blur=False, shutter=0.5):
    """Eevee at settings chosen to match the Cycles look, not to flatter it.

    Raytracing ON: without it there is no contact occlusion under the geometry
    and the ground reads as a decal. Volumetrics get their own sample count --
    Eevee marches the volume in screen space, so `volumetric_samples` is the
    knob that matters, not `taa_render_samples`.
    """
    import os
    sc = bpy.context.scene
    sc.render.engine = EEVEE
    ee = sc.eevee
    ee.taa_render_samples = samples
    # env overrides so the cost of each Eevee feature can be measured without
    # editing every call site
    ee.use_shadows = os.environ.get("OFS_EEVEE_SHADOWS", "1") != "0"
    ee.shadow_ray_count = int(os.environ.get("OFS_EEVEE_SHADOWRAYS", 16))
    ee.shadow_step_count = int(os.environ.get("OFS_EEVEE_SHADOWSTEPS", 6))
    if os.environ.get("OFS_EEVEE_RT"):
        raytracing = os.environ["OFS_EEVEE_RT"] != "0"
    ee.use_raytracing = raytracing
    if raytracing:
        ee.ray_tracing_method = "SCREEN"
        ee.use_fast_gi = True
    ee.volumetric_samples = int(os.environ.get("OFS_EEVEE_VOLSAMP", volumes))
    ee.use_volumetric_shadows = True
    ee.volumetric_ray_depth = 4
    sc.render.resolution_x, sc.render.resolution_y = res
    sc.render.resolution_percentage = 100
    sc.render.film_transparent = transparent
    sc.view_settings.view_transform = view_transform
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGBA" if transparent else "RGB"
    sc.render.use_motion_blur = motion_blur
    if motion_blur:
        sc.render.motion_blur_shutter = shutter
    return False                                  # no GPU-device bookkeeping


def is_eevee():
    return bpy.context.scene.render.engine == EEVEE


def setup_render(engine="cycles", **kw):
    """Dispatch on engine name so every script takes `--engine eevee`."""
    if str(engine).lower().startswith("ee"):
        drop = ("denoise", "max_bounces", "volume_steps")
        kw = {k: v for k, v in kw.items() if k not in drop}
        return setup_eevee(**kw)
    kw.pop("volumes", None)
    kw.pop("motion_blur", None)
    kw.pop("shutter", None)
    return setup_cycles(**kw)


def eevee_fix_materials():
    """Eevee Next needs blended transparency declared per material.

    Cycles just traces through a Transparent BSDF. Eevee rasterises, so a
    material carrying one renders as dithered noise unless the surface render
    method is BLENDED. Call after the scene is built, before rendering.
    """
    if bpy.context.scene.render.engine != EEVEE:
        return 0
    n = 0
    for m in bpy.data.materials:
        if not m.use_nodes:
            continue
        kinds = {nd.bl_idname for nd in m.node_tree.nodes}
        if "ShaderNodeBsdfTransparent" in kinds or "ShaderNodeMixShader" in kinds:
            for attr, val in (("surface_render_method", "BLENDED"),
                              ("use_transparency_overlap", True),
                              ("use_backface_culling", False)):
                if hasattr(m, attr):
                    setattr(m, attr, val)
            n += 1
    print(f"eevee: {n} material(s) switched to blended transparency")
    return n
