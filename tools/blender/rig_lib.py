"""
Blender 绑骨骼通用工具（rig_frog.py / rig_dog.py / rig_chicken.py 共用）。
流程：导入 → 减面 → 合并重复顶点（动起来不裂）→ 摆骨骼 → 自动权重 → 平滑 → 限定肢体影响范围（不出阶梯、不出尖刺）
     → 做动作（原地循环，游戏负责移动）→ 缩小贴图 → 导出 .glb + 保存 .blend。
坐标：Blender 里 Z 向上，角色面朝 -Y。BONES 里的位置用"模型自己的单位"（导入后、不缩放）。
"""
import bpy, bmesh, sys, math
import numpy as np
from mathutils import Vector, Quaternion

X, Y, Z = (1, 0, 0), (0, 1, 0), (0, 0, 1)


def args():
    return sys.argv[sys.argv.index('--') + 1:]


def clamp01(x):
    return max(0.0, min(1.0, x))


# ───────── 1. 导入、减面、缝合 ─────────

def load_clean(src, target_faces=20000):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=src)
    mesh = [o for o in bpy.context.scene.objects if o.type == 'MESH'][0]
    bpy.context.view_layer.objects.active = mesh
    for o in bpy.context.scene.objects:
        o.select_set(o == mesh)
    bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for o in list(bpy.context.scene.objects):
        if o != mesh:
            bpy.data.objects.remove(o, do_unlink=True)
    # 先缝合（Meshy 的模型在贴图接缝处断开），再减面，减面后再缝一次
    def merge():
        bm = bmesh.new()
        bm.from_mesh(mesh.data)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
        bm.to_mesh(mesh.data)
        bm.free()
    merge()
    faces = len(mesh.data.polygons)
    if faces > target_faces:
        mod = mesh.modifiers.new('decimate', 'DECIMATE')
        mod.ratio = target_faces / faces
        mod.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=mod.name)
    merge()
    bm = bmesh.new()
    bm.from_mesh(mesh.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh.data)
    bm.free()
    for p in mesh.data.polygons:
        p.use_smooth = True
    mesh.data.update()
    print(f'CLEAN faces {faces} -> {len(mesh.data.polygons)}, verts {len(mesh.data.vertices)}')
    return mesh


def mirror_bones(bones):
    """把 .L 的骨骼镜像出 .R（x 取反）"""
    for name in list(bones):
        if name.endswith('.L'):
            h, t, p = bones[name]
            bones[name[:-2] + '.R'] = ((-h[0], h[1], h[2]), (-t[0], t[1], t[2]), p[:-2] + '.R' if p and p.endswith('.L') else p)
    return bones


# ───────── 2. 骨骼 ─────────

def build_armature(name, bones):
    data = bpy.data.armatures.new(name)
    arm = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='EDIT')
    for n, (h, t, p) in bones.items():
        b = data.edit_bones.new(n)
        b.head, b.tail = Vector(h), Vector(t)
    for n, (h, t, p) in bones.items():
        if p:
            data.edit_bones[n].parent = data.edit_bones[p]
            data.edit_bones[n].use_connect = False
    bpy.ops.object.mode_set(mode='OBJECT')
    return arm


def seg_dist(p, a, b):
    a, b = Vector(a), Vector(b)
    ab = b - a
    t = max(0.0, min(1.0, (p - a).dot(ab) / ab.length_squared))
    return (p - (a + ab * t)).length


# ───────── 3. 权重 ─────────

