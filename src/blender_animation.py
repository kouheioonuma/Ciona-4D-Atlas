"""Run inside Blender's Text Editor: creates a time-series scene from timeline.json.
Set DATA_PATH to the extracted timeline.json if Blender cannot locate it.
Measured surfaces, basic spheres, and mitotic-phase proxy ellipsoids are created in separate collections.
"""
import bpy
import json
import os
from pathlib import Path
from mathutils import Vector

DATA_PATH = ""  # e.g. "/Users/me/Downloads/Atlas_timeline/timeline.json"
# 24 Blender frames per observed time point, at 24 fps (1 s per sample).
FRAME_STEP = 24
FPS = 24
MODE = "AUTO"  # "MEASURED", "SMOOTH", or "PHASE"; AUTO uses export selection
SHOW_LABELS = True
LABELS = {}
CAMERA_ROTATION = None
CAMERA_UP = None


def find_file():
    options = []
    if DATA_PATH:
        options.append(Path(DATA_PATH).expanduser())
    if "__file__" in globals():
        options.append(Path(__file__).resolve().parent / "timeline.json")
    for text in bpy.data.texts:
        if text.filepath and Path(text.filepath).name == "blender_animation.py":
            options.append(Path(bpy.path.abspath(text.filepath)).parent / "timeline.json")
    if bpy.data.filepath:
        options.append(Path(bpy.data.filepath).parent / "timeline.json")
    options.append(Path.cwd() / "timeline.json")
    for p in options:
        if p.is_file():
            return p
    raise FileNotFoundError("Set DATA_PATH to the extracted timeline.json in this script.")


def collection(name):
    # Preserve existing project and previous imports, create uniquely named collections.
    c = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(c)
    return c


def srgb_linear(v):
    return v / 12.92 if v <= 0.04045 else ((v + .055) / 1.055) ** 2.4


def material(color, cache):
    key = tuple(round(float(c), 5) for c in color)
    if key not in cache:
        m = bpy.data.materials.new("Atlas_" + "_".join(str(int(c * 255)) for c in key))
        rgba = tuple(srgb_linear(c) for c in key) + (1,)
        m.diffuse_color = (*key, 1)
        m.use_nodes = True
        m.node_tree.nodes.get("Principled BSDF").inputs["Base Color"].default_value = rgba
        cache[key] = m
    return cache[key]


def set_visibility(obj, f, hidden):
    for ob in [obj, LABELS.get(obj.name)]:
        if ob is None:
            continue
        ob.hide_viewport = hidden
        ob.hide_render = hidden
        ob.keyframe_insert(data_path="hide_viewport", frame=f)
        ob.keyframe_insert(data_path="hide_render", frame=f)


def setup_scene(data, scene):
    global CAMERA_ROTATION, CAMERA_UP
    lo, hi = [float("inf")]*3, [float("-inf")]*3
    for t in data["frames"]:
        for o in t["observations"]:
            v = o["vertices"]
            for k in range(0, len(v), 3):
                for j in range(3):
                    lo[j], hi[j] = min(lo[j], v[k+j]), max(hi[j], v[k+j])
    if not all(x < float("inf") for x in lo):
        lo, hi = [-1]*3, [1]*3
    center = Vector([(a+b)*.5 for a,b in zip(lo,hi)])
    r = max(.1, (Vector(hi)-Vector(lo)).length*.5)
    cam_data = bpy.data.cameras.new("Atlas camera")
    cam = bpy.data.objects.new("Atlas camera", cam_data)
    scene.collection.objects.link(cam)
    cam.location = center + Vector((1.2,-1.6,1.25)).normalized()*r*4
    CAMERA_ROTATION = (center-cam.location).to_track_quat('-Z','Y')
    cam.rotation_euler = CAMERA_ROTATION.to_euler()
    CAMERA_UP = CAMERA_ROTATION @ Vector((0,1,0))
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = r*3.4
    cam_data.clip_end = max(1000, r*30)
    scene.camera = cam
    world = bpy.data.worlds.new("Atlas background")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (.04,.05,.07,1)
    world.node_tree.nodes["Background"].inputs[1].default_value = .6
    scene.world = world
    for name, offset, power in [("Atlas key",(-1,-1,2),120),("Atlas fill",(1,1,1),75)]:
        ld = bpy.data.lights.new(name,"AREA")
        ld.energy = power*r*r
        ld.shape = "DISK"
        ld.size = r*2
        light = bpy.data.objects.new(name,ld)
        scene.collection.objects.link(light)
        light.location = center+Vector(offset)*r*2
        light.rotation_euler = (center-light.location).to_track_quat('-Z','Y').to_euler()
    scene.render.resolution_x, scene.render.resolution_y = 1280, 720
    scene.render.resolution_percentage = 100
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type=="VIEW_3D":
                for space in area.spaces:
                    if space.type=="VIEW_3D":
                        space.region_3d.view_location = center
                        space.region_3d.view_distance = r*3
                        space.region_3d.view_rotation = CAMERA_ROTATION
                        space.clip_end = max(1000,r*30)
                        space.shading.color_type = "OBJECT"
                        space.overlay.show_floor = False
                        space.overlay.show_axis_x = False
                        space.overlay.show_axis_y = False


