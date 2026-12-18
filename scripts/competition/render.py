"""Render individual checks or an uninterrupted frame range."""
import bpy, sys
from pathlib import Path
s=bpy.context.scene
args=sys.argv[sys.argv.index('--')+1:]
mode,percent,samples,folder,*shots=args
s.render.resolution_percentage=int(percent)
s.render.use_persistent_data=True
s.render.image_settings.file_format='PNG'
s.render.image_settings.compression=10
s.render.image_settings.color_mode='RGB'
if mode=='eevee':
    s.render.engine='BLENDER_EEVEE'
    s.eevee.taa_render_samples=int(samples)
else:
    prefs=bpy.context.preferences.addons['cycles'].preferences
    if any(x[0]=='METAL' for x in prefs.get_device_types(bpy.context)):
        prefs.compute_device_type='METAL'
        for dev in prefs.get_devices_for_type('METAL'): dev.use=dev.type=='METAL'
        s.cycles.device='GPU'
    s.cycles.samples=int(samples)
    s.cycles.max_bounces=2
    s.cycles.use_adaptive_sampling=False
    s.cycles.use_denoising=True
    s.cycles.denoiser='OPENIMAGEDENOISE'
    s.cycles.denoising_use_gpu=True
root=Path(bpy.path.abspath('//'))/folder
root.mkdir(parents=True,exist_ok=True)
main=s.camera
for shot in shots:
    if '-' in shot:
        s.frame_start,s.frame_end=map(int,shot.split('-'))
        s.render.filepath=str(root)+'/'
        bpy.ops.render.render(animation=True)
        continue
    frame,_,camera=shot.partition(':')
    s.camera=bpy.data.objects[camera] if camera else main
    s.frame_set(int(frame))
    s.render.filepath=str(root/(frame+camera+'.png'))
    bpy.ops.render.render(write_still=True)