def skin(mesh, arm, bones, limbs, merge_into=None, fade=0.11):
    """
    limbs: [{'bones': [骨骼名...], 'radius': r, 'keep': 函数(顶点坐标)->0~1}]
      —— 这些骨骼只影响离它们 r 以内的顶点，再乘上 keep（比如腿只管某个高度以下）。
    merge_into: {'head': 'chest'} —— 把某根骨骼的权重全部并给另一根（没有脖子的角色，头和身体当一整块）。
    """
    for o in bpy.context.scene.objects:
        o.select_set(o in (mesh, arm))
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.parent_set(type='ARMATURE_AUTO')
    bpy.context.view_layer.objects.active = mesh
    bpy.ops.object.mode_set(mode='WEIGHT_PAINT')
    bpy.ops.object.vertex_group_smooth(group_select_mode='ALL', factor=0.5, repeat=3)
    bpy.ops.object.mode_set(mode='OBJECT')
    for n in bones:
        if n not in mesh.vertex_groups:
            mesh.vertex_groups.new(name=n)
    groups = {g.index: g.name for g in mesh.vertex_groups}
    vg = {g.name: g for g in mesh.vertex_groups}
    limb_of = {}
    for L in limbs:
        for b in L['bones']:
            limb_of[b] = L
    segs = {n: (h, t) for n, (h, t, p) in bones.items()}
    merge_into = merge_into or {}
    for v in mesh.data.vertices:
        moved = {}
        for ge in v.groups:
            n = groups[ge.group]
            if n in merge_into:
                moved[merge_into[n]] = moved.get(merge_into[n], 0) + ge.weight
                ge.weight = 0.0
                continue
            L = limb_of.get(n)
            if not L:
                continue
            d = min(seg_dist(v.co, *segs[b]) for b in L['bones'])
            f = clamp01((L['radius'] + fade - d) / fade)
            if 'keep' in L:
                f *= clamp01(L['keep'](v.co))
            ge.weight *= f
        for n, w in moved.items():
            vg[n].add([v.index], w, 'ADD')
        if sum(ge.weight for ge in v.groups) < 1e-3:
            # 没骨骼管了：交给最近的非肢体骨骼
            body = [n for n in bones if n not in limb_of and n not in merge_into]
            best = min(body, key=lambda n: seg_dist(v.co, *segs[n]))
            vg[best].add([v.index], 1.0, 'REPLACE')
    bpy.ops.object.mode_set(mode='WEIGHT_PAINT')
    bpy.ops.object.vertex_group_smooth(group_select_mode='ALL', factor=0.3, repeat=2)
    bpy.ops.object.vertex_group_clean(group_select_mode='ALL', limit=0.001)
    bpy.ops.object.vertex_group_limit_total(group_select_mode='ALL', limit=4)
    bpy.ops.object.vertex_group_normalize_all(group_select_mode='ALL', lock_active=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    un = sum(1 for v in mesh.data.vertices if sum(g.weight for g in v.groups) < 1e-3)
    print(f'UNWEIGHTED {un}')


# ───────── 4. 动作 ─────────

class Animator:
    """在骨架空间里写旋转：('X', 角度) 表示绕骨架的 X 轴转多少度，不用管每根骨骼自己的朝向"""

    def __init__(self, arm, fps=30):
        self.arm = arm
        self.pb = arm.pose.bones
        for p in self.pb:
            p.rotation_mode = 'QUATERNION'
        bpy.context.scene.render.fps = fps
        if not arm.animation_data:
            arm.animation_data_create()

    def _q(self, bone, axis, deg):
        m = bone.bone.matrix_local.to_3x3().inverted()
        return Quaternion((m @ Vector(axis)).normalized(), math.radians(deg))

    def _key(self, frame, spec):
        for b in self.pb:
            ops = spec.get(b.name, [])
            q = Quaternion()
            loc = Vector((0, 0, 0))
            for op in ops:
                if op[0] == 'loc':
                    loc = b.bone.matrix_local.to_3x3().inverted() @ Vector(op[1])
                else:
                    q = self._q(b, op[0], op[1]) @ q
            # 和上一帧的四元数保持同号：转整圈（360°）时不会走"反方向的捷径"而闪一下
            prev = self._prev.get(b.name)
            if prev is not None and prev.dot(q) < 0:
                q.negate()
            self._prev[b.name] = q.copy()
            b.rotation_quaternion = q
            b.location = loc
            b.keyframe_insert('rotation_quaternion', frame=frame)
            b.keyframe_insert('location', frame=frame)

    def cycle(self, name, length, keys, loop=True, ground=None, lift=None):
        """
        keys: [(帧, {骨骼: [(轴, 角度) / ('loc', 向量)]})]；loop=True 时第一帧复制到最后一帧，循环无缝。
        转整圈时每个关键帧之间不要超过 90°。
        ground=(网格, 地面高度)：每个关键帧都算一次模型最低点，把根骨骼上下挪到正好贴地（倒地、倒立、侧翻用）；
        lift={帧: 高度}：在贴地的基础上再抬高（跳起来）。
        """
        act = bpy.data.actions.new(name)
        act.use_fake_user = True
        self.arm.animation_data.action = act
        self._prev = {}
        keys = sorted(keys, key=lambda k: k[0])
        if loop:
            keys.append((length, keys[0][1]))
        for f, spec in keys:
            self._key(f, spec)
        if ground:
            self.ground(ground[0], ground[1], [f for f, _ in keys], lift or {})
        return act

    def ground(self, mesh, floor, frames, lift):
        sc = bpy.context.scene
        root = next(b for b in self.pb if b.parent is None)
        M = root.bone.matrix_local.to_3x3().inverted()
        mw = np.array(mesh.matrix_world)
        for f in frames:
            sc.frame_set(f)
            dg = bpy.context.evaluated_depsgraph_get()
            ev = mesh.evaluated_get(dg)
            me = ev.to_mesh()
            co = np.empty(len(me.vertices) * 3, np.float32)
            me.vertices.foreach_get('co', co)
            ev.to_mesh_clear()
            co = co.reshape(-1, 3) @ mw[:3, :3].T + mw[:3, 3]
            dz = floor - float(co[:, 2].min()) + lift.get(f, 0.0)
            root.location = root.location + M @ Vector((0, 0, dz))
            root.keyframe_insert('location', frame=f)

    def floor(self, mesh):
        """静止姿势下模型的最低点（地面高度）"""
        bpy.context.scene.frame_set(0)
        return float(min((mesh.matrix_world @ v.co).z for v in mesh.data.vertices))


def spin(f0, f1, axis, deg, pose, extra=None, step=90):
    """从 f0 到 f1 绕 axis 转 deg 度（拆成每段 ≤ step 度的关键帧）。pose(i, 角度) -> 这一帧的姿势（不含旋转）；旋转加在 hips 上"""
    n = max(1, math.ceil(abs(deg) / step))
    out = []
    for i in range(n + 1):
        a = deg * i / n
        f = round(f0 + (f1 - f0) * i / n)
        spec = pose(i / n, a)
        spec.setdefault('hips', [])
        spec['hips'] = spec['hips'] + [(axis, a)]
        out.append((f, spec))
    return out


# ───────── 5. 导出 ─────────

def shrink_textures(size=1024):
    for img in bpy.data.images:
        if img.size[0] > size:
            img.scale(size, size)
            img.pack()


def export(arm, out_glb, out_blend, default='Idle'):
    if default in bpy.data.actions:
        arm.animation_data.action = bpy.data.actions[default]
    bpy.ops.wm.save_as_mainfile(filepath=out_blend)
    for o in bpy.context.scene.objects:
        o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=out_glb, export_format='GLB', use_selection=True, export_animations=True,
                              export_animation_mode='ACTIONS', export_force_sampling=True, export_image_format='JPEG', export_jpeg_quality=88)
    print('EXPORTED', out_glb)


