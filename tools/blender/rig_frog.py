"""
奶蛙（成年）/ 奶粉（同一个网格换贴图）：手脚颜色渐变到深棕 + 骨骼 + 动作。
  Blender -b --factory-startup -P tools/blender/rig_frog.py -- 输入.glb 输出.glb 输出.blend [--notint] [--role powder]
  --notint：阴暗版手脚本来就是深色，不再上色；--role powder：奶粉（专属动作是撒粉，没有踢腿）
通用动作（每个角色都有）：Idle 待机、Walk 走路、Run 跑步、Hit 受击、Thunder 被雷劈、Stun 眩晕、Down 倒下、GetUp 起身、
  WinStart 倒立、Win 倒立大轮转（循环）、Lose 低头
奶蛙专属：Kick 跳起旋转后足尖点地前踢、Glance 惊鸿一瞥、Laugh 捧腹大笑；奶粉专属：Spell 优雅旋转撒粉
"""
import sys, math
sys.path.insert(0, __file__.rsplit('/', 1)[0])
import rig_lib as R
from rig_lib import X, Y, Z, clamp01

SRC, OUT_GLB, OUT_BLEND = R.args()[:3]
mesh = R.load_clean(SRC, 22000)

# ── 手脚颜色：手从手腕往指尖、脚从脚踝往脚底，渐变到深棕 ──
DARK_BROWN = (0.26, 0.16, 0.09)


def smooth(a, b, x):
    t = clamp01((x - a) / (b - a))
    return t * t * (3 - 2 * t)


def hand_foot(co):
    hand = smooth(0.64, 0.80, abs(co.x)) if co.z > 0.05 else 0.0
    foot = smooth(-0.62, -0.72, co.z) if co.z < -0.55 else 0.0
    return max(hand, foot)


if "--notint" not in R.args():  # 阴暗版手脚本来就是深色，不再上色
    R.tint_texture(mesh, hand_foot, DARK_BROWN)

# ── 骨骼（Z 向上，面朝 -Y）──
# 奶蛙没有明显的肩膀：在胸口和手臂之间加一根"肩"骨骼，手臂往下放时肩膀这段也跟着斜下来一部分，
# 从头到手臂是一条平滑的斜线，不会在手臂根部折出一个角。
BONES = R.mirror_bones({
    'hips': ((0, 0, -0.34), (0, 0, -0.02), None),
    'spine': ((0, 0, -0.02), (0, 0, 0.20), 'hips'),
    'chest': ((0, 0, 0.20), (0, 0, 0.42), 'spine'),
    # 肚子：从身体里面指向肚子正前方。游戏里用弹簧让它在落脚、落地时轻轻抖动（动作里不动它）
    'belly': ((0, -0.12, -0.14), (0, -0.40, -0.14), 'spine'),
    'head': ((0, 0, 0.42), (0, 0, 0.78), 'chest'),
    'shoulder.L': ((0.10, 0, 0.30), (0.33, 0, 0.25), 'chest'),
    'upperArm.L': ((0.33, 0, 0.25), (0.60, 0, 0.25), 'shoulder.L'),
    'foreArm.L': ((0.60, 0, 0.25), (0.79, 0, 0.25), 'upperArm.L'),
    'hand.L': ((0.79, 0, 0.25), (0.95, 0, 0.25), 'foreArm.L'),
    'thigh.L': ((0.22, 0, -0.38), (0.23, 0, -0.57), 'hips'),
    'shin.L': ((0.23, 0, -0.57), (0.235, 0, -0.72), 'thigh.L'),
    'foot.L': ((0.235, 0.0, -0.74), (0.235, -0.16, -0.77), 'shin.L'),
})
arm = R.build_armature('frog_rig', BONES)
LIMBS = []
for s in 'LR':
    # 肩：影响范围宽、渐变长（从身体中线附近慢慢过渡到手臂），形成平滑的斜肩
    LIMBS.append({'bones': [f'shoulder.{s}'], 'radius': 0.24, 'keep': lambda co: (abs(co.x) - 0.06) / 0.24})
    # 手臂：渐变也放长一点，和肩那段平滑衔接
    LIMBS.append({'bones': [f'upperArm.{s}', f'foreArm.{s}', f'hand.{s}'], 'radius': 0.12, 'keep': lambda co: (abs(co.x) - 0.27) / 0.14})
    LIMBS.append({'bones': [f'thigh.{s}', f'shin.{s}', f'foot.{s}'], 'radius': 0.16, 'keep': lambda co: (-0.30 - co.z) / 0.12})
