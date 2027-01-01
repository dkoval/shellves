"""Orthographic instrument for the Shellves volume gauge. Run in Blender, offline."""

import bpy as b
import sys
from mathutils import Vector
from math import cos, sin, pi
from pathlib import Path

here = Path(__file__).resolve().parents[2] / "output" / "instruments"
here.mkdir(parents=True, exist_ok=True)
version = sys.argv[-1] if "--" in sys.argv else "01"
if not version.isdecimal():
    raise ValueError("Use a numeric render version such as 01")
scene = b.context.scene
b.ops.wm.read_factory_settings(use_empty=True)
scene = b.context.scene
scene.render.engine = "CYCLES"
scene.cycles.samples = 36
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 4
scene.render.film_transparent = True
scene.render.resolution_x = 720
scene.render.resolution_y = 480
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGBA"
scene.world = b.data.worlds.new("Deep water")
scene.world.color = (0.055, 0.091, 0.18)
scene.view_settings.view_transform = "AgX"
scene.view_settings.look = "AgX - Medium High Contrast"


def paint(name, c, metal=0, rough=0.3, emit=0):
    m = b.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes.get("Principled BSDF").inputs
    p["Base Color"].default_value = (*c, 1)
    p["Metallic"].default_value = metal
    p["Roughness"].default_value = rough
    if emit:
        p["Emission Color"].default_value = (*c, 1)
        p["Emission Strength"].default_value = emit
    return m


rim = paint("Satin titanium", (0.26, 0.39, 0.53), 0.88, 0.18)
shell = paint("Midnight alloy", (0.044, 0.094, 0.164), 0.86, 0.24)
panel = paint("Brushed surface", (0.095, 0.16, 0.26), 0.8, 0.29)
black = paint("Gaskets", (0.004, 0.01, 0.024), 0.52, 0.3)
glass = paint("Inset", (0.012, 0.035, 0.075), 0.65, 0.17)
light = paint("Ion edge", (0.03, 0.61, 1), 0.3, 0.22, 5)
led = paint("Indicator", (0.23, 0.82, 1), 0.25, 0.25, 8)
tick = paint("Etched marks", (0.34, 0.55, 0.72), 0.47, 0.3, 0.28)


def assign(o, name, mat):
    o.name = name
    o.data.materials.append(mat)
    return o


def bevel(o, amount):
    if amount:
        mod = o.modifiers.new("Machined edges", "BEVEL")
        mod.width = amount
        mod.segments = 4
        mod.harden_normals = True
        mod = o.modifiers.new("Normals", "WEIGHTED_NORMAL")
        mod.keep_sharp = True


def disk(name, r, z, depth, mat, edge=0.015):
    b.ops.mesh.primitive_cylinder_add(vertices=192, radius=r, depth=depth, location=(0, 0, z))
    o = assign(b.context.object, name, mat)
    for f in o.data.polygons:
        f.use_smooth = len(f.vertices) == 4
    bevel(o, edge)


def ring(name, r, z, t, mat):
    b.ops.mesh.primitive_torus_add(
        major_segments=192, minor_segments=10, major_radius=r, minor_radius=t, location=(0, 0, z)
    )
    o = assign(b.context.object, name, mat)
    for p in o.data.polygons:
        p.use_smooth = True


def segments(name, r, z, w, h, mat, arcs):
    vertices = []
    faces = []
    for a0, a1 in arcs:
        count = max(1, int((a1 - a0) * 36))
        for i in range(count + 1):
            a = a0 + (a1 - a0) * i / count
            n = len(vertices)
            for radius, dz in [(r - w, 0), (r, 0), (r, h), (r - w, h)]:
                vertices.append((radius * cos(a), radius * sin(a), z + dz))
            if i:
                for j in range(4):
                    k = (j + 1) % 4
                    faces.append((n - 4 + j, n - 4 + k, n + k, n + j))
            if i in (0, count):
                faces.append((n, n + 1, n + 2, n + 3))
    mesh = b.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    o = b.data.objects.new(name, mesh)
    scene.collection.objects.link(o)
    assign(o, name, mat)


def radial(n, portion, offset=0):
    return [(2 * pi * (i + offset) / n, 2 * pi * (i + offset + portion) / n) for i in range(n)]


