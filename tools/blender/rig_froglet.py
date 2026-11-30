"""
小奶蛙自动绑骨骼 + 做动作（Blender 后台运行）：
  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P tools/blender/rig_froglet.py -- 输入.glb 输出.glb 输出.blend

步骤：
  1. 导入纯模型（不带骨骼的 Meshy 导出），把接缝处重复的顶点合并成一整块（动起来不会裂开）；
  2. 按小奶蛙的身材摆骨骼（不是人形模板）：身体、胸、头、上臂/前臂、大腿/小腿；
  3. 自动算蒙皮权重（Blender 的 bone heat），再平滑、每个顶点最多 4 根骨骼、归一化（不会有尖刺）；
  4. 做原地动作：Idle 待机、Walk 走路、Run 跑步（游戏里自己负责移动）；
  5. 导出 .glb（带骨骼和动作）和 .blend（可以在 Blender 里打开继续调）。
骨骼位置都在 BONES 里（单位：模型自己的单位，头顶约 0.88、脚底约 -0.88），动作幅度在每个动作函数里。
"""
import bpy, bmesh, sys, math
from mathutils import Vector, Quaternion

argv = sys.argv[sys.argv.index('--') + 1:]
SRC, OUT_GLB, OUT_BLEND = argv[0], argv[1], argv[2]

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
mesh = [o for o in bpy.context.scene.objects if o.type == 'MESH'][0]
mesh.name = 'froglet'
# 把变换应用掉，模型坐标就是世界坐标
bpy.context.view_layer.objects.active = mesh
for o in bpy.context.scene.objects:
    o.select_set(o == mesh)
bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
for o in list(bpy.context.scene.objects):
    if o != mesh:
        bpy.data.objects.remove(o, do_unlink=True)

# ── 1. 缝合：合并重复顶点 ──
bm = bmesh.new()
bm.from_mesh(mesh.data)
before = len(bm.verts)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
bm.to_mesh(mesh.data)
bm.free()
mesh.data.update()
print(f'MERGE {before} -> {len(mesh.data.vertices)} verts')
# 面数太多（没在 Meshy 里 remesh 的版本，比如阴暗小奶蛙）就先减面，再缝一次
if len(mesh.data.polygons) > 22000:
    mod = mesh.modifiers.new('decimate', 'DECIMATE')
    mod.ratio = 22000 / len(mesh.data.polygons)
    mod.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=mod.name)
    bm = bmesh.new()
    bm.from_mesh(mesh.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh.data)
    bm.free()
    mesh.data.update()
    print(f'DECIMATE -> {len(mesh.data.polygons)} faces')
# 平滑着色，保持软陶感
for p in mesh.data.polygons:
    p.use_smooth = True

# ── 2. 骨骼（Blender 坐标：Z 向上，小奶蛙面朝 -Y） ──
BONES = {
    # 名字: (头, 尾, 父骨骼)
    'hips': ((0, 0, -0.42), (0, 0, -0.05), None),
    'chest': ((0, 0, -0.05), (0, 0, 0.38), 'hips'),
    'head': ((0, 0, 0.38), (0, 0, 0.86), 'chest'),
    'upperArm.L': ((0.40, 0, 0.16), (0.66, 0, 0.20), 'chest'),
    'foreArm.L': ((0.66, 0, 0.20), (0.93, 0, 0.23), 'upperArm.L'),
    'thigh.L': ((0.28, 0, -0.42), (0.28, 0, -0.66), 'hips'),
    'shin.L': ((0.28, 0, -0.66), (0.28, -0.03, -0.86), 'thigh.L'),
}
for name in list(BONES):
    if name.endswith('.L'):
        h, t, p = BONES[name]
        BONES[name[:-2] + '.R'] = ((-h[0], h[1], h[2]), (-t[0], t[1], t[2]), p.replace('.L', '.R') if p and p.endswith('.L') else p)

arm_data = bpy.data.armatures.new('froglet_rig')
arm = bpy.data.objects.new('froglet_rig', arm_data)
bpy.context.scene.collection.objects.link(arm)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
for name, (h, t, p) in BONES.items():
    b = arm_data.edit_bones.new(name)
    b.head, b.tail = Vector(h), Vector(t)
for name, (h, t, p) in BONES.items():
    if p:
        arm_data.edit_bones[name].parent = arm_data.edit_bones[p]
        arm_data.edit_bones[name].use_connect = False
bpy.ops.object.mode_set(mode='OBJECT')

# ── 3. 自动权重 + 平滑 ──
for o in bpy.context.scene.objects:
    o.select_set(o in (mesh, arm))
bpy.context.view_layer.objects.active = arm
bpy.ops.object.parent_set(type='ARMATURE_AUTO')