# 肚子只管正面那一团（前面、腰附近、不到两侧），边缘慢慢过渡，抖起来不会扯到手和腿
LIMBS.append({'bones': ['belly'], 'radius': 0.34,
              'keep': lambda co: min((-0.10 - co.y) / 0.14, (0.30 - abs(co.x)) / 0.12, (co.z + 0.44) / 0.1, (0.20 - co.z) / 0.12)})
# 头和身体是一整块（没有脖子），头的权重并给胸口，避免"脖子"处出台阶
R.skin(mesh, arm, BONES, LIMBS, merge_into={'head': 'chest'}, fade=0.1)

# ── 动作 ──
# 方向（面朝 -Y）：腿绕 X 转负数 = 往前抬；身体（spine/chest/hips）绕 X 转正数 = 往前弯、负数 = 往后仰
ROLE = R.args()[R.args().index('--role') + 1] if '--role' in R.args() else 'frog'
A = R.Animator(arm)
FLOOR = A.floor(mesh)
G = (mesh, FLOOR)
DOWN = 52      # 手臂从 T 字往下放多少度（肩 + 手臂加起来）
SHOULDER = 0.4  # 其中多少由"肩"那一段分担（越大肩越斜、越平滑）


def arms(swing=0, down=0, swing_r=None):
    """
    两只手臂：往下放 + 前后摆。swing > 0：左手往后、右手往前（一前一后交替）；swing_r 单独给右手。
    down：在自然下垂（DOWN）的基础上再往下放多少度，负数 = 往上抬（-DOWN 是水平 T 字，-DOWN-90 是举过头顶）。
    """
    d = DOWN + down
    sr = swing if swing_r is None else swing_r
    return {
        'shoulder.L': [(Y, d * SHOULDER)], 'shoulder.R': [(Y, -d * SHOULDER)],
        'upperArm.L': [(Y, d * (1 - SHOULDER)), (Z, swing)], 'upperArm.R': [(Y, -d * (1 - SHOULDER)), (Z, sr)],
    }


def legs(l=0, r=0, kl=0, kr=0, spread=0):
    """大腿前后（负数 = 往前）、膝盖弯（正数）、两腿往外张开的角度"""
    return {'thigh.L': [(Y, -spread), (X, l)], 'thigh.R': [(Y, spread), (X, r)], 'shin.L': [(X, kl)], 'shin.R': [(X, kr)]}


def P(*parts, **bones):
    """把几段姿势合在一起"""
    out = {}
    for p in parts:
        for k, v in p.items():
            out[k] = out.get(k, []) + v
    for k, v in bones.items():
        out[k.replace('_', '.')] = out.get(k.replace('_', '.'), []) + v
    return out


# 待机
# 待机：慢慢在两只脚之间换重心（胯左右挪、身体跟着歪一点），手臂跟着轻轻晃，胸口一起一伏地呼吸
def idle(side, breath):
    return P(arms(side * 5, 2 + breath * 3, side * 5), legs(spread=2), chest=[(X, breath * 2), (Y, -side * 2)], spine=[(Y, side * 2)],
             hips=[('loc', (side * 0.025, 0, -breath * 0.012)), (Y, -side * 2.5)])
A.cycle('Idle', 72, [(0, idle(1, 0)), (18, idle(0, 1)), (36, idle(-1, 0)), (54, idle(0, 1))])


