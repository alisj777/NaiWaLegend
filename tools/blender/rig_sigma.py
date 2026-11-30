"""
西格玛奶蛙（第四章终极决斗）：骨骼 + 动作。黄色版和阴暗版身材一样，共用一套骨骼位置。
  Blender -b --factory-startup -P tools/blender/rig_sigma.py -- 输入.glb 输出.glb 输出.blend [--role dark]
奶家军（默认）：Idle A 字站立、Shoot 发射解毒针、Hit 受击、WinStart/Win 倒立大轮转、Lose 低头
阴暗（--role dark）：Idle 双臂抱胸、TwistL/TwistR 双手举过头顶手腕交叉摇花手 + 扭腰躲针（游戏里按滑杆位置把两个混合）、
  NavelHit 肚脐中针、Purified 被净化（跪下倒地）、Hit、WinStart/Win、Lose
方向（面朝 -Y）：腿绕 X 转负数 = 往前抬；身体绕 X 转正数 = 往前弯、负数 = 往后仰
"""
import sys
sys.path.insert(0, __file__.rsplit('/', 1)[0])
import rig_lib as R
from rig_lib import X, Y, Z

SRC, OUT_GLB, OUT_BLEND = R.args()[:3]
ROLE = R.args()[R.args().index('--role') + 1] if '--role' in R.args() else 'good'
mesh = R.load_clean(SRC, 22000)

# ── 骨骼（按量出来的身材摆：手臂在 z≈0.45 伸到 x≈0.95，脚在 x≈±0.17、z≈-0.73，头在 z 0.55 以上）──
BONES = R.mirror_bones({
    'hips': ((0, 0.02, -0.30), (0, 0.02, -0.05), None),
    'spine': ((0, 0.02, -0.05), (0, 0.02, 0.18), 'hips'),
    'chest': ((0, 0.02, 0.18), (0, 0.02, 0.50), 'spine'),
    'head': ((0, 0.0, 0.52), (0, 0.0, 0.73), 'chest'),
    'shoulder.L': ((0.10, 0.03, 0.44), (0.30, 0.03, 0.45), 'chest'),
    'upperArm.L': ((0.30, 0.03, 0.45), (0.60, 0.04, 0.445), 'shoulder.L'),
    'foreArm.L': ((0.60, 0.04, 0.445), (0.78, 0.05, 0.445), 'upperArm.L'),
    'hand.L': ((0.78, 0.05, 0.445), (0.95, 0.05, 0.45), 'foreArm.L'),
    'thigh.L': ((0.16, 0.0, -0.28), (0.165, -0.01, -0.52), 'hips'),
    'shin.L': ((0.165, -0.01, -0.52), (0.17, 0.0, -0.67), 'thigh.L'),
    'foot.L': ((0.17, 0.0, -0.68), (0.17, -0.18, -0.72), 'shin.L'),
})
arm = R.build_armature('sigma_rig', BONES)
LIMBS = [{'bones': ['head'], 'radius': 0.3, 'keep': lambda co: (co.z - 0.55) / 0.08}]
for s in 'LR':
    LIMBS.append({'bones': [f'shoulder.{s}'], 'radius': 0.22, 'keep': lambda co: (abs(co.x) - 0.08) / 0.2})
    LIMBS.append({'bones': [f'upperArm.{s}', f'foreArm.{s}', f'hand.{s}'], 'radius': 0.13, 'keep': lambda co: (abs(co.x) - 0.28) / 0.1})
    LIMBS.append({'bones': [f'thigh.{s}', f'shin.{s}', f'foot.{s}'], 'radius': 0.15, 'keep': lambda co: (-0.26 - co.z) / 0.08})
R.skin(mesh, arm, BONES, LIMBS, fade=0.1)

# ── 动作 ──
A = R.Animator(arm)
G = (mesh, A.floor(mesh))
DOWN = 58       # 手臂自然下垂（肌肉太大，放不到贴身）
SHOULDER = 0.35


