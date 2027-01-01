"""Shellves hardware. Render offline in Blender with -- chip 01, -- memory 01 or -- network 01."""

import sys
from math import cos, sin, pi
from pathlib import Path

import bpy
from mathutils import Vector

args = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
model, version = args or ("chip", "01")
if model not in ("chip", "memory", "network"):
    raise ValueError("Choose chip, memory or network")
if not version.isdecimal():
    raise ValueError("Supply a numeric take")
output = Path(__file__).resolve().parents[2] / "output" / "instruments"
output.mkdir(parents=True, exist_ok=True)
path = output / (model + "-" + version)
if path.with_suffix(".blend").exists() or path.with_suffix(".png").exists():
    raise FileExistsError("Choose a new take number")

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.world = bpy.data.worlds.new("Midnight")
scene.world.color = (0.046, 0.087, 0.17)
scene.render.engine = "CYCLES"
scene.cycles.samples = 32
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 4
scene.render.film_transparent = True
scene.render.resolution_x = 768
scene.render.resolution_y = 480
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGBA"
scene.view_settings.view_transform = "AgX"
scene.view_settings.look = "AgX - Medium High Contrast"


def coat(name, rgb, metal=0.8, rough=0.24, emission=0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes.get("Principled BSDF").inputs
    p["Base Color"].default_value = (*rgb, 1)
    p["Roughness"].default_value = rough
    p["Metallic"].default_value = metal
    if emission:
        p["Emission Color"].default_value = (*rgb, 1)
        p["Emission Strength"].default_value = emission
    return m


alloy = coat("Titanium", (0.28, 0.45, 0.62), 0.92, 0.17)
glass = coat("Sapphire", (0.008, 0.042, 0.102), 0.6, 0.18)
ink = coat("Gasket", (0.006, 0.014, 0.032), 0.46)
slate = coat("Anodized", (0.056, 0.108, 0.20))
gold = coat("Copper", (0.85, 0.36, 0.085), 0.76, 0.29, 0.32)
edge = coat("Edge lighting", (0.01, 0.59, 1.0), 0.22, 0.2, 4)
etched = coat("Etched metal", (0.10, 0.40, 0.65), 0.85, 0.22, 0.24)
white = coat("Opal", (0.58, 0.88, 1), 0.38, 0.25, 1.8)
sun = coat("Amber", (1.0, 0.30, 0.036), 0.28, 0.24, 3)


def block(name, x, y, z, width, length, h, mat, radius=0, angle=0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x, y, z))
    obj = bpy.context.object
    obj.name = name
    obj.scale = (width, length, h)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.rotation_euler.z = angle
    obj.data.materials.append(mat)
    if radius:
        bevel = obj.modifiers.new("Machined chamfer", "BEVEL")
        bevel.segments, bevel.width = 4, radius
        obj.modifiers.new("Normals", "WEIGHTED_NORMAL")


def trace(points, material, radius):
    wire = bpy.data.curves.new("Light guide", "CURVE")
    wire.dimensions = "3D"
    wire.bevel_depth = radius
    wire.bevel_resolution = 2
    line = wire.splines.new("POLY")
    line.points.add(len(points) - 1)
    for p, xy in zip(line.points, points):
        p.co = (*xy, 1)
    obj = bpy.data.objects.new(wire.name, wire)
    scene.collection.objects.link(obj)
    wire.materials.append(material)


violet = coat("Ultraviolet", (0.50, 0.19, 1.0), 0.22, 0.24, 4)
iris = coat("Iris alloy", (0.26, 0.17, 0.53))