def gait(name, n, leg, knee, arm_s, bob, lean, roll, twist, sway):
    """
    左腿往前时左手往后、右手往前（和腿相反，一前一后交替）。
    为了不僵硬：落脚时胯往撑地那条腿那边挪、身体往那边歪（roll），胯跟着迈出去的腿扭一点、上身反向扭回来（twist），
    两脚交替时整个人一起一伏（bob），头和胸跟着轻轻点一下。
    """
    h, q = n // 2, n // 4

    def contact(sd):
        # sd = 1：左腿在前（右腿撑地刚落）；sd = -1：右腿在前
        return P(arms(arm_s * sd, 0, arm_s * sd), legs(-leg * sd, leg * sd, max(0, knee * 0.2 * sd), max(0, -knee * 0.2 * sd)),
                 {'foot.L' if sd > 0 else 'foot.R': [(X, leg * 0.5)]},
                 spine=[(X, lean), (Z, twist * sd)], chest=[(X, 2), (Z, twist * 0.4 * sd)],
                 hips=[('loc', (-sway * sd, 0, 0)), (Y, roll * sd), (Z, -twist * sd)])

    def passing(sd):
        # 抬起的那条腿弯膝收回来，身体升到最高
        return P(arms(arm_s * 0.15 * sd, 2, arm_s * 0.15 * sd), {'shin.R' if sd > 0 else 'shin.L': [(X, knee)]},
                 {'thigh.R' if sd > 0 else 'thigh.L': [(X, -leg * 0.3)]},
                 spine=[(X, lean)], chest=[(X, -1)], hips=[('loc', (-sway * 0.6 * sd, 0, bob)), (Y, roll * 0.4 * sd)])

    A.cycle(name, n, [(0, contact(1)), (q, passing(1)), (h, contact(-1)), (h + q, passing(-1))])


gait('Walk', 30, leg=26, knee=34, arm_s=32, bob=0.045, lean=4, roll=6, twist=8, sway=0.035)
gait('Run', 18, leg=40, knee=60, arm_s=48, bob=0.08, lean=12, roll=5, twist=10, sway=0.025)

# ── 通用动作 ──
# 受击：被打得往后一仰，两手甩起来，再回正（0.47 秒）
A.cycle('Hit', 14, [
    (0, arms()),
    (3, P(arms(10, -22, -10), spine=[(X, -14)], chest=[(X, -10)], hips=[('loc', (0, 0.06, 0))])),
    (7, P(arms(4, -8, -4), spine=[(X, -6)], chest=[(X, -4)], hips=[('loc', (0, 0.04, 0))])),
    (14, arms()),
], loop=False)

# 被雷劈：全身绷直、手脚张开、高频抖动（循环，闪光由代码加）
def zap(a):
    return P(arms(0, -DOWN - 30), legs(spread=12), spine=[(X, -4), (Z, a)], chest=[(Y, a)], hips=[('loc', (0, 0, abs(a) * 0.003))])
A.cycle('Thunder', 8, [(0, zap(4)), (2, zap(-4)), (4, zap(3)), (6, zap(-3))])

# 眩晕：上身绕圈晃、手耷拉着左右甩（循环，粉色烟雾和星星由代码加）
def daze(cx, cy, sw):
    return P(arms(sw, 14, -sw), legs(spread=4), chest=[(X, cx), (Y, cy)], spine=[(X, -cx * 0.5), (Y, -cy * 0.5)], hips=[(Y, -cy * 0.3)])
A.cycle('Stun', 48, [(0, daze(9, 0, 10)), (12, daze(0, 9, 0)), (24, daze(-9, 0, -10)), (36, daze(0, -9, 0))])

# 倒下：腿一软 → 往后倒 → 背着地弹一下 → 平躺（不循环）
LIE = P(arms(0, -30), legs(-12, -18, 10, 14), hips=[(X, -90)])
A.cycle('Down', 26, [
    (0, arms()),
    (5, P(arms(0, -18), legs(-20, -20, 35, 35), spine=[(X, 8)])),
    (13, P(arms(0, -45), legs(-30, -25, 20, 25), hips=[(X, -65)])),
    (18, P(arms(0, -36), legs(-14, -20, 8, 12), hips=[(X, -96)])),
    (22, P(arms(0, -32), legs(-12, -18, 10, 14), hips=[(X, -86)])),
    (26, LIE),
], loop=False, ground=G)

