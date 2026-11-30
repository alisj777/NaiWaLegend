"""
奶鼠（第三章，攻击：跑得快、钻墙、偷、啃砖）：骨骼 + 动作。正常版和阴暗版是同一个网格换贴图。
  Blender -b --factory-startup -P tools/blender/rig_mouse.py -- 输入.glb 输出.glb 输出.blend
Meshy 生成的奶鼠一只手（右手）是举着的、身体中心也偏了一点：脚本先按两只脚把身体挪到正中，
骨骼按量出来的位置摆（左右手不对称，不做镜像），动作里把举着的右手放下来（抓东西时再举起来）。
通用动作：Idle、Walk、Run（更快、更低）、Hit、Thunder、Stun、Down、GetUp、WinStart/Win、Lose
专属：Steal 冲刺抓取、Crawl 压低身体爬（钻墙）、Gnaw 抱着砖啃（循环）
方向（面朝 -Y）：腿绕 X 转负数 = 往前抬；身体绕 X 转正数 = 往前弯、负数 = 往后仰
"""
import sys
import numpy as np
sys.path.insert(0, __file__.rsplit('/', 1)[0])
import rig_lib as R
from rig_lib import X, Y, Z
from mathutils import Matrix

SRC, OUT_GLB, OUT_BLEND = R.args()[:3]
mesh = R.load_clean(SRC, 22000)
co = np.array([v.co[:] for v in mesh.data.vertices])
lo, hi = co.min(0), co.max(0)
low = co[co[:, 2] < lo[2] + 0.06]
fL, fR = low[low[:, 0] > low[:, 0].mean()].mean(0), low[low[:, 0] <= low[:, 0].mean()].mean(0)
cx = float((fL[0] + fR[0]) / 2)
mesh.data.transform(Matrix.Translation((-cx, 0, 0)))
mesh.data.update()
co = np.array([v.co[:] for v in mesh.data.vertices])
lo, hi = co.min(0), co.max(0)
fL[0] -= cx
fR[0] -= cx
floor = float(lo[2])
# 垂着的左手：x 大的那一侧、腰附近往外伸出来的部分；举着的右手：x 小的一侧、胸口高度往外伸出来的部分
armL = co[(co[:, 0] > 0.5) & (co[:, 2] > -0.5) & (co[:, 2] < 0.1)]
armR = co[(co[:, 0] < -0.5) & (co[:, 2] > -0.15) & (co[:, 2] < 0.4)]
handL = armL[armL[:, 2].argmin()]
handR = armR[armR[:, 2].argmax()]
tail = co[(co[:, 1] > 0.3) & (co[:, 2] < floor + 0.35)]
tail_tip = tail[np.linalg.norm(tail[:, :2], axis=1).argmax()] if len(tail) else np.array([0.3, 0.55, floor + 0.1])
print('LANDMARK cx', round(cx, 3), 'feet', fL.round(2), fR.round(2), 'handL', handL.round(2), 'handR', handR.round(2), 'tail', tail_tip.round(2))