# 先把自动算出来的权重平滑一下（之后再限定范围，平滑就不会把手臂的权重又晕到身体上）
bpy.context.view_layer.objects.active = mesh
bpy.ops.object.mode_set(mode='WEIGHT_PAINT')
bpy.ops.object.vertex_group_smooth(group_select_mode='ALL', factor=0.5, repeat=3)
bpy.ops.object.mode_set(mode='OBJECT')

# 限定影响范围：
#   手臂：只管离手臂骨骼 ARM_R 以内、而且在身体两侧以外（|x| > ARM_X）的顶点 —— 肩膀上面那圈身体不跟着手动，不会出阶梯；
#   腿：只管胯部以下（z < LEG_TOP）、离腿骨 LEG_R 以内的顶点（包住整个脚掌）；
#   头：小奶蛙没有脖子，头和身体是一整块，头的权重全部并给胸口，不会在"脖子"处出台阶。
def clamp01(x):
    return max(0.0, min(1.0, x))
ARM_R, ARM_X = 0.13, 0.34
LEG_R, LEG_TOP = 0.30, -0.46
FADE = 0.11  # 交界处的过渡宽度：太窄会在交界处扯出裂口，太宽又会带动身体

def seg_dist(p, a, b):
    a, b = Vector(a), Vector(b)
    ab = b - a
    t = max(0.0, min(1.0, (p - a).dot(ab) / ab.length_squared))
    return (p - (a + ab * t)).length

def limb(side, kind):
    names = ('upperArm', 'foreArm') if kind == 'arm' else ('thigh', 'shin')
    return [BONES[f'{n}.{side}'][:2] for n in names]

groups = {g.index: g.name for g in mesh.vertex_groups}
vg = {g.name: g for g in mesh.vertex_groups}
for v in mesh.data.vertices:
    head_w = 0.0
    for ge in v.groups:
        n = groups[ge.group]
        if n == 'head':
            head_w += ge.weight
            ge.weight = 0.0
            continue
        if not n.startswith(('thigh', 'shin', 'upperArm', 'foreArm')):
            continue
        side = n[-1]
        kind = 'leg' if n.startswith(('thigh', 'shin')) else 'arm'
        d = min(seg_dist(v.co, a, b) for a, b in limb(side, kind))
        if kind == 'arm':
            f = clamp01((ARM_R + FADE - d) / FADE) * clamp01((abs(v.co.x) - ARM_X) / FADE)
        else:
            f = clamp01((LEG_R + FADE - d) / FADE) * clamp01((LEG_TOP - v.co.z) / FADE)
        ge.weight *= f
    if head_w > 0:
        vg['chest'].add([v.index], head_w, 'ADD')
    if sum(ge.weight for ge in v.groups) < 1e-3:
        vg['chest' if v.co.z > -0.05 else 'hips'].add([v.index], 1.0, 'REPLACE')

bpy.context.view_layer.objects.active = mesh
bpy.ops.object.mode_set(mode='WEIGHT_PAINT')
# 再轻轻平滑一次，让交界处更柔和（不会把手臂权重晕到肩膀上面去）
bpy.ops.object.vertex_group_smooth(group_select_mode='ALL', factor=0.3, repeat=2)
bpy.ops.object.vertex_group_clean(group_select_mode='ALL', limit=0.001)
bpy.ops.object.vertex_group_limit_total(group_select_mode='ALL', limit=4)
bpy.ops.object.vertex_group_normalize_all(group_select_mode='ALL', lock_active=False)
bpy.ops.object.mode_set(mode='OBJECT')
# 检查：有没有顶点没分到任何骨骼（会被留在原地 → 尖刺）
unweighted = sum(1 for v in mesh.data.vertices if sum(g.weight for g in v.groups) < 1e-3)
print(f'UNWEIGHTED {unweighted}')

# ── 4. 动作 ──
pb = arm.pose.bones
for p in pb:
    p.rotation_mode = 'QUATERNION'

def q_world(bone, axis, deg):
    """绕骨架空间里的某个轴转 deg 度，换成这根骨骼自己的旋转"""
    m = bone.bone.matrix_local.to_3x3().inverted()
    return Quaternion((m @ Vector(axis)).normalized(), math.radians(deg))

def v_world(bone, vec):
    return bone.bone.matrix_local.to_3x3().inverted() @ Vector(vec)

X, Y, Z = (1, 0, 0), (0, 1, 0), (0, 0, 1)
FPS = 30
bpy.context.scene.render.fps = FPS

