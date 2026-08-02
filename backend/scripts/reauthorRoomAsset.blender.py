"""Blender-side room authoring: bake AO and isolate ceiling emitters.

Called by reauthorRoomAsset.js. This file intentionally does not upload or
mutate database state; it only creates an intermediate GLB and AO texture.
"""

import argparse
import json
import sys

import bpy


def parse_args():
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--ao", required=True)
    parser.add_argument("--ao-size", type=int, default=2048)
    return parser.parse_args(sys.argv[sys.argv.index("--") + 1 :])


def principled(material):
    return next(node for node in material.node_tree.nodes if node.type == "BSDF_PRINCIPLED")


args = parse_args()

bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete(use_global=False)
bpy.ops.import_scene.gltf(filepath=args.input)

mesh_objects = [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]
if len(mesh_objects) != 1:
    raise RuntimeError(f"Expected one imported mesh, found {len(mesh_objects)}")

room = mesh_objects[0]
bpy.context.view_layer.objects.active = room
room.select_set(True)

ao_uv = room.data.uv_layers.new(name="studio_2_ao_uv")
room.data.uv_layers.active_index = len(room.data.uv_layers) - 1
ao_uv.active_render = True
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.uv.smart_project(
    angle_limit=1.151917,
    island_margin=0.01,
    correct_aspect=True,
    scale_to_bounds=False,
)
bpy.ops.object.mode_set(mode="OBJECT")

materials = list(room.data.materials)
opaque = next((material for material in materials if material.surface_render_method != "BLENDED"), None)
glass = next((material for material in materials if material.surface_render_method == "BLENDED"), None)
if opaque is None or glass is None:
    raise RuntimeError("Expected one opaque and one blended room material")

opaque.name = "studio_2_architecture_pbr"
glass.name = "studio_2_window_glass"

glass_bsdf = principled(glass)
glass_bsdf.inputs["Metallic"].default_value = 0
glass_bsdf.inputs["Roughness"].default_value = 0.08
glass_bsdf.inputs["IOR"].default_value = 1.5
glass_bsdf.inputs["Transmission Weight"].default_value = 0.92
glass_bsdf.inputs["Alpha"].default_value = 1
glass.surface_render_method = "DITHERED"

emissive = bpy.data.materials.new("studio_2_ceiling_emissive")
emissive.use_nodes = True
emissive_bsdf = principled(emissive)
emissive_bsdf.inputs["Base Color"].default_value = (0.24, 0.08, 0.015, 1)
emissive_bsdf.inputs["Metallic"].default_value = 0
emissive_bsdf.inputs["Roughness"].default_value = 0.35
emissive_bsdf.inputs["Emission Color"].default_value = (1, 0.45, 0.12, 1)
emissive_bsdf.inputs["Emission Strength"].default_value = 4
room.data.materials.append(emissive)
emissive_index = len(room.data.materials) - 1

emitter_centers = (
    (0.692, -1.023),
    (-0.791, -1.023),
    (-0.791, 0.869),
    (0.692, 0.869),
)
emissive_faces = 0
for polygon in room.data.polygons:
    center_x = sum(room.data.vertices[index].co.x for index in polygon.vertices) / len(polygon.vertices)
    center_y = sum(room.data.vertices[index].co.y for index in polygon.vertices) / len(polygon.vertices)
    center_z = sum(room.data.vertices[index].co.z for index in polygon.vertices) / len(polygon.vertices)
    nearest_emitter_distance_sq = min(
        (center_x - emitter_x) ** 2 + (center_y - emitter_y) ** 2
        for emitter_x, emitter_y in emitter_centers
    )
    if 3.45 < center_z < 3.56 and nearest_emitter_distance_sq < 0.18**2:
        polygon.material_index = emissive_index
        emissive_faces += 1
if emissive_faces == 0:
    raise RuntimeError("No ceiling-emitter faces matched the geometry bounds")

scene = bpy.context.scene
scene.render.engine = "BLENDER_EEVEE_NEXT"
scene.render.image_settings.file_format = "PNG"

# Baking requires Cycles, but switch to it only for the bounded AO operation.
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 24
scene.render.bake.margin = 16

ao_image = bpy.data.images.new(
    "studio_2_baked_ao",
    width=args.ao_size,
    height=args.ao_size,
    alpha=False,
    float_buffer=False,
)
node = opaque.node_tree.nodes.new("ShaderNodeTexImage")
node.name = "studio_2_ao_bake_target"
node.image = ao_image
opaque.node_tree.nodes.active = node

# Cycles requires an active bake target on every material used by the mesh.
# These nodes intentionally remain unconnected; only architecture exports AO.
for material in (glass, emissive):
    target = material.node_tree.nodes.new("ShaderNodeTexImage")
    target.name = "studio_2_ao_bake_target"
    target.image = ao_image
    material.node_tree.nodes.active = target

ao_uv_node = opaque.node_tree.nodes.new("ShaderNodeUVMap")
ao_uv_node.uv_map = ao_uv.name
opaque.node_tree.links.new(ao_uv_node.outputs["UV"], node.inputs["Vector"])
gltf_output_group = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")
gltf_output_group.interface.new_socket(
    name="Occlusion",
    in_out="INPUT",
    socket_type="NodeSocketFloat",
)
gltf_output_group.nodes.new("NodeGroupOutput")
gltf_output_group.nodes.new("NodeGroupInput")
gltf_output = opaque.node_tree.nodes.new("ShaderNodeGroup")
gltf_output.node_tree = gltf_output_group
opaque.node_tree.links.new(node.outputs["Color"], gltf_output.inputs["Occlusion"])

bpy.ops.object.select_all(action="DESELECT")
room.select_set(True)
bpy.context.view_layer.objects.active = room
bpy.ops.object.bake(type="AO", margin=16, use_clear=True)
ao_image.filepath_raw = args.ao
ao_image.file_format = "PNG"
ao_image.save()

scene.render.engine = "BLENDER_EEVEE_NEXT"
bpy.ops.export_scene.gltf(
    filepath=args.output,
    export_format="GLB",
    export_cameras=False,
    export_lights=False,
    export_yup=True,
)

print(
    "ROOM_AUTHORING_RESULT "
    + json.dumps(
        {
            "aoSize": args.ao_size,
            "aoUvLayer": ao_uv.name,
            "emissiveFaces": emissive_faces,
            "materials": [material.name for material in room.data.materials],
            "polygons": len(room.data.polygons),
        }
    )
)
