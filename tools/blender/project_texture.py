"""
白膜 + 一张参考图 → 带贴图的模型（Meshy 贴图出问题时用）。
  Blender -b --factory-startup -P tools/blender/project_texture.py -- 白膜.glb 参考图.png 输出.glb [面数=30000] [贴图边长=2048]

做法（"投影贴图"）：
  1. 白膜减面、缝合，自动展开 UV；
  2. 在参考图里找出物体的轮廓（和背景颜色差得多的地方）；
  3. 把模型按 4 个朝向 × 几种俯视角度投影成剪影，挑和参考图轮廓最吻合的那个角度（参考图就是从这个角度看的）；
  4. 贴图上每个像素：找到它在模型表面上的点，按上面那个角度投到参考图上取颜色。
  正面最准；背面会拿到"穿过去"的正面颜色（对称的物体看不出来）；最后把接缝外面一圈填上颜色，避免黑边。
"""
import sys, math
import numpy as np
sys.path.insert(0, __file__.rsplit('/', 1)[0])
import bpy
import rig_lib as R

a = R.args()
SRC, IMG, OUT = a[0], a[1], a[2]
FACES = int(a[3]) if len(a) > 3 else 30000
TEX = int(a[4]) if len(a) > 4 else 2048

mesh = R.load_clean(SRC, FACES)
bpy.context.view_layer.objects.active = mesh
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.004)
bpy.ops.object.mode_set(mode='OBJECT')

me = mesh.data
me.calc_loop_triangles()
V = np.array([v.co[:] for v in me.vertices])
NV = np.array([v.normal[:] for v in me.vertices])
tris = np.array([t.vertices[:] for t in me.loop_triangles])
uvl = me.uv_layers.active.data
TUV = np.array([[uvl[l].uv[:] for l in t.loops] for t in me.loop_triangles])

# ── 参考图里的物体轮廓 ──
ref = bpy.data.images.load(IMG)
W, H = ref.size
# Blender 的图片从下往上存，翻过来变成从上往下（和图片坐标一致），0～255
P = (np.array(ref.pixels[:], np.float32).reshape(H, W, ref.channels)[::-1, :, :3] * 255).copy()
# 背景可能是渐变的：用四条边上的像素拟合一个"随位置渐变"的背景色，和它差得多的才算物体
yy, xx = np.mgrid[0:H, 0:W]
edge = np.zeros((H, W), bool)
edge[:6] = edge[-6:] = True
edge[:, :6] = edge[:, -6:] = True
A = np.stack([np.ones(edge.sum()), xx[edge] / W, yy[edge] / H, (xx[edge] / W) ** 2, (yy[edge] / H) ** 2], 1)
coef = np.linalg.lstsq(A, P[edge], rcond=None)[0]
BG = np.stack([np.ones(H * W), xx.ravel() / W, yy.ravel() / H, (xx.ravel() / W) ** 2, (yy.ravel() / H) ** 2], 1) @ coef
mask = np.abs(P - BG.reshape(H, W, 3)).sum(2) > 40
bg = coef[0]
# 物体颜色往背景里扩散（每次一圈，扩到填满）：模型边缘投到轮廓外面时，取到的是最近的物体颜色而不是背景色
# 轮廓边上一圈（反光、抗锯齿的白边）不可靠：先往里收 6 像素，再从里面往外扩
inner = mask.copy()
for _ in range(6):
    inner = inner & np.roll(inner, 1, 0) & np.roll(inner, -1, 0) & np.roll(inner, 1, 1) & np.roll(inner, -1, 1)
FILL = P.copy()
have = inner.copy()
for _ in range(400):
    if have.all():
        break
    acc = np.zeros_like(FILL)
    cnt = np.zeros(have.shape, np.float32)
    for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        sh = np.roll(np.roll(have, dy, 0), dx, 1)
        acc += np.roll(np.roll(FILL, dy, 0), dx, 1) * sh[..., None]
        cnt += sh
    grow = (~have) & (cnt > 0)
    FILL[grow] = acc[grow] / cnt[grow][:, None]
    have |= grow
