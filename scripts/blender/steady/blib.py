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
    sc.cycles.transparent_max_bounces = 16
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


def render(path, frame=None):
    sc = bpy.context.scene
    if frame is not None:
        sc.frame_set(frame)
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    print("RENDERED", path)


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

DIVERGING = {"coolwarm"}          # ramps whose midpoint means "zero"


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


def _text(cam, body, loc, size, align="LEFT", color=(0.88, 0.90, 0.94)):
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
    m, _, _ = _emit_mat(f"TM{body}", color)
    ob.data.materials.append(m)
    return ob


def legend(cam, stops, vmin, vmax, label, unit="", sub="", fmt="{:+.2f}",
           dist=1.0, width=0.32, margin=(0.050, 0.115), bar_h=0.019,
           text_h=0.026, ticks=5, transfer=1.0, clip=(False, False),
           true_range=None):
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
               it reaches past the bar."""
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
    _text(cam, f"{label}" + (f"  [{unit}]" if unit else ""),
          (x0, y0 + bh + 0.45 * th, -dist), th)
    for i in range(ticks):
        f = i / (ticks - 1)
        u = f ** (1.0 / transfer) if transfer != 1.0 else f
        v = vmin + u * (vmax - vmin)
        al = "LEFT" if i == 0 else ("RIGHT" if i == ticks - 1 else "CENTER")
        _text(cam, fmt.format(v), (x0 + f * bw, y0 - 1.35 * th, -dist),
              th * 0.85, align=al, color=(0.72, 0.75, 0.80))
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

    cap = sub
    if true_range is not None:
        a, b = true_range
        if a < vmin - 1e-9 or b > vmax + 1e-9:
            cap = (cap + "   " if cap else "") + \
                  f"field {a:.6g} to {b:.6g}" + (f" {unit}" if unit and unit != "-" else "") + \
                  "  -  scale clipped"
    if cap:
        _text(cam, cap, (x0, y0 - 2.85 * th, -dist), th * 0.78,
              color=(0.50, 0.53, 0.58))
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