t = lambda *a: tuple(float(x) for x in a)
ay = float((handL[1] + handR[1]) / 2)
BONES = {
    'hips': ((0, 0, floor + 0.33), (0, 0, -0.22), None),
    'spine': ((0, 0, -0.22), (0, 0, 0.12), 'hips'),
    'chest': ((0, 0, 0.12), (0, 0, 0.42), 'spine'),
    'head': ((0, -0.04, 0.42), (0, -0.04, 0.78), 'chest'),
    'ear.L': ((0.22, 0.0, 0.68), (0.40, 0.0, 0.92), 'head'),
    'ear.R': ((-0.22, 0.0, 0.68), (-0.40, 0.0, 0.92), 'head'),
    'upperArm.L': (t(0.40, ay, 0.02), t((0.40 + handL[0]) / 2, ay, (0.02 + handL[2]) / 2), 'chest'),
    'foreArm.L': (t((0.40 + handL[0]) / 2, ay, (0.02 + handL[2]) / 2), t(*handL), 'upperArm.L'),
    'upperArm.R': (t(-0.40, ay, -0.02), t((-0.40 + handR[0]) / 2, ay, (-0.02 + handR[2]) / 2), 'chest'),
    'foreArm.R': (t((-0.40 + handR[0]) / 2, ay, (-0.02 + handR[2]) / 2), t(*handR), 'upperArm.R'),
    'tail1': (t(0, 0.42, floor + 0.2), t((0 + tail_tip[0]) / 2, (0.42 + tail_tip[1]) / 2, floor + 0.12), 'hips'),
    'tail2': (t((0 + tail_tip[0]) / 2, (0.42 + tail_tip[1]) / 2, floor + 0.12), t(*tail_tip), 'tail1'),
}
for s, f in (('L', fL), ('R', fR)):
    BONES[f'thigh.{s}'] = (t(f[0], 0, floor + 0.32), t(f[0], 0, floor + 0.16), 'hips')
    BONES[f'shin.{s}'] = (t(f[0], 0, floor + 0.16), t(f[0], -0.02, floor + 0.04), f'thigh.{s}')
    BONES[f'foot.{s}'] = (t(f[0], -0.02, floor + 0.04), t(f[0], -0.2, floor + 0.02), f'shin.{s}')
arm = R.build_armature('mouse_rig', BONES)
LIMBS = [
    {'bones': ['head'], 'radius': 0.6, 'keep': lambda c: (c.z - 0.40) / 0.08},
    {'bones': ['ear.L'], 'radius': 0.2, 'keep': lambda c: (c.z - 0.66) / 0.06 * (c.x > 0.1)},
    {'bones': ['ear.R'], 'radius': 0.2, 'keep': lambda c: (c.z - 0.66) / 0.06 * (c.x < -0.1)},
    {'bones': ['upperArm.L', 'foreArm.L'], 'radius': 0.14, 'keep': lambda c: (c.x - 0.38) / 0.1},
    {'bones': ['upperArm.R', 'foreArm.R'], 'radius': 0.14, 'keep': lambda c: (-c.x - 0.38) / 0.1},
    {'bones': ['tail1', 'tail2'], 'radius': 0.1, 'keep': lambda c: (c.y - 0.36) / 0.06},
]
for s in 'LR':
    LIMBS.append({'bones': [f'thigh.{s}', f'shin.{s}', f'foot.{s}'], 'radius': 0.17,
                  'keep': (lambda fl: lambda c: (fl + 0.3 - c.z) / 0.08)(floor)})
R.skin(mesh, arm, BONES, LIMBS, fade=0.08)

# ── 动作 ──
A = R.Animator(arm)
G = (mesh, A.floor(mesh))
RAISED = 100   # 右手模型里是举着的：放下来到和左手对称要转多少度


def arm1(s, down=0, swing=0, elbow=0):
    """down：在自然垂下的基础上再往下（负数 = 往上抬，-60 ≈ 水平）；swing：往前摆（正数）；elbow：小臂往前弯"""
    k = 1 if s == 'L' else -1
    d = down + (RAISED if s == 'R' else 0)
    return {f'upperArm.{s}': [(Y, k * d), (Z, -k * swing)], f'foreArm.{s}': [(Z, -k * elbow)]}


def arms(sw=0, down=0, sw_r=None, down_r=None, elbow=0):
    return {**arm1('L', down, sw, elbow), **arm1('R', down if down_r is None else down_r, sw if sw_r is None else sw_r, elbow)}


def legs(l=0, r=0, kl=0, kr=0, spread=0):
    return {'thigh.L': [(Y, -spread), (X, l)], 'thigh.R': [(Y, spread), (X, r)], 'shin.L': [(X, kl)], 'shin.R': [(X, kr)]}