def processor():
    for z, w, h, mat, bevel in [
        (-0.39, 3.60, 0.12, ink, 0.05),
        (-0.30, 3.62, 0.08, alloy, 0.035),
        (-0.24, 3.50, 0.05, edge, 0.016),
        (-0.14, 3.46, 0.17, slate, 0.055),
        (-0.02, 3.24, 0.10, ink, 0.035),
        (0.06, 3.18, 0.08, edge, 0.035),
        (0.21, 3.24, 0.25, alloy, 0.093),
        (0.324, 3.06, 0.08, ink, 0.03),
        (0.367, 2.96, 0.05, etched, 0.022),
        (0.385, 2.91, 0.075, glass, 0.035),
    ]:
        block("Package", 0, 0, z, w, w, h, mat, bevel)

    for side in range(4):
        a = side * pi / 2

        def turn(x, y, z):
            return x * cos(a) - y * sin(a), x * sin(a) + y * cos(a), z

        for j in range(-9, 10):
            x = j * 0.165
            block("Terminal", *turn(x, 1.81, -0.31), 0.087, 0.38, 0.094, gold, 0.017, a)
            block("Lead", *turn(x, 1.91, -0.39), 0.087, 0.11, 0.19, alloy, 0.02, a)
            if abs(j) <= 7:
                block("Via", *turn(x, 1.68, -0.05), 0.079, 0.11, 0.05, alloy, 0.013, a)
            if abs(j) <= 6:
                wire = [
                    turn(x, 1.96, -0.48),
                    turn(x, 2.17, -0.48),
                    turn(x * 1.36, 2.34 + abs(x) * 0.4, -0.48),
                    turn(x * 1.36, 2.85 + 0.18 * cos(j * 2.4), -0.48),
                ]
                trace(wire, edge if (j + side) % 4 == 2 else etched, 0.012)
                block("Pad", *wire[-1], 0.07, 0.07, 0.027, white, 0.009, a)
        for i in range(-13, 14):
            block(
                "Etch",
                *turn(i * 0.095, 1.33, 0.425),
                0.021,
                0.11 if i % 4 == 0 else 0.042,
                0.007,
                etched,
                angle=a,
            )
        block("Inset", *turn(0, 1.625, 0.2), 2.66, 0.018, 0.097, ink, 0.008, a)
        for i in range(3):
            block(
                "Diode",
                *turn(-1.07 + 0.18 * i, 1.638, 0.2),
                0.108,
                0.016,
                0.047,
                sun if not i else edge,
                0.005,
                a,
            )

    # The horizon mark is aligned with the camera across the diagonal of the die.
    def face(x, y):
        return x * cos(0.61) - y * sin(0.61), x * sin(0.61) + y * cos(0.61), 0.446

    trace(
        [face(0.69 * cos(t * pi / 64), 0.09 + 0.69 * sin(t * pi / 64)) for t in range(65)],
        white,
        0.082,
    )
    for i in range(3):
        block(
            "Horizon", *face(0, -0.12 - 0.235 * i), 1.84 - 0.45 * i, 0.14, 0.06, white, 0.026, 0.61
        )
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=64, radius=0.207, depth=0.053, location=face(0, 0.25)
    )
    bpy.context.object.data.materials.append(sun)


def memory():
    for bank in range(2):
        y = 0.51 - 1.02 * bank
        z = 0.22 - 0.44 * bank
        block("DIMM", 0, y, z, 5.26, 0.128, 1.65, glass, 0.055)
        block("Top spreader", 0, y, z + 0.46, 5.2, 0.29, 0.79, slate, 0.07)
        block("Rail", 0, y, z + 0.72, 5.16, 0.32, 0.21, alloy, 0.05)
        block("Diffuser", 0, y, z + 0.86, 5.09, 0.26, 0.115, violet, 0.036)
        for k in range(-4, 5):
            x = k * 0.55
            block("DRAM", x, y - 0.105, z - 0.144, 0.445, 0.141, 0.74, ink, 0.025)
            block("Die", x, y - 0.178, z - 0.144, 0.37, 0.012, 0.59, iris, 0.006)
            block("Window", x, y - 0.187, z - 0.15, 0.34, 0.012, 0.55, glass, 0.006)
            block("Fin", x, y, z + 0.494, 0.43, 0.39, 0.424, alloy, 0.052)
            block("Light bar", x, y - 0.2, z + 0.477, 0.29, 0.022, 0.041, violet, 0.009)
        for k in range(-25, 26):
            if k not in (-6, -5):
                block("Contact", k * 0.10, y - 0.064, z - 0.715, 0.079, 0.029, 0.211, gold)
        for side in (-1, 1):
            block("Side", side * 2.55, y, z + 0.05, 0.133, 0.343, 1.31, alloy, 0.028)


