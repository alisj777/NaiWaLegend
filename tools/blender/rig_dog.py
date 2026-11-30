"""
奶狗：四足骨骼 + 动作：待机（摇尾巴）、走路（对角小跑）、跑步（前后腿交替奔跑）。
  Blender -b --factory-startup -P tools/blender/rig_dog.py -- 输入.glb 输出.glb 输出.blend
Meshy 导出的奶狗是斜着的：脚本先按四只脚和头的位置自动把它转正（面朝 -Y），再按量出来的位置摆骨骼。
"""
import sys, math
import numpy as np
sys.path.insert(0, __file__.rsplit('/', 1)[0])
import bpy
import rig_lib as R
from rig_lib import X, Y, Z
from mathutils import Matrix, Vector

SRC, OUT_GLB, OUT_BLEND = R.args()[:3]
mesh = R.load_clean(SRC, 22000)


def coords():
    return np.array([v.co[:] for v in mesh.data.vertices])


def feet(co):
    """最低 8% 的顶点按位置分成几簇，取最大的 4 簇当四只脚"""
    lo, hi = co.min(0), co.max(0)
    low = co[co[:, 2] < lo[2] + (hi[2] - lo[2]) * 0.08]
    cells = {}
    for p in low:
        cells.setdefault((round(p[0] / 0.12), round(p[1] / 0.12)), []).append(p)
    keys, groups = set(cells), []
    while keys:
        k = keys.pop()
        st, grp = [k], [k]
        while st:
            a = st.pop()
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    b = (a[0] + dx, a[1] + dy)
                    if b in keys:
                        keys.remove(b)
                        st.append(b)
                        grp.append(b)
        groups.append(np.concatenate([cells[g] for g in grp]))
    groups.sort(key=lambda g: -len(g))
    return [g.mean(0) for g in groups[:4]]


# ── 转正：头所在那一对脚是前脚，从后脚中点指向前脚中点的方向转到 -Y ──
co = coords()
lo, hi = co.min(0), co.max(0)
head_xy = co[co[:, 2] > hi[2] - (hi[2] - lo[2]) * 0.25][:, :2].mean(0)
F = feet(co)
F.sort(key=lambda p: np.linalg.norm(p[:2] - head_xy))
front_mid = (F[0][:2] + F[1][:2]) / 2
back_mid = (F[2][:2] + F[3][:2]) / 2
d = front_mid - back_mid
ang = math.atan2(-1, 0) - math.atan2(d[1], d[0])
mid = (front_mid + back_mid) / 2
mesh.data.transform(Matrix.Translation((-mid[0], -mid[1], 0)))
mesh.data.transform(Matrix.Rotation(ang, 4, 'Z'))
mesh.data.update()
print(f'ROTATE {math.degrees(ang):.1f} deg')

# ── 量位置 ──
co = coords()
lo, hi = co.min(0), co.max(0)
Hgt = hi[2] - lo[2]
F = feet(co)
front = sorted([p for p in F if p[1] < 0], key=lambda p: p[0])
back = sorted([p for p in F if p[1] >= 0], key=lambda p: p[0])
assert len(front) == 2 and len(back) == 2, F
floor = lo[2]
leg_top = floor + Hgt * 0.27        # 肚子底下（腿和身体的交界）
z_body = floor + Hgt * 0.45         # 身体中线高度
yf = (front[0][1] + front[1][1]) / 2
yb = (back[0][1] + back[1][1]) / 2
headc = co[(co[:, 1] < yf) & (co[:, 2] > z_body + Hgt * 0.15)].mean(0)
tailpts = co[(co[:, 1] > yb + 0.12) & (co[:, 2] > z_body)]
tail_base = tailpts[tailpts[:, 1].argmin()] if len(tailpts) else np.array([0, yb + 0.2, z_body + 0.1])
tail_tip = tailpts[np.linalg.norm(tailpts - tail_base, axis=1).argmax()] if len(tailpts) else tail_base + [0, 0.2, 0.3]
tail_base = np.array([0, tail_base[1] - 0.05, tail_base[2]])
tail_tip = np.array([0, tail_tip[1], tail_tip[2]])
print('LANDMARK floor', round(floor, 2), 'legTop', round(leg_top, 2), 'body', round(z_body, 2), 'yf', round(yf, 2), 'yb', round(yb, 2),
      'head', headc.round(2), 'tail', tail_base.round(2), tail_tip.round(2))

