/**
 * 第三章「分化」3D 版的规则和数值（策略版）。调平衡只改这里。距离单位：米；时间：秒。
 * 标【补充】的是策划没规定、先定的值，测试后再调。
 *
 * ── 对抗 ──
 *   奶家队 5 人（奶蛙、奶鸡、奶狗、奶粉、奶鼠）vs 暗派 3 人（暗奶蛙、暗奶鸡、暗奶粉）。
 *   暗派也能升级（暗派的队长用暗派金库升级）。暗奶蛙开局和奶蛙一样；比赛中途「降温」后，暗奶蛙踢中会冰冻人。
 *   奶蛙是队长（重生者）：开局决定要不要用金库给全队买避雷针，发物资时优先；能提前 5 秒预判金矿出现的位置（暗奶蛙不能）。
 *   主攻、控场只有奶蛙：别的角色不能直接打人（奶狗升到 2 级后才有伤害）。
 *   队员倒下后不能复活；只有庇护基地里养大的替身奶蛙能让主人原地复活一次（没有替身就不能复活）。
 *   天雷：劈中掉血；奶家队的人被劈中 3 次黑化，加入暗派。避雷针挡 3 次。基地里安全。
 *
 * ── 胜负 ──
 *   结束时：先比存活人数；一样多再比 金币 + 物资折算。一方全灭就提前结束。
 *
 * ── 经济 ──
 *   个人钱包 + 团队金库。第一、二关攒下的金币和物资，加入基地时上交 50% 进金库。
 *   自己抓到的蛋：选择私藏（自己的）或上交（金库）。
 *   金库的物资：队员血量低于 20% 时先发（队长最优先，其余按受伤先后），然后才给育儿室抚养小奶蛙；养不了的蛋换金币。
 *   商店：奶瓶 / 奶茶回血，升级（每级 5 金币，最高 3 级），避雷针。
 *   金币：捡到的金币进自己的钱包（升级用自己的钱）。金矿定时在中场冒出来，本队的人站在旁边（对方的人不在）就持续产金币；
 *   中场还会不时从天上掉野生金币；打倒敌人也给金币。
 *   奶啾（奶狗拉的）像矮墙一样挡住对方的人，可以围住金矿；对方要绕开，或者用奶狗吃掉。
 *
 * ── 克制环 ──
 *   奶蛙 → 奶鼠（奶鼠偷东西时被奶蛙踢中：掉落偷到的东西 + 眩晕）
 *   奶鼠 → 奶鸡（能偷奶鸡下的蛋、奶鸡抓着的蛋）
 *   奶鸡 → 奶粉（炸弹蛋对奶粉伤害翻倍；奶粉最轻，最容易被炸飞）
 *   奶粉 → 奶蛙（迷惑奶蛙时眩晕 1.5 倍，并打断踢腿）
 */

export type Role3 = 'frog' | 'chicken' | 'dog' | 'powder' | 'mouse';
export type Team3 = 'good' | 'dark';