def arm1(s, down=0, swing=0, elbow_up=0, elbow_in=0, hand=()):
    """
    一只手臂。s='L'/'R'。down：在自然下垂基础上再往下多少度（-DOWN = 水平，-DOWN-90 = 举过头顶）；
    swing：往前摆多少度（正数 = 往前）；elbow_up：小臂往上弯（在身体正面这个平面里）；elbow_in：小臂往前/往里弯；hand：手腕额外旋转
    """
    d = DOWN + down
    k = 1 if s == 'L' else -1
    return {
        f'shoulder.{s}': [(Y, k * d * SHOULDER)],
        f'upperArm.{s}': [(Y, k * d * (1 - SHOULDER)), (Z, -k * swing)],
        f'foreArm.{s}': [(Y, -k * elbow_up), (Z, -k * elbow_in)],
        f'hand.{s}': list(hand),
    }


def arms(**kw):
    return {**arm1('L', **kw), **arm1('R', **kw)}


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


# ── 通用 ──
A.cycle('Hit', 14, [
    (0, arms()),
    (3, P(arms(down=-20, swing=-10), spine=[(X, -12)], chest=[(X, -8)], head=[(X, -10)], hips=[('loc', (0, 0.06, 0))])),
    (7, P(arms(down=-8), spine=[(X, -5)], chest=[(X, -3)], hips=[('loc', (0, 0.03, 0))])),
    (14, arms()),
], loop=False)

UP = -DOWN - 90
A.cycle('WinStart', 26, [
    (0, arms()),
    (6, P(arms(down=UP), legs(-30, -30, 50, 50), spine=[(X, 6)])),
    (12, P(arms(down=UP), legs(-10, -10, 20, 20), hips=[(X, -90)])),
    (18, P(arms(down=UP), hips=[(X, -180)])),
    (22, P(arms(down=UP), legs(-14, 14), hips=[(X, -180)])),
    (26, P(arms(down=UP), legs(-10, 10), hips=[(X, -180)])),
], loop=False, ground=G)
WHEEL = lambda i, a: P(arms(down=UP + 40), legs(spread=32), hips=[(X, -180)])
A.cycle('Win', 32, R.spin(0, 32, Y, 360, WHEEL, step=45)[:-1], ground=G)

A.cycle('Lose', 60, [
    (0, P(arms(down=6), head=[(X, 30)], chest=[(X, 14)], spine=[(X, 6)], hips=[('loc', (0, 0, -0.015))])),
    (30, P(arms(down=8), head=[(X, 34)], chest=[(X, 17)], spine=[(X, 8)], hips=[('loc', (0, 0, -0.02))])),
])

if ROLE != 'dark':
    # 待机：两手自然张开成 A 字，挺胸慢慢呼吸
    STAND = lambda b: P(arms(down=-14 - b * 2), chest=[(X, -2 - b)], head=[(X, -3)], hips=[('loc', (0, 0, b * 0.004))], **legs(spread=5))
    A.cycle('Idle', 60, [(0, STAND(0)), (30, STAND(1.5))])
    # 发射解毒针（右手）：抬手瞄准 → 发射时手往上一弹、身体往后一顿 → 保持瞄准姿势（第 8 帧 = 0.27 秒针飞出）
    AIM = lambda up, back: P(arm1('L', down=6, swing=-10), arm1('R', down=-DOWN - up, swing=82), chest=[(Z, 12), (X, -back)],
                            spine=[(Z, 6)], head=[(Z, -10)], hips=[('loc', (0, back * 0.004, 0))], **legs(-6, 6, 0, 0, 5))
    A.cycle('Shoot', 24, [
        (0, arms()),
        (5, AIM(0, 0)),
        (8, AIM(14, 6)),
        (12, AIM(3, 1)),
        (24, AIM(0, 0)),
    ], loop=False)