t = lambda a: tuple(float(x) for x in a)
B = {
    'hips': ((0, yb, z_body), (0, (yb + yf) / 2, z_body + 0.02), None),
    'chest': ((0, (yb + yf) / 2, z_body + 0.02), (0, yf, z_body + 0.06), 'hips'),
    'neck': ((0, yf, z_body + 0.06), (0, headc[1] + 0.12, headc[2] - 0.12), 'chest'),
    'head': ((0, headc[1] + 0.12, headc[2] - 0.12), (0, headc[1] - 0.2, headc[2] + 0.12), 'neck'),
    'tail1': (t(tail_base), t((tail_base + tail_tip) / 2), 'hips'),
    'tail2': (t((tail_base + tail_tip) / 2), t(tail_tip), 'tail1'),
}
knee = (leg_top + floor) / 2
for name, p, parent in [('legFL', front[1], 'chest'), ('legFR', front[0], 'chest'), ('legBL', back[1], 'hips'), ('legBR', back[0], 'hips')]:
    x, y = float(p[0]), float(p[1])
    B[f'{name}.up'] = ((x, y, leg_top + 0.1), (x, y, knee), parent)
    B[f'{name}.low'] = ((x, y, knee), (x, y, floor + 0.08), f'{name}.up')
    B[f'{name}.paw'] = ((x, y, floor + 0.07), (x, y - 0.15, floor + 0.04), f'{name}.low')
arm = R.build_armature('dog_rig', B)
LIMBS = [{'bones': [f'{n}.up', f'{n}.low', f'{n}.paw'], 'radius': 0.17, 'keep': (lambda lt: lambda c: (lt + 0.06 - c.z) / 0.1)(leg_top)}
         for n in ('legFL', 'legFR', 'legBL', 'legBR')]
LIMBS.append({'bones': ['tail1', 'tail2'], 'radius': 0.24, 'keep': (lambda yb_: lambda c: (c.y - yb_) / 0.08)(float(tail_base[1]))})
R.skin(mesh, arm, B, LIMBS, fade=0.1)

# ── 动作（腿绕 X 转，负数 = 往前）──
A = R.Animator(arm)
wag = lambda deg: {'tail1': [(Z, deg)], 'tail2': [(Z, deg * 0.8)]}
# 待机：2 秒，摇尾巴 4 下、呼吸、偶尔歪头
A.cycle('Idle', 60, [
    (0, {**wag(-22), 'chest': [('loc', (0, 0, 0))]}),
    (8, {**wag(22)}),
    (15, {**wag(-22), 'chest': [('loc', (0, 0, 0.012))], 'head': [(Y, 6)]}),
    (23, {**wag(22), 'chest': [('loc', (0, 0, 0.012))], 'head': [(Y, 6)]}),
    (30, {**wag(-22)}),
    (38, {**wag(22)}),
    (45, {**wag(-22), 'chest': [('loc', (0, 0, 0.012))]}),
    (53, {**wag(22)}),
])


def legs(fl, fr, bl, br, lift=()):
    """四条腿的前后角度；lift 里的腿抬起来（膝盖弯）"""
    s = {'legFL.up': [(X, fl)], 'legFR.up': [(X, fr)], 'legBL.up': [(X, bl)], 'legBR.up': [(X, br)]}
    for n in lift:
        s[f'{n}.low'] = [(X, 40 if n.startswith('legF') else -40)]
    return s


