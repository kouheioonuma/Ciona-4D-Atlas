import bpy, json, os
from pathlib import Path
scene=bpy.context.scene
assert scene.frame_start==1 and scene.frame_end==96
assert len(scene.timeline_markers)==4
m=bpy.data.collections['Atlas — measured surfaces']
p=bpy.data.collections['Atlas — schematic interpolation']
assert len(m.objects)==14, len(m.objects)
assert len(p.objects)==5, len(p.objects)
for frame_num, count in [(1,3),(25,3),(49,4),(73,4)]:
    scene.frame_set(frame_num)
    actual=sum(not o.hide_viewport for o in m.objects)
    assert actual==count,(frame_num,actual,count)
scene.frame_set(25)
a=list(p.objects)
n1=next(o for o in a if o.name=='Proxy_N1')
n2=next(o for o in a if o.name=='Proxy_N2')
assert abs(n1.location.x-12.5)<1
scene.frame_set(37)
assert not n2.hide_viewport
assert 20<=n2.location.x<=22
scene.frame_set(49)
assert n1.hide_viewport
assert not next(o for o in a if o.name=='Proxy_N4').hide_viewport
assert not next(o for o in a if o.name=='Proxy_N5').hide_viewport
assert m.hide_viewport==False and p.hide_viewport==True
assert len(m.children[0].objects)==14 and len(p.children[0].objects)==5
assert scene.camera is not None
assert scene.timeline_markers[0].name.endswith("min")
print('PASS Blender actual scene: 4 timepoints, 14 measured meshes, 5 animated nuclei, visibility, division, movement')