def pose(frame, spec):
    """spec: {骨骼: [(轴, 角度), ...] 或 ('loc', 向量)}"""
    for name, ops in spec.items():
        b = pb[name]
        q = Quaternion()
        loc = Vector((0, 0, 0))
        for op in ops:
            if op[0] == 'loc':
                loc = v_world(b, op[1])
            else:
                q = q_world(b, op[0], op[1]) @ q
        b.rotation_quaternion = q
        b.location = loc
        b.keyframe_insert('rotation_quaternion', frame=frame)
        b.keyframe_insert('location', frame=frame)

ALL = list(BONES)

def new_action(name):
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    if not arm.animation_data:
        arm.animation_data_create()
    arm.animation_data.action = act
    return act

def cycle(name, length, frames):
    """frames: [(第几帧, {骨骼: 动作})]；第一帧会自动复制到最后一帧，循环无缝"""
    act = new_action(name)
    full = []
    for f, spec in frames:
        s = {n: [] for n in ALL}
        s.update(spec)
        full.append((f, s))
    full.append((length, full[0][1]))
    for f, s in full:
        pose(f, s)
    for fc in getattr(act, 'fcurves', []):
        for k in fc.keyframe_points:
            k.interpolation = 'BEZIER'
    return act

ARMS_DOWN = 22  # 手臂从张开的姿势往下放多少度（自然垂下一点；太大肩膀会被扯）
# 手臂朝两侧伸：往下放 = 绕前后轴（Y）转；前后摆 = 绕竖直轴（Z）转
armsL = lambda swing, extra=0: [(Y, ARMS_DOWN + extra), (Z, swing)]
armsR = lambda swing, extra=0: [(Y, -(ARMS_DOWN + extra)), (Z, -swing)]

# 待机：2 秒一个循环，呼吸 + 轻轻左右晃
cycle('Idle', 60, [
    (0, {'hips': [('loc', (0, 0, 0))], 'chest': [(X, 0)], 'upperArm.L': armsL(0), 'upperArm.R': armsR(0)}),
    (30, {'hips': [('loc', (0, 0, -0.015))], 'chest': [(Y, 2.5), (X, -2)], 'head': [(Y, -2)], 'upperArm.L': armsL(0, 4), 'upperArm.R': armsR(0, -4)}),
])

# 走路：1 秒两步，腿前后摆 25°，身体左右摇（憨憨地走）
def walk_or_run(name, length, leg, knee, arm, bob, lean, roll):
    h = length // 2
    q = length // 4
    return cycle(name, length, [
        (0, {'hips': [('loc', (0, 0, 0)), (X, -lean), (Y, roll)], 'thigh.L': [(X, leg)], 'thigh.R': [(X, -leg)], 'shin.R': [(X, -knee)],
             'upperArm.L': armsL(-arm), 'upperArm.R': armsR(arm), 'head': [(X, lean * 0.4)]}),
        (q, {'hips': [('loc', (0, 0, bob)), (X, -lean)], 'thigh.L': [(X, 0)], 'thigh.R': [(X, 0)], 'shin.L': [(X, -knee * 0.5)],
             'upperArm.L': armsL(0), 'upperArm.R': armsR(0), 'head': [(X, lean * 0.4)]}),
        (h, {'hips': [('loc', (0, 0, 0)), (X, -lean), (Y, -roll)], 'thigh.L': [(X, -leg)], 'thigh.R': [(X, leg)], 'shin.L': [(X, -knee)],
             'upperArm.L': armsL(arm), 'upperArm.R': armsR(-arm), 'head': [(X, lean * 0.4)]}),
        (h + q, {'hips': [('loc', (0, 0, bob)), (X, -lean)], 'thigh.L': [(X, 0)], 'thigh.R': [(X, 0)], 'shin.R': [(X, -knee * 0.5)],
                 'upperArm.L': armsL(0), 'upperArm.R': armsR(0), 'head': [(X, lean * 0.4)]}),
    ])

walk_or_run('Walk', 30, leg=24, knee=18, arm=16, bob=0.035, lean=4, roll=5)
# 跑步：0.6 秒两步，腿摆 34°、身体前倾 10°、上下弹得更厉害、手臂摆 28°
walk_or_run('Run', 18, leg=34, knee=30, arm=28, bob=0.07, lean=10, roll=4)

# 喝奶（第三章庇护所育儿）：两手往前抱住奶瓶举到嘴边，仰头一口一口喝（循环；奶瓶由代码挂在手上）
# （小奶蛙的头和胸是一整块，仰头 = 整个上身往后仰）
HOLD = lambda tilt: {'upperArm.L': armsL(-55, -55), 'upperArm.R': armsR(-55, -55), 'foreArm.L': [(Z, -50), (Y, -25)], 'foreArm.R': [(Z, 50), (Y, 25)],
                     'chest': [(X, -tilt)], 'hips': [('loc', (0, 0, 0)), (X, -tilt * 0.3)]}
