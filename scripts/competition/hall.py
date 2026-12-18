"""Layered perimeter seating, brass galleries and parquet. Uses build.py helpers."""
import random

import numpy as np


def build_hall(material, mesh, light, sphere_geo):
    rng=random.Random(149)
    gold=material('Brushed brass',(.47,.235,.072),.28,.76,.15)
    onyx=material('Indigo lacquer',(.009,.014,.036),.34,.15)
    plum=material('Velour',(.046,.008,.021),.84)
    blue=material('Blue velvet',(.005,.014,.048),.67,.1,.3)
    bulb=material('Filament',(1,.51,.155),.26,.15,7)
    strip=material('Footlights',(1,.54,.23),.22,.22,1.5)
    cool=material('Sapphire lights',(.034,.16,.56),.33,.12,3.4)
    brass=material('Gilt moulding',(.45,.19,.041),.37,.48,.45)
    audience=material('Audience',(.09,.05,.04),.77,paint=True)
    wood=material('French oak',(.27,.115,.04),.265,paint=True)
    tree=wood.node_tree
    p=tree.nodes['Principled BSDF']
    p.inputs['Coat Weight'].default_value=.22
    p.inputs['Coat Roughness'].default_value=.18
    uv=tree.nodes.new('ShaderNodeTexCoord')
    uv.location=(-1000,-260)
    noise=tree.nodes.new('ShaderNodeTexNoise')
    noise.location=(-770,-260)
    noise.inputs['Scale'].default_value=4
    noise.inputs['Detail'].default_value=5
    noise.inputs['Distortion'].default_value=1.8
    tree.links.new(uv.outputs['UV'],noise.inputs['Vector'])
    mix=tree.nodes.new('ShaderNodeMixRGB')
    mix.location=(-290,150)
    mix.blend_type='MULTIPLY'
    mix.inputs[0].default_value=.61
    tree.links.new(tree.nodes['Color Attribute'].outputs[0],mix.inputs[1])
    tree.links.new(noise.outputs[0],mix.inputs[2])
    tree.links.new(mix.outputs[0],p.inputs['Base Color'])
    v,f,colors,uvs=[],[],[],[]
    for i in range(-19,19):
        for j in range(-11,11):
            for k in range(5):
                a=.193
                x,y=i*a*5,j*a*5
                flip=(i+j)%2==0
                u=rng.random()*8
                shade=rng.uniform(.77,1.13)
                f.append(tuple(range(len(v),len(v)+4)))
                for l,m in [(0,0),(1,0),(1,1),(0,1)]:
                    dx,dy=.001+(5*a-.002)*l,.001+a*k+(a-.002)*m
                    v.append((x+dy,y+dx,0) if flip else (x+dx,y+dy,0))
                    uvs.append((u+l*.58,u+m*2.3))
                    colors.append((shade*.39,shade*.183,shade*.077,1))
                if flip: f[-1]=f[-1][::-1]
    floor=mesh('Basketweave • oak',v,f,[wood],False)
    attr=floor.data.color_attributes.new(name='Paint',type='FLOAT_COLOR',domain='POINT')
    attr.data.foreach_set('color',np.asarray(colors,'f').ravel())
    uvlayer=floor.data.uv_layers.new()
    uvlayer.data.foreach_set('uv',np.asarray(uvs,'f')[np.asarray(f)].ravel())
    mesh('Dark joints',[(-19,-11,-.002),(19,-11,-.002),(19,11,-.002),(-19,11,-.002)],[(0,1,2,3)],[onyx])
    # Batch the fixed architecture into a single mesh per material.
    cubes={}
    def box(center,size,mat):
        v,f=cubes.setdefault(mat,([],[]))
        n=len(v)
        for k in range(8): v.append(tuple(c+s*(.5 if k&(1<<j) else -.5) for j,(c,s) in enumerate(zip(center,size))))
        f.extend([tuple(n+i for i in face) for face in [(0,2,3,1),(4,5,7,6),(0,1,5,4),(2,6,7,3),(0,4,6,2),(1,3,7,5)]])
    
    def hall(x,y,z,w,d,h,mat):
        box((x,y,z),(w,d,h),mat)
    def perimeter(z,r,mat):
        for x in [-17,17]: hall(x,0,z,r,19,r,mat)
        hall(0,9.35,z,34,r,r,mat)
    
    # Main grandstand and stepped gallery, with inset lamps and fluted pilasters.
    for z,size,mat in [(.05,.09,gold),(.18,.022,strip),(.71,.018,brass),(.77,.06,gold),
                       (3.78,.14,onyx),(3.91,.034,strip),(4.3,.44,onyx),(4.57,.05,brass),(4.66,.02,bulb)]:
        perimeter(z,size,mat)
    hall(0,9.42,.39,34,.11,.75,onyx)
    for x in [-17,17]:
        hall(x,0,.39,.11,19,.75,onyx)
        hall(x*1.21,0,4,.28,28,8,blue)
    hall(0,13,4,42,.25,9,onyx)
    for i in range(-8,9):
        x=i*2.5
        hall(x,12.63,4.2,2.34,.08,8,blue)
        for s in [-1,1]:
            hall(x+s*1.17,12.56,4,.026,.1,8,brass)
            hall(x+s*1.1,12.56,4,.016,.1,8,cool)
        hall(x,12.28,4,.025,.2,8,gold)
        for j in range(5):
            hall(x+(j-2)*.17,12.36,4.6,.06,.12,2.8-abs(j-2)*.4,strip)
    for i in range(-21,22):
        x=i*.78
        hall(x,9.33,.43,.02,.07,.54,brass)
        hall(x,9.31,4.26,.05,.19,.47,gold)
        for j in range(3):
            hall(x+j*.26,9.25,3.75,.072,.07,.075,bulb)
        if i%4==0:
            hall(x,9.72,2.37,.14,.2,3.02,onyx)
            for s in [-1,1]: hall(x+s*.08,9.62,2.37,.025,.025,3.06,gold)
            for j in range(3): hall(x,9.51,2.91+.16*j,.125,.11,.082,bulb)
    for i in range(-12,13):
        for x in [-17,17]:
            hall(x,i*.74,.41,.08,.018,.49,brass)
            hall(x,i*.74,3.69,.13,.093,.09,bulb)
            if i%3==0: hall(x*1.13,i*.74,3.6,.08,.026,7,cool)
    for j in range(5):
        hall(0,10.16+.58*j,.305+.395*j,37,.6,1.14,onyx)
        for sign in (-1,1):
            hall(sign*(17.96+.58*j),0,.305+.395*j,.59,21,1.14,onyx)
    for mat,(v,f) in cubes.items(): mesh(mat.name,v,f,[mat],False)
    
    v,f,colors=[],[],[]
    def form(pt,r,color):
        verts,faces=sphere_geo(pt,r,8)
        base=len(v)
        v.extend(verts)
        f.extend(tuple(i+base for i in face) for face in faces)
        colors.extend([(*color,1)]*len(verts))
    for wall in range(2):
        for row in range(5):
            for seat in range(55 if not wall else 31):
                if seat%13==0 or rng.random()<.075: continue
                x=(seat-(27 if not wall else 15))*.61+rng.uniform(-.08,.08)
                y=9.91+.58*row
                z=1.17+row*.395+rng.uniform(-.13,.12)
                if wall: x,y=-(y+7.7),x
                outfit=rng.choice([(.025,.019,.032),(.026,.056,.09),(.083,.032,.027),(.012,.013,.028),(.052,.02,.023),(.16,.13,.1)])
                face=rng.choice([(.31,.154,.092),(.48,.255,.165),(.17,.075,.05)])
                hair=rng.choice([(.025,.014,.01),(.09,.044,.019),(.03,.021,.027),(.17,.116,.067)])
                form((x,y,z-.38),(.238,.17,.41),outfit)
                form((x,y,z),(.099,.103,.143),face)
                form((x-.01,y+.02,z+.066),(.113,.108,.113),hair)
                if rng.random()<.35: form((x,y-.105,z-.23),(.056,.056,.095),(.17,.14,.1))
    people=mesh('Gallery • spectators',v,f,[audience])
    attr=people.data.color_attributes.new(name='Paint',type='FLOAT_COLOR',domain='POINT')
    attr.data.foreach_set('color',np.asarray(colors,'f').ravel())
    for i in [-10,-4,2,8,14]:
        light('Gallery wash',(i,8.4,3.75),(i,11.5,1.4),(.52,.58,1),32,2.7)