# 走路（对角小跑）：0.8 秒一个循环，左前 + 右后一起、右前 + 左后一起
A_ = 22
A.cycle('Walk', 24, [
    (0, {**legs(-A_, A_, A_, -A_), **wag(-15), 'hips': [('loc', (0, 0, 0))]}),
    (6, {**legs(0, 0, 0, 0, lift=('legFR', 'legBL')), **wag(15), 'hips': [('loc', (0, 0, 0.03))], 'head': [(X, -3)]}),
    (12, {**legs(A_, -A_, -A_, A_), **wag(-15), 'hips': [('loc', (0, 0, 0))]}),
    (18, {**legs(0, 0, 0, 0, lift=('legFL', 'legBR')), **wag(15), 'hips': [('loc', (0, 0, 0.03))], 'head': [(X, -3)]}),
])
# 跑步（奔跑）：0.47 秒一个循环，前腿一起、后腿一起，身体一伸一缩，尾巴翘起
up_tail = {'tail1': [(X, -25)], 'tail2': [(X, -10)]}
A.cycle('Run', 14, [
    (0, {**legs(-48, -40, 42, 36), **up_tail, 'hips': [('loc', (0, 0, 0.02)), (X, 6)], 'chest': [(X, -6)], 'head': [(X, 6)]}),
    (4, {**legs(-10, -5, 5, 10, lift=('legBL', 'legBR')), **up_tail, 'hips': [('loc', (0, 0, 0.09))], 'head': [(X, -4)]}),
    (7, {**legs(36, 42, -40, -46), **up_tail, 'hips': [('loc', (0, 0, 0.03)), (X, -8)], 'chest': [(X, 8)], 'head': [(X, -6)]}),
    (11, {**legs(5, 10, -10, -5, lift=('legFL', 'legFR')), **up_tail, 'hips': [('loc', (0, 0, 0.07))], 'head': [(X, 4)]}),
])


# ── 通用动作 ──
# 方向（面朝 -Y）：身体绕 X 转正数 = 低头（前面往下）、负数 = 抬头；腿绕 X 转负数 = 往前
FLOOR = A.floor(mesh)
G = (mesh, FLOOR)


def P(*parts, **bones):
    out = {}
    for p in parts:
        for k, v in p.items():
            out[k] = out.get(k, []) + v
    for k, v in bones.items():
        out[k.replace('_', '.')] = out.get(k.replace('_', '.'), []) + v
    return out


def splay(front=0, back=0, fs=0, bs=0):
    """四条腿：前腿、后腿的前后角度，前腿、后腿往外张开的角度"""
    s = {}
    for n, a, sp in (('legFL', front, fs), ('legFR', front, -fs), ('legBL', back, bs), ('legBR', back, -bs)):
        s[f'{n}.up'] = [(Y, -sp), (X, a)]
    return s


A.cycle('Hit', 14, [
    (0, {}),
    (3, P(splay(-10, 10), hips=[('loc', (0, 0.1, 0.02))], chest=[(X, -10)], neck=[(X, -18)], tail1=[(X, 20)])),
    (7, P(splay(-4, 4), hips=[('loc', (0, 0.05, 0))], chest=[(X, -4)], neck=[(X, -6)])),
    (14, {}),
], loop=False)

zap = lambda a: P(splay(-8, 8, 16, 16), hips=[(Z, a), ('loc', (0, 0, abs(a) * 0.004))], neck=[(X, -10), (Y, a)], tail1=[(X, -30)], tail2=[(X, -15)])
A.cycle('Thunder', 8, [(0, zap(4)), (2, zap(-4)), (4, zap(3)), (6, zap(-3))])

daze = lambda cx, cz: P(splay(0, 0, 6, 4), neck=[(X, cx), (Z, cz)], head=[(Z, cz * 0.6)], hips=[(Y, -cz * 0.4)], tail1=[(X, 15)])
A.cycle('Stun', 48, [(0, daze(12, 0)), (12, daze(0, 12)), (24, daze(-8, 0)), (36, daze(0, -12))])