# 起身：坐起来 → 蹲着 → 跳起来快速转一圈 → 落地站好（不循环）
TWIRL = lambda i, a: P(arms(0, -DOWN), legs(-8, -8, 12, 12))
A.cycle('GetUp', 36, [
    (0, LIE),
    (7, P(arms(0, -10), legs(-70, -70, 100, 100), spine=[(X, 20)], hips=[(X, -35)])),
    (11, P(arms(0, 0), legs(-35, -35, 60, 60), spine=[(X, 10)])),
    *R.spin(13, 23, Z, 360, TWIRL),
    (26, P(arms(0, -10), legs(-25, -25, 40, 40), hips=[(Z, 360)])),
    (36, P(arms(), hips=[(Z, 360)])),
], loop=False, ground=G, lift={13: 0.08, 15: 0.22, 18: 0.3, 20: 0.22, 23: 0.06})

# 胜利：先倒立（WinStart，不循环），再倒立着用两只手交替撑地做大轮转（Win，循环）
UP = -DOWN - 90   # 手举过头顶
A.cycle('WinStart', 26, [
    (0, arms()),
    (6, P(arms(0, UP), legs(-30, -30, 50, 50), spine=[(X, 6)])),
    (12, P(arms(0, UP), legs(-10, -10, 20, 20), hips=[(X, -90)])),
    (18, P(arms(0, UP), hips=[(X, -180)])),
    (22, P(arms(0, UP), legs(-14, 14), hips=[(X, -180)])),
    (26, P(arms(0, UP), legs(-10, 10), hips=[(X, -180)])),
], loop=False, ground=G)
WHEEL = lambda i, a: P(arms(0, UP + 40), legs(spread=32), hips=[(X, -180)])
A.cycle('Win', 32, R.spin(0, 32, Y, 360, WHEEL, step=45)[:-1], ground=G)

# 失败：低头、手耷拉（循环，慢慢叹气）
A.cycle('Lose', 60, [
    (0, P(arms(0, 16), chest=[(X, 28)], spine=[(X, 10)], hips=[('loc', (0, 0, -0.02))])),
    (30, P(arms(0, 20), chest=[(X, 33)], spine=[(X, 13)], hips=[('loc', (0, 0, -0.03))])),
])

# ── 专属动作 ──
def arm_side(s, down=0, swing=0):
    """单只手臂（左右不对称的姿势用）：down 同 arms()；swing 正数 = 往前"""
    d = DOWN + down
    k = 1 if s == 'L' else -1
    return {f'shoulder.{s}': [(Y, k * d * SHOULDER)], f'upperArm.{s}': [(Y, k * d * (1 - SHOULDER)), (Z, -k * swing)]}


TOE = 70   # 足尖站立：脚掌往下压多少度（脚跟离地，只有脚尖着地）

