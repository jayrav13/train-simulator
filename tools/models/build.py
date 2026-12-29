"""Turn the downloaded models into the GLBs the simulator loads.

Run: npm run models   (needs Blender)

Each output is in metres with the origin on the rail at the vehicle centre and the front
towards +Z in three.js. Nodes: `body`, `truck0` (front) and `truck1` with their origin on the
rail, and under each truck two axles, `axle0` to `axle3` from the front, with their origin on
the axle line and the wheel radius in the `radius` property.
"""
import collections
import math
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Color, Matrix, Vector

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / 'assets/source'
OUT = ROOT / 'public/models'


def load(name):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(SOURCE / name / 'scene.gltf'))
    keep = []
    for o in list(bpy.data.objects):
        if o.type != 'MESH' or not o.data.polygons or o.name.startswith('Icosphere'):
            continue
        world = o.matrix_world.copy()
        o.parent = None
        o.matrix_world = Matrix()
        if o.data.users > 1:
            o.data = o.data.copy()
        o.data.transform(world)
        keep.append(o)
    for o in list(bpy.data.objects):
        if o not in keep:
            bpy.data.objects.remove(o)
    return keep


def bounds(points):
    p = np.asarray(points)
    return p.min(axis=0), p.max(axis=0)


def coords(o):
    a = np.empty(len(o.data.vertices) * 3)
    o.data.vertices.foreach_get('co', a)
    return a.reshape(-1, 3)


def select(*objects):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]


def split(o, part_of):
    """Split into connected pieces and group them by part_of(lo, hi)."""
    points = coords(o)
    ids = {}
    weld = [ids.setdefault(tuple(p), len(ids)) for p in np.round(points, 3)]
    parent = list(range(len(ids)))

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    for f in o.data.polygons:
        a = find(weld[f.vertices[0]])
        for v in f.vertices[1:]:
            parent[find(weld[v])] = a
    pieces = collections.defaultdict(set)
    for f in o.data.polygons:
        pieces[find(weld[f.vertices[0]])].update(f.vertices)
    part = {k: part_of(*bounds(points[list(v)])) for k, v in pieces.items()}
    faces = [part[find(weld[f.vertices[0]])] for f in o.data.polygons]
    out = {}
    for name in sorted(set(faces)):
        c = o.copy()
        c.data = o.data.copy()
        bpy.context.collection.objects.link(c)
        drop = [i for i, n in enumerate(faces) if n != name]
        if drop:
            select(c)
            bpy.ops.object.mode_set(mode='EDIT')
            bpy.ops.mesh.select_mode(type='FACE')
            bpy.ops.mesh.select_all(action='DESELECT')
            bpy.ops.object.mode_set(mode='OBJECT')
            c.data.polygons.foreach_set('select', [n != name for n in faces])
            bpy.ops.object.mode_set(mode='EDIT')
            bpy.ops.mesh.delete(type='FACE')
            bpy.ops.object.mode_set(mode='OBJECT')
        out[name] = c
    bpy.data.objects.remove(o)
    return out


def join(name, objects):
    select(*objects)
    if len(objects) > 1:
        bpy.ops.object.join()
    o = objects[0]
    o.name = o.data.name = name
    bpy.ops.object.material_slot_remove_unused()
    return o


def wheelset(name, x, radius, material):
    """A turned axle with two wheels. (radius from the axle line, distance from the centre)"""
    profile = [
        (0.0, 0.80), (0.11, 0.80), (0.12, 0.745), (radius - 0.10, 0.745), (radius - 0.07, 0.83),
        (radius, 0.83), (radius, 0.735), (radius + 0.025, 0.725), (radius + 0.025, 0.70),
        (radius - 0.07, 0.70), (radius - 0.10, 0.715), (0.12, 0.715), (0.085, 0.69), (0.085, 0.0),
    ]
    rings = profile + [(r, -y) for r, y in reversed(profile[:-1])]
    n = 32
    verts = [(x + r * math.cos(a), y, radius + r * math.sin(a))
             for r, y in rings for a in (2 * math.pi * k / n for k in range(n))]
    faces = [(i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k)
             for i in range(len(rings) - 1) for k in range(n)]
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    colors = me.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER')
    for f in me.polygons:
        tread = all(math.hypot(verts[v][0] - x, verts[v][2] - radius) > radius - 0.01 for v in f.vertices)
        for i in f.loop_indices:
            colors.data[i].color = (0.35, 0.35, 0.35, 1) if tread else (0.035, 0.028, 0.024, 1)
    me.materials.append(material)
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    me.validate()
    tread = next(f for f in me.polygons if abs(f.normal.y) < 0.01 and f.center.z > 1.9 * radius)
    assert tread.normal.z > 0, 'wheel faces point inwards'
    select(o)
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(35))
    return o


def place(o, origin, parent=None):
    """Move the object's origin without moving its geometry."""
    o.data.transform(Matrix.Translation(-Vector(origin)))
    o.location = Vector(origin) - (parent.location if parent else Vector())
    o.parent = parent