# 倒下：往侧面一歪，侧躺，四条腿伸直
LIE = P(splay(-15, 15), hips=[(Y, 90)], neck=[(X, -10)])
A.cycle('Down', 24, [
    (0, {}),
    (5, P(splay(0, 0, 10, 10), hips=[('loc', (0, 0, -0.04))], neck=[(X, 15)])),
    (13, P(splay(-10, 10), hips=[(Y, 70)])),
    (18, P(splay(-16, 16), hips=[(Y, 96)])),
    (24, LIE),
], loop=False, ground=G)
TW = lambda i, a: P(splay(-12, 12), tail1=[(X, -25)])
A.cycle('GetUp', 34, [
    (0, LIE),
    (8, P(splay(-20, 20), hips=[(Y, 20)])),
    (11, P(splay(-10, 10))),
    *R.spin(13, 23, Z, 360, TW),
    (26, P(splay(5, -5), hips=[(Z, 360)])),
    (34, P(hips=[(Z, 360)])),
], loop=False, ground=G, lift={13: 0.06, 15: 0.2, 18: 0.26, 20: 0.2, 23: 0.04})

# 胜利：倒立（头朝下，两条前腿撑地，后腿朝天），再用两条前腿交替撑地做大轮转
HAND = lambda sp=0, bs=0: {'legFL.up': [(Y, -sp), (X, -90)], 'legFR.up': [(Y, sp), (X, -90)], 'legBL.up': [(Y, -bs), (X, 90)], 'legBR.up': [(Y, bs), (X, 90)]}
A.cycle('WinStart', 26, [
    (0, {}),
    (6, P(splay(10, -10), hips=[('loc', (0, 0, -0.03))], neck=[(X, 10)])),
    (13, P(HAND(), hips=[(X, 45)], neck=[(X, -30)])),
    (19, P(HAND(), hips=[(X, 90)], neck=[(X, -40)], tail1=[(X, -20)])),
    (26, P(HAND(0, 12), hips=[(X, 90)], neck=[(X, -40)], tail1=[(X, -20)])),
], loop=False, ground=G)
WHEEL = lambda i, a: P(HAND(35, 35), hips=[(X, 90)], neck=[(X, -40)])
A.cycle('Win', 32, R.spin(0, 32, Y, 360, WHEEL, step=45)[:-1], ground=G)

A.cycle('Lose', 60, [
    (0, P(neck=[(X, 30)], head=[(X, 15)], tail1=[(X, 30)], tail2=[(X, 20)], chest=[('loc', (0, 0, -0.03))])),
    (30, P(neck=[(X, 35)], head=[(X, 18)], tail1=[(X, 34)], tail2=[(X, 22)], chest=[('loc', (0, 0, -0.04))])),
])

# ── 专属：拉屎（后腿蹲下、屁股往下、尾巴翘起，抖两下）、吃屎（低头啃，循环）──
SQUAT = lambda sh: P({'legBL.up': [(X, -35)], 'legBR.up': [(X, -35)], 'legBL.low': [(X, 30)], 'legBR.low': [(X, 30)]},
                     hips=[(X, -14), (Z, sh), ('loc', (0, 0, -0.06))], tail1=[(X, -40)], tail2=[(X, -20)], neck=[(X, -6)])
A.cycle('Poop', 44, [
    (0, {}),
    (8, SQUAT(0)), (14, SQUAT(2)), (18, SQUAT(-2)), (22, SQUAT(2)), (26, SQUAT(0)), (32, SQUAT(0)),
    (44, {}),
], loop=False)
chew = lambda a: P(splay(-5, 0), neck=[(X, 45)], head=[(X, 22 + a)], chest=[('loc', (0, 0, -0.02))], **wag(a * 2))
A.cycle('EatPoop', 20, [(0, chew(-7)), (5, chew(7)), (10, chew(-7)), (15, chew(7))])

R.shrink_textures(1024)
R.export(arm, OUT_GLB, OUT_BLEND)