export const CH3 = {
  /** 一局多长（拉长到 5 分钟） */
  duration: 300,
  teams: {
    good: ['frog', 'chicken', 'dog', 'powder', 'mouse'] as Role3[],
    dark: ['frog', 'chicken', 'powder'] as Role3[],
  },
  /** 场地：沿用第一、二章的圆形草地，放大到 size 米宽；能走的范围是半径 radius 的圆 */
  field: { size: 156, radius: 64 },
  /** 两队基地中心离场地中心多远（奶家队在西边，暗派在东边） */
  base: { x: 46 },

  /** 血量（全部 20）、移动速度（米/秒）、体重（被炸飞 / 撞飞的距离 = 基础距离 ÷ 体重） */
  hp: 20,
  speed: { frog: 4.2, chicken: 3.8, dog: 5.6, powder: 4.2, mouse: 6.3 } as Record<Role3, number>,
  runMul: 1.6,
  weight: { powder: 0.6, mouse: 0.8, dog: 1.0, chicken: 1.1, frog: 1.3 } as Record<Role3, number>,
  /** 身高（米，模型按这个缩放） */
  height: { frog: 1.55, chicken: 1.05, dog: 1.05, powder: 1.5, mouse: 1.15 } as Record<Role3, number>,

  /** 升级：每级多少金币、最高几级；奶蛙每升一级伤害提高多少 */
  upgrade: { cost: 5, maxLevel: 3, frogDamageUp: 0.2 },

  /** 奶蛙（队长、主攻、控场） */
  frog: {
    /**
     * 踢：整段「跳起旋转 → 足尖点地 → 往前踢」播完（动作 1.87 秒，按 speed 倍速放），
     * 踢出去那一下（动作第 hitFrame 帧）才算伤害。cooldown 从开始踢算起。
     */
    kick: { damage: 3, range: 1.9, cooldown: 1.6, push: 1.2, speed: 1.25, hitFrame: 34, landFrame: 30 },
    /** 暗派奶蛙踢得更狠 */
    darkMul: 1.5,
    /** 2 级：连踢两下，没有冷却（第一下播完马上接第二下） */
    doubleKickGap: 0,
    /** 3 级：惊鸿一瞥（眼睛射激光：奶蛙黄色、暗奶蛙紫色）→ 捧腹大笑（白色声波把周围的敌人震退） */
    glance: { damage: 4, stun: 2, range: 9, width: 1.2, cooldown: 14 },
    laugh: { radius: 3.5, push: 2.5 },
    /** 队长能提前多久看到金矿出现在哪（暗奶蛙没有） */
    minePredict: 5,
  },
  /**
   * 暗奶蛙的冰冰冰（踢中时冰冻：体温下降，每秒掉血，减速）。原始技能，不随等级变。
   * 开局不会；比赛进行到 coldAt 秒时「降温」（语音提示 + 下雪），之后暗奶蛙踢中就会冰冻人。enabled = true 则一开局就会。
   */
  freeze: { enabled: false, coldAt: 150, dps: 1, duration: 3, slow: 0.5 },

  /** 奶鸡：下蛋（奶家队 → 奶仆；暗派 → 炸弹蛋）；能一次抓几个蛋（1 / 2 / 4 级） */
  chicken: {
    layEvery: 10,
    /** 下蛋速度：1 / 2 / 3 级分别是 1 倍、1.5 倍、2 倍（间隔 = layEvery ÷ 这个数） */
    laySpeed: [1, 1.5, 2],
    grabPerLevel: [1, 2, 4],
    /** 抓蛋：多远以内的蛋能抓；扔炸弹蛋：自动扔向多远以内最近的敌人 */
    grabRange: 4.5,
    throwRange: 10,
    /** 奶仆：跟着自家奶蛙，每隔几秒给它回多少血 */
    servant: { healEvery: 10, heal: 1 },
    bomb: { after: 4, radius: 2.6, damage: 6, push: 3, powderMul: 2 },
  },

  /** 奶狗：速度快；拉奶啾（能挡人）、吃对方的奶啾；咬（1 级只打断）；2 级狂冲、3 级猛犬暴冲 */
  dog: {
    poopEvery: 7,
    /** 你自己拉奶啾的冷却 */
    poopCooldown: 3,
    maxPoops: 16,
    poopRadius: 0.45,
    bite: { range: 1.3, cooldown: 2, interrupt: 1, damage: [0, 1, 2] },
    dash: { level: 2, damage: 3, dist: 5, cooldown: 8 },
    rampage: { level: 3, damage: 5, dist: 8, cooldown: 8 },
    eatHeal: 1,
  },

  /** 奶粉：迷惑范围内的对手（1 级 1 个、2 级 2 个）；3 级可以二选一：5 秒把队友血回满，或者同时迷惑 2 个 */
  powder: {
    confuse: { range: 2.4, duration: 3, cooldown: 10, targets: [1, 2, 2], vsFrogMul: 1.5 },
    heal: { level: 3, time: 5, range: 3, cooldown: 18 },
  },

  /**
   * 奶鼠：速度 1.5 倍。1 级：偷蛋（对方的奶仆、对方顶在头上的蛋、地上的蛋），一次 1 个；2 级：一次偷 2 个；
   * 3 级：打洞——在对方基地旁边打个洞钻进去，出现在对方院子里，能直接偷对方金库里的蛋 / 奶 / 金币。
   * 偷到的蛋顶在头上带回家；被奶蛙踢中会掉出来 + 眩晕。
   */
  mouse: {
    steal: { eggs: [1, 2, 2], cooldown: [4, 4, 3], range: 1.6 },
    /** 3 级在对方院子里偷金库：一次偷几个金币（没有蛋和奶时） */
    vaultGold: 2,
    dig: { level: 3, range: 3.5, time: 1.2, cooldown: 12 },
    caughtStun: 1.5,
  },

  /** 天雷 */
  thunder: { firstAt: 12, interval: 12, perWave: 6, warn: 2.2, radius: 1.3, damage: 2, hitsToTurn: 3, aimed: 0.4 },
  /** 避雷针：5 金币一个，挡 3 次天雷（模型用解毒针改成蓝色药水） */
  rod: { cost: 5, blocks: 3 },

  /** 小河：可以蹚水过去——走得慢（速度乘 slow），身子往下沉 sink 米、上下浮动 bob 米；桥身是实心的，水里穿不过去 */
  river: { slow: 0.6, sink: 0.22, bob: 0.07 },

  /** 商店 */
  shop: {
    milk: { price: 2, heal: 8 },
    tea: { price: 3, heal: 14 },
  },

  /** 金矿：第几秒第一次出现、隔多久换一处、每处开多久；站在旁边多久产 1 金币；多近算占住 */
  mine: { firstAt: 12, every: 40, life: 32, goldEvery: 2.5, range: 2.6, spots: [[0, 0], [-18, -24], [18, 24], [-20, 22], [20, -22]] as [number, number][] },

  /** 团队金库：上交比例；血量低于多少先发物资；多久检查一次要不要发 */
  treasury: { inheritShare: 0.5, emergencyHp: 0.2, checkEvery: 1 },
  /**
   * 第一、二关带来的家当（还没有接上前两关的存档，先用这个【补充】）：你自己的 / 每个电脑队员的。
   * 加入基地时上交 inheritShare 进团队金库，剩下的归自己。
   */
  inherit: { you: { gold: 12, milk: 2, tea: 1, eggs: 2 }, ai: { gold: 2, milk: 0, tea: 0, eggs: 0 } },
  /** 暗派开局的金库【补充】 */
  darkStart: { gold: 8, milk: 2, tea: 1, eggs: 0 },
  /** 商店、兑换台离多近能用；育儿室有几个窝 */
  stallRange: 3.2,
  nests: 2,
  /** 奶家队的奶鸡：场上的奶仆少于几只时下奶仆，够了就下普通的蛋（拿回基地养 / 换金币） */
  maxServants: 2,
  /** 育儿：喝一瓶奶后多久变小奶蛙、再喝一瓶多久变替身奶蛙 【补充】 */
  nursery: { toFroglet: 40, toFrog: 40 },
  /** 蛋换金币 */
  eggGold: 1,
  /** 打倒一个敌人得几个金币（进打倒它的人自己的钱包） */
  killGold: 2,
  /** 野生金币：第几秒开始、每隔几秒、一次几枚、在离中心多远以内冒出来、多久没人捡就消失 */
  wildCoins: { first: 4, every: 8, count: 2, radius: 40, life: 25 },
  /** 物资折算（胜负时用）：每样值几个金币 【补充】 */
  worth: { milk: 2, tea: 3, egg: 1, rod: 3 },

  /** 电脑：多远开始追 / 逃、多久想一次、躲天雷的概率 */
  ai: { chase: 12, flee: 4, think: 0.4, thunderDodge: 0.75 },

  /** 选角色时的 slogan（语音文件在 public/audio/voice/，和放招时的台词同一份） */
  slogan: {
    frog: '惊鸿一瞥！聒噪！',
    chicken: '唧。',
    dog: '哦？有趣',
    mouse: '是我的了！',
    powder: '掌上奶粉舞，为我捉迷吧',
  } as Record<Role3, string>,
};