def add_label(obj, obs, col):
    if not SHOW_LABELS or not obs["track"]:
        return None
    curve = bpy.data.curves.new("N"+str(obs["track"]), "FONT")
    curve.body = "N"+str(obs["track"])
    curve.align_x = "CENTER"
    curve.align_y = "CENTER"
    mat = bpy.data.materials.get("Atlas label emission")
    if mat is None:
        mat = bpy.data.materials.new("Atlas label emission")
        mat.diffuse_color = (1,1,1,1)
        mat.use_nodes = True
        bsdf = mat.node_tree.nodes.get("Principled BSDF")
        bsdf.inputs["Base Color"].default_value = (1,1,1,1)
        bsdf.inputs["Emission Color"].default_value = (1,1,1,1)
        bsdf.inputs["Emission Strength"].default_value = .8
    curve.materials.append(mat)
    label = bpy.data.objects.new("Label_"+obj.name,curve)
    col.objects.link(label)
    label.rotation_euler = CAMERA_ROTATION.to_euler()
    label.color = (1,1,1,1)
    LABELS[obj.name] = label
    obj.show_name = False
    update_label(obj,obs)
    return label


def update_label(obj,obs,f=None):
    label=LABELS.get(obj.name)
    if label is None: return
    # Place camera-facing text above the nucleus, slightly forward to avoid occlusion.
    r=max(.0001,obs["radius"])
    forward = CAMERA_ROTATION @ Vector((0,0,1))
    label.location = Vector(obs["center"])+CAMERA_UP*r*1.2+forward*r*.95
    label.scale = (r*.58,)*3
    if f is not None:
        label.keyframe_insert(data_path="location",frame=f)
        label.keyframe_insert(data_path="scale",frame=f)


def frame(t):
    return round(1 + t * FRAME_STEP)


def mesh_obj(name, obs, col, cache):
    flat = obs["vertices"]
    verts = [flat[i:i+3] for i in range(0, len(flat), 3)]
    flat = obs["faces"]
    faces = [flat[i:i+3] for i in range(0, len(flat), 3)]
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    ob = bpy.data.objects.new(name, mesh)
    col.objects.link(ob)
    ob.data.materials.append(material(obs["color"], cache))
    ob.color = (*obs["color"], 1)
    ob.show_name = bool(obs["track"])
    for p in mesh.polygons:
        p.use_smooth = True
    ob["nucleus_id"] = obs["track"]
    ob["parent_id"] = obs["parent"]
    ob["cell_name"] = obs["name"]
    ob["mitotic_phase"] = obs.get("phase", "unknown")
    ob["phase_source"] = obs.get("phaseSource", "")
    ob["defined_cell_id"] = obs.get("cell_id", "")
    return ob


def proxy_obj(key, obs, col, cache, prefix="Proxy_"):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=12, radius=1)
    ob = bpy.context.object
    for c in list(ob.users_collection):
        c.objects.unlink(ob)
    col.objects.link(ob)
    ob.name = prefix + key
    if "proxy_material" not in cache:
        mat = bpy.data.materials.new("Atlas_animated_proxy_color")
        mat.use_nodes = True
        node = mat.node_tree.nodes.new("ShaderNodeObjectInfo")
        mat.node_tree.links.new(node.outputs["Color"], mat.node_tree.nodes.get("Principled BSDF").inputs["Base Color"])
        cache["proxy_material"] = mat
    ob.data.materials.append(cache["proxy_material"])
    ob.color = (*obs["color"], 1)
    ob.show_name = bool(obs["track"])
    ob["nucleus_id"] = obs["track"]
    for p in ob.data.polygons:
        p.use_smooth = True
    return ob


