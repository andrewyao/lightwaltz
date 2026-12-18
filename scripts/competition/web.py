"""Export the two live skins from the film scene without saving over it."""
from pathlib import Path
import bpy

OUT = Path.cwd() / 'src/render/assets'
OUT.mkdir(parents=True, exist_ok=True)


def fit_shorts(part, thigh, material):
    # build.py uses 24 vertices per ring. The film's opaque skirt hides
    # the leg panels. End the shorts just above the knee for the viewer.
    ring = 24
    assert len(part.data.vertices) == 10 * ring
    part.data.materials[0] = material
    for face in part.data.polygons:
        face.material_index = int(face.index >= 3 * ring)
    # Taper the upper two rings under the fitted waist.
    inv = thigh.inverted()
    for v in list(part.data.vertices)[:2 * ring]:
        local = inv @ v.co
        scale = .57 if v.index < ring else .82
        local.x *= scale
        local.z *= scale
        v.co = thigh @ local


def export(name):
    rig = bpy.data.objects[name]
    if name == 'Leader':
        patent = bpy.data.materials['Patent and satin'].copy()
        patent.name = 'Patent leather'
        inputs = patent.node_tree.nodes['Principled BSDF'].inputs
        inputs['Coat Weight'].default_value = .85
        inputs['Coat Roughness'].default_value = .14
    else:
        shorts = bpy.data.materials['Garnet velvet'].copy()
        shorts.name = 'Dance shorts'
        inputs = shorts.node_tree.nodes['Principled BSDF'].inputs
        inputs['Base Color'].default_value = (.10, .03, .01, 1)
    rig.data.pose_position = 'REST'
    bpy.ops.object.select_all(action='DESELECT')
    meshes = []
    for part in list(rig.users_collection[0].objects):
        # Head is supplied by the viewer, with moving eyelids. Keep its bone.
        if part.type != 'MESH' or part.name.split('.')[0] == 'Head':
            continue
        assert part.modifiers['Dance rig'].object == rig
        part.modifiers.remove(part.modifiers['Dance rig'])
        if name == 'Leader' and part.name.startswith(('lShoe', 'rShoe')):
            part.data.materials[0] = patent
        if name == 'Follower' and part.name.startswith(('lHip', 'rHip')):
            bone = rig.data.bones[part.name.split('.')[0]]
            fit_shorts(part, bone.matrix_local, shorts)
        bpy.context.view_layer.objects.active = part
        if 'Seams' in part.modifiers:
            bpy.ops.object.modifier_apply(modifier='Seams')
        part.select_set(True)
        meshes.append(part)

    # One skin with shared materials, one draw per fabric across both sides.
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.join()
    body = bpy.context.object
    body.name = name + ' wardrobe'
    body.parent = rig
    body.modifiers.new('Dance rig', 'ARMATURE').object = rig
    rig.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=str(OUT / (name.lower() + '.glb')), export_format='GLB',
        use_selection=True, export_animations=False, export_morph=False,
        export_texcoords=False, export_all_vertex_colors=False,
        export_meshopt_compression_enable=True,
    )


# The glTF exporter also inspects unselected armature modifiers.
for obj in bpy.context.scene.objects:
    if 'Dance rig' in obj.modifiers:
        obj.parent = obj.modifiers['Dance rig'].object

for dancer in ('Leader', 'Follower'):
    export(dancer)
