"""
不需要骨骼的模型（比如阴暗奶蛋，用代码做整体变形）：只减面、缝合、缩小贴图后导出。
  Blender -b --factory-startup -P tools/blender/export_static.py -- 输入.glb 输出.glb [面数]
"""
import sys
sys.path.insert(0, __file__.rsplit('/', 1)[0])
import bpy
import rig_lib as R
a = R.args()
mesh = R.load_clean(a[0], int(a[2]) if len(a) > 2 else 16000)
R.shrink_textures(1024)
mesh.select_set(True)
bpy.ops.export_scene.gltf(filepath=a[1], export_format='GLB', use_selection=True, export_image_format='JPEG', export_jpeg_quality=88)
print('EXPORTED', a[1])