disk("Foot", 1.40, -0.815, 0.17, black, 0.06)
disk("Plinth", 1.65, -0.706, 0.145, shell, 0.04)
ring("Ground light", 1.526, -0.777, 0.022, light)
disk("Core", 1.42, -0.01, 1.39, black, 0.045)
for i, z in enumerate([-0.49, -0.035, 0.42]):
    disk("Inner diffuser", 1.62, z - 0.122, 0.138, glass)
    disk("Lit seam", 1.72, z - 0.112, 0.036, light, 0.012)
    disk("Bottom edge", 1.727, z - 0.05, 0.055, rim)
    disk("Armor", 1.80, z + 0.061, 0.237, shell, 0.057)
    disk("Silver band", 1.797, z + 0.122, 0.036, rim, 0.012)
    segments("Panel seams", 1.802, z - 0.014, 0.012, 0.109, black, radial(12, 0.025, 0.22))
    segments(
        "Cooling vents",
        1.804,
        z + 0.010,
        0.018,
        0.062,
        black,
        [(a + j * 0.024, a + j * 0.024 + 0.011) for a in [-2.46, -1.23] for j in range(15)],
    )
    segments("Panel inset", 1.810, z - 0.017, 0.025, 0.108, black, [(-1.88, -1.26)])
    segments("Status strip", 1.814, z + 0.022, 0.014, 0.026, light, [(-1.837, -1.49)])
    segments(
        "Status lamps", 1.814, z + 0.019, 0.015, 0.037, led, [(-1.425, -1.395), (-1.363, -1.333)]
    )
    ring("Polished edge", 1.74, z + 0.166, 0.009, rim)
    disk("Step", 1.70, z + 0.157, 0.11, panel, 0.024)
disk("Cap", 1.73, 0.638, 0.112, panel, 0.038)
ring("Rim light", 1.69, 0.693, 0.018, light)
disk("Recess", 1.61, 0.69, 0.038, black)
disk("Face", 1.52, 0.712, 0.06, shell, 0.023)
segments("Sectors", 1.486, 0.741, 0.19, 0.007, panel, radial(10, 0.965, 0.267))
segments("Calibration", 1.58, 0.712, 0.052, 0.008, tick, radial(128, 0.32))
ring("Fine step", 1.277, 0.74, 0.012, rim)
disk("Etch", 1.18, 0.747, 0.035, panel)
ring("Well", 1.05, 0.767, 0.018, black)
ring("Crown", 0.991, 0.771, 0.013, light)
disk("Polished core", 0.915, 0.767, 0.05, glass, 0.022)
ring("Inner", 0.815, 0.798, 0.009, rim)
segments("Orbital mark", 0.5, 0.799, 0.105, 0.014, tick, [(0, pi)])
for j in range(3):
    b.ops.mesh.primitive_cube_add(size=1, location=(0, -0.078 - j * 0.144, 0.806))
    o = assign(b.context.object, "Horizon", tick)
    o.scale = (1.16 - j * 0.29, 0.09, 0.015)
disk("Signal", 0.129, 0.818, 0.018, light, 0.005)


def aim(o, pos, target=(0, 0, 0)):
    o.location = pos
    o.rotation_euler = (Vector(target) - Vector(pos)).to_track_quat("-Z", "Y").to_euler()


def area(name, pos, strength, w, h, c):
    data = b.data.lights.new(name, "AREA")
    data.energy = strength
    data.shape = "RECTANGLE"
    data.size = w
    data.size_y = h
    data.color = c
    o = b.data.objects.new(name, data)
    scene.collection.objects.link(o)
    aim(o, pos)
    return o


area("Key", (-5, -4, 6), 510, 3, 7, (0.61, 0.8, 1))
area("Top strip", (2.6, 5, 4), 145, 2.4, 1, (0.68, 0.84, 1))
area("Rim", (-3, 4, 1), 425, 1, 6, (0.45, 0.65, 1))
area("Front", (3, -6, 1), 180, 1.2, 6, (0.34, 0.62, 0.97))
accent = area("Reflection", (5, 2, 2), 590, 2, 5, (0.08, 0.72, 1))
camera = b.data.cameras.new("Ortho")
camera.type = "ORTHO"
camera.ortho_scale = 6.4
cam = b.data.objects.new("Gauge view", camera)
scene.collection.objects.link(cam)
aim(cam, (0, -10, 4.6))
scene.camera = cam
for name in ["ice", "amber"]:
    if name == "amber":
        for mat, color in [(light, (1, 0.32, 0.022)), (led, (1, 0.59, 0.185))]:
            node = mat.node_tree.nodes.get("Principled BSDF")
            for key in ["Base Color", "Emission Color"]:
                node.inputs[key].default_value = (*color, 1)
        accent.data.color = (1, 0.32, 0.095)
    path = here / (name + "-" + version)
    assert not path.with_suffix(".blend").exists()
    scene.render.filepath = str(path.with_suffix(".png"))
    b.ops.wm.save_as_mainfile(filepath=str(path.with_suffix(".blend")))
    b.ops.render.render(write_still=True)