def assemble(parts, trucks, axles, radius):
    """`trucks` and `axles` are positions along x, front first."""
    turn = Matrix.Rotation(-math.pi / 2, 4, 'Z')  # front from +x to -y, which glTF calls +z
    for o in parts.values():
        o.data.transform(turn)
    place(parts['body'], (0, 0, 0))
    for t, x in enumerate(trucks):
        truck = parts[f'truck{t}']
        place(truck, (0, -x, 0))
        for a in (2 * t, 2 * t + 1):
            place(parts[f'axle{a}'], (0, -axles[a], radius), truck)
            parts[f'axle{a}']['radius'] = radius


def export(name):
    for o in bpy.data.objects:
        print(f'{name} {o.name}: {len(o.data.polygons)} faces, {len(o.data.materials)} materials')
    OUT.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(OUT / f'{name}.glb'), export_format='GLB', export_yup=True,
        export_extras=True, export_image_format='WEBP', export_image_quality=88,
        export_vertex_color='MATERIAL', export_animations=False)


def nearest(x, options):
    return min(range(len(options)), key=lambda i: abs(options[i] - x))


def principled(m):
    return next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')


def locomotive():
    objects = load('amtrak_cities_sprinter')
    # The model is too tall and narrow for its length, so each axis has its own scale:
    # 20.69 m over couplers, 2.92 m body width, 3.9 m to the cab roof.
    sx, sy, sz = 20.69 / 9.6444, 2.3, 2.0
    axle_z = -0.735
    radius = 0.559  # 44 inch wheels; the model's are larger
    axles = [2.825, 1.48, -1.53, -2.875]
    trucks = [(axles[0] + axles[1]) / 2, (axles[2] + axles[3]) / 2]
    body, parts = [], {}
    pantograph = []
    for o in objects:
        lo, hi = bounds(coords(o))
        x = (lo[0] + hi[0]) / 2
        if o.name.startswith('W1_Low'):
            i = nearest(x, axles)
            o.data.transform(Matrix.Translation((-axles[i], 0, -axle_z)))
            size = radius / ((hi[2] - lo[2]) / 2)
            o.data.transform(Matrix.Diagonal((size, 1.87, size, 1)))
            o.data.transform(Matrix.Translation((axles[i] * sx, 0, radius)))
            parts[f'axle{i}'] = join(f'axle{i}', [o])
            continue
        o.data.transform(Matrix.Translation((0, 0, -axle_z)))
        o.data.transform(Matrix.Diagonal((sx, sy, sz, 1)))
        o.data.transform(Matrix.Translation((0, 0, radius)))
        if o.name.startswith('W1-2'):
            for k, c in split(o, lambda lo, hi: nearest((lo[0] + hi[0]) / 2, [t * sx for t in trucks])).items():
                parts[f'truck{k}'] = join(f'truck{k}', [c])
        elif o.name.startswith('ef') and x < 0:
            pantograph.append(o)
        else:
            body.append(o)
    body += raise_pantograph(pantograph)
    parts['body'] = join('body', body)

    # Only the leading end shows lights, and only white ones.
    lit = parts['body'].data.materials[0]
    image = next(n.image for n in lit.node_tree.nodes if n.type == 'TEX_IMAGE' and 'emissive' in n.image.name.lower())
    px = np.array(image.pixels[:]).reshape(-1, 4)
    px[px[:, 0] > 1.6 * px[:, 1] + 0.02, :3] = 0
    image.pixels[:] = px.ravel()
    image.update()
    image.pack()
    principled(lit).inputs['Emission Strength'].default_value = 4
    lit.name = 'loco'
    unlit = lit.copy()
    unlit.name = 'loco_unlit'
    emission = principled(unlit).inputs['Emission Color']
    for link in list(emission.links):
        unlit.node_tree.links.remove(link)
    principled(unlit).inputs['Emission Strength'].default_value = 0
    me = parts['body'].data
    me.materials.append(unlit)
    for f in me.polygons:
        if f.center.x < 0:
            f.material_index = 1
    for n, o in parts.items():
        if n != 'body':
            o.data.materials[0] = unlit
    assemble(parts, [t * sx for t in trucks], [a * sx for a in axles], radius)
    export('acs64')


