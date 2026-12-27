import bpy, math
scene=bpy.context.scene
assert scene.frame_start==1 and scene.frame_end==144
assert len(scene.timeline_markers)==6
measured=bpy.data.collections['Atlas — measured surfaces']
basic=bpy.data.collections['Atlas — schematic interpolation']
corrected=bpy.data.collections['Atlas — mitotic phase correction (schematic)']
assert len(measured.objects)==21
assert len(basic.objects)==5
assert len(corrected.objects)==5
assert measured.hide_viewport and basic.hide_viewport and not corrected.hide_viewport
assert scene.camera is not None
assert any('C1: 3 cells | 40 min'==m.name for m in scene.timeline_markers)
assert any('C1: 4 cells | 50 min'==m.name for m in scene.timeline_markers)
parent=bpy.data.objects['Phase_N1'];child1=bpy.data.objects['Phase_N4'];child2=bpy.data.objects['Phase_N5']
scene.frame_set(49)
assert not parent.hide_viewport and child1.hide_viewport and child2.hide_viewport
assert parent.scale.x/parent.scale.y<0.4
scene.frame_set(55)
assert not parent.hide_viewport and child1.hide_viewport
scene.frame_set(67)
assert parent.hide_viewport and not child1.hide_viewport and not child2.hide_viewport
scene.frame_set(97)
assert not child1.hide_viewport and not child2.hide_viewport
assert child1.scale.x/child1.scale.y>1.
scene.frame_set(121)
assert abs(child1.scale.x/child1.scale.y-1.)<1e-5
scene.frame_set(49)
print("PASS Blender: measured, basic, corrected collections; actual keyed metaphase shape, division timing proxy, daughter interphase shape; user-defined cell-count markers.")