def P(*parts, **bones):
    out = {}
    for p in parts:
        for k, v in p.items():
            out[k] = out.get(k, []) + v
    for k, v in bones.items():
        out[k.replace('_', '.')] = out.get(k.replace('_', '.'), []) + v
    return out


ears = lambda a: {'ear.L': [(Y, -a)], 'ear.R': [(Y, a)]}
tailw = lambda a: {'tail1': [(Z, a)], 'tail2': [(Z, a * 1.2)]}

A.cycle('Idle', 60, [
    (0, P(arms(), ears(0), tailw(-8), hips=[('loc', (0, 0, 0))])),
    (30, P(arms(0, 4), ears(6), tailw(8), chest=[(X, 2)], hips=[('loc', (0, 0, -0.012))])),
])


def gait(name, n, leg, knee, arm_s, bob, lean):
    h, q = n // 2, n // 4
    k0 = P(arms(arm_s, 0, -arm_s), legs(-leg, leg, 0, knee), tailw(10), spine=[(X, lean)], hips=[('loc', (0, 0, 0))])
    k1 = P(arms(), legs(0, 0, knee * 0.5, 0), ears(-8), spine=[(X, lean)], hips=[('loc', (0, 0, bob))])
    k2 = P(arms(-arm_s, 0, arm_s), legs(leg, -leg, knee, 0), tailw(-10), spine=[(X, lean)], hips=[('loc', (0, 0, 0))])
    k3 = P(arms(), legs(0, 0, 0, knee * 0.5), ears(-8), spine=[(X, lean)], hips=[('loc', (0, 0, bob))])
    A.cycle(name, n, [(0, k0), (q, k1), (h, k2), (h + q, k3)])


gait('Walk', 24, leg=26, knee=30, arm_s=22, bob=0.03, lean=4)
# 跑步：比别人快、身子压得更低，耳朵往后贴
gait('Run', 12, leg=40, knee=55, arm_s=40, bob=0.06, lean=22)

A.cycle('Hit', 14, [
    (0, arms()),
    (3, P(arms(-10, -25), ears(-20), spine=[(X, -14)], chest=[(X, -8)], hips=[('loc', (0, 0.06, 0))])),
    (7, P(arms(-4, -8), spine=[(X, -6)], hips=[('loc', (0, 0.03, 0))])),
    (14, arms()),
], loop=False)
zap = lambda a: P(arms(0, -70), legs(spread=12), ears(-25), spine=[(X, -4), (Z, a)], chest=[(Y, a)], tail1=[(X, -30)],
                  hips=[('loc', (0, 0, abs(a) * 0.003))])
A.cycle('Thunder', 8, [(0, zap(4)), (2, zap(-4)), (4, zap(3)), (6, zap(-3))])
daze = lambda cx, cy, sw: P(arms(sw, 10, -sw), ears(12), chest=[(X, cx), (Y, cy)], spine=[(X, -cx * 0.5), (Y, -cy * 0.5)], hips=[(Y, -cy * 0.3)])
A.cycle('Stun', 48, [(0, daze(9, 0, 10)), (12, daze(0, 9, 0)), (24, daze(-9, 0, -10)), (36, daze(0, -9, 0))])

LIE = P(arms(0, -40), legs(-12, -18, 10, 14), hips=[(X, -90)])
A.cycle('Down', 26, [
    (0, arms()),
    (5, P(arms(0, -18), legs(-20, -20, 35, 35), spine=[(X, 8)])),
    (13, P(arms(0, -50), legs(-30, -25, 20, 25), hips=[(X, -65)])),
    (18, P(arms(0, -44), legs(-14, -20, 8, 12), hips=[(X, -96)])),
    (22, P(arms(0, -40), legs(-12, -18, 10, 14), hips=[(X, -86)])),
    (26, LIE),
], loop=False, ground=G)
TW = lambda i, a: P(arms(0, -60), legs(-8, -8, 12, 12), ears(-15))
A.cycle('GetUp', 36, [
    (0, LIE),
    (7, P(arms(0, -10), legs(-70, -70, 100, 100), spine=[(X, 20)], hips=[(X, -35)])),
    (11, P(arms(), legs(-35, -35, 60, 60), spine=[(X, 10)])),
    *R.spin(13, 23, Z, 360, TW),
    (26, P(arms(0, -10), legs(-25, -25, 40, 40), hips=[(Z, 360)])),
    (36, P(arms(), hips=[(Z, 360)])),
], loop=False, ground=G, lift={13: 0.06, 15: 0.2, 18: 0.28, 20: 0.2, 23: 0.05})