# ───────── 改颜色：按顶点算渐变系数，画进贴图 ─────────

def tint_texture(mesh, factor, color, keep_shading=True):
    """
    factor(顶点坐标) -> 0~1：这个位置要染成 color 的程度（渐变）。
    直接改基础颜色贴图：在贴图上把对应的三角形按渐变系数混成目标颜色，保留原来的明暗。
    """
    mat = mesh.data.materials[0]
    tex = next(n for n in mat.node_tree.nodes if n.type == 'TEX_IMAGE' and any(l.to_socket.name == 'Base Color' for l in n.outputs[0].links))
    img = tex.image
    W, H = img.size
    px = np.array(img.pixels[:], dtype=np.float32).reshape(H, W, 4)
    fv = np.array([factor(v.co) for v in mesh.data.vertices], dtype=np.float32)
    uv = mesh.data.uv_layers.active.data
    mesh.data.calc_loop_triangles()
    target = np.array(color, dtype=np.float32)
    LUM = np.array([0.3, 0.59, 0.11], dtype=np.float32)
    hits = []  # (ys, xs, 系数)
    for tri in mesh.data.loop_triangles:
        f3 = fv[list(tri.vertices)]
        if f3.max() <= 0.001:
            continue
        uvs = np.array([uv[l].uv[:] for l in tri.loops]) * [W - 1, H - 1]
        x0, y0 = np.floor(uvs.min(0)).astype(int) - 1
        x1, y1 = np.ceil(uvs.max(0)).astype(int) + 1
        x0, y0 = max(x0, 0), max(y0, 0)
        x1, y1 = min(x1, W - 1), min(y1, H - 1)
        if x1 < x0 or y1 < y0:
            continue
        gx, gy = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
        (ax, ay), (bx, by), (cx, cy) = uvs
        den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
        if abs(den) < 1e-9:
            continue
        w1 = ((by - cy) * (gx - cx) + (cx - bx) * (gy - cy)) / den
        w2 = ((cy - ay) * (gx - cx) + (ax - cx) * (gy - cy)) / den
        w3 = 1 - w1 - w2
        inside = (w1 >= -0.02) & (w2 >= -0.02) & (w3 >= -0.02)
        if inside.any():
            hits.append((gy[inside], gx[inside], (w1 * f3[0] + w2 * f3[1] + w3 * f3[2])[inside]))
    if not hits:
        print('TINT nothing')
        return
    ys = np.concatenate([h[0] for h in hits])
    xs = np.concatenate([h[1] for h in hits])
    f = np.clip(np.concatenate([h[2] for h in hits]), 0, 1)
    orig = px[ys, xs, :3]
    lum = orig @ LUM
    # 保留原来的明暗：按这片区域的平均亮度做相对明暗
    ref = float(np.median(lum[f > 0.5])) if (f > 0.5).any() else float(np.median(lum)) + 1e-4
    new = target[None] * (np.clip(lum / max(ref, 1e-4), 0.7, 1.3)[:, None] if keep_shading else 1)
    px[ys, xs, :3] = orig * (1 - f[:, None]) + new * f[:, None]
    painted = len(f)
    img.pixels[:] = px.ravel()
    img.update()
    img.pack()
    print(f'TINT painted {painted} px')