cycle('Drink', 40, [(0, HOLD(18)), (10, HOLD(28)), (20, HOLD(20)), (30, HOLD(29))])

# ── 第二章（小奶蛙和阴暗小奶蛙共用）──
# 方向（面朝 -Y）：身体绕 X 转正数 = 往前弯、负数 = 往后仰；腿绕 X 转负数 = 往前抬、小腿正数 = 膝盖弯
sys.path.insert(0, __file__.rsplit('/', 1)[0])
import rig_lib as R
A = R.Animator(arm)
G = (mesh, A.floor(mesh))
legs = lambda l=0, r=0, kl=0, kr=0: {'thigh.L': [(X, l)], 'thigh.R': [(X, r)], 'shin.L': [(X, kl)], 'shin.R': [(X, kr)]}

# 手拉手：两手往两边伸平去拉同伴的手，开心地左右晃（循环）
HOLD2 = lambda r, b: {'upperArm.L': armsL(-12, -18), 'upperArm.R': armsR(-12, -18), 'hips': [(Y, r), ('loc', (0, 0, b))], 'chest': [(Y, -r * 0.5)]}
A.cycle('HandHold', 40, [(0, HOLD2(4, 0)), (10, HOLD2(0, 0.02)), (20, HOLD2(-4, 0)), (30, HOLD2(0, 0.02))])

# 奶三角：三只手拉手转圈撞人（整组怎么转由代码管）。手拉紧伸直，身体往后坠，两只脚快速小碎步（循环）
TRI = lambda l, r, b: {**legs(l, r, 30 if l < 0 else 5, 30 if r < 0 else 5), 'upperArm.L': armsL(-18, -26), 'upperArm.R': armsR(-18, -26),
                       'chest': [(X, -10)], 'hips': [(X, -6), ('loc', (0, 0, b))]}
A.cycle('Triangle', 12, [(0, TRI(-25, 15, 0)), (3, TRI(0, 0, 0.04)), (6, TRI(15, -25, 0)), (9, TRI(0, 0, 0.04))])

# 被撞飞：在空中缩成一团（抱膝、手抱腿），翻滚由代码转（循环，轻微抖动）
BALL = lambda a: {'upperArm.L': armsL(-50, 45), 'upperArm.R': armsR(-50, 45), 'foreArm.L': [(Z, -50)], 'foreArm.R': [(Z, 50)],
                  **legs(-80 + a, -80 - a, 100, 100), 'chest': [(X, 28)]}
A.cycle('Tumble', 12, [(0, BALL(4)), (6, BALL(-4))])

# 夭折：被打得一晃 → 腿一软 → 往后倒、背着地弹一下 → 躺平不动（不循环）
LIE = {'upperArm.L': armsL(0, -20), 'upperArm.R': armsR(0, -20), **legs(-15, -20, 10, 15), 'hips': [(X, -90)]}
A.cycle('Die', 40, [
    (0, {'upperArm.L': armsL(0), 'upperArm.R': armsR(0)}),
    (6, {'upperArm.L': armsL(10, -25), 'upperArm.R': armsR(10, -25), 'chest': [(X, -14)], 'hips': [('loc', (0, 0.05, 0))]}),
    (14, {'upperArm.L': armsL(0, 10), 'upperArm.R': armsR(0, 10), **legs(-25, -25, 45, 45), 'chest': [(X, 12)]}),
    (24, {'upperArm.L': armsL(0, -30), 'upperArm.R': armsR(0, -30), **legs(-30, -25, 20, 25), 'hips': [(X, -70)]}),
    (29, {'upperArm.L': armsL(0, -26), 'upperArm.R': armsR(0, -26), **legs(-18, -22, 10, 15), 'hips': [(X, -97)]}),
    (34, {**LIE, 'hips': [(X, -86)]}),
    (40, LIE),
], loop=False, ground=G)

# 默认停在待机
arm.animation_data.action = bpy.data.actions['Idle']
bpy.context.scene.frame_start = 0
bpy.context.scene.frame_end = 60

# ── 5. 导出 ──
# 贴图缩到 1024，游戏里够用、文件小很多
for img in bpy.data.images:
    if img.size[0] > 1024:
        img.scale(1024, 1024)
        img.pack()
bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
for o in bpy.context.scene.objects:
    o.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT_GLB, export_format='GLB', use_selection=True, export_animations=True, export_animation_mode='ACTIONS', export_force_sampling=True, export_image_format='JPEG', export_jpeg_quality=88)
print('EXPORTED', OUT_GLB)