def network():
    block("Chassis", 0, 0.3, -0.23, 4.65, 2.53, 1.16, slate, 0.12)
    block("LED", 0, 0.3, 0.33, 4.63, 2.51, 0.09, edge, 0.036)
    block("Top", 0, 0.3, 0.45, 4.71, 2.56, 0.225, alloy, 0.09)
    block("Inset", 0, 0.3, 0.565, 4.44, 2.3, 0.028, glass, 0.013)
    for i in range(-11, 12):
        block("Vent", i * 0.169, 0.63, 0.588, 0.09, 0.92, 0.02, ink)
    for i in range(5):
        x = (i - 2) * 0.86
        block("RJ45 rim", x, -0.976, -0.24, 0.765, 0.214, 0.75, alloy, 0.053)
        block("Socket", x, -1.09, -0.24, 0.634, 0.029, 0.48, ink, 0.014)
        for j in range(6):
            block("Contact", x + (j - 2.5) * 0.081, -1.11, -0.43, 0.039, 0.016, 0.091, gold)
        for j in [-1, 1]:
            block("LED", x + j * 0.219, -1.097, 0.056, 0.109, 0.032, 0.044, edge if i % 2 else sun)
    for i, mat in [(-1, edge), (1, violet)]:
        x = 0.86 * i
        block("Plug", x, -1.283, -0.232, 0.578, 0.47, 0.381, glass, 0.05)
        for j in range(4):
            block(
                "Boot",
                x,
                -1.52 - j * 0.064,
                -0.23,
                0.49 - 0.033 * j,
                0.049,
                0.37 - 0.031 * j,
                mat if j == 0 else alloy,
                0.019,
            )
        cable = []
        for j in range(65):
            t = j / 64
            cable.append(
                (
                    x + i * 2.39 * (1 - cos(t * pi / 2)),
                    -1.702 - 1.5 * sin(t * pi / 1.48),
                    -0.23 + 0.29 * t * t,
                )
            )
        trace(cable, mat, 0.079)


{"chip": processor, "memory": memory, "network": network}[model]()


def place(data, pos):
    obj = bpy.data.objects.new(data.name, data)
    scene.collection.objects.link(obj)
    obj.location = pos
    obj.rotation_euler = (-Vector(pos)).to_track_quat("-Z", "Y").to_euler()
    return obj


for name, pos, color, power, width in [
    ("Softbox", (-4, -4, 6), (0.68, 0.83, 1), 440, 2.8),
    ("Horizon", (1, 5, 3), (0.36, 0.66, 1), 430, 1),
    ("Amber rim", (-5, 3, 1), (1, 0.38, 0.1), 250, 1),
    ("Sky", (5, -2, 4), (0.18, 0.63, 1), 620, 2.1),
]:
    light = bpy.data.lights.new(name, "AREA")
    light.shape = "RECTANGLE"
    light.size, light.size_y, light.color, light.energy = width, 5, color, power
    place(light, pos)

camera = bpy.data.cameras.new("Chip view")
camera.type = "ORTHO"
camera.ortho_scale = {"chip": 7.7, "memory": 5.99, "network": 7.15}[model]
scene.camera = place(
    camera, {"chip": (6, -8.6, 6.7), "memory": (4, -10, 3.8), "network": (-4.2, -10, 5.3)}[model]
)
if model == "network":
    scene.camera.location.y -= 0.75
    scene.camera.location.x += 0.44
scene.render.filepath = str(path.with_suffix(".png"))
bpy.ops.wm.save_as_mainfile(filepath=str(path.with_suffix(".blend")))
bpy.ops.render.render(write_still=True)
