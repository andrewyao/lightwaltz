"""Check the delivered scene after a fresh load, including the baked geometry.

Pass a share such as 2/4 after -- to check every fourth frame from the second.
"""
from pathlib import Path
import json, sys

import bpy
import numpy as np
from mathutils import Vector

s = bpy.context.scene
motion = json.loads((Path(bpy.path.abspath('//')) / 'motion.json').read_text())
N = len(motion['frames'])
share, shares = map(int, sys.argv[-1].split('/')) if '--' in sys.argv else (1, 1)
assert (s.frame_start, s.frame_end, s.render.fps) == (1, N, 30)
assert (s.render.resolution_x, s.render.resolution_y) == (1920, 1080)
assert s.sequence_editor.strips[0].sound.packed_file
assert s.sequence_editor.strips[0].duration == N
assert len(bpy.data.shape_keys) == 6
assert all(len(k.key_blocks) == N//2+1 for k in bpy.data.shape_keys)
assert len(bpy.data.cameras) == 4
rigs = [bpy.data.objects[name] for name in ('Leader', 'Follower')]
subjects = [o for c in s.collection.children if c.name.startswith(('Leader','Follower','Atelier'))
            for o in c.objects if o.type == 'MESH']
assert subjects

max_error = 0
min_border = 1
floor = 1
highest_stance = 0
for frame in range(share,N+1,shares):
    s.frame_set(frame)
    dg = bpy.context.evaluated_depsgraph_get()
    for rig, sample in zip(rigs, motion['frames'][frame-1]):
        bones = rig.evaluated_get(dg).pose.bones
        for side in 'lr':
            for joint, target in [('Knee','Ankle'),('Elbow','Wrist')]:
                error = (bones[side+joint].tail - bones['IK.'+side+target].head).length
                max_error = max(max_error,error)
                diff = bones[side+joint].tail - Vector(sample[side+target])
                assert diff.length < .002, (frame,rig.name,joint,diff)
    # Objects in these collections are skinned or baked in world space.
    camera = s.camera.evaluated_get(dg)
    matrix = camera.calc_matrix_camera(dg,x=1920,y=1080) @ camera.matrix_world.inverted()
    mat = np.asarray(matrix,dtype='f')
    sole = 1
    for obj in subjects:
        me = obj.evaluated_get(dg).data
        co = np.empty(len(me.vertices)*3,dtype='f')
        me.vertices.foreach_get('co',co)
        co = co.reshape(-1,3)
        assert np.isfinite(co).all()
        if 'Shoe' in obj.name:
            sole = min(sole,co[:,2].min())
        xyzw = co @ mat[:,:3].T + mat[:,3]
        assert (xyzw[:,3] > 0).all()
        margin = .5*(1-np.abs(xyzw[:,:2]/xyzw[:,3:]).max())
        min_border = min(min_border,margin)
    floor = min(floor,sole)
    highest_stance = max(highest_stance,sole)
print(f'Peak limb endpoint error {max_error*1000:.2f} mm. Minimum camera border {min_border:.2%}.')
print(f'Lowest shoe per frame varies between {floor*1000:.1f} and {highest_stance*1000:.1f} mm.')
assert max_error < .002
assert min_border > 0
assert floor >= -.005 and highest_stance < .005