if ROLE == 'frog':
    # 旋转前踢（右腿）：屈膝 → 跳起：左腿单腿伸直、脚尖朝下，右腿往后踢起、脚尖绷直，两手往上往后 45°，脖子往后仰，
    # 在空中转一圈 → 落下：左脚足尖点地（脚掌不着地），两手 A 字在身体两侧 → 右腿往前踢、绷脚尖，两手往下往后 45° → 收腿恢复站立。
    # 跳起时周围闪黄色星星（代码，第 8 帧 = 0.27 秒）
    # 手：旋转时往上、往后各 45°；落地时 A 字放在身体两侧；前踢时往下、往后各 45°
    ARMS_AIR = lambda: arms(45, -DOWN - 45, -45)
    ARMS_A = lambda: arms(0, -12)
    ARMS_KICK = lambda: arms(45, 45 - DOWN, -45)
    AIR = lambda i, a: P(ARMS_AIR(), thigh_L=[(X, 2)], foot_L=[(X, TOE)], thigh_R=[(X, 55)], shin_R=[(X, 5)], foot_R=[(X, 60)],
                         spine=[(X, -8)], chest=[(X, -14)])
    FRONT = lambda up, hands: P(hands(), thigh_L=[(X, 3)], foot_L=[(X, TOE)], thigh_R=[(Y, 14), (X, -up)], shin_R=[(X, 0)], foot_R=[(X, 60)],
                         spine=[(X, -10)], chest=[(X, -14)])
    A.cycle('Kick', 56, [
        (0, arms()),
        (5, P(arms(15, 5, -15), legs(-25, -25, 45, 45), spine=[(X, 10)])),
        *R.spin(8, 26, Z, 360, AIR),
        (30, P(FRONT(20, ARMS_A), hips=[(Z, 360)])),
        (34, P(FRONT(105, ARMS_KICK), hips=[(Z, 360)])),
        (42, P(FRONT(100, ARMS_KICK), hips=[(Z, 360)])),
        (49, P(arms(0, -5), legs(0, -30, 0, 40), foot_L=[(X, 30)], hips=[(Z, 360)])),
        (56, P(arms(), hips=[(Z, 360)])),
    ], loop=False, ground=G, lift={8: 0.12, 12: 0.38, 17: 0.48, 22: 0.38, 26: 0.12})

    # 惊鸿一瞥：微微下蹲、上身往前探、两手往后收，盯住前方（眼睛射激光由代码加；不循环，停在最后）
    A.cycle('Glance', 18, [
        (0, arms()),
        (6, P(arms(30, -10, -30), legs(-12, -12, 22, 22), spine=[(X, 10)], chest=[(X, 6)])),
        (18, P(arms(36, -14, -36), legs(-14, -14, 26, 26), spine=[(X, 12)], chest=[(X, 4)])),
    ], loop=False)
    # 捧腹大笑（照 art/reference/naiwa/expr_laugh.png）：双手捂在肚子两侧，头往后仰；腰前后来回折（仰着笑 → 弯腰笑），
    # 笑的时候浑身一抖一抖（每两帧一点小抖动）；两腿微微分开、膝盖稍弯，一只脚在前
    def laugh(fold, shake):
        back = -fold  # fold > 0 往前弯腰，< 0 往后仰
        return P(arm_side('L', -6, 58), arm_side('R', -6, 58), {'foreArm.L': [(Z, -75)], 'foreArm.R': [(Z, 75)]},
                 legs(-10, 4, 14, 10, 6),
                 spine=[(X, fold * 0.6), (Y, shake), (Z, shake * 0.6)], chest=[(X, fold * 0.5 - max(0, back) * 0.6), (Y, -shake * 0.8)],
                 hips=[('loc', (0, 0, -0.02 - abs(shake) * 0.006)), (Y, shake * 0.5)])
    # 24 帧一个来回（0.8 秒）：0 仰到最后 → 12 弯到最低 → 24 回来；每两帧左右抖一下
    keys = []
    for i in range(12):
        f = i * 2
        phase = math.cos(f / 24 * math.pi * 2)  # 1 = 仰，-1 = 弯
        fold = -22 * phase + 4
        keys.append((f, laugh(fold, 2.5 if i % 2 == 0 else -2.5)))
    A.cycle('Laugh', 24, keys)
else:
    # 奶粉撒粉（优雅的旋转）：屈膝预备 → 踮起左脚尖，右腿往后抬（阿拉贝斯克），左手高举、右手往侧面舒展，
    # 慢慢转一圈（1 秒）、轻轻飘起来 → 落地屈膝，两手往前一甩撒出粉（第 50 帧 = 1.67 秒）
    POSE = lambda i, a: P(arm_side('L', -DOWN - 80, 8), arm_side('R', -DOWN + 18, 12), thigh_R=[(X, 55)], shin_R=[(X, 35)],
                          foot_R=[(X, 50)], foot_L=[(X, TOE)], spine=[(X, -6)], chest=[(X, -6)])
    A.cycle('Spell', 62, [
        (0, arms()),
        (8, P(arms(-10, 8, 10), legs(-20, -20, 35, 35), spine=[(X, 6)])),
        (14, P(arm_side('L', -DOWN - 50, 10), arm_side('R', -DOWN + 25, 10), thigh_R=[(X, 35)], shin_R=[(X, 30)], foot_L=[(X, 50)])),
        *R.spin(17, 47, Z, 360, POSE),
        (50, P(arms(-35, -28, 35), legs(-18, -18, 32, 32), spine=[(X, 10)], hips=[(Z, 360)])),
        (54, P(arms(-40, -32, 40), legs(-15, -15, 28, 28), spine=[(X, 8)], hips=[(Z, 360)])),
        (62, P(arms(), hips=[(Z, 360)])),
    ], loop=False, ground=G, lift={17: 0.02, 24: 0.08, 32: 0.12, 39: 0.08, 47: 0.02})

R.shrink_textures(1024)
R.export(arm, OUT_GLB, OUT_BLEND)
