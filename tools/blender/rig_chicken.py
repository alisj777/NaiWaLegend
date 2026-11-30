"""
（阴暗）奶鸡：双足骨骼 + 翅膀 + 尾羽 + 动作：待机（点头）、走路（鸡式前后点头）、跑步（身体前倾、扑腾翅膀）。
  Blender -b --factory-startup -P tools/blender/rig_chicken.py -- 输入.glb 输出.glb 输出.blend
"""
import sys
import numpy as np
sys.path.insert(0, __file__.rsplit('/', 1)[0])
import rig_lib as R
from rig_lib import X, Y, Z

SRC, OUT_GLB, OUT_BLEND = R.args()[:3]
mesh = R.load_clean(SRC, 22000)
co = np.array([v.co[:] for v in mesh.data.vertices])
lo, hi = co.min(0), co.max(0)
Hgt = hi[2] - lo[2]
floor = lo[2]
leg_top = floor + Hgt * 0.14
low = co[co[:, 2] < floor + Hgt * 0.06]
fL, fR = low[low[:, 0] > 0].mean(0), low[low[:, 0] < 0].mean(0)
headc = co[(co[:, 2] > hi[2] - Hgt * 0.25) & (co[:, 1] < -0.2)].mean(0)
wing = co[co[:, 0] > hi[0] * 0.72]
wing_c = wing.mean(0)
tail = co[(co[:, 1] > 0.2) & (co[:, 2] > floor + Hgt * 0.35)]
tail_base = tail[tail[:, 1].argmin()]
tail_tip = tail[np.linalg.norm(tail - tail_base, axis=1).argmax()]
print('LANDMARK legTop', round(leg_top, 2), 'feet', fL.round(2), fR.round(2), 'head', headc.round(2), 'wing', wing_c.round(2), 'tail', tail_base.round(2), tail_tip.round(2))

f = lambda *a: tuple(float(x) for x in a)
body_y = float((fL[1] + fR[1]) / 2)
wroot = (float(wing_c[0]) - 0.12, float(wing_c[1]) - 0.15, float(wing_c[2]) + 0.15)
wtip = (float(wing_c[0]) + 0.02, float(wing_c[1]) + 0.18, float(wing_c[2]) - 0.15)
B = R.mirror_bones({
    'hips': (f(0, body_y, leg_top + 0.1), f(0, body_y - 0.05, floor + Hgt * 0.45), None),
    'chest': (f(0, body_y - 0.05, floor + Hgt * 0.45), f(0, headc[1] + 0.15, headc[2] - Hgt * 0.22), 'hips'),
    'neck': (f(0, headc[1] + 0.15, headc[2] - Hgt * 0.22), f(0, headc[1], headc[2] - 0.05), 'chest'),
    'head': (f(0, headc[1], headc[2] - 0.05), f(0, headc[1] - 0.1, hi[2]), 'neck'),
    'tail1': (f(0, tail_base[1] - 0.05, tail_base[2]), f(0, (tail_base[1] + tail_tip[1]) / 2, (tail_base[2] + tail_tip[2]) / 2), 'hips'),
    'tail2': (f(0, (tail_base[1] + tail_tip[1]) / 2, (tail_base[2] + tail_tip[2]) / 2), f(0, tail_tip[1], tail_tip[2]), 'tail1'),
    'wing.L': (wroot, wtip, 'chest'),
    'thigh.L': (f(fL[0], fL[1], leg_top + 0.08), f(fL[0], fL[1], (leg_top + floor) / 2), 'hips'),
    'shin.L': (f(fL[0], fL[1], (leg_top + floor) / 2), f(fL[0], fL[1], floor + 0.04), 'thigh.L'),
    'foot.L': (f(fL[0], fL[1], floor + 0.04), f(fL[0], fL[1] - 0.14, floor + 0.02), 'shin.L'),
})
arm = R.build_armature('chicken_rig', B)
LIMBS = []
for s in 'LR':
    LIMBS.append({'bones': [f'thigh.{s}', f'shin.{s}', f'foot.{s}'], 'radius': 0.15, 'keep': (lambda lt: lambda c: (lt - 0.02 - c.z) / 0.06)(leg_top)})
    LIMBS.append({'bones': [f'wing.{s}'], 'radius': 0.17, 'keep': lambda c: (abs(c.x) - 0.34) / 0.08})
LIMBS.append({'bones': ['tail1', 'tail2'], 'radius': 0.32, 'keep': (lambda yb: lambda c: (c.y - yb) / 0.1)(float(tail_base[1]))})
R.skin(mesh, arm, B, LIMBS, fade=0.1)

A = R.Animator(arm)
wings = lambda out=0: {'wing.L': [(Y, -out)], 'wing.R': [(Y, out)]}
# 待机：2 秒，轻轻点头、尾巴晃、中间低头啄一下
A.cycle('Idle', 60, [
    (0, {**wings(), 'hips': [('loc', (0, 0, 0))]}),
    (15, {'neck': [(X, -4)], 'tail1': [(Z, 5)], 'hips': [('loc', (0, 0, -0.01))]}),
    (30, {'neck': [(X, -28)], 'head': [(X, -15)], 'tail1': [(X, -6)]}),
    (36, {'neck': [(X, -30)], 'head': [(X, -18)]}),
    (45, {'neck': [(X, 2)], 'tail1': [(Z, -5)]}),
])