UP = -150
A.cycle('WinStart', 26, [
    (0, arms()),
    (6, P(arms(0, UP), legs(-30, -30, 50, 50), spine=[(X, 6)])),
    (12, P(arms(0, UP), legs(-10, -10, 20, 20), hips=[(X, -90)])),
    (18, P(arms(0, UP), hips=[(X, -180)])),
    (26, P(arms(0, UP), legs(-14, 14), hips=[(X, -180)], **tailw(20))),
], loop=False, ground=G)
WHEEL = lambda i, a: P(arms(0, UP + 40), legs(spread=32), hips=[(X, -180)])
A.cycle('Win', 32, R.spin(0, 32, Y, 360, WHEEL, step=45)[:-1], ground=G)

A.cycle('Lose', 60, [
    (0, P(arms(0, 6), ears(25), head=[(X, 28)], chest=[(X, 10)], tail1=[(X, 10)], hips=[('loc', (0, 0, -0.015))])),
    (30, P(arms(0, 8), ears(30), head=[(X, 32)], chest=[(X, 12)], tail1=[(X, 12)], hips=[('loc', (0, 0, -0.02))])),
])

# ── 专属 ──
# 偷：蹲下 → 往前一扑，右手往前一捞 → 抓到后收回胸前，往后一跳（第 8 帧 = 0.27 秒抓到）
A.cycle('Steal', 22, [
    (0, arms()),
    (4, P(arms(-20, -10, -20, -40), legs(-30, -30, 50, 50), ears(-20), spine=[(X, 10)])),
    (8, P(arm1('L', -20, -20), arm1('R', -80, 75, 10), legs(-40, 30, 20, 10), ears(-30), spine=[(X, 32)], chest=[(X, 8)],
          hips=[('loc', (0, -0.25, 0))])),
    (13, P(arm1('L', -10, -10), arm1('R', -30, 55, 100), legs(-20, 10, 30, 20), spine=[(X, 12)], hips=[('loc', (0, -0.15, 0))])),
    (22, P(arms(), arm1('R', -20, 40, 100))),
], loop=False)
# 钻墙：趴得很低往前爬，两只手交替往前够，腿往后蹬（循环）
crawl = lambda s: P(arm1('L', -60, 50 + 30 * s, 10), arm1('R', -60, 50 - 30 * s, 10), legs(20 - 25 * s, 20 + 25 * s, 50, 50), ears(-30),
                    hips=[(X, 72)], head=[(X, -40)], **tailw(12 * s))
A.cycle('Crawl', 20, [(0, crawl(1)), (5, crawl(0)), (10, crawl(-1)), (15, crawl(0))], ground=G)
# 啃砖：两手抱在胸前，低头快速啃（循环）
gnaw = lambda a: P(arm1('L', -40, 60, 95), arm1('R', -40, 60, 95), legs(-10, -10, 15, 15), ears(10 - a), head=[(X, 22 + a)], chest=[(X, 8)],
                   hips=[('loc', (0, 0, -0.03))], **tailw(a * 2))
A.cycle('Gnaw', 12, [(0, gnaw(-6)), (3, gnaw(6)), (6, gnaw(-6)), (9, gnaw(6))])

R.shrink_textures(1024)
R.export(arm, OUT_GLB, OUT_BLEND)