def animate_proxy(samples,col,labels,cache,prefix):
    objs = {}
    active = set()
    for sample in samples:
        f = frame(sample["time"])
        present = {o["key"]: o for o in sample["objects"]}
        for key in active - present.keys():
            set_visibility(objs[key], f, True)
        for key, o in present.items():
            if key not in objs:
                ob = objs[key] = proxy_obj(key, o, col, cache, prefix)
                add_label(ob,o,labels)
                ob["initial_mitotic_phase"] = o.get("phase","unknown")
                ob["initial_defined_cell_id"] = o.get("cell_id","")
                if f > 1:
                    set_visibility(ob, 1, True)
            ob = objs[key]
            if key not in active:
                set_visibility(ob, f, False)
            ob.color = (*o["color"], 1)
            ob.keyframe_insert(data_path="color", frame=f)
            ob.location = o["center"]
            radius = o["radius"]
            axial = max(.2, min(5., o.get("axial",1.)))
            ob.scale = (radius*axial, radius/axial**.5, radius/axial**.5)
            ob.rotation_mode = "QUATERNION"
            axis = Vector(o.get("axis", (1,0,0)))
            ob.rotation_quaternion = axis.normalized().to_track_quat("X","Z") if axis.length > 1e-8 else (1,0,0,0)
            ob.keyframe_insert(data_path="rotation_quaternion", frame=f)
            ob.keyframe_insert(data_path="location", frame=f)
            ob.keyframe_insert(data_path="scale", frame=f)
            update_label(ob,o,f)
        active = set(present)
    # Linear interpolation of center/size between the many precomputed proxy samples.
    for ob in [*objs.values(),*(LABELS[x.name] for x in objs.values() if x.name in LABELS)]:
        action = ob.animation_data.action
        curves = getattr(action, "fcurves", None)
        if curves is None:
            slot = ob.animation_data.action_slot
            curves = [fc for layer in action.layers for strip in layer.strips
                      for bag in strip.channelbags if bag.slot_handle == slot.handle
                      for fc in bag.fcurves]
        for fc in curves:
            for k in fc.keyframe_points:
                k.interpolation = "CONSTANT" if fc.data_path.startswith("hide_") else "LINEAR"
    return objs


def build(data):
    scene = bpy.data.scenes.new("Ciona 4D Atlas animation")
    if bpy.context.window:
        bpy.context.window.scene = scene
    else:
        raise RuntimeError("Open Blender with a window context before running the importer.")
    setup_scene(data, scene)
    scene.render.fps = FPS
    scene.frame_start = 1
    scene.frame_end = frame(len(data["frames"])-1) + FRAME_STEP - 1
    measured = collection("Atlas — measured surfaces")
    proxy = collection("Atlas — schematic interpolation")
    measured_labels=bpy.data.collections.new("Measured nucleus numbers")
    measured.children.link(measured_labels)
    proxy_labels=bpy.data.collections.new("Interpolated nucleus numbers")
    proxy.children.link(proxy_labels)
    cache = {}
    for t in data["frames"]:
        f = frame(t["index"])
        counts=t.get("cell_counts",[])
        cell_text=" / ".join(f'C{c["channel"]}: {c["definedCells"]} cells' for c in counts)
        scene.timeline_markers.new((cell_text+" | " if cell_text else "")+f'{t["time_minutes"]:g} min', frame=f)
        for obs in t["observations"]:
            ob = mesh_obj(f'T{t["index"]:03d}_{obs["key"]}', obs, measured, cache)
            add_label(ob,obs,measured_labels)
            if f > 1:
                set_visibility(ob, 1, True)
                set_visibility(ob, f-1, True)
            set_visibility(ob, f, False)
            set_visibility(ob, f+FRAME_STEP-1, False)
            if f+FRAME_STEP <= scene.frame_end:
                set_visibility(ob, f+FRAME_STEP, True)
    animate_proxy(data["smooth"],proxy,proxy_labels,cache,"Proxy_")
    corrected = None
    if data.get("phase_corrected"):
        corrected = collection("Atlas — mitotic phase correction (schematic)")
        corrected_labels = bpy.data.collections.new("Phase-corrected nucleus numbers")
        corrected.children.link(corrected_labels)
        animate_proxy(data["phase_corrected"],corrected,corrected_labels,cache,"Phase_")
    mode = data.get("preferred_mode","MEASURED") if MODE == "AUTO" else MODE
    if mode == "PHASE" and corrected is None:
        mode = "SMOOTH"
    measured.hide_viewport = measured.hide_render = mode != "MEASURED"
    proxy.hide_viewport = proxy.hide_render = mode != "SMOOTH"
    if corrected is not None:
        corrected.hide_viewport = corrected.hide_render = mode != "PHASE"
    scene.frame_set(1)
    scene["Atlas_interval_minutes"] = data["interval_minutes"]
    scene["Atlas_interpolation"] = data["interpolation_notice"]
    scene["Atlas_units"] = data["coordinate_units"]
    scene["Atlas_cell_count_settings"] = json.dumps(data.get("mitosis_settings", {}), ensure_ascii=False)
    scene["Atlas_divisions"] = json.dumps(data.get("divisions", []), ensure_ascii=False)
    # Display material colors in the solid viewport.
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == "VIEW_3D":
                for space in area.spaces:
                    if space.type == "VIEW_3D":
                        space.shading.color_type = "OBJECT"
                        space.shading.show_shadows = True
    print("Atlas animation created:", len(data["frames"]), "observed timepoints")
    return measured, proxy


if __name__ == "__main__":
    with open(find_file(), encoding="utf-8") as f:
        build(json.load(f))