# 模糊版（只留大致颜色）：背对参考图的那一面用它，不会把正面的门、洞口、招牌"透"到背面
BLUR = FILL.copy()
for r in (16, 16, 16):
    c = np.cumsum(np.pad(BLUR, ((r + 1, r), (0, 0), (0, 0)), mode='edge'), 0)
    BLUR = (c[2 * r + 1:] - c[:-2 * r - 1]) / (2 * r + 1)
    c = np.cumsum(np.pad(BLUR, ((0, 0), (r + 1, r), (0, 0)), mode='edge'), 1)
    BLUR = (c[:, 2 * r + 1:] - c[:, :-2 * r - 1]) / (2 * r + 1)
ys, xs = np.where(mask)
bx0, bx1, by0, by1 = xs.min(), xs.max(), ys.min(), ys.max()
print('IMAGE bbox', bx0, bx1, by0, by1, 'bg', bg.round())


def project(pts, yaw, elev):
    """模型点 → 屏幕（x 向右，y 向上）+ 深度。镜头在模型前方（-Y）稍高处往后看"""
    c, s = math.cos(yaw), math.sin(yaw)
    x = pts[:, 0] * c - pts[:, 1] * s
    y = pts[:, 0] * s + pts[:, 1] * c
    z = pts[:, 2]
    ce, se = math.cos(elev), math.sin(elev)
    return x, z * ce + y * se


def fit(sx, sy):
    """把投影出来的外框对到参考图的外框上，返回 屏幕坐标 → 图片像素 的换算"""
    kx = (bx1 - bx0) / (sx.max() - sx.min())
    ky = (by1 - by0) / (sy.max() - sy.min())
    return lambda X, Y: (bx0 + (X - sx.min()) * kx, by1 - (Y - sy.min()) * ky)


# ── 找角度：剪影和参考图轮廓的重合度（IoU）最高 ──
S = 160
small = mask[(np.arange(S) * H / S).astype(int)][:, (np.arange(S) * W / S).astype(int)]


def splat(px, py, size, k):
    """剪影：把所有顶点点到 size×size 的格子上，再往外扩两圈补满缝隙"""
    out = np.zeros((size, size), bool)
    ix = np.clip((px * k).astype(int), 0, size - 1)
    iy = np.clip((py * k).astype(int), 0, size - 1)
    out[iy, ix] = True
    for _ in range(2):
        out = out | np.roll(out, 1, 0) | np.roll(out, -1, 0) | np.roll(out, 1, 1) | np.roll(out, -1, 1)
    for _ in range(2):
        out = out & np.roll(out, 1, 0) & np.roll(out, -1, 0) & np.roll(out, 1, 1) & np.roll(out, -1, 1)
    return out


def raster(px, py, tlist, size, k):
    """把三角形画到 size×size 的格子上（剪影）"""
    out = np.zeros((size, size), bool)
    for t in tlist:
        xs_, ys_ = px[t] * k, py[t] * k
        x0, x1 = max(int(xs_.min()), 0), min(int(xs_.max()) + 1, size - 1)
        y0, y1 = max(int(ys_.min()), 0), min(int(ys_.max()) + 1, size - 1)
        if x1 < x0 or y1 < y0:
            continue
        gx, gy = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        (ax, ay), (bx_, by_), (cx, cy) = zip(xs_, ys_)
        den = (by_ - cy) * (ax - cx) + (cx - bx_) * (ay - cy)
        if abs(den) < 1e-9:
            continue
        w0 = ((by_ - cy) * (gx - cx) + (cx - bx_) * (gy - cy)) / den
        w1 = ((cy - ay) * (gx - cx) + (ax - cx) * (gy - cy)) / den
        out[y0:y1 + 1, x0:x1 + 1] |= (w0 >= 0) & (w1 >= 0) & (w0 + w1 <= 1)
    return out
best = None
for yaw_deg in (0, 90, 180, 270):
    for elev_deg in (0, 5, 10, 15, 20, 25, 30, 40):
        yaw, elev = math.radians(yaw_deg), math.radians(elev_deg)
        sx, sy = project(V, yaw, elev)
        to = fit(sx, sy)
        px, py = to(sx, sy)
        sil = splat(px, py, S, S / max(W, H))
        iou = (sil & small).sum() / max(1, (sil | small).sum())
        if best is None or iou > best[0]:
            best = (iou, yaw_deg, elev_deg)
print('BEST view yaw', best[1], 'elev', best[2], 'iou', round(best[0], 3))
yaw, elev = math.radians(best[1]), math.radians(best[2])
sx, sy = project(V, yaw, elev)
to = fit(sx, sy)

