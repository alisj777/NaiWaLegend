"""
抓手（第二章抓蛋）：四根爪子各一根骨骼，动作 Open 张开 / Closed 合拢。
  Blender -b --factory-startup -P tools/blender/rig_claw.py -- 输入.glb 输出.glb 输出.blend
爪子朝下（Z 向上），四根爪子呈 X 形：先按最下面一圈顶点的方向量出每根爪子在哪个角度，再在那里摆骨骼。
骨骼从爪子根部（中间圆盘边上）连到爪尖；张开 = 爪尖绕"切线方向"往外转，合拢 = 往里转。
"""
import sys, math
import numpy as np
sys.path.insert(0, __file__.rsplit('/', 1)[0])
import rig_lib as R

SRC, OUT_GLB, OUT_BLEND = R.args()[:3]
mesh = R.load_clean(SRC, 12000)
co = np.array([v.co[:] for v in mesh.data.vertices])
lo, hi = co.min(0), co.max(0)
H = hi[2] - lo[2]
# 每根爪子的方向：最下面 18% 的顶点按角度分成 4 簇
low = co[co[:, 2] < lo[2] + H * 0.18]
ang = np.arctan2(low[:, 1], low[:, 0])
hist, edges = np.histogram(ang, bins=36, range=(-math.pi, math.pi))
# 有顶点的相邻角度格连成一簇（首尾相接），每簇取平均方向
on = hist > 5
start = int(np.argmin(on))  # 从一个空格开始数，避免把跨过 ±180° 的一簇切成两半
angles, cur = [], []
for d in range(37):
    i = (start + d) % 36
    if on[i] and d < 36:
        cur.append(i)
    elif cur:
        m = np.zeros(len(ang), bool)
        for j in cur:
            m |= (ang >= edges[j]) & (ang < edges[j + 1])
        angles.append(math.atan2(low[m, 1].mean(), low[m, 0].mean()))
        cur = []
assert len(angles) == 4, angles
angles.sort()
print('FINGERS', [round(math.degrees(a)) for a in angles])

z_knuckle = lo[2] + H * 0.42   # 爪子根部（中间圆盘下沿）
z_tip = lo[2] + H * 0.02
r_knuckle = 0.33 * H / 1.9
r_tip = 0.58 * H / 1.9
f = lambda *a: tuple(float(x) for x in a)
B = {'base': (f(0, 0, hi[2]), f(0, 0, z_knuckle + 0.05), None)}
for k, a in enumerate(angles):
    c, s = math.cos(a), math.sin(a)
    B[f'finger{k}'] = (f(c * r_knuckle, s * r_knuckle, z_knuckle), f(c * r_tip, s * r_tip, z_tip), 'base')
arm = R.build_armature('claw_rig', B)


def near_angle(a0):
    def keep(p):
        d = abs(math.atan2(math.sin(math.atan2(p.y, p.x) - a0), math.cos(math.atan2(p.y, p.x) - a0)))
        return min((math.radians(42) - d) / math.radians(14), (z_knuckle + 0.06 - p.z) / 0.1)
    return keep


LIMBS = [{'bones': [f'finger{k}'], 'radius': 0.6 * H / 1.9, 'keep': near_angle(a)} for k, a in enumerate(angles)]
R.skin(mesh, arm, B, LIMBS, fade=0.08)

A = R.Animator(arm)
# 切线方向：绕它正转 = 爪尖往里（合拢），反转 = 往外（张开）
tan = [f(-math.sin(a), math.cos(a), 0) for a in angles]
pose = lambda deg: {f'finger{k}': [(tan[k], deg)] for k in range(4)}
A.cycle('Open', 20, [(0, pose(-26)), (10, pose(-28))])
A.cycle('Closed', 20, [(0, pose(24)), (10, pose(25))])
R.shrink_textures(1024)
R.export(arm, OUT_GLB, OUT_BLEND, default='Open')
