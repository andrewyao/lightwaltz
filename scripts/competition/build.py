"""Build the self-contained film scene with Blender 5.3 in background mode."""
import bpy, json, os, sys
import numpy as np
from pathlib import Path
from math import pi, sin, cos, atan2, hypot
from mathutils import Matrix, Vector, Quaternion
sys.path.insert(0, str(Path(__file__).parent))
from hall import build_hall

OUT = Path.cwd() / os.environ.get('WALTZ_OUT', 'renders/competition')
MOVIE = OUT / (OUT.name + '.blend' if 'WALTZ_OUT' in os.environ else 'competition-waltz.blend')
data = json.loads((OUT/'motion.json').read_text())
N = len(data['frames'])
BEAT = data['framesPerBeat']
poses = [[{k: Vector(v) for k,v in pair[i].items()} for pair in data['frames']] for i in range(2)]
up = Vector((0,0,1))
def ease(a,b,x):
    u = max(0,min(1,(x-a)/(b-a)))
    return u*u*(3-2*u)

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.world = bpy.data.worlds.new('Midnight')
sc.world.color = (.039,.048,.088)
sc.frame_end=N
sc.render.fps=data['fps']
sc.render.resolution_x=1920
sc.render.resolution_y=1080
sc.render.resolution_percentage=100
sc.render.engine='CYCLES'
sc.cycles.samples=32
sc.cycles.max_bounces=3
sc.cycles.use_denoising=True
sc.view_settings.look='AgX - Medium High Contrast'
sc.render.image_settings.file_format='PNG'
sc.render.use_file_extension=True
for name,f in data['markers']: sc.timeline_markers.new(name,frame=f)
for i in range(N//BEAT): sc.timeline_markers.new(str(1+i%3),frame=i*BEAT+1)

def collection(name):
    global group
    group=bpy.data.collections.new(name)
    sc.collection.children.link(group)
    return group

def obj(name,dat):
    o=bpy.data.objects.new(name,dat)
    group.objects.link(o)
    return o

def material(name,rgb,rough=.5,metal=0,glow=0,paint=False):
    mat=bpy.data.materials.new(name)
    if mat.node_tree is None: mat.use_nodes=True
    mat.diffuse_color=(*rgb,1)
    tree=mat.node_tree
    p=tree.nodes.get('Principled BSDF')
    for k,v in [('Base Color',(*rgb,1)),('Roughness',rough),('Metallic',metal),
                ('Emission Color',(*rgb,1)),('Emission Strength',glow)]:
        p.inputs[k].default_value=v
    if paint:
        c=tree.nodes.new('ShaderNodeVertexColor')
        c.layer_name='Paint'
        c.location=(-520,210)
        tree.links.new(c.outputs[0],p.inputs['Base Color'])
    return mat

def mesh(name,v,f,mats,smooth=True):
    me=bpy.data.meshes.new(name)
    me.from_pydata(v,[],f)
    me.update()
    for m in mats: me.materials.append(m)
    if smooth: me.polygons.foreach_set('use_smooth',np.ones(len(f),bool))
    return obj(name,me)

def grid(rows,n,loop=True):
    return [(j*n+i,j*n+(i+1)%n,(j+1)*n+(i+1)%n,(j+1)*n+i)
            for j in range(rows-1) for i in range(n-int(not loop))]

def sphere_geo(center,r,steps=20):
    v=[]
    for i in range(steps//2+1):
        a=pi*(i/steps*2-.5)
        for j in range(steps):
            b=2*pi*j/steps
            v.append(Vector(center)+Vector((r[0]*cos(a)*cos(b),r[1]*cos(a)*sin(b),r[2]*sin(a))))
    return v,grid(steps//2+1,steps)

def basis(origin,x,y):
    y=y.normalized()
    z=x.cross(y).normalized()
    mat=Matrix((y.cross(z),y,z)).transposed().to_4x4()
    mat.translation=origin
    return mat

def key(o,mat,i):
    q=mat.to_quaternion()
    o.rotation_mode='QUATERNION'
    if o.rotation_quaternion.dot(q)<0: q.negate()
    o.rotation_quaternion=q
    o.location=mat.translation
    o.keyframe_insert('location',frame=i+1)
    o.keyframe_insert('rotation_quaternion',frame=i+1)

velvet=material('Midnight barathea',(.009,.012,.023),.55)
pants=material('Trouser wool',(.014,.017,.029),.7)
lapel=material('Silk facings',(.023,.028,.047),.25,.22)
linen=material('Piqué',(.93,.91,.84),.47)
ruby=material('Carmine satin',(.49,.004,.024),.36,.08)
silk=material('Crimson georgette',(.61,.006,.036),.48)
wine=material('Garnet velvet',(.235,.001,.013),.42)
crystal=material('Aurora crystals',(1,.73,.44),.16,.65,.38)
jewel=material('Siam crystals',(.98,.10,.07),.2,.53,.24)
skin=[material('Skin',rgb,.52) for rgb in [(.59,.262,.159),(.78,.39,.256)]]
paint=material('Portrait paint',(.61,.32,.18),.5,paint=True)
shoe=material('Patent and satin',(.05,.04,.03),.22,.25,paint=True)
for m in [silk,ruby,wine]:
    m.node_tree.nodes['Principled BSDF'].inputs['Sheen Weight'].default_value=.24

# Match FOREFOOT in src/motion/pose.ts.
FOREFOOT=.04
# Match SPINE and torsoFrame in src/motion/torso.ts.
SPINE=[.07,.14,.22,.30,.38]
def torso_height(man): return .44 if man else .48
def spine_frame(s,height,y):
    waist=.14
    left=(s['lHip']-s['rHip']).normalized()
    across=(s['lClavicle']-s['rClavicle']).normalized()
    lumbar=s['waist']-s['pelvis']
    ribs=s['chest']-s['waist']
    neck=(s['neck']-s['chest']).normalized()
    base=lumbar/waist
    length=height-waist
    u=(y-waist)/length
    if u<=0: centre,tangent=base*y,base
    else:
        centre=lumbar+ribs*(u*u*(3-2*u))+base*(length*u*(1-u)**2)+neck*(length*u*u*(u-1))
        tangent=ribs*(6*u*(1-u)/length)+base*((1-u)*(1-3*u))+neck*(u*(3*u-2))
    return basis(s['pelvis']+centre,left.lerp(across,ease(.04,height,y)).normalized(),tangent)

# The ball of the foot, below and ahead of the ankle.
def ball_drop(man): return .054 if man else .076
def ball_ahead(man): return (.2 if man else .18)-FOREFOOT

def transforms(s,man):
    hips=s['lHip']-s['rHip']
    across=s['lClavicle']-s['rClavicle']
    upper=s['neck']-s['chest']
    face=s['headFront']-s['head']
    vertical=upper.normalized().lerp(up,.4 if man else 0)
    hx=vertical.cross(face)
    d={'Hips':basis(s['pelvis'],hips,s['waist']-s['pelvis']),
       **{'Spine%d'%(i+1):spine_frame(s,torso_height(man),y) for i,y in enumerate(SPINE)},
       'Neck':basis(s['chest'],across,upper),
       'Head':basis(s['head'],hx,face.cross(hx))}
    for side in 'lr':
        root=s[side+'Clavicle']
        d[side+'Clavicle']=basis(root,across.cross(upper),s[side+'Shoulder']-root)
        for a,b,c in [('Shoulder','Elbow','Wrist'),('Hip','Knee','Ankle')]:
            root,mid,end=[s[side+j] for j in (a,b,c)]
            axis=(mid-root).cross(end-mid)
            d[side+a]=basis(root,axis,mid-root)
            d[side+b]=basis(mid,axis,end-mid)
            d['IK.'+side+c]=Matrix.Translation(end)
        d[side+'Hand']=basis(s[side+'Wrist'],s[side+'Normal'],s[side+'Fingers'])
        v=s[side+'Ball']-s[side+'Ankle']
        x=up.cross(v).normalized()
        y=Quaternion(x,atan2(-v.z,hypot(v.x,v.y))-atan2(ball_drop(man),ball_ahead(man))) @ up
        d[side+'Shoe']=basis(s[side+'Ankle'],x,y)
        v=s[side+'Toe']-s[side+'Ball']
        d[side+'Toe']=basis(s[side+'Ball'],x,Quaternion(x,atan2(-v.z,hypot(v.x,v.y))) @ up)
    return d

def rigged(o,rig,groups):
    for name,indices in groups.items():
        g=o.vertex_groups.new(name=name)
        for weight,verts in indices.items():
            if weight: g.add(verts,weight,'REPLACE')
    mod=o.modifiers.new('Dance rig','ARMATURE')
    mod.object=rig
    mod.use_deform_preserve_volume=True
    return o

def dancer(index):
    man=index==0
    name='Leader' if man else 'Follower'
    collection(name+' • wardrobe and rig')
    src=json.loads((OUT/(name.lower()+'.json')).read_text())
    seq=[transforms(s,man) for s in poses[index]]
    rest=seq[0]
    p=poses[index][0]
    rig=obj(name,bpy.data.armatures.new(name))
    rig.data.display_type='OCTAHEDRAL'
    bpy.context.view_layer.objects.active=rig
    bpy.ops.object.mode_set(mode='EDIT')
    bones=rig.data.edit_bones
    # Bones along the torso and their heights above the pelvis.
    knots=[('Hips',0),*(('Spine%d'%(i+1),y) for i,y in enumerate(SPINE)),('Neck',torso_height(man))]
    parent={b:a for (a,_),(b,_) in zip(knots,knots[1:])}
    parent['Head']='Neck'
    lengths={a:y1-y0 for (a,y0),(_,y1) in zip(knots,knots[1:])}
    lengths.update({'Neck':.15,'Head':.12})
    for side in 'lr':
        parent[side+'Clavicle']='Spine5'
        lengths[side+'Clavicle']=(p[side+'Shoulder']-p[side+'Clavicle']).length
        for a,b,c in [('Shoulder','Elbow','Wrist'),('Hip','Knee','Ankle')]:
            parent[side+a]=side+'Clavicle' if a=='Shoulder' else 'Hips'
            parent[side+b]=side+a
            lengths[side+a]=(p[side+b]-p[side+a]).length
            lengths[side+b]=(p[side+c]-p[side+b]).length
        parent[side+'Hand']='IK.'+side+'Wrist'
        parent[side+'Shoe']='IK.'+side+'Ankle'
        parent[side+'Toe']=side+'Shoe'
        lengths[side+'Toe']=FOREFOOT
    for k,m in rest.items():
        bone=bones.new(k)
        bone.head=m.translation
        bone.tail=bone.head+m.col[1].xyz*lengths.get(k,.085)
        bone.align_roll(m.col[2].xyz)
        if k.startswith('IK.'): bone.use_deform=False
        if k in parent: bone.parent=bones[parent[k]]
    bpy.ops.object.mode_set(mode='OBJECT')
    for k,b in rig.pose.bones.items():
        base=rest[k].inverted()
        if k in parent: base=base@rest[parent[k]]
        for i,m in enumerate(seq):
            key(b,base@(m[parent[k]].inverted()@m[k] if k in parent else m[k]),i)
        if k[1:] in ('Knee','Elbow'):
            ik=b.constraints.new('IK')
            ik.target=rig
            ik.subtarget='IK.'+k[0]+('Ankle' if k[1:]=='Knee' else 'Wrist')
            ik.chain_count=2
            ik.use_stretch=False
        if k.startswith('IK.'): b.bone.color.palette='THEME04'

    def attach(label,k,v,f,mats):
        o=mesh(label,[rest[k]@Vector(pt) for pt in v],f,mats)
        return rigged(o,rig,{k:{1:list(range(len(v)))}})
    def ornament(label,k,pt,r,mat):
        v,f=sphere_geo(pt,r)
        return attach(label,k,v,f,[mat])
    for k in ['Head','lHand','rHand','lShoe','rShoe']:
        g=src['head' if k=='Head' else 'shoe' if k.endswith('Shoe') else k]
        if k.endswith('Shoe'):
            # Bend at the ball. Match toeShare in tailoring.ts.
            toe,down,ahead=k[0]+'Toe',ball_drop(man),ball_ahead(man)
            xyz,weights=[],{k:{},toe:{}}
            for i,(x,y,z) in enumerate(g['v']):
                u=round(ease(ahead-.03,ahead,z),3)
                xyz.append((rest[k]@Vector((x,y,z))).lerp(rest[toe]@Vector((x,y+down,z-ahead)),u))
                weights[k].setdefault(1-u,[]).append(i)
                weights[toe].setdefault(u,[]).append(i)
            o=rigged(mesh(k,xyz,g['f'],[shoe]),rig,weights)
        else: o=attach(k,k,g['v'],g['f'],[paint])
        attr=o.data.color_attributes.new(name='Paint',type='FLOAT_COLOR',domain='POINT')
        attr.data.foreach_set('color',np.column_stack((g['c'],np.ones(len(g['c'])))).astype('f').ravel())

    def torso(label,v,f,mats):
        weights={k:{} for k in [k for k,_ in knots]+['lClavicle','rClavicle']}
        top=torso_height(man)
        xyz=[]
        for i,(x,y,z) in enumerate(v):
            j=max(0,min(len(knots)-2,sum(y>=h for _,h in knots)-1))
            (a,ya),(b,yb)=knots[j:j+2]
            u=round(max(0,min(1,(y-ya)/(yb-ya))),3)
            # Tuck her hem under the skirt, which starts at the belt.
            if not man and y<.1: x,z=x*.86,z*.86
            pt=(rest[a]@Vector((x,y-ya,z))).lerp(rest[b]@Vector((x,y-yb,z)),u)
            # Match shoulderShare and shoulderPoint in torso.ts.
            share=round(ease(.13,.19,abs(x))*ease(top-.14,top-.02,y),3)
            if share:
                sign=1 if x>0 else -1
                k='l'*(sign>0)+'r'*(sign<0)+'Clavicle'
                pt=pt.lerp(rest[k]@Vector((z,sign*x-.03,sign*(y-top))),share)
                weights[k].setdefault(share,[]).append(i)
            xyz.append(pt)
            weights[a].setdefault((1-u)*(1-share),[]).append(i)
            weights[b].setdefault(u*(1-share),[]).append(i)
        return rigged(mesh(label,xyz,f,mats),rig,weights)
    g=src['body']
    o=torso('Tailcoat' if man else 'Crystal bodice',g['v'],g['f'],[velvet,linen,lapel,linen] if man else [ruby,skin[1],wine])
    o.data.polygons.foreach_set('material_index',np.array(g['panels'],dtype='i'))
    def tube(k,profile,mat):
        v=[(w*sin(j*pi/16),y,d*cos(j*pi/16)) for y,w,d in profile for j in range(32)]
        return attach('Collar' if mat==linen else 'Neck',k,v,grid(len(profile),32),[mat])
    tube('Neck',[(0,.093,.08),(.07,.06,.063),(.14,.05,.053),(.21,.057,.062)],skin[index])
    if man:
        tube('Neck',[(.032,.096,.092),(.08,.071,.071),(.097,.067,.065)],linen)
        for a in [-1,1]:
            ornament('Bow tie','Neck',(a*.038,.061,.091),(.034,.027,.013),linen)
        ornament('Knot','Neck',(0,.061,.102),(.018,.017,.012),linen)
        ornament('Waistband','Hips',(0,-.02,-.005),(.166,.109,.112),pants)
    else:
        # Pavé scrolls sewn to the bodice along the neckline and waist.
        for j,mat in enumerate((crystal,jewel)):
            v,f=[],[]
            for a in range(64):
                for r in ([8,9,2] if j==0 else [3,4,5,6,7,10]):
                    if j and (a+r)%3: continue
                    x,y,z=g['v'][64*r+a]
                    size=.0035 if j else .0046
                    pts,faces=sphere_geo((x*1.023,y,z*1.033),(size,)*3,6)
                    f.extend([tuple(i+len(v) for i in face) for face in faces])
                    v.extend(pts)
            torso('Pavé',v,f,[mat])
    for side in 'lr':
        for leg in (False,True):
            a,b=(side+'Hip',side+'Knee') if leg else (side+'Shoulder',side+'Elbow')
            if leg:
                profile=[(-.13,.055),(.01,.094),(.23,.098),(.67,.083),(.93,.078),(1,.078),(1.09,.081),(1.38,.083),(1.82,.085),(2.04,.085),(2.04,.038)] if man else [(-.1,.062),(.17,.078),(.59,.069),(.94,.047),(1,.046),(1.12,.045),(1.35,.052),(1.55,.044),(1.84,.028),(2.03,.025)]
            else:
                profile=[(-.23,.009),(-.19,.044),(-.1,.065),(.07,.071),(.3,.065),(.8,.053),(.94,.052),(1,.053),(1.1,.052),(1.47,.046),(1.88,.043),(1.9,.035),(2.01,.034),(2.02,.017)] if man else [(-.17,.01),(-.12,.038),(.02,.052),(.23,.049),(.58,.042),(.91,.033),(1,.034),(1.22,.037),(1.44,.034),(1.81,.025),(1.96,.024),(2,.017)]
            v=[]
            weights={a:{},b:{}}
            for t,w in profile:
                u=ease(.78,1.22,t)
                for j in range(24):
                    angle=j*pi/12
                    x=w*sin(angle)
                    z=w*cos(angle)*(1.1 if leg and t<.7 else 1)
                    pa=rest[a]@Vector((x,t*lengths[a],z))
                    pb=rest[b]@Vector((x,(t-1)*lengths[b],z))
                    weights[a].setdefault(1-u,[]).append(len(v))
                    weights[b].setdefault(u,[]).append(len(v))
                    v.append(pa.lerp(pb,u))
            mats=[pants if man else ruby,skin[1]] if leg else [velvet,linen] if man else [ruby,crystal]
            o=rigged(mesh(a,v,grid(len(profile),24),mats),rig,weights)
            if leg and not man:
                for poly in list(o.data.polygons)[-72:]: poly.material_index=1
            if not leg:
                for poly in list(o.data.polygons)[-48:]: poly.material_index=1
            mod=o.modifiers.new('Seams','SUBSURF')
            mod.render_levels=1
            mod.levels=1
    return seq

rigs=[dancer(0),dancer(1)]

collection('Atelier • cloth bakes')
def array(j,k):
    return np.array([p[k] for p in poses[j]])
def unit(x):
    return x/np.maximum(1e-6,np.linalg.norm(x,axis=-1,keepdims=True))

def dynamics(goal,stiffness,damping):
    # Step a damped spring at 60 Hz, varying compliance toward free edges.
    stiffness,damping=stiffness[0],damping[0]
    position=goal[0].copy()
    velocity=np.zeros_like(position)
    result=[]
    for target in goal:
        for _ in range(2):
            velocity=damping*velocity+stiffness*(target-position)
            position=position+velocity
        result.append(position)
    assert np.shape(result)==goal.shape
    return np.array(result)

def cloth(name,points,materials,loop=False):
    assert np.isfinite(points).all()
    n,r,c,_=points.shape
    o=mesh(name,points[0].reshape(-1,3).tolist(),grid(r,c,loop),materials)
    # Store point samples in the scene, without external simulation files.
    o.shape_key_add(name='Start',from_mix=False)
    keys=o.data.shape_keys
    keys.use_relative=False
    for i in list(range(2,n,2))+[n-1]:
        k=o.shape_key_add(name='F%03d'%(i+1),from_mix=False)
        k.interpolation='KEY_LINEAR'
        k.data.foreach_set('co',points[i].astype('f').ravel())
    keys.key_blocks[0].interpolation='KEY_LINEAR'
    for f,t in [(1,0),(n-1,(n-2)*5),(n,n*5)]:
        keys.eval_time=t
        keys.keyframe_insert('eval_time',frame=f)
    for fc in keys.animation_data.action.layers[0].strips[0].channelbags[0].fcurves:
        for k in fc.keyframe_points: k.interpolation='LINEAR'
    mod=o.modifiers.new('Rolled edges','SUBSURF')
    mod.levels=1
    mod.render_levels=1
    return o

def project(points,joints,radius):
    # Capsule projection for the floating panels against both partners.
    for j,a,b in joints:
        start=array(j,a)[:,None,None,:]
        span=array(j,b)[:,None,None,:]-start
        u=np.clip(((points-start)*span).sum(-1,keepdims=True)/(span*span).sum(-1,keepdims=True),0,1)
        diff=points-(start+u*span)
        points += unit(diff)*np.maximum(0,radius-np.linalg.norm(diff,axis=-1,keepdims=True))

legs=[(j,s+a,s+b) for j in range(2) for s in 'lr' for a,b in [('Hip','Knee'),('Knee','Ankle')]]
guide=np.fromfile(OUT/'drape.f32',dtype='f').reshape(N,29,128,3)[:,:,:,[0,2,1]]
guide[:,:,:,1]*=-1
hip=array(1,'pelvis')[:,None,None,:]
h=np.linspace(0,1,29)[None,:,None,None]
theta=np.arange(128)[None,None,:,None]*pi/64
radial=guide.copy()
radial[:,:,:,2]=0
# Extend the dance skirt to ankle length. Add a second, rippling tier.
target=hip+guide+unit(radial)*h**2*(.125+.027*np.cos(16*theta+4*h))
target[:,:,:,2]-=.142*h[...,0]**1.5
target[:,:,:,2]+=h[...,0]**2*.026*np.sin(11*theta[...,0]+np.arange(N)[:,None,None]*.09)
skirt=dynamics(target,.74-.62*h,.2+.54*h)
skirt=skirt*h+target*(1-h)
skirt[:,:,:,2]=np.maximum(.065,skirt[:,:,:,2])
# On the outside of his stance, drape the lower folds along the
# separating plane of the two pairs of legs instead of through the trouser.
away=unit((array(1,'pelvis')-array(0,'pelvis'))*np.array([1,1,0]))[:,None,None,:]
def leg_plane(skirt):
    z=skirt[:,:,:,2:]
    def support(j,s):
        hip,knee,ankle=[array(j,s+k)[:,None,None,:] for k in ('Hip','Knee','Ankle')]
        p=hip+(knee-hip)*np.clip((hip[...,2:]-z)/(hip[...,2:]-knee[...,2:]).clip(.02),0,1)
        p+=(ankle-knee)*np.clip((knee[...,2:]-z)/(knee[...,2:]-ankle[...,2:]).clip(.02),0,1)
        return (p*away).sum(-1,keepdims=True)
    near=np.minimum(support(1,'l'),support(1,'r'))-.094
    far=np.maximum(support(0,'l'),support(0,'r'))+.119
    limit=np.minimum(near,far)
    gap=limit-(skirt*away).sum(-1,keepdims=True)
    skirt+=away*np.logaddexp(0,32*gap)/32
leg_plane(skirt)
def enclose(skirt,joints,radius):
    # Push the silk outward from the middle of each ring, so a leg that has
    # swung through it ends up inside.
    centre=skirt[:,:,:,:2].mean(2,keepdims=True)
    out=skirt[:,:,:,:2]-centre
    reach=np.linalg.norm(out,axis=-1)
    out=unit(out)
    push=np.zeros_like(reach)
    for j,a,b in joints:
        for u in np.linspace(0,1,9):
            p=(array(j,a)*(1-u)+array(j,b)*u)[:,None,None,:]
            across=p[...,:2]-centre
            along=(across*out).sum(-1)
            room=radius**2-(skirt[:,:,:,2]-p[...,2])**2-(across**2).sum(-1)+along**2
            limit=along+np.sqrt(np.maximum(0,room))
            push=np.maximum(push,np.where((room>0)&(limit>0),limit-reach,0))
    print('Silk held clear of her legs in',int((push>.03).any((1,2)).sum()),'frames, by up to %.0f mm'%(push.max()*1000))
    # Spread each push into a fold instead of a dent.
    for _ in range(12):
        near=(np.roll(push,1,2)+np.roll(push,-1,2))/2
        push=np.maximum(push,.97*near)
        push[:,1:-1]=np.maximum(push[:,1:-1],.94*(push[:,:-2]+push[:,2:])/2)
    skirt[:,:,:,:2]+=out*push[...,None]
enclose(skirt,legs[4:],.097)

o=cloth('Silk • full circle',skirt,[ruby,wine],True)
for p in list(o.data.polygons)[-128:]: p.material_index=1
tier=skirt[:,19:,:,:].copy()
u=np.linspace(0,1,10)[None,:,None,None]
tier+=unit(radial[:,19:,:,:])*(.008+u*(.039+.028*np.sin(20*theta+u*3)))
tier[:,:,:,2]+=.054*u[...,0]
leg_plane(tier)
o=cloth('Fluted chiffon • upper tier',tier,[silk,ruby],True)
for p in list(o.data.polygons)[-128:]: p.material_index=1

for j in range(2):
    hip=array(j,'pelvis')[:,None,None,:]
    left=unit(array(j,'lHip')-array(j,'rHip'))[:,None,None,:]
    back=np.cross(up[:],left)
    for side,sign in [('l',1),('r',-1)]:
        t=np.linspace(0,1,18)[None,:,None,None]
        w=np.linspace(-1,1,9)[None,None,:,None]
        if j==0:
            goal=hip+left*sign*(.075+.027*t+w*(.071+.008*t))+back*(.124+.097*t**2+.014*np.sin(w*5+t*3)) + np.array(up)*(.05-.52*t+.03*w*w*t)
            label,mat='Coattail',velvet
            obstacles=legs
        else:
            wrist=array(1,side+'Wrist')[:,None,None,:]
            elbow=array(1,side+'Elbow')[:,None,None,:]
            edge=unit(np.cross(elbow-wrist,up[:]))
            goal=wrist+.09*(elbow-wrist)+t*(elbow-wrist)*.85+back*t*.24
            goal=goal-np.array(up)*(.82*t-.045*w*t)+edge*w*(.022+.115*t)+back*.025*np.sin(w*4+t*6)
            label,mat='Wrist float',silk
            obstacles=[(j,'pelvis','chest') for j in range(2)]
        panel=dynamics(goal,.62-.565*t,.18+.61*t)
        panel=goal*(1-t)+t*panel
        project(panel,obstacles,.115 if j==0 else .175)
        cloth(label+' '+side,panel,[mat])

collection('Cinematography')
def camera(name,loc,target,lens=50):
    c=obj(name,bpy.data.cameras.new(name))
    c.data.lens=lens
    c.location=loc
    c.rotation_euler=(Vector(target)-Vector(loc)).to_track_quat('-Z','Y').to_euler()
    return c
cam=camera('01 • Travelling',(0,-7,1),(0,0,1),58)
sc.camera=cam
cam.data.dof.use_dof=True
cam.data.dof.aperture_fstop=.55
cam.data.dof.aperture_blades=8
centres=(array(0,'pelvis')+array(1,'pelvis'))*.5
centres[:,2]=1.
def smooth_path(data,width):
    k=np.arange(-width*3,width*3+1)
    g=np.exp(-.5*(k/width)**2)
    return np.stack([np.convolve(np.pad(x,len(k)//2,mode='edge'),g/g.sum(),'valid') for x in data.T],axis=1)
path=smooth_path(centres,11)
aim=smooth_path(centres,6)
for i in range(N):
    a=.9-1.05*ease(0,N*265/480,i)+1.26*ease(N*273/480,N*474/480,i)
    d=7.05+.5*sin(pi*i/N)
    pos=Vector(path[i])+Vector((sin(a)*d,-cos(a)*d,.38+.2*cos(i/N*pi)))
    target=Vector(aim[i])
    matrix=(target-pos).to_track_quat('-Z','Y').to_matrix().to_4x4()
    matrix.translation=pos
    key(cam,matrix,i)
    cam.data.dof.focus_distance=(pos-target).length
    cam.data.dof.keyframe_insert('focus_distance',frame=i+1)
for label,offset in [('Front',(0,-7,.2)),('Side',(7,0,.2)),('Overhead',(0,0,7))]:
    c=camera(label,offset,(0,0,0),48)
    for i,p in enumerate(aim):
        c.location=Vector(p)+Vector(offset)
        c.keyframe_insert('location',frame=i+1)

def light(name,loc,target,color,watts,size):
    data=bpy.data.lights.new(name,'AREA')
    data.energy=watts
    data.shape='DISK'
    data.size=size
    data.color=color
    o=obj(name,data)
    o.location=loc
    o.rotation_euler=(Vector(target)-Vector(loc)).to_track_quat('-Z','Y').to_euler()
    return o
for x in [-5,0,5]:
    light('Key',(x+1.5,-3.5,5.3),(x,0,1),(1,.8,.63),410,3.5)
    light('Rim',(x-1,3,4.3),(x,0,1),(1,.72,.47),625,2.1)
    light('Fill',(x-3,-.8,3),(x,0,1),(.55,.7,1),113,3)

# The lights cover the middle of the floor, where the film is danced. A routine from
# the app travels along the walls, so there the lights go with the couple.
if 'WALTZ_OUT' in os.environ:
    follow=obj('Lights follow the couple',None)
    for o in list(group.objects):
        if o.type=='LIGHT': o.parent=follow
    for i in range(0,N,5):
        follow.location=(path[i][0],path[i][1],0)
        follow.keyframe_insert('location',frame=i+1)

collection('Grand hall')
build_hall(material, mesh, light, sphere_geo)

# Attach the score to the timeline, keeping offline renders on the 3D camera.
audio = sc.sequence_editor_create().strips.new_sound(
    'Waltz in D minor', str(OUT / 'waltz.wav'), 1, 1)
sc.render.use_sequencer = False
sc.sync_mode = 'AUDIO_SYNC'
bpy.ops.file.pack_all()
assert audio.sound.packed_file
assert audio.duration == N
sc.frame_set(1)
sc.render.use_persistent_data=True
sc.render.image_settings.color_mode='RGB'
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type=='VIEW_3D':
            view=area.spaces.active
            view.region_3d.view_perspective='CAMERA'
            view.overlay.show_overlays=False
            view.shading.color_type='MATERIAL'
            view.shading.show_cavity=True
sc.render.filepath='//frames/'
bpy.context.preferences.filepaths.save_version = 0
bpy.context.preferences.filepaths.file_preview_type = 'NONE'
bpy.ops.wm.save_as_mainfile(filepath=str(MOVIE),compress=True)