else:
    # 待机：双臂抱胸（大臂往前、小臂往里横在胸前，左手在上），下巴微抬，慢慢呼吸
    CROSS = lambda b: P(arm1('L', down=-6, swing=62, elbow_in=118, elbow_up=10), arm1('R', down=0, swing=58, elbow_in=112, elbow_up=4),
                        chest=[(X, -3 - b)], head=[(X, -6)], hips=[('loc', (0, 0, b * 0.003))], **legs(spread=6))
    A.cycle('Idle', 60, [(0, CROSS(0)), (30, CROSS(2))])

    # 扭腰躲针：双手举过头顶、手腕交叉，两只手摇花手（手腕绕圈），腰往一边扭、身体往一边歪。
    # （大臂举到离竖直差一点，小臂再往里收 82°，两只小臂在头顶交叉成 X）
    # TwistL / TwistR 长度相同、手的动作完全一样，只是腰扭的方向相反 —— 游戏里按滑杆位置混合两者，腰就停在中间任何位置。
    def twist(name, side):
        n = 20
        keys = []
        for i in range(5):
            a = 90 * i
            # 臀部在循环里来回摆一次（频率和以前一样），幅度大
            sway = 12 * (1, 0, -1, 0, 1)[i]
            # 花手：手腕往后翻（手掌朝外），一边翻一边绕着小臂转；两只手方向相反
            hl = [(Y, 35), (Z, a), (X, 25)]
            hr = [(Y, -35), (Z, -a), (X, 25)]
            keys.append((round(n * i / 4), P(
                arm1('L', down=UP + 22, hand=hl), arm1('R', down=UP + 22, hand=hr),
                {'foreArm.L': [(Y, -82)], 'foreArm.R': [(Y, 82)]},
                # 腰胯分离：胯（臀部）往一边大幅顶出去、转过去，并且来回甩；上身反方向转回来、基本不跟着甩，
                # 所以力量和扭动集中在腰胯上。胯一边转一边往上提（顶胯）
                # 臀部的扭动幅度最大（转 36°、往外顶 0.26），腰、胸依次反向转回来，越往上动得越少
                hips=[(Z, side * 36 + sway), (Y, side * 16 + sway * 0.6), ('loc', (side * 0.26 + sway * 0.006, 0, -0.04))],
                spine=[(Z, -side * 24 - sway * 0.9), (Y, -side * 18 - sway * 0.5)],
                chest=[(Z, -side * 10 - sway * 0.3), (Y, -side * 9 - sway * 0.2)],
                # 双腿并拢、膝盖微弯，膝盖跟着胯一起扭
                thigh_L=[(Y, 5), (Z, side * 14 + sway * 0.6), (X, -18)], thigh_R=[(Y, -5), (Z, side * 14 + sway * 0.6), (X, -18)],
                shin_L=[(X, 34)], shin_R=[(X, 34)], foot_L=[(X, -16)], foot_R=[(X, -16)],
            )))
        A.cycle(name, n, keys[:-1])

    twist('TwistL', 1)
    twist('TwistR', -1)

    # 肚脐中针：猛地弯腰往回缩，两手往肚子前捂 → 慢慢直起来
    A.cycle('NavelHit', 24, [
        (0, arms()),
        (3, P(arms(down=6, swing=78, elbow_in=85), spine=[(X, 22)], chest=[(X, 16)], head=[(X, 10)], hips=[('loc', (0, 0.05, -0.03))],
              **legs(-10, -10, 15, 15))),
        (9, P(arms(down=6, swing=74, elbow_in=80), spine=[(X, 18)], chest=[(X, 12)], head=[(X, 8)], hips=[('loc', (0, 0.04, -0.03))],
              **legs(-8, -8, 12, 12))),
        (24, arms()),
    ], loop=False)

    # 被净化：腿一软跪下 → 上身往前趴倒在地（代码再加淡出 / 光效）
    A.cycle('Purified', 50, [
        (0, arms()),
        (8, P(arms(down=10), legs(-20, -20, 40, 40), spine=[(X, 8)], head=[(X, 15)])),
        (18, P(arms(down=12), legs(10, 10, 100, 100), spine=[(X, 12)], head=[(X, 20)])),
        (30, P(arms(down=-20, swing=40), legs(10, 10, 100, 100), hips=[(X, 40)], spine=[(X, 20)], head=[(X, 10)])),
        (40, P(arms(down=-50, swing=60), legs(-10, -10, 50, 50), hips=[(X, 80)], spine=[(X, 5)], head=[(X, -10)])),
        (50, P(arms(down=-55, swing=60), legs(-4, -4, 8, 8), hips=[(X, 88)], head=[(X, -12)])),
    ], loop=False, ground=G)

R.shrink_textures(1024)
R.export(arm, OUT_GLB, OUT_BLEND)