def gait(name, n, leg, knee, bob, lean, head, flap):
    h, q = n // 2, n // 4
    # 鸡走路的头：着地时往后缩、腾空时往前伸（头相对身体前后点）
    k = lambda l, r, up, lift, hd, w: {
        'thigh.L': [(X, l)], 'thigh.R': [(X, r)], **({f'shin.{lift}': [(X, knee)]} if lift else {}),
        'hips': [('loc', (0, 0, up)), (X, lean)], 'neck': [(X, hd)], **wings(w), 'tail1': [(X, lean * 0.6)],
    }
    A.cycle(name, n, [
        (0, k(-leg, leg, 0, None, head, flap)),
        (q, k(0, 0, bob, 'R', -head, flap * 0.2)),
        (h, k(leg, -leg, 0, None, head, flap)),
        (h + q, k(0, 0, bob, 'L', -head, flap * 0.2)),
    ])


gait('Walk', 20, leg=26, knee=35, bob=0.03, lean=4, head=8, flap=0)
gait('Run', 12, leg=32, knee=50, bob=0.07, lean=14, head=12, flap=38)


# ── 通用动作 ──
# 方向（面朝 -Y）：身体绕 X 转正数 = 往前弯、负数 = 往后仰；腿绕 X 转负数 = 往前；wings(张开角度)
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


def legs(l=0, r=0, kl=0, kr=0, spread=0):
    return {'thigh.L': [(Y, -spread), (X, l)], 'thigh.R': [(Y, spread), (X, r)], 'shin.L': [(X, kl)], 'shin.R': [(X, kr)]}


A.cycle('Hit', 14, [
    (0, wings()),
    (3, P(wings(40), hips=[('loc', (0, 0.07, 0)), (X, -12)], neck=[(X, -18)], tail1=[(X, 10)])),
    (7, P(wings(15), hips=[('loc', (0, 0.04, 0)), (X, -5)], neck=[(X, -6)])),
    (14, wings()),
], loop=False)
zap = lambda a: P(wings(70), legs(spread=12), hips=[(Z, a), ('loc', (0, 0, abs(a) * 0.004))], neck=[(X, -12), (Y, a)], tail1=[(X, -15)])
A.cycle('Thunder', 8, [(0, zap(4)), (2, zap(-4)), (4, zap(3)), (6, zap(-3))])
daze = lambda cx, cz, w: P(wings(w), legs(spread=5), neck=[(X, cx), (Z, cz)], head=[(Z, cz * 0.6)], hips=[(Y, -cz * 0.4)])
A.cycle('Stun', 48, [(0, daze(14, 0, -6)), (12, daze(0, 14, 4)), (24, daze(-10, 0, -6)), (36, daze(0, -14, 4))])

# 倒下：往后一仰，背着地、两只脚朝天
LIE = P(wings(30), legs(-30, -40, 20, 30), hips=[(X, -90)], neck=[(X, 20)])
A.cycle('Down', 24, [
    (0, wings()),
    (5, P(wings(20), legs(-15, -15, 30, 30), hips=[(X, 8)])),
    (13, P(wings(60), legs(-30, -30, 15, 15), hips=[(X, -65)])),
    (18, P(wings(40), legs(-25, -40, 15, 25), hips=[(X, -96)])),
    (24, LIE),
], loop=False, ground=G)
TW = lambda i, a: P(wings(80), legs(-8, -8, 15, 15))
A.cycle('GetUp', 34, [
    (0, LIE),
    (8, P(wings(50), legs(-60, -60, 90, 90), hips=[(X, -30)], neck=[(X, 10)])),
    (11, P(wings(30), legs(-30, -30, 50, 50))),
    *R.spin(13, 23, Z, 360, TW),
    (26, P(wings(20), legs(-20, -20, 35, 35), hips=[(Z, 360)])),
    (34, P(wings(), hips=[(Z, 360)])),
], loop=False, ground=G, lift={13: 0.06, 15: 0.2, 18: 0.28, 20: 0.2, 23: 0.04})

# 胜利：倒立（翻过来头朝下，翅膀往下撑），再倒立着做大轮转（翅膀交替撑地）
A.cycle('WinStart', 26, [
    (0, wings()),
    (6, P(wings(40), legs(-25, -25, 45, 45), hips=[(X, 6)])),
    (12, P(wings(100), legs(-10, -10, 20, 20), hips=[(X, -90)])),
    (18, P(wings(110), hips=[(X, -180)], neck=[(X, -20)])),
    (26, P(wings(110), legs(-14, 14), hips=[(X, -180)], neck=[(X, -20)])),
], loop=False, ground=G)
WHEEL = lambda i, a: P(wings(80), legs(spread=30), hips=[(X, -180)], neck=[(X, -20)])
A.cycle('Win', 32, R.spin(0, 32, Y, 360, WHEEL, step=45)[:-1], ground=G)

A.cycle('Lose', 60, [
    (0, P(wings(-8), neck=[(X, 35)], head=[(X, 15)], tail1=[(X, 18)], hips=[('loc', (0, 0, -0.02))])),
    (30, P(wings(-10), neck=[(X, 40)], head=[(X, 18)], tail1=[(X, 22)], hips=[('loc', (0, 0, -0.03))])),
])

# ── 专属：下蛋（屁股抬起、头稍微低下、翅膀扑两下，蛋在第 18 帧 = 0.6 秒从身后滚出来，由代码放）──
LAY = lambda w: P(wings(w), legs(-10, -10, 20, 20), hips=[(X, 26), ('loc', (0, 0, -0.03))], neck=[(X, 12)], tail1=[(X, -20)])
A.cycle('Lay', 36, [
    (0, wings()),
    (8, LAY(25)), (12, LAY(5)), (16, LAY(30)), (20, LAY(8)), (26, LAY(10)),
    (36, wings()),
], loop=False)

R.shrink_textures(1024)
R.export(arm, OUT_GLB, OUT_BLEND)