# ── 烘焙：贴图上每个像素 → 模型表面的点 → 参考图上的颜色 ──
tex = np.zeros((TEX, TEX, 3), np.float32)
filled = np.zeros((TEX, TEX), bool)
for t, uv in zip(tris, TUV):
    p = uv * TEX
    x0, y0 = np.floor(p.min(0)).astype(int)
    x1, y1 = np.ceil(p.max(0)).astype(int)
    x0, y0 = max(x0, 0), max(y0, 0)
    x1, y1 = min(x1, TEX - 1), min(y1, TEX - 1)
    if x1 < x0 or y1 < y0:
        continue
    gx, gy = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
    (ax, ay), (bxx, byy), (cx, cy) = p
    den = (byy - cy) * (ax - cx) + (cx - bxx) * (ay - cy)
    if abs(den) < 1e-9:
        continue
    w0 = ((byy - cy) * (gx - cx) + (cx - bxx) * (gy - cy)) / den
    w1 = ((cy - ay) * (gx - cx) + (ax - cx) * (gy - cy)) / den
    w2 = 1 - w0 - w1
    inside = (w0 >= -0.02) & (w1 >= -0.02) & (w2 >= -0.02)
    if not inside.any():
        continue
    pts = np.outer(w0[inside], V[t[0]]) + np.outer(w1[inside], V[t[1]]) + np.outer(w2[inside], V[t[2]])
    qx, qy = project(pts, yaw, elev)
    ix, iy = to(qx, qy)
    ix = np.clip(ix, 0, W - 1).astype(int)
    iy = np.clip(iy, 0, H - 1).astype(int)
    col = FILL[iy, ix]
    # 朝向：法线对着镜头（-Y 方向，按选出来的角度转过）的用清晰的图，背对的渐渐换成模糊版
    nrm = np.outer(w0[inside], NV[t[0]]) + np.outer(w1[inside], NV[t[1]]) + np.outer(w2[inside], NV[t[2]])
    c_, s_ = math.cos(yaw), math.sin(yaw)
    ny = nrm[:, 0] * s_ + nrm[:, 1] * c_
    nz = nrm[:, 2]
    facing = -ny * math.cos(elev) + nz * math.sin(elev)
    k = np.clip((facing + 0.15) / 0.35, 0, 1)[:, None]
    col = col * k + BLUR[iy, ix] * (1 - k)
    rows = (gy[inside] - 0.5).astype(int)
    cols = (gx[inside] - 0.5).astype(int)
    tex[rows, cols] = col
    filled[rows, cols] = True

# 接缝外面一圈填上邻居的颜色（往外扩 8 像素），贴图缩小、过滤时不会有黑边
for _ in range(8):
    nb = np.zeros_like(tex)
    cnt = np.zeros(filled.shape, np.float32)
    for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        sh = np.roll(np.roll(filled, dy, 0), dx, 1)
        nb += np.roll(np.roll(tex, dy, 0), dx, 1) * sh[..., None]
        cnt += sh
    grow = (~filled) & (cnt > 0)
    tex[grow] = nb[grow] / cnt[grow][:, None]
    filled |= grow
print('FILLED', round(filled.mean(), 3))

# ── 写进材质、导出 ──
img = bpy.data.images.new('projected', TEX, TEX)
# tex 的第 0 行就是 UV 的 v=0（最下面），和 Blender 图片从下往上存的顺序一致，直接写
rgba = np.concatenate([tex / 255.0, np.ones((TEX, TEX, 1), np.float32)], axis=2)
img.pixels.foreach_set(rgba.ravel())
img.pack()
mat = bpy.data.materials.new('projected')
mat.use_nodes = True
nt = mat.node_tree
bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
texn = nt.nodes.new('ShaderNodeTexImage')
texn.image = img
nt.links.new(texn.outputs['Color'], bsdf.inputs['Base Color'])
bsdf.inputs['Metallic'].default_value = 0.0
bsdf.inputs['Roughness'].default_value = 0.85
me.materials.clear()
me.materials.append(mat)
for o in bpy.context.scene.objects:
    o.select_set(o == mesh)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_image_format='JPEG', export_jpeg_quality=88)
print('EXPORTED', OUT)