def raise_pantograph(objects):
    """Unfold the rear pantograph: lower arm about its base, upper arm about the knee."""
    angle = math.radians(24)
    arms = {k: next(o for o in objects if o.name.startswith(k)) for k in ('ef8', 'ef9-6')}
    lower = split(arms['ef8'], lambda lo, hi: 'arm' if hi[0] - lo[0] > 1 else 'base')
    lo, hi = bounds(coords(lower['arm']))
    pivot = Vector((lo[0] + 0.05, 0, (lo[2] + hi[2]) / 2))
    knee = Vector((hi[0], 0, pivot.z))
    up = Matrix.Rotation(-angle, 4, 'Y')  # +x end rises
    about = lambda p, r: Matrix.Translation(p) @ r @ Matrix.Translation(-p)
    lower['arm'].data.transform(about(pivot, up))
    lift = about(pivot, up) @ knee - knee
    lo, hi = bounds(coords(arms['ef9-6']))
    end = Vector((lo[0], 0, (lo[2] + hi[2]) / 2))
    joint = Vector((hi[0], 0, end.z))
    down = about(joint, Matrix.Rotation(angle, 4, 'Y'))
    head = Matrix.Translation(lift + (down @ end - end))
    out = list(lower.values())
    for o in objects:
        if o is arms['ef8']:
            continue
        if o is arms['ef9-6']:
            o.data.transform(Matrix.Translation(lift) @ down)
        elif o.name.startswith(('ef9-2', 'ef9-4')):
            o.data.transform(Matrix.Translation(lift))
        elif o.name.startswith('ef9-10'):
            o.data.transform(head)
            print('contact height', round(bounds(coords(o))[1][2], 2))
        out.append(o)
    return out


def end_walls(material):
    """Dark panels, facing outwards, behind the gap between roof and end door (source inches)."""
    me = bpy.data.meshes.new('ends')
    verts, faces = [], []
    for x, flip in ((0, False), (968.97, True)):
        i = len(verts)
        verts += [(x, y, z) for y, z in ((34, 115), (-34, 115), (-34, 143), (-14, 151), (14, 151), (34, 143))]
        ring = tuple(range(i, i + 6))
        faces.append(ring[::-1] if flip else ring)
    me.from_pydata(verts, [], faces)
    me.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER').data.foreach_set('color', [0.012, 0.012, 0.012, 1.0] * 12)
    me.materials.append(material)
    o = bpy.data.objects.new('ends', me)
    bpy.context.collection.objects.link(o)
    me.update()
    for f in me.polygons:
        assert f.normal.x * (f.center.x - 484) > 0
    return o


def coach():
    objects = load('budd_amfleet_1')
    inch = 0.0254
    middle, rail = 484.49, -1.2
    axles = [871.3, 767.0, 202.0, 97.67]
    trucks = [819.15, 149.85]
    radius = 19.9 * inch
    fit = Matrix.Diagonal((inch, inch, inch, 1)) @ Matrix.Translation((-middle, 0, -rail))
    steel = bpy.data.materials['mat5']
    glass = bpy.data.materials['glass']
    paint = bpy.data.materials.new('paint')
    paint.use_nodes = True
    paint.use_backface_culling = True
    node = paint.node_tree.nodes.new('ShaderNodeVertexColor')
    node.layer_name = 'Color'
    paint.node_tree.links.new(node.outputs['Color'], principled(paint).inputs['Base Color'])
    principled(paint).inputs['Roughness'].default_value = 0.5
    steel.name = 'stainless'
    principled(steel).inputs['Metallic'].default_value = 0.85
    principled(steel).inputs['Roughness'].default_value = 0.38
    principled(glass).inputs['Base Color'].default_value = (0.02, 0.025, 0.03, 1)
    principled(glass).inputs['Roughness'].default_value = 0.08
    principled(glass).inputs['Alpha'].default_value = 1  # there is no interior to see

    def part_of(lo, hi):
        x = (lo[0] + hi[0]) / 2
        a = nearest(x, axles)
        if abs(x - axles[a]) < 3 and lo[2] < 0 and hi[2] < 41:
            return f'axle{a}'
        t = nearest(x, trucks)
        return f'truck{t}' if abs(x - trucks[t]) < 78 and lo[2] < 25 and hi[2] < 47 else 'body'

    groups = collections.defaultdict(list)
    for o in objects:
        m = o.data.materials[0]
        if m not in (steel, glass):
            # The file holds sRGB values where linear ones belong.
            color = [max(Color((c, c, c)).from_srgb_to_scene_linear().r, 0.012)
                     for c in principled(m).inputs['Base Color'].default_value[:3]] + [1.0]
            layer = o.data.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER')
            layer.data.foreach_set('color', color * len(layer.data))
            o.data.materials[0] = paint
        whole = m.name not in ('Rust_brown1', 'Conrail_gray', 'Steel_gray')
        for k, c in ({'body': o} if whole else split(o, part_of)).items():
            groups[k].append(c)
    groups['body'].append(end_walls(paint))
    parts = {k: join(k, v) for k, v in groups.items()}
    for k, o in parts.items():
        o.data.transform(fit)
    m = lambda x: (x - middle) * inch
    # The model's own wheels have over 5,000 faces per axle.
    for i, x in enumerate(axles):
        bpy.data.objects.remove(parts[f'axle{i}'])
        parts[f'axle{i}'] = wheelset(f'axle{i}', m(x), radius, paint)
    assemble(parts, [m(t) for t in trucks], [m(a) for a in axles], radius)
    export('amfleet')


locomotive()
coach()
