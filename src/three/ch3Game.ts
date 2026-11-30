import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CharFx } from './charFx';
import { Fx, sfx } from './fx';
import { CH3, Role3, Team3 } from '../config/ch3_3d';

/**
 * 第三章 3D 玩法「分化」（第一步：场地 + 两队对战骨架）。规则和数值在 src/config/ch3_3d.ts。
 *   场地：长方形大草地，西边奶家队基地、东边暗派基地，中场有小河、木桥、大树、石头、草丛。
 *   基地：院子里安全（天雷劈不到），对方的人进不来（奶鼠例外，能钻进去）。
 *   奶蛙（队长）是唯一能打人的：踢中掉血、按体重往后退；暗奶蛙踢中还会冰冻（每秒掉血、减速）。
 *   天雷：先出预警框；劈中掉血，奶家队的人被劈中 3 次就黑化，加入暗派。
 *   倒下就不能复活（替身在后面的步骤加）。结束时先比存活人数，再比金币。
 */

export interface Rig {
  scene: THREE.Object3D;
  animations: THREE.AnimationClip[];
}
export type Rigs = Record<Role3, { good: Rig; dark: Rig }>;
export interface Props3 {
  /** 地面：第一、二章的圆形草地（已经放大、摆好） */
  field: THREE.Object3D;
  hills: THREE.Object3D;
  base: THREE.Object3D;
  stall: THREE.Object3D;
  scale: THREE.Object3D;
  nest: THREE.Object3D;
  tree: THREE.Object3D;
  rock: THREE.Object3D;
  bridge: THREE.Object3D;
  stream: THREE.Object3D;
  mine: THREE.Object3D;
  egg: THREE.Object3D;
  poop: THREE.Object3D;
  /** 鼠洞 */
  hole: THREE.Object3D;
  /** 奶蛙大笑的模型（捂着肚子、仰头张嘴；大笑时把奶蛙换成它，整个人前后折腰、上下颠、全身抖） */
  frogLaugh: THREE.Object3D;
  /** 育儿室里长大中的小奶蛙（静态模型） */
  froglet: THREE.Object3D;
  /** 金矿预判的金币图标 */
  coin: THREE.Object3D;
}

export interface Fighter {
  id: number;
  role: Role3;
  team: Team3;
  name: string;
  human: boolean;
  root: THREE.Group;
  model: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  acts: Record<string, THREE.AnimationAction>;
  cur: string;
  onceUntil: number;
  vel: THREE.Vector3;
  hp: number;
  level: number;
  /** 被天雷劈中几次（奶家队 3 次黑化） */
  hits: number;
  /** 避雷针还能挡几次 */
  rod: number;
  dead: boolean;
  stunUntil: number;
  freezeUntil: number;
  kickReadyAt: number;
  /** 2 级连踢：第二下什么时候踢 */
  kick2At: number;
  fly: { t: number; dur: number; from: THREE.Vector3; to: THREE.Vector3 } | null;
  turning: boolean;
  bar: THREE.Group;
  barFill: THREE.Mesh;
  think: number;
  goal: THREE.Vector3;
  dodge: THREE.Vector3 | null;
  /** 第一次受伤的时刻（金库发物资按受伤先后） */
  hurtAt: number;
  /** 下一声脚步还要多久 */
  stepT: number;
  /** 每个技能什么时候能再用 */
  cd: Partial<Record<SkillId, number>>;
  /** 奶鼠 3 级：打洞钻进了对方基地（出了对方院子就失效） */
  tunnel: boolean;
  /** 顶在头上的蛋 */
  carry: Egg3[];
  /** 顶在头上的奶啾（捡起来拿去围金矿） */
  carryPoop: Poop3 | null;
  /** 治愈中：每秒回多少、到什么时候 */
  healUntil: number;
  healRate: number;
  /** 大笑中：换成大笑模型（什么时候开始、笑到什么时候） */
  laugh: { obj: THREE.Object3D; t0: number; until: number } | null;
  /** 什么时候开始踢的、什么时候拼过脚（拼脚：两只奶蛙差不多同时对踢就互相弹开） */
  kickAt: number;
  clashAt: number;
  /** 个人钱包（私藏的金币）和私藏的蛋 */
  wallet: number;
  privEggs: number;
  /** 肚子骨骼（奶蛙、奶粉有）：弹簧的位移和速度 */
  belly: { bone: THREE.Object3D; x: number; v: number } | null;
  /** 奶狗冲刺 */
  dash: { t: number; dur: number; from: THREE.Vector3; to: THREE.Vector3; dmg: number; hit: Set<number> } | null;
}

export type SkillId = 'kick' | 'glance' | 'lay' | 'grab' | 'poop' | 'bite' | 'dash' | 'confuse' | 'heal' | 'steal' | 'dig';
export const SKILL_LABEL: Record<SkillId, string> = {
  kick: '踢', glance: '瞥', lay: '下蛋', grab: '抓蛋', poop: '拉', bite: '咬', dash: '冲', confuse: '迷惑', heal: '治愈', steal: '偷', dig: '打洞',
};

/** 蛋：奶仆（奶家队奶鸡下的，跟着自家奶蛙、给它回血）、炸弹（暗派奶鸡下的，几秒后爆炸）、散蛋（主人没了） */
interface Egg3 {
  obj: THREE.Group;
  kind: 'servant' | 'bomb' | 'loose';
  team: Team3;
  born: number;
  healAt: number;
  /** 被谁抓着（顶在头上） */
  carrier: Fighter | null;
  /** 正在飞（扔出去 / 被抓过来）：从哪到哪 */
  fly: { t: number; from: THREE.Vector3; to: THREE.Vector3 } | null;
  mats: THREE.MeshStandardMaterial[];
  /** 炸弹是谁下的 / 谁扔的（算伤害是谁打的，超能串子要用） */
  by?: Fighter;
}
/** 奶啾：奶狗拉的，像矮墙一样挡住对方的人；对方的奶狗能吃掉 */
interface Poop3 {
  obj: THREE.Object3D;
  team: Team3;
  x: number;
  z: number;
}

interface Strike {
  pos: THREE.Vector3;
  at: number;
  warn: THREE.Group;
}

export interface Result3 {
  winner: Team3;
  alive: Record<Team3, number>;
  gold: Record<Team3, number>;
  /** 金币 + 物资折算 */
  worth: Record<Team3, number>;
  reason: string;
  /** 超能串子（隐藏彩蛋）：你黑化到了暗派，一下都没伤到奶家队，奶家队赢了 */
  mole: boolean;
}
export type Stock = { milk: number; tea: number; eggs: number };
export type ShopItem = 'milk' | 'tea' | 'upgrade' | 'rod';

/** 走路 / 跑步动画本身对应的移动速度（米/秒，按 1.5 米高算；四条腿的奶狗步子快） */
const NATURAL = {
  walk: { frog: 1.9, chicken: 1.6, dog: 2.6, powder: 1.9, mouse: 2.2 } as Record<Role3, number>,
  run: { frog: 3.6, chicken: 3.0, dog: 5.0, powder: 3.6, mouse: 4.4 } as Record<Role3, number>,
};

const ROLE_NAME: Record<Role3, string> = { frog: '奶蛙', chicken: '奶鸡', dog: '奶狗', powder: '奶粉', mouse: '奶鼠' };
const TEAM_NAME: Record<Team3, string> = { good: '奶家队', dark: '暗派' };

/** 固定随机数：每次打开场景摆放都一样 */
let seed = 11;
const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

export class Ch3Game {
  readonly fighters: Fighter[] = [];
  /** 障碍（树、石头、房子）：圆形碰撞 */
  private blockers: { x: number; z: number; r: number }[] = [];
  private strikes: Strike[] = [];
  private bolts: { m: THREE.Object3D; t: number; life: number; light?: THREE.PointLight }[] = [];
  private scorch: { m: THREE.Mesh; t: number }[] = [];
  private fx: Fx;
  private cfx: CharFx;
  private scales = new Map<Rig, { s: number; lift: number }>();
  private nextWave: number = CH3.thunder.firstAt;
  private eggs: Egg3[] = [];
  /** 团队金库里的物资（金币在 gold 里） */
  stock: Record<Team3, Stock> = { good: { milk: 0, tea: 0, eggs: 0 }, dark: { milk: 0, tea: 0, eggs: 0 } };
  /** 育儿室：每个窝里在养的（蛋 → 小奶蛙 → 替身奶蛙）；养好的替身数 */
  private nursery: Record<Team3, { stage: 'egg' | 'froglet'; until: number; obj: THREE.Object3D; nest: number }[]> = { good: [], dark: [] };
  standIns: Record<Team3, number> = { good: 0, dark: 0 };
  /** 育儿室里正在养的有几个（界面显示用） */
  raising(team: Team3) {
    return this.nursery[team].length;
  }
  private nestPos: Record<Team3, THREE.Vector3[]> = { good: [], dark: [] };
  stallPos: Partial<Record<Team3, THREE.Vector3>> = {};
  scalePos: Partial<Record<Team3, THREE.Vector3>> = {};
  /** 金矿：现在开着的、下一个什么时候冒出来、冒在哪 */
  private mine: { pos: THREE.Vector3; obj: THREE.Object3D; until: number; nextGold: number; ring: THREE.Mesh } | null = null;
  private nextMine: number = CH3.mine.firstAt;
  private nextWild: number = CH3.wildCoins.first;
  /** 降温了没有（降温后暗奶蛙踢中会冰冻人） */
  cold = false;
  private snow: { pts: THREE.Points; vel: Float32Array; k: number } | null = null;
  /** 降温开始时（页面放语音、变冷色调） */
  onCold?: () => void;
  private nextSpot = new THREE.Vector3();
  private predict: THREE.Group | null = null;
  private treasuryAt = 0;
  /** 金矿蹦出来的金币：落在地上，谁走过去谁捡（进自己队的金库） */
  private coins: { obj: THREE.Object3D; born: number; life?: number; fly: { t: number; from: THREE.Vector3; to: THREE.Vector3 } | null }[] = [];
  /** 你抓着普通的蛋回到基地：等你选私藏还是上交 */
  depositPending = false;
  private poops: Poop3[] = [];
  /** 定时要做的事（技能的延迟效果：下蛋、激光、声波……） */
  private timers: { at: number; fn: () => void }[] = [];
  private later(sec: number, fn: () => void) {
    this.timers.push({ at: this.t + sec, fn });
  }
  gold: Record<Team3, number> = { good: 3, dark: 3 };
  t = 0;
  ended = false;
  run = false;
  onToast?: (text: string, ms?: number) => void;
  /** 你自己说台词时（界面把背景音乐压低一会儿） */
  onVoice?: () => void;
  onStrike?: () => void;
  onEnd?: (r: Result3) => void;

  constructor(
    private scene: THREE.Scene,
    private rigs: Rigs,
    private P: Props3,
    private ground: (x: number, z: number) => number,
  ) {
    this.fx = new Fx(scene);
    this.cfx = new CharFx(scene);
    this.buildField();
  }

  get player() {
    return this.fighters.find((f) => f.human)!;
  }

  // ───────── 场地 ─────────

  /** 地面高度：草地；走到桥上时是桥面（拱形） */
  groundY(x: number, z: number) {
    const g = this.ground(x, z);
    for (const b of this.decks) {
      if (Math.abs(z - b.z) > b.halfW || x < b.x0 || x > b.x1) continue;
      const i = Math.round(((x - b.x0) / (b.x1 - b.x0)) * (b.h.length - 1));
      return Math.max(g, b.h[i]);
    }
    // 小河里：站在河床模型的表面上（水面 / 河里的石头），不是下面的平地
    return Math.max(g, this.streamY(x, z));
  }
  /** 河床模型表面的高度（不在小河模型上就是 -Infinity） */
  private streamY(x: number, z: number) {
    const W = this.water;
    if (!W || x < W.x0 || z < W.z0) return -Infinity;
    const i = Math.round((x - W.x0) / W.d);
    const k = Math.round((z - W.z0) / W.d);
    return i < W.nx && k < W.nz ? W.h[k * W.nx + i] : -Infinity;
  }
  /** 河床表面高度表（从上往下打射线量小河模型，每 0.6 米一个点） */
  private water: { x0: number; z0: number; d: number; nx: number; nz: number; h: Float32Array; level: number } | null = null;
  private measureWater(stream: THREE.Object3D) {
    stream.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(stream);
    const d = 0.6;
    const x0 = -this.river.halfX;
    const z0 = -this.river.halfZ;
    const nx = Math.ceil((this.river.halfX * 2) / d) + 1;
    const nz = Math.ceil((this.river.halfZ * 2) / d) + 1;
    const h = new Float32Array(nx * nz).fill(-Infinity);
    const ray = new THREE.Raycaster();
    const down = new THREE.Vector3(0, -1, 0);
    for (let k = 0; k < nz; k++)
      for (let i = 0; i < nx; i++) {
        ray.set(new THREE.Vector3(x0 + i * d, box.max.y + 1, z0 + k * d), down);
        const hit = ray.intersectObject(stream, true)[0];
        if (hit) h[k * nx + i] = hit.point.y;
      }
    // 水面：河床里最低的那一层（比它高的是石头和岸）
    // （取最低的 10% 那一档，避开个别特别低的点）
    const vals = [...h].filter((v) => v > -Infinity).sort((p, q) => p - q);
    const level = vals.length ? vals[Math.floor(vals.length * 0.1)] : 0;
    this.water = { x0, z0, d, nx, nz, h, level };
  }
  /** 桥面高度表：沿桥的长度方向每隔一点量一次（从上往下打射线，只量桥中间那一条，避开两边的栏杆） */
  private decks: { x0: number; x1: number; z: number; halfW: number; h: number[] }[] = [];
  /** 小河的范围（可以蹚水过去，也可以走桥；桥上不能从侧面掉下去，水里穿不过桥身） */
  private river = { halfX: 7.2, halfZ: 21 };
  /** 草丛（躲进去：离得远的敌人看不见你） */
  private bushSpots: { x: number; z: number; r: number }[] = [];
  inBush(f: Fighter) {
    const p = f.root.position;
    return this.bushSpots.some((b) => Math.hypot(p.x - b.x, p.z - b.z) < b.r);
  }
  /** e 躲在草丛里、离 viewer 又不够近（2.5 米）：viewer 看不见 e */
  hiddenFrom(e: Fighter, viewer: Fighter) {
    return this.inBush(e) && e.root.position.distanceTo(viewer.root.position) > 2.5;
  }
  /** f 看得见的敌人（电脑找目标用） */
  private seen(f: Fighter) {
    return this.enemies(f).filter((e) => !e.fly && !this.hiddenFrom(e, f));
  }
  private wasInBush = false;
  private inRiver(p: THREE.Vector3) {
    return Math.abs(p.x) < this.river.halfX && Math.abs(p.z) < this.river.halfZ;
  }
  /** 这个位置在哪座桥的桥面那一条上（不在就是 null） */
  private onDeck(p: THREE.Vector3) {
    return this.decks.find((b) => Math.abs(p.z - b.z) < b.halfW) ?? null;
  }
  /** 在水里（站在小河的水面上：不在桥上、不在河里的石头和岸上） */
  private wading(p: THREE.Vector3) {
    if (!this.water || !this.inRiver(p) || this.onDeck(p)) return false;
    return this.streamY(p.x, p.z) < this.water.level + 0.15;
  }
  private measureDeck(bridge: THREE.Object3D, z: number) {
    bridge.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(bridge);
    const ray = new THREE.Raycaster();
    const h: number[] = [];
    const N = 60;
    for (let i = 0; i <= N; i++) {
      const x = box.min.x + ((box.max.x - box.min.x) * i) / N;
      let best = -Infinity;
      for (const dz of [-0.4, 0, 0.4]) {
        ray.set(new THREE.Vector3(x, box.max.y + 2, z + dz), new THREE.Vector3(0, -1, 0));
        const hits = ray.intersectObject(bridge, true);
        // 栏杆扶手很细很高，取最低的那个"朝上的面"当桥面
        const deck = hits.filter((t) => (t.face?.normal.y ?? 0) > 0.2).map((t) => t.point.y);
        if (deck.length) best = Math.max(best, Math.min(...deck));
      }
      h.push(best === -Infinity ? 0 : best);
    }
    this.decks.push({ x0: box.min.x, x1: box.max.x, z, halfW: (box.max.z - box.min.z) * 0.32, h });
  }

  /** 基地院子（农庄模型自带的围栏木平台）的范围：奶家队在西 x<0，暗派在东 x>0。摆好模型后按模型实际大小算 */
  /** 基地模型：镜头钻进去（或你在院子里）时变半透明 */
  private baseObjs: { obj: THREE.Object3D; box: THREE.Box3; mats: THREE.Material[]; alpha: number }[] = [];
  private ownMats(o: THREE.Object3D) {
    const out: THREE.Material[] = [];
    o.traverse((c) => {
      const m = c as THREE.Mesh;
      if (!m.isMesh) return;
      m.material = (m.material as THREE.Material).clone();
      out.push(m.material);
    });
    return out;
  }
  private fadeBases(camera: THREE.Camera, dt: number) {
    for (const b of this.baseObjs) {
      const inside = b.box.containsPoint(camera.position) || b.box.containsPoint(this.player.root.position);
      b.alpha += ((inside ? 0.25 : 1) - b.alpha) * Math.min(1, dt * 8);
      for (const m of b.mats) {
        m.transparent = b.alpha < 0.99;
        m.opacity = b.alpha;
        m.depthWrite = b.alpha > 0.99;
      }
    }
  }
  private rects: Partial<Record<Team3, { x0: number; x1: number; z0: number; z1: number; cx: number }>> = {};
  baseRect(team: Team3) {
    const cx = team === 'good' ? -CH3.base.x : CH3.base.x;
    return this.rects[team] ?? { x0: cx - 3, x1: cx + 3, z0: -3, z1: 3, cx };
  }
  inBase(team: Team3, p: THREE.Vector3, pad = 0) {
    const r = this.baseRect(team);
    return p.x > r.x0 - pad && p.x < r.x1 + pad && p.z > r.z0 - pad && p.z < r.z1 + pad;
  }

  private place(src: THREE.Object3D, x: number, z: number, rotY = 0, scale: number | THREE.Vector3 = 1) {
    const o = src.clone(true);
    if (typeof scale === 'number') o.scale.multiplyScalar(scale);
    else o.scale.multiply(scale);
    o.position.set(x, this.groundY(x, z), z);
    o.rotation.y = rotY;
    o.traverse((c) => {
      if ((c as THREE.Mesh).isMesh) (c.castShadow = true), (c.receiveShadow = true);
    });
    this.scene.add(o);
    return o;
  }

  /** 重复很多份的东西（树、石头、草丛）：先记下位置，最后一次画完（实例化，手机上不卡） */
  private inst = new Map<THREE.Object3D, THREE.Matrix4[]>();
  private placeInst(src: THREE.Object3D, x: number, z: number, rotY = 0, scale = 1) {
    if (!this.inst.has(src)) this.inst.set(src, []);
    this.inst.get(src)!.push(new THREE.Matrix4().compose(new THREE.Vector3(x, this.groundY(x, z), z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rotY, 0)), new THREE.Vector3(scale, scale, scale)));
  }
  private flushInst(shadow: (src: THREE.Object3D) => boolean) {
    for (const [src, list] of this.inst) {
      src.updateMatrixWorld(true);
      src.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const im = new THREE.InstancedMesh(m.geometry, m.material, list.length);
        list.forEach((M, i) => im.setMatrixAt(i, M.clone().multiply(m.matrixWorld)));
        im.castShadow = shadow(src);
        im.receiveShadow = true;
        this.scene.add(im);
      });
    }
    this.inst.clear();
  }

  /** 草丛：几张交叉立着的透明贴图卡片（一丛十几个三角形；原来的草叶模型一丛两万多个，手机会卡） */
  private bushCard() {
    const tex = new THREE.TextureLoader().load('/textures/bush_card.png');
    tex.colorSpace = THREE.SRGBColorSpace;
    const w = 1.7;
    const h = 0.85;
    const parts: THREE.BufferGeometry[] = [];
    for (let k = 0; k < 3; k++) parts.push(new THREE.PlaneGeometry(w, h).translate(0, h / 2, 0).rotateY((k * Math.PI) / 3));
    // 一张往外斜放的：从上往下看也是一团草，不会看出是薄片
    parts.push(new THREE.PlaneGeometry(w * 0.9, h * 0.9).translate(0, h * 0.45, 0).rotateX(-1.0).rotateY(0.4));
    const g = new THREE.Group();
    g.add(new THREE.Mesh(mergeGeometries(parts), new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.9, color: 0xb8c8a8 })));
    return g;
  }

  private buildField() {
    const R = CH3.field.radius;
    // 地面：第一、二章的圆形草地（ch3.ts 里已经放大摆好）
    this.scene.add(this.P.field);
    // 外围一圈山丘当边界，面朝场地中心
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI * 2 + 0.15;
      const x = Math.cos(a) * (R + 24);
      const z = Math.sin(a) * (R + 24);
      this.place(this.P.hills, x, z, Math.atan2(-x, -z), 0.95 + rnd() * 0.25);
    }

    // 两个基地：农庄模型 = 北半边是房子（挡路）、南半边是围栏木平台（院子，安全区）。
    // 院子南边是小摊（商店）和天平桌（兑换台），院子里靠房子放两个稻草窝（育儿）
    for (const team of ['good', 'dark'] as Team3[]) {
      const cx = team === 'good' ? -CH3.base.x : CH3.base.x;
      const base = this.place(this.P.base, cx, -3, 0);
      if (team === 'dark') this.tint(base, 0x9a7ac8);
      this.baseObjs.push({ obj: base, box: new THREE.Box3().setFromObject(base).expandByScalar(1), mats: this.ownMats(base), alpha: 1 });
      const bb = new THREE.Box3().setFromObject(base);
      const depth = bb.max.z - bb.min.z;
      const split = bb.min.z + depth * 0.52;
      this.rects[team] = { x0: bb.min.x + 0.4, x1: bb.max.x - 0.4, z0: split, z1: bb.max.z - 0.3, cx };
      for (const k of [-1, 0, 1]) this.blockers.push({ x: cx + k * (bb.max.x - bb.min.x) * 0.3, z: bb.min.z + depth * 0.26, r: depth * 0.26 });
      const r = this.rects[team]!;
      this.place(this.P.stall, cx - 2.2, r.z1 + 1.8, Math.PI);
      this.place(this.P.scale, cx + 2.2, r.z1 + 1.4, Math.PI);
      this.place(this.P.nest, cx - 2, r.z0 + 1.2, 0);
      this.place(this.P.nest, cx + 2, r.z0 + 1.2, 0);
      this.stallPos[team] = new THREE.Vector3(cx - 2.2, 0, r.z1 + 1.8);
      this.scalePos[team] = new THREE.Vector3(cx + 2.2, 0, r.z1 + 1.4);
      this.nestPos[team] = [new THREE.Vector3(cx - 2, 0, r.z0 + 1.2), new THREE.Vector3(cx + 2, 0, r.z0 + 1.2)];
      // 院子地面：浅色木地板，一眼看出基地的范围
      const floor = new THREE.Mesh(
        new THREE.PlaneGeometry(r.x1 - r.x0, r.z1 - r.z0).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: team === 'good' ? 0xffe9a8 : 0xc8a0ff, transparent: true, opacity: 0.18, depthWrite: false }),
      );
      floor.position.set((r.x0 + r.x1) / 2, this.groundY(cx, (r.z0 + r.z1) / 2) + 0.08, (r.z0 + r.z1) / 2);
      floor.receiveShadow = true;
      this.scene.add(floor);
    }

    // 中场：一段南北向的小河 + 两座横跨的木桥
    this.measureWater(this.place(this.P.stream, 0, 0, 0, new THREE.Vector3(2.7, 0.6, 4.8)));
    this.measureDeck(this.place(this.P.bridge, 0, -12, 0, new THREE.Vector3(3.6, 0.8, 2.0)), -12);
    this.measureDeck(this.place(this.P.bridge, 0, 12, 0, new THREE.Vector3(3.6, 0.8, 2.0)), 12);
    // 树压暗一点再用（原来的叶子太亮）
    this.tint(this.P.tree, 0x8c8c8c);
    const bush = this.bushCard();

    // 散布：树林、石头、灌木丛。避开两个基地、小河和木桥，也不要挤在一起
    const used: { x: number; z: number; r: number }[] = [];
    const free = (x: number, z: number, r: number) => {
      if (Math.hypot(x, z) > R - 3) return false;
      if (Math.abs(x) < 10 && Math.abs(z) < 24) return false; // 小河和桥
      for (const team of ['good', 'dark'] as Team3[]) {
        const cx = team === 'good' ? -CH3.base.x : CH3.base.x;
        if (Math.hypot(x - cx, z + 1) < 13) return false; // 基地（含门口）
        if (Math.abs(z) < 3 && Math.abs(x) > 6 && Math.abs(x) < Math.abs(cx)) return false; // 基地到中场的大路
      }
      return used.every((u) => Math.hypot(u.x - x, u.z - z) > u.r + r);
    };
    const scatter = (n: number, r: number, put: (x: number, z: number) => void) => {
      for (let k = 0, tries = 0; k < n && tries < n * 60; tries++) {
        const a = rnd() * Math.PI * 2;
        const d = Math.sqrt(rnd()) * (R - 3);
        const x = Math.cos(a) * d;
        const z = Math.sin(a) * d;
        if (!free(x, z, r)) continue;
        used.push({ x, z, r });
        put(x, z);
        k++;
      }
    };
    scatter(22, 3.2, (x, z) => {
      this.placeInst(this.P.tree, x, z, rnd() * 6, 0.85 + rnd() * 0.35);
      this.blockers.push({ x, z, r: 1.6 });
    });
    scatter(26, 1.6, (x, z) => {
      const s = 0.7 + rnd() * 0.6;
      this.placeInst(this.P.rock, x, z, rnd() * 6, s);
      this.blockers.push({ x, z, r: 0.9 * s + 0.1 });
      // 石头边上常常长一两丛小灌木
      if (rnd() < 0.6) this.placeInst(bush, x + 1.2, z + (rnd() - 0.5) * 1.5, rnd() * 6, 0.6 + rnd() * 0.3);
    });
    // 灌木丛：一片三五丛（之后可以躲在里面）
    scatter(30, 2.4, (x, z) => {
      this.bushSpots.push({ x, z, r: 2.1 });
      const n = 3 + Math.floor(rnd() * 3);
      for (let k = 0; k < n; k++) this.placeInst(bush, x + (rnd() - 0.5) * 3.2, z + (rnd() - 0.5) * 3.2, rnd() * 6, 0.7 + rnd() * 0.6);
    });
    // 小河两岸再点缀一些石头和灌木
    for (let z = -20; z <= 20; z += 5) {
      if (Math.abs(Math.abs(z) - 12) < 3) continue;
      for (const sx of [-1, 1]) {
        if (rnd() < 0.5) this.placeInst(this.P.rock, sx * (8.5 + rnd() * 2), z + rnd() * 2, rnd() * 6, 0.5 + rnd() * 0.3);
        else this.placeInst(bush, sx * (8.5 + rnd() * 2), z + rnd() * 2, rnd() * 6, 0.7 + rnd() * 0.4);
      }
    }
    // 一次画完；草丛不投影子（省很多）
    this.flushInst((src) => src !== bush);
  }

  /** 暗派的东西：颜色偏紫 */
  private tint(o: THREE.Object3D, color: number) {
    o.traverse((c) => {
      const m = c as THREE.Mesh;
      if (!m.isMesh) return;
      m.material = (m.material as THREE.MeshStandardMaterial).clone();
      (m.material as THREE.MeshStandardMaterial).color.multiply(new THREE.Color(color));
    });
  }

  // ───────── 角色 ─────────

  private makeModel(rig: Rig, h: number) {
    const model = SkeletonUtils.clone(rig.scene);
    if (!this.scales.has(rig)) {
      const b = new THREE.Box3().setFromObject(rig.scene);
      const s = h / (b.max.y - b.min.y);
      this.scales.set(rig, { s, lift: -b.min.y * s });
    }
    const { s, lift } = this.scales.get(rig)!;
    model.scale.setScalar(s);
    model.position.y = lift;
    model.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) (o.castShadow = true), (o.frustumCulled = false);
    });
    const mixer = new THREE.AnimationMixer(model);
    const acts = Object.fromEntries(rig.animations.map((c) => [c.name, mixer.clipAction(c)]));
    return { model, mixer, acts };
  }

  add(role: Role3, team: Team3, human: boolean, at: THREE.Vector3) {
    const { model, mixer, acts } = this.makeModel(this.rigs[role][team], CH3.height[role]);
    const root = new THREE.Group();
    root.add(model);
    root.position.set(at.x, this.groundY(at.x, at.z), at.z);
    root.rotation.y = team === 'good' ? Math.PI / 2 : -Math.PI / 2;
    this.scene.add(root);
    // 脚下的接触阴影（一块柔和的暗圆）：没有它，角色看起来像浮在地面上
    const blob = new THREE.Mesh(new THREE.CircleGeometry(CH3.height[role] * 0.36, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: blobTex(), transparent: true, depthWrite: false, opacity: 0.55 }));
    blob.position.y = 0.04;
    blob.renderOrder = 1;
    root.add(blob);
    // 头顶血条：底 + 填充（每帧转向镜头）
    const bar = new THREE.Group();
    const w = 0.9;
    const bg = new THREE.Mesh(new THREE.PlaneGeometry(w + 0.06, 0.14), new THREE.MeshBasicMaterial({ color: 0x3a2a1a, depthTest: false, transparent: true, opacity: 0.75 }));
    const fill = new THREE.Mesh(new THREE.PlaneGeometry(w, 0.09), new THREE.MeshBasicMaterial({ color: team === 'good' ? (human ? 0xffd84a : 0x7ee07e) : 0xc070ff, depthTest: false, transparent: true }));
    fill.position.z = 0.001;
    bg.renderOrder = 6;
    fill.renderOrder = 7; // 填充要画在底的上面
    bar.add(bg, fill);
    if (human) {
      const tag = textSprite('你', '#ffe066', 0.34);
      tag.position.y = 0.3;
      bar.add(tag);
    }
    this.scene.add(bar);
    const f: Fighter = {
      id: this.fighters.length,
      role,
      team,
      name: (team === 'dark' ? '暗·' : '') + ROLE_NAME[role],
      human,
      root,
      model,
      mixer,
      acts,
      cur: '',
      onceUntil: 0,
      vel: new THREE.Vector3(),
      hp: CH3.hp,
      level: 1,
      hits: 0,
      rod: 0,
      dead: false,
      stunUntil: 0,
      freezeUntil: 0,
      kickReadyAt: 0,
      kick2At: -1,
      fly: null,
      turning: false,
      bar,
      barFill: fill,
      think: Math.random() * CH3.ai.think,
      goal: at.clone(),
      dodge: null,
      hurtAt: Infinity,
      stepT: Math.random() * 0.3,
      cd: {},
      tunnel: false,
      carry: [],
      carryPoop: null,
      healUntil: 0,
      healRate: 0,
      dash: null,
      wallet: 0,
      privEggs: 0,
      laugh: null,
      kickAt: -9,
      clashAt: -9,
      belly: (() => {
        const bone = model.getObjectByName('belly');
        return bone ? { bone, x: 0, v: 0 } : null;
      })(),
    };
    this.fighters.push(f);
    this.play(f, 'Idle');
    f.mixer.update(Math.random() * 2);
    return f;
  }

  /**
   * 选角色时的展示：一个角色做它的招牌动作（ult = 放大招，带特效；时间轴和 ch3.ts 里 CARDS 的语音时间对齐）。
   *   奶蛙（6.4 秒）：0 秒「聒噪」——跳起转圈踢 + 黄色星星 + 头边一圈圈声波；
   *                   1.6 秒「惊鸿一瞥」——眼睛射出两道黄色激光扫过去（2.0～3.3 秒，和台词对上）；
   *                   3.4 秒捧腹大笑——换大笑模型，白色半透明声波一圈圈往外。
   *   奶鸡：下蛋，蛋从身后滚出来；奶狗：猛冲一下，拉一坨奶啾；奶粉：旋转撒粉；奶鼠：钻过去偷到一个蛋顶在头上。
   */
  showcase(role: Role3, ult = false, parent?: THREE.Object3D) {
    const { model, mixer, acts } = this.makeModel(this.rigs[role].good, CH3.height[role]);
    const H = CH3.height[role];
    const root = new THREE.Group();
    // pivot：可以单独转身（放激光时侧过来一点，激光才看得见），root 的转向留给外面
    const pivot = new THREE.Group();
    pivot.add(model);
    root.add(pivot);
    // 特效放在自己的小场景里（跟着展示一起删掉）
    const fxScene = new THREE.Scene();
    const cfx = new CharFx(fxScene);
    const fx = new Fx(fxScene);
    // parent：放进别的小场景（选角色页浮在卷轴上面的那块画布），站在原点、正面朝镜头
    if (parent) parent.add(root, fxScene);
    else {
      const at = this.showcaseSpot();
      root.position.set(at.x, this.groundY(at.x, at.z), at.z);
      root.rotation.y = -Math.PI / 2 + 0.35;
      this.scene.add(root, fxScene);
    }

    let t = 0;
    let cur: THREE.AnimationAction | null = null;
    const play = (name: string, speed = 1, loop = false) => {
      const a = acts[name];
      if (!a) return;
      a.reset();
      a.setEffectiveTimeScale(speed);
      a.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
      a.clampWhenFinished = true;
      a.fadeIn(0.15).play();
      if (cur && cur !== a) cur.fadeOut(0.15);
      cur = a;
    };
    // 时间轴：[第几秒, 做什么]；lives：每帧更新的特效（返回 false 就删掉）
    const events: [number, () => void][] = [];
    const at = (sec: number, fn: () => void) => events.push([sec, fn]);
    const lives: ((dt: number) => boolean)[] = [];
    const drop = (o: THREE.Object3D) => {
      o.removeFromParent();
      o.traverse((m) => {
        const mesh = m as THREE.Mesh;
        if (mesh.isMesh) mesh.geometry.dispose();
      });
    };
    /** 白色半透明的声波：一圈细环从 y 高度往外扩 */
    const ring = (y: number, r: number, life = 0.7, color = 0xffffff) => {
      const m = new THREE.Mesh(new THREE.TorusGeometry(1, 0.014, 4, 64).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.75, depthWrite: false }));
      m.position.y = y;
      root.add(m);
      let k = 0;
      lives.push((dt) => {
        k += dt / life;
        m.scale.setScalar(0.25 + k * r);
        (m.material as THREE.MeshBasicMaterial).opacity = 0.75 * (1 - k);
        if (k >= 1) drop(m);
        return k < 1;
      });
    };
    let laughObj: THREE.Object3D | null = null;
    let laughT = 0;

    if (!ult) play('Idle', 1, true);
    else if (role === 'frog') {
      const kick = acts.Kick ? acts.Kick.getClip().duration / 1.25 : 1.5;
      // ① 聒噪：跳起转一圈踢（星星闪烁），喊的时候头边一圈圈声波
      at(0, () => play('Kick', 1.25));
      at(0.05, () => cfx.sparkle(root, H, 16));
      for (let i = 0; i < 6; i++) at(0.4 + i * 0.16, () => ring(H * 0.8, 1.4, 0.6));
      at(kick * 0.6, () => fx.burst(new THREE.Vector3(0, 0.5, 0.6), 0xffe14a, 14, 3, 0.06));
      // ② 惊鸿一瞥：侧过身，两道细激光从眼睛射出、扫过去（和台词「惊鸿一瞥」对上）
      at(1.6, () => {
        play('Glance', 1);
        lives.push((dt) => {
          // 1.6～2.0 秒慢慢侧过身，激光期间从右往左扫，3.3 秒以后转回正面
          const target = t < 3.3 ? (t < 2.0 ? 1.25 : 1.25 - ((t - 2.0) / 1.3) * 0.65) : 0;
          pivot.rotation.y += (target - pivot.rotation.y) * Math.min(1, dt * 10);
          return t < 4.2;
        });
      });
      // 两只眼睛的位置（模型上量的：身高 93% 处、左右各 0.1 米、脸前 0.13 米），挂在胸口骨骼上，
      // 这样 Glance 动作里头往后仰、低头时，激光也跟着从眼睛出来
      root.updateMatrixWorld(true);
      const chest = model.getObjectByName('chest') ?? model;
      const eyes = [-1, 1].map((k) => {
        const a = new THREE.Object3D();
        const w = model.localToWorld(new THREE.Vector3(k * 0.1, 0.68, 0.13));
        a.position.copy(chest.worldToLocal(w));
        chest.add(a);
        return a;
      });
      at(2.0, () => {
        const beams: THREE.Group[] = [];
        const glows: THREE.Mesh[] = [];
        const len = 3.4;
        for (const k of [-1, 1]) {
          const g = new THREE.Group();
          const core = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.009, 1, 6, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5), new THREE.MeshBasicMaterial({ color: 0xfff6c0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
          const halo = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.026, 1, 6, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5), new THREE.MeshBasicMaterial({ color: 0xffe14a, transparent: true, opacity: 0.25, depthWrite: false, blending: THREE.AdditiveBlending }));
          // 眼睛上一团亮光
          const eye = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffe14a, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending }));
          g.add(core, halo);
          g.userData.k = k;
          glows.push(eye);
          beams.push(g);
          root.add(g, eye);
        }
        sfx.hit(true);
        let life = 0;
        let spark = 0;
        const from = new THREE.Vector3();
        const to = new THREE.Vector3();
        lives.push((dt) => {
          life += dt;
          const fade = life > 1.15 ? Math.max(0, 1 - (life - 1.15) / 0.15) : Math.min(1, life / 0.08);
          root.updateMatrixWorld(true);
          beams.forEach((g, i) => {
            // 每帧从眼睛的当前位置出发，射向前下方的地面
            eyes[i].getWorldPosition(from);
            pivot.localToWorld(to.set(g.userData.k * 0.25, 0.05, len));
            root.worldToLocal(from);
            g.position.copy(from);
            glows[i].position.copy(from);
            root.localToWorld(from);
            g.scale.set(1, 1, from.distanceTo(to));
            g.lookAt(to);
            for (const m of [...g.children, glows[i]] as THREE.Mesh[]) {
              const mat = m.material as THREE.MeshBasicMaterial;
              mat.opacity = (m === glows[i] ? 0.9 : m === g.children[1] ? 0.3 : 1) * fade * (0.85 + Math.sin(life * 40) * 0.15);
            }
            glows[i].scale.setScalar(1 + Math.sin(life * 30) * 0.3);
          });
          // 激光打到地上的地方冒火星
          if ((spark -= dt) < 0 && fade > 0.5) {
            spark = 0.08;
            fx.burst(to.clone(), 0xffe14a, 6, 2, 0.05);
          }
          if (life > 1.3) [...beams, ...glows].forEach(drop);
          return life <= 1.3;
        });
      });
      // ③ 捧腹大笑：换成大笑模型，白色半透明声波一圈圈往外
      at(3.4, () => {
        laughObj = this.P.frogLaugh.clone(true);
        pivot.add(laughObj);
        model.visible = false;
        laughT = 0;
      });
      for (let i = 0; i < 9; i++) at(3.45 + i * 0.3, () => ring(H * 0.5, 2.2, 0.8));
      at(6.2, () => {
        if (laughObj) drop(laughObj);
        laughObj = null;
        model.visible = true;
        play('Idle', 1, true);
      });
    } else if (role === 'chicken') {
      // 下蛋：屁股抬起，蛋从身后滚出来（滚到侧前方，镜头看得见）
      at(0, () => play('Lay', 1.2));
      at(0.5, () => {
        const egg = this.P.egg.clone(true);
        egg.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh) m.material = (m.material as THREE.Material).clone();
        });
        root.add(egg);
        cfx.sparkle(egg, 0.3, 8);
        let k = 0;
        lives.push((dt) => {
          k = Math.min(1, k + dt / 0.7);
          const e = 1 - (1 - k) * (1 - k);
          egg.position.set(-0.05 + e * 0.75, Math.sin(Math.PI * Math.min(1, k * 1.6)) * 0.12, -0.35 + e * 0.75);
          egg.rotation.z = -e * Math.PI * 2;
          egg.scale.setScalar(0.6 * Math.min(1, k * 4));
          return k < 1;
        });
      });
      at(1.4, () => play('Idle', 1, true));
    } else if (role === 'dog') {
      // 猛冲一下（脚下扬尘），然后拉一坨奶啾
      at(0, () => play('Run', 2.2, true));
      for (let i = 0; i < 6; i++) at(i * 0.14, () => fx.burst(new THREE.Vector3((Math.random() - 0.5) * 0.4, 0.05, -0.2), 0xd9c7a0, 5, 1.5, 0.06));
      at(0.9, () => play('Poop', 1.6));
      at(1.35, () => {
        const p = this.P.poop.clone(true);
        root.add(p);
        let k = 0;
        lives.push((dt) => {
          k = Math.min(1, k + dt / 0.45);
          p.position.set(-0.6, (1 - k) * 0.35, -0.15);
          // 落地压扁一下再弹回来
          p.scale.set(0.6, 0.6 * (k < 0.85 ? 1 : 1 - Math.sin(((k - 0.85) / 0.15) * Math.PI) * 0.3), 0.6);
          return k < 1;
        });
        at(t + 0.45, () => fx.burst(new THREE.Vector3(-0.6, 0.1, -0.15), 0xb08850, 6, 1.2, 0.05));
      });
      at(2.0, () => play('Idle', 1, true));
    } else if (role === 'powder') {
      // 优雅地旋转，落地撒粉
      const spell = acts.Spell ? acts.Spell.getClip().duration / 1.2 : 1.5;
      at(0, () => play('Spell', 1.2));
      at(spell * 0.65, () => cfx.powder(new THREE.Vector3(0, 0, 0)));
      at(spell * 0.85, () => cfx.sparkle(root, H, 10));
      at(spell, () => play('Idle', 1, true));
    } else {
      // 奶鼠：钻过去，偷到一个蛋顶在头上
      at(0, () => play('Crawl', 1.4, true));
      at(0.9, () => play('Steal', 1.3));
      at(1.3, () => {
        const egg = this.P.egg.clone(true);
        egg.scale.setScalar(0.5);
        root.add(egg);
        cfx.sparkle(egg, 0.4, 8);
        let k = 0;
        lives.push((dt) => {
          k = Math.min(1, k + dt / 0.4);
          egg.position.set(0, H * 0.85 + Math.sin(Math.PI * k) * 0.3 + (1 - k) * -0.3, 0.1);
          return k < 1;
        });
      });
      at(1.9, () => play('Idle', 1, true));
    }

    return {
      root,
      update: (dt: number) => {
        t += dt;
        events.sort((a, b) => a[0] - b[0]);
        while (events.length && events[0][0] <= t) events.shift()![1]();
        for (let i = lives.length - 1; i >= 0; i--) if (!lives[i](dt)) lives.splice(i, 1);
        mixer.update(dt);
        if (laughObj) animateLaugh(laughObj, (laughT += dt));
        cfx.update(dt);
        fx.update(dt);
      },
      dispose: () => {
        mixer.stopAllAction();
        root.removeFromParent();
        fxScene.removeFromParent();
      },
    };
  }
  showcaseSpot() {
    const r = this.baseRect('good');
    return new THREE.Vector3(r.x1 + 6, 0, (r.z0 + r.z1) / 2 + 4);
  }

  /** 开局：两队按顺序站在自家基地门口 */
  setup(playerRole: Role3 = 'frog') {
    for (const team of ['good', 'dark'] as Team3[]) {
      const r = this.baseRect(team);
      const side = team === 'good' ? 1 : -1;
      CH3.teams[team].forEach((role, i, list) => {
        const z = (r.z0 + r.z1) / 2 + (i - (list.length - 1) / 2) * 1.6;
        const human = team === 'good' && role === playerRole;
        this.add(role, team, human, new THREE.Vector3((side > 0 ? r.x1 : r.x0) + side * 5, 0, z));
      });
    }
  }

  private play(f: Fighter, name: string, once = false, fade = 0.2) {
    if (f.cur === name) return;
    const next = f.acts[name] ?? f.acts.Idle;
    if (!next) return;
    const prev = f.acts[f.cur];
    next.reset();
    if (once) {
      next.setLoop(THREE.LoopOnce, 1);
      next.clampWhenFinished = true;
    } else next.setLoop(THREE.LoopRepeat, Infinity);
    next.fadeIn(fade).play();
    prev?.fadeOut(fade);
    f.cur = name;
  }

  live(f: Fighter) {
    return !f.dead && !f.turning;
  }
  enemies(f: Fighter) {
    return this.fighters.filter((o) => o.team !== f.team && this.live(o));
  }
  alive(team: Team3) {
    return this.fighters.filter((f) => f.team === team && !f.dead).length;
  }
  get captain() {
    return this.fighters.find((f) => f.team === 'good' && f.role === 'frog' && !f.dead) ?? null;
  }

  // ───────── 玩家指令 ─────────

  /** 这个角色在这个等级有哪些技能（技能键从左到右） */
  skills(f: Fighter): SkillId[] {
    switch (f.role) {
      // 每个角色都能抓蛋（奶鸡 2 级一次 2 个、3 级 4 个，别人一次 1 个）
      case 'frog':
        return f.level >= 3 ? ['kick', 'glance', 'grab'] : ['kick', 'grab'];
      case 'chicken':
        return ['lay', 'grab'];
      case 'dog':
        return f.level >= 2 ? ['bite', 'poop', 'dash', 'grab'] : ['bite', 'poop', 'grab'];
      case 'powder':
        return f.level >= 3 ? ['confuse', 'heal', 'grab'] : ['confuse', 'grab'];
      case 'mouse':
        return f.level >= 3 ? ['steal', 'dig', 'grab'] : ['steal', 'grab'];
    }
  }
  /** 技能键上的字（抓着蛋时「抓蛋」变「投」；3 级奶狗的冲是「暴冲」） */
  label(f: Fighter, id: SkillId) {
    if (id === 'grab' && f.carryPoop) return '放';
    if (id === 'grab' && f.carry.length) return '投';
    if (id === 'dash' && f.level >= 3) return '暴冲';
    return SKILL_LABEL[id];
  }
  ready(f: Fighter, id: SkillId) {
    return this.live(f) && !f.fly && !f.dash && this.t >= f.stunUntil && this.t >= (f.cd[id] ?? 0);
  }
  /** 玩家按技能键 */
  use(id: SkillId) {
    const p = this.player;
    if (!this.ended && this.ready(p, id)) this.cast(p, id);
  }
  /** 兼容：按第一个技能 */
  skill() {
    this.use(this.skills(this.player)[0]);
  }

  private cast(f: Fighter, id: SkillId) {
    const lv = f.level - 1;
    switch (id) {
      case 'kick':
        return this.kick(f);
      case 'glance':
        return this.glance(f);
      case 'lay':
        return this.lay(f);
      case 'grab':
        if (f.carryPoop) return this.dropPoop(f);
        return f.carry.length ? this.throwEggs(f) : this.grab(f);
      case 'poop':
        return this.poop(f);
      case 'bite':
        return this.bite(f, CH3.dog.bite.damage[lv]);
      case 'dash':
        return this.startDash(f);
      case 'confuse':
        return this.confuse(f, CH3.powder.confuse.targets[lv]);
      case 'heal':
        return this.heal(f);
      case 'steal':
        return this.steal(f);
      case 'dig':
        return this.dig(f);
    }
  }

  /** 放招的波及范围：地上一个半透明的金色圆（或长条），闪一下就淡掉 */
  private area(f: Fighter, radius: number, line?: { len: number; width: number }) {
    if (!f.human && f.root.position.distanceTo(this.player.root.position) > 16) return;
    const mat = new THREE.MeshBasicMaterial({ color: 0xffcf3a, transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide });
    const edge = new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide });
    const g = new THREE.Group();
    if (line) {
      g.add(new THREE.Mesh(new THREE.PlaneGeometry(line.width * 2, line.len).rotateX(-Math.PI / 2).translate(0, 0, line.len / 2), mat));
      g.rotation.y = f.root.rotation.y;
    } else {
      g.add(new THREE.Mesh(new THREE.CircleGeometry(radius, 48).rotateX(-Math.PI / 2), mat));
      g.add(new THREE.Mesh(new THREE.RingGeometry(radius - 0.06, radius, 64).rotateX(-Math.PI / 2), edge));
    }
    g.position.copy(f.root.position).setY(this.groundY(f.root.position.x, f.root.position.z) + 0.07);
    this.scene.add(g);
    this.bolts.push({ m: g, t: 0, life: 0.7 });
  }
  /** 角色台词（语音文件在 public/audio/voice/）：只放你自己和身边的。用 Web Audio 放大（文件本身偏小声，你自己的放大 2.5 倍） */
  private actx: AudioContext | null = null;
  private vbuf = new Map<string, Promise<AudioBuffer | null>>();
  private voice(f: Fighter, name: string, maxSec = 0) {
    const d = f.root.position.distanceTo(this.player.root.position);
    if (d > 14) return;
    const url = `/audio/voice/${name}${f.team === 'dark' ? '_dark' : ''}.mp3`;
    if (f.human) this.onVoice?.();
    try {
      this.actx ??= new AudioContext();
      const ctx = this.actx;
      void ctx.resume();
      if (!this.vbuf.has(url))
        this.vbuf.set(
          url,
          fetch(url)
            .then((r) => r.arrayBuffer())
            .then((b) => ctx.decodeAudioData(b))
            .catch(() => null),
        );
      void this.vbuf.get(url)!.then((buf) => {
        if (!buf) return;
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const g = ctx.createGain();
        const vol = f.human ? 2.5 : 1.3 * Math.max(0.15, 1 - d / 14);
        g.gain.value = vol;
        src.connect(g).connect(ctx.destination);
        src.start();
        // 太长的（比如单次大笑）只放前 maxSec 秒，最后 0.4 秒淡出
        if (maxSec > 0 && buf.duration > maxSec) {
          g.gain.setValueAtTime(vol, ctx.currentTime + maxSec - 0.4);
          g.gain.linearRampToValueAtTime(0, ctx.currentTime + maxSec);
          src.stop(ctx.currentTime + maxSec + 0.05);
        }
      });
    } catch {
      /* 没有声音也不影响玩 */
    }
  }

  private forward(f: Fighter) {
    return new THREE.Vector3(Math.sin(f.root.rotation.y), 0, Math.cos(f.root.rotation.y));
  }
  /** 面前（前方 cone 以内）range 内最近的敌人 */
  private target(f: Fighter, range: number, cone = 0.4) {
    const fwd = this.forward(f);
    let best: Fighter | null = null;
    let bd = range;
    for (const e of this.enemies(f)) {
      if (e.fly) continue;
      const to = e.root.position.clone().sub(f.root.position).setY(0);
      const d = to.length();
      if (d < bd && (d < 0.7 || to.normalize().dot(fwd) > cone)) (bd = d), (best = e);
    }
    return best;
  }
  private anim(f: Fighter, name: string, sec: number, speed = 1) {
    f.onceUntil = this.t + sec;
    f.vel.set(0, 0, 0);
    if (f.cur === name) f.cur = '';
    f.acts[name]?.setEffectiveTimeScale(speed);
    this.play(f, name, true, 0.08);
  }
  private stun(f: Fighter, sec: number) {
    f.stunUntil = Math.max(f.stunUntil, this.t + sec);
    f.kick2At = -1; // 打断连踢
    f.dash = null;
    const h = this.cfx.stun(f.root, CH3.height[f.role], f.team === 'dark');
    this.later(sec, () => h.stop());
  }

  // ── 奶蛙 3 级：惊鸿一瞥（激光）→ 捧腹大笑（声波）──
  private glance(f: Fighter) {
    const G = CH3.frog.glance;
    f.cd.glance = this.t + G.cooldown;
    this.anim(f, 'Glance', 0.75);
    this.voice(f, 'frog_glance');
    this.area(f, 0, { len: G.range, width: G.width });
    const color = f.team === 'dark' ? 0xb050ff : 0xffe14a;
    this.later(0.35, () => {
      if (!this.live(f)) return;
      const fwd = this.forward(f);
      const side = new THREE.Vector3(fwd.z, 0, -fwd.x);
      const h = CH3.height[f.role] * 0.93; // 眼睛的高度
      // 两道激光：从两只眼睛射出去
      for (const k of [-1, 1]) {
        const from = f.root.position.clone().add(new THREE.Vector3(0, h, 0)).addScaledVector(side, k * 0.1).addScaledVector(fwd, 0.13);
        const to = from.clone().addScaledVector(fwd, G.range).setY(this.groundY(from.x, from.z) + 0.3);
        this.beam(from, to, color);
      }
      // 激光扫过的敌人：受伤 + 眩晕
      for (const e of this.enemies(f)) {
        const to = e.root.position.clone().sub(f.root.position).setY(0);
        const along = to.dot(fwd);
        const off = Math.abs(to.dot(side));
        if (along > 0 && along < G.range && off < G.width) {
          this.damage(e, G.damage * (1 + CH3.upgrade.frogDamageUp * (f.level - 1)), f);
          // 克制：奶蛙的惊鸿一瞥打中暗奶蛙，眩晕加倍
          if (this.live(e)) this.stun(e, G.stun * (f.team === 'good' && e.role === 'frog' ? 2 : 1));
        }
      }
      sfx.hit(true);
    });
    // 然后捧腹大笑：白色声波一圈圈往外，把周围的敌人震退（暗奶蛙只瞥、不大笑）
    if (f.team === 'dark') return;
    this.later(0.8, () => {
      if (!this.live(f)) return;
      this.anim(f, 'Laugh', 1.6);
      this.startLaugh(f, 1.6);
      const L = CH3.frog.laugh;
      this.voice(f, 'frog_laugh_big', 2.6);
      this.area(f, L.radius);
      for (let k = 0; k < 5; k++) this.later(k * 0.14, () => this.soundRing(f.root.position.clone(), L.radius));
      this.later(0.1, () => {
        for (const e of this.enemies(f))
          if (e.root.position.distanceTo(f.root.position) < L.radius && !e.fly) this.knock(e, e.root.position.clone().sub(f.root.position), L.push);
      });
    });
  }
  private beam(from: THREE.Vector3, to: THREE.Vector3, color: number) {
    const len = from.distanceTo(to);
    // 激光：两条发光的细线（白色的芯 + 一层颜色光晕）
    const m = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.016, len, 6, 1, true).rotateX(Math.PI / 2).translate(0, 0, len / 2),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.6), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    const glow = new THREE.Mesh(
      new THREE.CylinderGeometry(0.035, 0.045, len, 6, 1, true).rotateX(Math.PI / 2).translate(0, 0, len / 2),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    const g = new THREE.Group();
    g.add(m, glow);
    g.position.copy(from);
    g.lookAt(to);
    this.scene.add(g);
    this.fx.flash(from.clone(), color);
    this.bolts.push({ m: g, t: 0, life: 0.5 });
  }
  private soundRing(at: THREE.Vector3, r: number) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.018, 4, 56).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.7, depthWrite: false }));
    ring.position.copy(at).add(new THREE.Vector3(0, 0.9, 0));
    this.scene.add(ring);
    let t = 0;
    const tick = () => {
      t += 1 / 60;
      const k = t / 0.6;
      ring.scale.setScalar(0.4 + k * r);
      (ring.material as THREE.MeshBasicMaterial).opacity = 0.7 * (1 - k);
      if (k < 1) this.later(1 / 60, tick);
      else this.scene.remove(ring);
    };
    tick();
  }

  // ── 奶鸡：下蛋、抓蛋 / 投 ──
  private lay(f: Fighter) {
    f.cd.lay = this.t + CH3.chicken.layEvery / CH3.chicken.laySpeed[f.level - 1];
    this.anim(f, 'Lay', 1.1, 1.2);
    this.voice(f, 'chicken_lay');
    this.later(0.6, () => {
      if (!this.live(f)) return;
      const back = this.forward(f).multiplyScalar(-0.5);
      const pos = f.root.position.clone().add(back);
      // 奶家队：奶仆不够就下奶仆，够了下普通的蛋（拿回基地养成替身 / 换金币）；暗派下炸弹
      const servants = this.eggs.filter((e) => e.kind === 'servant' && e.team === f.team).length;
      const egg = this.makeEgg(pos, f.team === 'dark' ? 'bomb' : servants < CH3.maxServants ? 'servant' : 'loose', f.team);
      egg.by = f;
    });
  }
  private makeEgg(at: THREE.Vector3, kind: Egg3['kind'], team: Team3) {
    const obj = new THREE.Group();
    const inner = this.P.egg.clone(true);
    const mats: THREE.MeshStandardMaterial[] = [];
    inner.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.material = (m.material as THREE.MeshStandardMaterial).clone();
      mats.push(m.material as THREE.MeshStandardMaterial);
      m.castShadow = true;
    });
    obj.add(inner);
    obj.position.set(at.x, this.groundY(at.x, at.z), at.z);
    this.scene.add(obj);
    const e: Egg3 = { obj, kind, team, born: this.t, healAt: this.t + CH3.chicken.servant.healEvery, carrier: null, fly: null, mats };
    this.paintEgg(e);
    this.eggs.push(e);
    return e;
  }
  private paintEgg(e: Egg3) {
    for (const m of e.mats) {
      if (e.kind === 'bomb') (m.color.setHex(0x9a5cff), m.emissive.setHex(0x6a1fd0));
      else if (e.team === 'dark') (m.color.setHex(0xb8a0e0), m.emissive.setHex(0x000000));
      else (m.color.setHex(0xffffff), m.emissive.setHex(0x000000));
    }
  }
  private grab(f: Fighter) {
    const n = f.role === 'chicken' ? CH3.chicken.grabPerLevel[f.level - 1] : 1;
    // 能抓：对方的炸弹蛋（抓来扔回去）、散蛋、对方的奶仆
    const list = this.eggs
      .filter((e) => !e.carrier && !e.fly && (e.kind === 'loose' || e.team !== f.team) && e.obj.position.distanceTo(f.root.position) < CH3.chicken.grabRange)
      .sort((a, b) => a.obj.position.distanceTo(f.root.position) - b.obj.position.distanceTo(f.root.position))
      .slice(0, n);
    if (!list.length) {
      // 附近没有蛋：捡起自家的奶啾（拿去围金矿）
      const p = this.poops.find((x) => x.team === f.team && Math.hypot(x.x - f.root.position.x, x.z - f.root.position.z) < 2.2);
      if (p) {
        this.poops = this.poops.filter((x) => x !== p);
        f.carryPoop = p;
        f.cd.grab = this.t + 0.4;
        sfx.swing();
        if (f.human) this.onToast?.('捡起了奶啾！走到想放的地方按「放」（围住金矿，对面就进不来）', 1800);
        return;
      }
      return void (f.human && this.onToast?.('附近没有能抓的蛋，也没有自家的奶啾', 1200));
    }
    f.cd.grab = this.t + 0.6;
    for (const e of list) {
      e.carrier = f;
      e.fly = { t: 0, from: e.obj.position.clone(), to: f.root.position.clone() };
    }
    f.carry.push(...list);
    sfx.swing();
    if (f.human) this.onToast?.(list.some((e) => e.kind === 'bomb') ? `抓到 ${list.length} 个蛋！按「投」把炸弹扔向敌人` : `抓到 ${list.length} 个蛋！带回基地私藏或上交`, 1600);
  }
  /** 投：炸弹蛋扔向附近最近的敌人；奶仆 / 散蛋变成自家的奶仆，放在身边 */
  private throwEggs(f: Fighter) {
    f.cd.grab = this.t + 0.6;
    const foe = this.enemies(f)
      .filter((e) => e.root.position.distanceTo(f.root.position) < CH3.chicken.throwRange)
      .sort((a, b) => a.root.position.distanceTo(f.root.position) - b.root.position.distanceTo(f.root.position))[0];
    f.carry.forEach((e, k) => {
      e.carrier = null;
      let to: THREE.Vector3;
      if (e.kind === 'bomb') (to = foe ? foe.root.position.clone() : f.root.position.clone().addScaledVector(this.forward(f), 6)), (e.by = f);
      else if (e.kind === 'servant') {
        // 抢来的奶仆：变成自家的
        e.team = f.team;
        e.healAt = this.t + CH3.chicken.servant.healEvery;
        this.paintEgg(e);
        to = f.root.position.clone().add(new THREE.Vector3(Math.cos(k * 2) * 1.2, 0, Math.sin(k * 2) * 1.2));
      } else to = f.root.position.clone().addScaledVector(this.forward(f), 3 + k * 0.6);
      to.add(new THREE.Vector3((Math.random() - 0.5) * 0.8, 0, (Math.random() - 0.5) * 0.8));
      this.clampField(to);
      e.fly = { t: 0, from: e.obj.position.clone(), to };
    });
    f.carry = [];
    sfx.swing();
  }

  // ── 奶狗：拉奶啾、咬、冲 ──
  private poop(f: Fighter) {
    f.cd.poop = this.t + (f.human ? CH3.dog.poopCooldown : CH3.dog.poopEvery);
    this.anim(f, 'Poop', 0.9, 1.6);
    this.later(0.5, () => {
      if (!this.live(f)) return;
      const at = f.root.position.clone().addScaledVector(this.forward(f), -0.7);
      const obj = this.P.poop.clone(true);
      obj.position.set(at.x, this.groundY(at.x, at.z), at.z);
      obj.rotation.y = Math.random() * 6;
      if (f.team === 'dark') this.tint(obj, 0xb090e0);
      this.scene.add(obj);
      this.poops.push({ obj, team: f.team, x: at.x, z: at.z });
      // 同一队最多几坨，多了最早的那坨消失
      const mine = this.poops.filter((p) => p.team === f.team);
      if (mine.length > CH3.dog.maxPoops) this.removePoop(mine[0]);
    });
  }
  /** 把顶着的奶啾放在面前（重新变成挡路的矮墙） */
  private dropPoop(f: Fighter) {
    const p = f.carryPoop!;
    f.carryPoop = null;
    f.cd.grab = this.t + 0.3;
    const at = f.root.position.clone().addScaledVector(this.forward(f), 0.9);
    this.clampField(at);
    p.x = at.x;
    p.z = at.z;
    p.obj.position.set(at.x, this.groundY(at.x, at.z), at.z);
    this.poops.push(p);
    sfx.pop();
  }

  private removePoop(p: Poop3) {
    this.scene.remove(p.obj);
    this.poops = this.poops.filter((x) => x !== p);
  }
  private bite(f: Fighter, dmg: number) {
    f.cd.bite = this.t + CH3.dog.bite.cooldown;
    this.anim(f, 'EatPoop', 0.4, 2.2);
    this.area(f, CH3.dog.bite.range);
    const e = this.target(f, CH3.dog.bite.range);
    if (!e) return void sfx.swing();
    this.voice(f, 'dog_bite');
    if (dmg > 0) this.damage(e, dmg, f);
    if (this.live(e)) this.stun(e, CH3.dog.bite.interrupt);
    sfx.hit(false);
  }
  private startDash(f: Fighter) {
    const D = f.level >= 3 ? CH3.dog.rampage : CH3.dog.dash;
    f.cd.dash = this.t + D.cooldown;
    const to = f.root.position.clone().addScaledVector(this.forward(f), D.dist);
    this.clampField(to);
    f.dash = { t: 0, dur: 0.12 + D.dist * 0.05, from: f.root.position.clone(), to, dmg: D.damage, hit: new Set() };
    this.area(f, 0, { len: D.dist, width: 1.2 });
    f.acts.Run?.setEffectiveTimeScale(2.2);
    this.play(f, 'Run', false, 0.05);
    this.fx.shock(f.root.position.clone(), 0xffe9a8, 1.2);
    sfx.swing();
  }

  // ── 奶粉：迷惑、治愈（3 级，和迷惑二选一：治愈的 5 秒里不能迷惑）──
  private confuse(f: Fighter, n: number) {
    const C = CH3.powder.confuse;
    f.cd.confuse = this.t + C.cooldown;
    f.cd.heal = Math.max(f.cd.heal ?? 0, this.t + 2);
    this.anim(f, 'Spell', 0.9, 2.2);
    this.cfx.powder(f.root.position.clone(), f.team === 'dark');
    this.area(f, C.range);
    this.voice(f, 'powder_confuse');
    const hits = this.enemies(f)
      .filter((e) => e.root.position.distanceTo(f.root.position) < C.range && !e.fly)
      .sort((a, b) => a.root.position.distanceTo(f.root.position) - b.root.position.distanceTo(f.root.position))
      .slice(0, n);
    for (const e of hits) this.stun(e, C.duration * (e.role === 'frog' ? C.vsFrogMul : 1));
    if (f.human) this.onToast?.(hits.length ? `迷惑了 ${hits.length} 个敌人！` : '附近没有敌人', 1200);
  }
  private heal(f: Fighter) {
    const H = CH3.powder.heal;
    f.cd.heal = this.t + H.cooldown;
    f.cd.confuse = Math.max(f.cd.confuse ?? 0, this.t + H.time);
    this.anim(f, 'Spell', 0.9, 2.2);
    this.area(f, H.range);
    const mates = this.fighters.filter((o) => o.team === f.team && this.live(o) && o.root.position.distanceTo(f.root.position) < H.range);
    for (const m of mates) {
      m.healUntil = this.t + H.time;
      m.healRate = (CH3.hp - m.hp) / H.time;
      this.cfx.sparkle(m.root, CH3.height[m.role], 8);
    }
    if (f.human) this.onToast?.(`治愈了 ${mates.length} 个队友，5 秒内回满`, 1400);
  }

  // ── 奶鼠：偷蛋（1 级 1 个、2 级 2 个）；3 级打洞钻进对方基地，偷对方金库 ──
  private steal(f: Fighter) {
    const S = CH3.mouse.steal;
    const lv = f.level - 1;
    f.cd.steal = this.t + S.cooldown[lv];
    this.anim(f, 'Steal', 0.7, 1.3);
    this.area(f, S.range);
    const other: Team3 = f.team === 'good' ? 'dark' : 'good';
    // 在对方院子里（打洞进来的）：直接偷对方金库
    if (f.tunnel && this.inBase(other, f.root.position)) {
      const st = this.stock[other];
      let got = '';
      if (st.eggs > 0) {
        const n = Math.min(S.eggs[lv], st.eggs);
        st.eggs -= n;
        for (let k = 0; k < n; k++) {
          const e = this.makeEgg(f.root.position, 'loose', f.team);
          e.carrier = f;
          f.carry.push(e);
        }
        got = `${n} 个蛋`;
      } else if (st.milk + st.tea > 0) {
        if (st.tea) st.tea--;
        else st.milk--;
        this.stock[f.team].milk++;
        got = '一瓶奶';
      } else if (this.gold[other] > 0) {
        const n = Math.min(CH3.mouse.vaultGold, this.gold[other]);
        this.gold[other] -= n;
        this.gold[f.team] += n;
        got = `${n} 个金币`;
      }
      if (!got) return void (f.human && this.onToast?.('对面金库空空的', 1200));
      this.fx.burst(f.root.position.clone().add(new THREE.Vector3(0, 1, 0)), 0xffd84a, 8, 3, 0.07);
      this.voice(f, 'mouse_steal');
      this.onToast?.(f.human ? `从对面金库偷到${got}！快跑回家` : `${f.name}钻进金库偷走了${got}！`, 1600);
      return;
    }
    // 偷蛋：对方的奶仆 / 对方顶在头上的 / 地上的蛋（炸弹不偷）
    const near = (p: THREE.Vector3) => p.distanceTo(f.root.position) < S.range + 0.3;
    const list = this.eggs
      .filter((e) => e.kind !== 'bomb' && e.carrier !== f && near(e.obj.position) && (e.team !== f.team || e.kind === 'loose'))
      .slice(0, S.eggs[lv] - 0);
    if (!list.length) return void (f.human && this.onToast?.('身边没有能偷的蛋', 1200));
    for (const e of list) {
      if (e.carrier) e.carrier.carry = e.carrier.carry.filter((x) => x !== e);
      e.kind = 'loose';
      e.team = f.team;
      this.paintEgg(e);
      e.carrier = f;
      e.fly = { t: 0, from: e.obj.position.clone(), to: f.root.position.clone() };
      f.carry.push(e);
    }
    this.voice(f, 'mouse_steal');
    this.onToast?.(f.human ? `偷到 ${list.length} 个蛋！带回家` : `${f.name}偷走了 ${list.length} 个蛋！`, 1400);
  }

  /** 3 级奶鼠打洞：在对方基地旁边挖个洞钻下去，从对方院子里的洞钻出来 */
  private dig(f: Fighter) {
    const D = CH3.mouse.dig;
    const other: Team3 = f.team === 'good' ? 'dark' : 'good';
    const r = this.baseRect(other);
    const p = f.root.position;
    const near = p.x > r.x0 - D.range && p.x < r.x1 + D.range && p.z > r.z0 - D.range && p.z < r.z1 + D.range;
    if (!near) return void (f.human && this.onToast?.('要走到对方基地旁边才能打洞', 1400));
    f.cd.dig = this.t + D.cooldown;
    const holeAt = (q: THREE.Vector3) => {
      const h = this.P.hole.clone(true);
      h.position.set(q.x, this.groundY(q.x, q.z) - 0.35, q.z);
      this.scene.add(h);
      this.later(12, () => this.scene.remove(h));
    };
    holeAt(p.clone());
    this.anim(f, 'Crawl', D.time, 1.4);
    this.later(D.time * 0.8, () => {
      if (!this.live(f)) return;
      const to = new THREE.Vector3((r.x0 + r.x1) / 2 + (Math.random() - 0.5) * 2, 0, (r.z0 + r.z1) / 2 + (Math.random() - 0.5) * 2);
      holeAt(to);
      f.tunnel = true;
      f.root.position.set(to.x, this.groundY(to.x, to.z), to.z);
      this.fx.burst(to.clone().add(new THREE.Vector3(0, 0.4, 0)), 0x8a6a4a, 12, 3, 0.08);
      this.onToast?.(f.human ? '打洞钻进了对方基地！按「偷」偷金库' : `${f.name}打洞钻进了${TEAM_NAME[other]}的基地！`, 1800);
    });
  }

  private kick(f: Fighter, second = false) {
    if (!second && this.t < f.kickReadyAt) return;
    const K = CH3.frog.kick;
    const clip = (f.acts.Kick?.getClip().duration ?? 1.87) / K.speed;
    f.kickReadyAt = this.t + Math.max(K.cooldown, clip);
    f.kickAt = this.t;
    // 2 级：这一下播完马上接第二下
    if (!second && f.level >= 2) f.kick2At = this.t + clip + CH3.frog.doubleKickGap;
    this.anim(f, 'Kick', clip, K.speed);
    this.later(K.hitFrame / 30 / K.speed - 0.15, () => this.area(f, K.range));
    // 跳起旋转后落地：肚子抖一下
    this.later(K.landFrame / 30 / K.speed, () => this.jiggle(f, 2.6));
    // 往前踢出去的那一下才算：那时面前最近的敌人
    this.later(K.hitFrame / 30 / K.speed, () => {
      if (!this.live(f) || this.t < f.stunUntil || this.t - f.clashAt < 0.8) return;
      const best = this.target(f, K.range);
      if (!best) return void sfx.swing();
      // 克制：拼脚——两只奶蛙差不多同时（0.4 秒内）对踢，脚碰脚互相弹开，谁都不掉血
      if (best.role === 'frog' && Math.abs(best.kickAt - f.kickAt) < 0.4) {
        const toMe = f.root.position.clone().sub(best.root.position).setY(0).normalize();
        if (this.forward(best).dot(toMe) > 0.2) {
          f.clashAt = best.clashAt = this.t;
          const mid = f.root.position.clone().add(best.root.position).multiplyScalar(0.5).add(new THREE.Vector3(0, 0.8, 0));
          this.fx.flash(mid, 0xffffff);
          this.fx.burst(mid, 0xffe9a8, 16, 5, 0.08);
          this.fx.shock(mid.clone(), 0xffffff, 1.6);
          this.knock(f, f.root.position.clone().sub(best.root.position), 2.2);
          this.knock(best, best.root.position.clone().sub(f.root.position), 2.2);
          sfx.hit(true);
          if (f.human || best.human || mid.distanceTo(this.player.root.position) < 14) this.onToast?.('拼脚！两只奶蛙互相弹开了', 1400);
          return;
        }
      }
      const dmg = K.damage * (f.team === 'dark' ? CH3.frog.darkMul : 1) * (1 + CH3.upgrade.frogDamageUp * (f.level - 1));
      // 克制：奶鼠顶着偷来的蛋被踢中 → 蛋掉出来，奶鼠眩晕
      if (best.role === 'mouse' && best.carry.length) {
        for (const e of best.carry) {
          e.carrier = null;
          e.fly = { t: 0, from: e.obj.position.clone(), to: best.root.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 2, 0, (Math.random() - 0.5) * 2)) };
        }
        this.onToast?.(`踢中偷蛋的${best.name}，${best.carry.length} 个蛋掉出来了！`, 1600);
        best.carry = [];
        this.stun(best, CH3.mouse.caughtStun);
      }
      this.damage(best, dmg, f);
      this.knock(best, best.root.position.clone().sub(f.root.position), K.push);
      if (f.team === 'dark' && (CH3.freeze.enabled || this.cold) && this.live(best)) {
        best.freezeUntil = this.t + CH3.freeze.duration;
        this.fx.burst(best.root.position.clone().add(new THREE.Vector3(0, 0.8, 0)), 0xbfe8ff, 10, 3, 0.07);
      }
      sfx.hit(dmg >= 4);
    });
  }

  /** 大笑：把奶蛙换成大笑模型 sec 秒（换回来在 updateLaugh 里） */
  private startLaugh(f: Fighter, sec: number) {
    if (f.laugh) this.endLaugh(f);
    const obj = this.P.frogLaugh.clone(true);
    f.root.add(obj);
    f.model.visible = false;
    f.laugh = { obj, t0: this.t, until: this.t + sec };
  }
  private endLaugh(f: Fighter) {
    if (!f.laugh) return;
    f.root.remove(f.laugh.obj);
    f.model.visible = true;
    f.laugh = null;
  }
  private updateLaugh(f: Fighter) {
    const L = f.laugh;
    if (!L) return;
    if (this.t >= L.until || f.dead) return this.endLaugh(f);
    animateLaugh(L.obj, this.t - L.t0);
  }

  /** 肚子抖一下（奶蛙、奶粉有肚子骨骼）：strength 越大抖得越厉害 */
  private jiggle(f: Fighter, strength: number) {
    if (f.belly) f.belly.v += strength;
  }
  /** 肚子的弹簧：被推一下后来回晃几下、慢慢停下（每帧在动作更新之后调用） */
  private updateBelly(f: Fighter, dt: number) {
    const b = f.belly;
    if (!b) return;
    const st = Math.min(dt, 1 / 30);
    b.v += (-200 * b.x - 9 * b.v) * st;
    b.x = THREE.MathUtils.clamp(b.x + b.v * st, -0.35, 0.35);
    // 骨骼的 y 轴朝前：往前鼓 / 往回缩，同时左右上下反过来缩 / 鼓（体积不变）
    b.bone.scale.set(1 - b.x * 0.35, 1 + b.x * 0.8, 1 - b.x * 0.35);
  }

  /** 你在暗派时打了奶家队多少血（超能串子：一下都没伤到奶家队，奶家队还赢了） */
  moleHurt = 0;
  private damage(f: Fighter, n: number, from: Fighter | null) {
    if (!this.live(f)) return;
    if (from?.human && from.team === 'dark' && f.team === 'good') this.moleHurt += n;
    f.hp = Math.max(0, f.hp - n);
    if (f.hurtAt === Infinity) f.hurtAt = this.t;
    this.fx.damage(f.root.position.clone().add(new THREE.Vector3(0, CH3.height[f.role] + 0.3, 0)), Math.round(n * 10) / 10, f.human ? 'hurt' : n >= 4 ? 'crit' : 'normal');
    if (f.hp <= 0) return this.die(f, from);
    if (!f.fly && this.t >= f.onceUntil) {
      f.onceUntil = this.t + 0.4;
      this.play(f, 'Hit', true, 0.06);
    }
    if (f.human) sfx.hurt();
  }

  private die(f: Fighter, from: Fighter | null) {
    // 打倒敌人：金币进打倒它的人自己的钱包
    if (from) from.wallet += CH3.killGold;
    // 替身：育儿室养大的替身奶蛙顶上，原地复活（没有替身就不能复活）
    if (this.standIns[f.team] > 0) {
      this.standIns[f.team]--;
      f.hp = CH3.hp;
      f.freezeUntil = 0;
      this.anim(f, 'GetUp', 1.2);
      this.cfx.sparkle(f.root, CH3.height[f.role], 16);
      this.fx.shock(f.root.position.clone(), 0xffe066, 2);
      this.onToast?.(f.human ? '替身奶蛙顶上了！你原地复活' : `替身奶蛙顶上了！${f.name}原地复活`, 2000);
      return;
    }
    f.dead = true;
    f.vel.set(0, 0, 0);
    f.bar.visible = false;
    this.play(f, 'Down', true, 0.1);
    for (const e of f.carry) (e.carrier = null), (e.obj.position.y = this.groundY(e.obj.position.x, e.obj.position.z));
    f.carry = [];
    this.onToast?.(f.human ? '你倒下了……这一局不能复活' : `${TEAM_NAME[f.team]}的${f.name}倒下了`, 2000);
  }

  /** 撞飞：距离 = 基础 ÷ 体重 */
  private knock(f: Fighter, dir: THREE.Vector3, base: number) {
    dir.setY(0);
    if (dir.length() < 0.01) dir.set(Math.random() - 0.5, 0, Math.random() - 0.5);
    dir.normalize();
    const dist = base / CH3.weight[f.role];
    const from = f.root.position.clone();
    const to = from.clone().addScaledVector(dir, dist);
    this.clampField(to);
    f.fly = { t: 0, dur: 0.25 + dist * 0.06, from, to };
    f.vel.set(0, 0, 0);
  }

  // ───────── 每帧 ─────────

  update(dt: number, move: THREE.Vector3, camera: THREE.Camera) {
    for (const f of this.fighters) f.mixer.update(dt);
    this.cfx.update(dt);
    this.fx.update(dt);
    this.updateBolts(dt);
    this.fadeBases(camera, dt);
    if (this.ended) return this.updateBars(camera);
    this.t += dt;
    const p = this.player;
    if (this.live(p) && !p.fly) this.walk(p, this.t < p.stunUntil ? new THREE.Vector3() : move, this.speedOf(p) * (this.run ? CH3.runMul : 1), dt);
    for (const f of this.fighters) if (!f.human) this.think(f, dt);
    const due = this.timers.filter((x) => this.t >= x.at);
    this.timers = this.timers.filter((x) => this.t < x.at);
    for (const x of due) x.fn();
    this.updateEggs(dt);
    this.updatePoops();
    this.updateDeposits();
    if (this.t >= this.treasuryAt) {
      this.treasuryAt = this.t + CH3.treasury.checkEvery;
      for (const team of ['good', 'dark'] as Team3[]) this.distribute(team);
    }
    this.updateNursery();
    this.updateMine(dt);
    this.updateWildCoins();
    this.updateCoins(dt);
    this.updateCold(dt);
    this.updateThunder();
    for (const f of this.fighters) this.updateFighter(f, dt);
    this.separate();
    this.updateBars(camera);
    this.checkEnd();
  }

  private updateEggs(dt: number) {
    for (const e of [...this.eggs]) {
      if (e.fly) {
        e.fly.t += dt;
        const k = Math.min(1, e.fly.t / 0.4);
        const to = e.carrier ? e.carrier.root.position.clone().add(new THREE.Vector3(0, CH3.height[e.carrier.role] + 0.35, 0)) : e.fly.to;
        e.obj.position.lerpVectors(e.fly.from, to, k).add(new THREE.Vector3(0, Math.sin(k * Math.PI) * 1.2, 0));
        if (k >= 1) {
          e.fly = null;
          if (!e.carrier) e.obj.position.y = this.groundY(e.obj.position.x, e.obj.position.z);
        }
      } else if (e.carrier) {
        // 顶在头上，几个蛋叠起来
        const idx = e.carrier.carry.indexOf(e);
        e.obj.position.copy(e.carrier.root.position).add(new THREE.Vector3(0, CH3.height[e.carrier.role] + 0.35 + idx * 0.42, 0));
        if (!this.live(e.carrier)) {
          e.carrier.carry = [];
          e.carrier = null;
          e.obj.position.y = this.groundY(e.obj.position.x, e.obj.position.z);
        }
      } else if (e.kind === 'servant') {
        // 奶仆：一跳一跳跟着自家奶蛙，定时给它回血；奶蛙没了就变成散蛋
        const owner = this.fighters.find((o) => o.team === e.team && o.role === 'frog' && this.live(o));
        if (!owner) {
          e.kind = 'loose';
          continue;
        }
        const k = this.eggs.filter((x) => x.kind === 'servant' && x.team === e.team).indexOf(e);
        const spot = owner.root.position.clone().add(new THREE.Vector3(Math.cos(k * 1.7 + 2) * 1.4, 0, Math.sin(k * 1.7 + 2) * 1.4));
        const d = spot.sub(e.obj.position).setY(0);
        if (d.length() > 0.2) e.obj.position.addScaledVector(d.normalize(), Math.min(d.length(), dt * 5));
        e.obj.position.y = this.groundY(e.obj.position.x, e.obj.position.z) + Math.abs(Math.sin(this.t * 6 + k)) * 0.15;
        if (this.t >= e.healAt) {
          e.healAt = this.t + CH3.chicken.servant.healEvery;
          if (owner.hp < CH3.hp) {
            owner.hp = Math.min(CH3.hp, owner.hp + CH3.chicken.servant.heal);
            this.fx.burst(owner.root.position.clone().add(new THREE.Vector3(0, 1.2, 0)), 0xffe066, 6, 2, 0.06);
          }
        }
      }
      // 炸弹蛋：越闪越快，到时间爆炸（被抓着、飞着也会炸）
      if (e.kind === 'bomb') {
        const B = CH3.chicken.bomb;
        const left = e.born + B.after - this.t;
        const k = 1 - left / B.after;
        for (const m of e.mats) m.emissiveIntensity = 0.3 + (Math.sin(this.t * (8 + k * 30)) * 0.5 + 0.5) * (0.6 + k);
        if (left <= 0) this.explode(e);
      }
    }
  }

  /** 炸弹蛋爆炸：范围内的人掉血（奶粉加倍）、按体重被炸飞 */
  private explode(e: Egg3) {
    const B = CH3.chicken.bomb;
    const c = e.obj.position.clone();
    if (e.carrier) e.carrier.carry = e.carrier.carry.filter((x) => x !== e);
    this.scene.remove(e.obj);
    this.eggs = this.eggs.filter((x) => x !== e);
    this.fx.flash(c.clone().add(new THREE.Vector3(0, 0.5, 0)), 0xd8a0ff);
    this.fx.burst(c.clone().add(new THREE.Vector3(0, 0.3, 0)), 0x9a5cff, 22, 6, 0.1);
    this.fx.shock(c.clone(), 0xc89bff, B.radius * 1.3);
    if (c.distanceTo(this.player.root.position) < 24) sfx.boom();
    for (const f of this.fighters) {
      if (!this.live(f) || f.team === e.team || f.root.position.distanceTo(c) > B.radius) continue;
      this.damage(f, B.damage * (f.role === 'powder' ? B.powderMul : 1), e.by ?? null);
      if (this.live(f)) this.knock(f, f.root.position.clone().sub(c), B.push);
    }
  }

  /** 奶狗走到对方的奶啾上：吃掉，回一点血 */
  private updatePoops() {
    for (const f of this.fighters) {
      const p = f.carryPoop;
      if (!p) continue;
      if (!this.live(f)) {
        f.carryPoop = null;
        p.x = f.root.position.x;
        p.z = f.root.position.z;
        p.obj.position.set(p.x, this.groundY(p.x, p.z), p.z);
        this.poops.push(p);
        continue;
      }
      p.obj.position.copy(f.root.position).add(new THREE.Vector3(0, CH3.height[f.role] + 0.3, 0));
    }
    for (const f of this.fighters) {
      if (f.role !== 'dog' || !this.live(f)) continue;
      const p = this.poops.find((x) => x.team !== f.team && Math.hypot(x.x - f.root.position.x, x.z - f.root.position.z) < 0.95);
      if (!p) continue;
      this.removePoop(p);
      f.hp = Math.min(CH3.hp, f.hp + CH3.dog.eatHeal);
      this.anim(f, 'EatPoop', 0.5, 1.8);
      if (f.human) this.onToast?.('吃掉了对面的奶啾！', 1000);
    }
  }

  // ───────── 经济 ─────────

  /** 开局：第一、二关带来的家当，上交 inheritShare 进金库，剩下归自己；暗派有自己的开局金库 */
  setupEconomy() {
    const share = CH3.treasury.inheritShare;
    this.gold = { good: 0, dark: CH3.darkStart.gold };
    this.stock.dark = { milk: CH3.darkStart.milk, tea: CH3.darkStart.tea, eggs: CH3.darkStart.eggs };
    for (const f of this.fighters) {
      if (f.team !== 'good') continue;
      const I = f.human ? CH3.inherit.you : CH3.inherit.ai;
      const give = (n: number) => Math.round(n * share);
      this.gold.good += give(I.gold);
      f.wallet = I.gold - give(I.gold);
      this.stock.good.milk += give(I.milk);
      this.stock.good.tea += give(I.tea);
      this.stock.good.eggs += give(I.eggs);
      f.privEggs = I.eggs - give(I.eggs);
    }
    const I = CH3.inherit.you;
    return `加入庇护基地：上交了 ${Math.round(I.gold * share)} 金币、${Math.round(I.milk * share)} 奶瓶、${Math.round(I.eggs * share)} 个蛋进团队金库`;
  }

  /** 队长开局决定：用金库给全队买避雷针（钱不够就先给队长，再按顺序买到没钱为止） */
  buyRodsForTeam(team: Team3) {
    let n = 0;
    const list = this.fighters.filter((f) => f.team === team && this.live(f)).sort((a, b) => (b.role === 'frog' ? 1 : 0) - (a.role === 'frog' ? 1 : 0));
    for (const f of list) {
      if (this.gold[team] < CH3.rod.cost) break;
      this.gold[team] -= CH3.rod.cost;
      f.rod += CH3.rod.blocks;
      n++;
    }
    return n;
  }

  /** 离自家的小摊 / 兑换台够近吗 */
  nearStall(f: Fighter) {
    const p = this.stallPos[f.team];
    return !!p && this.live(f) && p.distanceTo(f.root.position.clone().setY(0)) < CH3.stallRange;
  }
  nearScale(f: Fighter) {
    const p = this.scalePos[f.team];
    return !!p && this.live(f) && p.distanceTo(f.root.position.clone().setY(0)) < CH3.stallRange;
  }
  isCaptain(f: Fighter) {
    return f.role === 'frog' && this.captainOf(f.team) === f;
  }
  captainOf(team: Team3) {
    return this.fighters.find((f) => f.team === team && f.role === 'frog' && this.live(f)) ?? null;
  }
  price(item: ShopItem) {
    return item === 'milk' ? CH3.shop.milk.price : item === 'tea' ? CH3.shop.tea.price : item === 'upgrade' ? CH3.upgrade.cost : CH3.rod.cost;
  }

  /** 买东西：先用自己的钱包，不够时队长可以用团队金库。奶瓶 / 奶茶买了马上喝；返回提示文字 */
  buy(f: Fighter, item: ShopItem): string {
    if (item === 'upgrade' && f.level >= CH3.upgrade.maxLevel) return '已经是最高级了';
    const cost = this.price(item);
    let from = '';
    if (f.wallet >= cost) (f.wallet -= cost), (from = '自己的钱');
    else if (this.isCaptain(f) && this.gold[f.team] >= cost) (this.gold[f.team] -= cost), (from = '团队金库');
    else return this.isCaptain(f) ? '钱包和金库都不够' : '钱包里的金币不够';
    if (item === 'milk' || item === 'tea') {
      const heal = item === 'milk' ? CH3.shop.milk.heal : CH3.shop.tea.heal;
      f.hp = Math.min(CH3.hp, f.hp + heal);
      this.fx.burst(f.root.position.clone().add(new THREE.Vector3(0, 1, 0)), 0xfff6d8, 10, 2.5, 0.07);
      return `用${from}买了${item === 'milk' ? '奶瓶' : '奶茶'}，回了 ${heal} 血`;
    }
    if (item === 'rod') {
      f.rod += CH3.rod.blocks;
      return `用${from}买了避雷针，能挡 ${f.rod} 次天雷`;
    }
    f.level++;
    this.cfx.sparkle(f.root, CH3.height[f.role], 14);
    return `用${from}升到 ${f.level} 级！`;
  }

  /** 兑换台：私藏的蛋换成自己的金币 */
  exchange(f: Fighter) {
    if (!f.privEggs) return '没有私藏的蛋';
    const n = f.privEggs;
    f.wallet += n * CH3.eggGold;
    f.privEggs = 0;
    return `${n} 个蛋换了 ${n * CH3.eggGold} 金币`;
  }

  /** 抓着普通的蛋走进自家基地：电脑直接上交；你自己弹出「私藏 / 上交」 */
  private updateDeposits() {
    for (const f of this.fighters) {
      if (!this.live(f) || !this.inBase(f.team, f.root.position)) continue;
      const normal = f.carry.filter((e) => e.kind === 'loose' && !e.fly);
      if (!normal.length) continue;
      if (f.human) {
        this.depositPending = true;
        continue;
      }
      this.deposit(f, 'team');
    }
    const p = this.player;
    if (this.depositPending && (!this.inBase(p.team, p.root.position) || !p.carry.some((e) => e.kind === 'loose'))) this.depositPending = false;
  }
  /** 放下抓着的普通蛋：私藏（自己的）或上交（团队金库） */
  deposit(f: Fighter, to: 'self' | 'team') {
    const normal = f.carry.filter((e) => e.kind === 'loose');
    if (!normal.length) return '';
    for (const e of normal) {
      this.scene.remove(e.obj);
      this.eggs = this.eggs.filter((x) => x !== e);
    }
    f.carry = f.carry.filter((e) => e.kind !== 'loose');
    if (to === 'self') f.privEggs += normal.length;
    else this.stock[f.team].eggs += normal.length;
    if (f.human) this.depositPending = false;
    sfx.coin();
    return to === 'self' ? `私藏了 ${normal.length} 个蛋` : `上交了 ${normal.length} 个蛋给团队`;
  }

  /**
   * 金库发物资：队员血量低于 20% 先发（奶茶回得多先发奶茶）——队长最优先，其余按受伤先后；
   * 然后才给育儿室：有空窝、有蛋、有奶就开始养；没奶也没空窝养不了的蛋换成金币。
   */
  private distribute(team: Team3) {
    const st = this.stock[team];
    const cap = this.captainOf(team);
    // 电脑队长：金库宽裕时给队员升级（先升自己，再按顺序升别人）
    if (cap && !cap.human && this.gold[team] >= CH3.upgrade.cost + 4 && Math.random() < 0.08) {
      const who = this.fighters.filter((f) => f.team === team && this.live(f) && f.level < CH3.upgrade.maxLevel).sort((a, b) => a.level - b.level || (b === cap ? 1 : 0) - (a === cap ? 1 : 0))[0];
      if (who) {
        this.gold[team] -= CH3.upgrade.cost;
        who.level++;
        if (team === this.player.team) this.onToast?.(`队长用金库给${who.human ? '你' : who.name}升到了 ${who.level} 级`, 1600);
      }
    }
    // 电脑队员：自己钱包里的钱够了就升级
    for (const f of this.fighters)
      if (f.team === team && !f.human && this.live(f) && f.level < CH3.upgrade.maxLevel && f.wallet >= CH3.upgrade.cost && Math.random() < 0.15) {
        f.wallet -= CH3.upgrade.cost;
        f.level++;
        this.cfx.sparkle(f.root, CH3.height[f.role], 10);
        if (team === this.player.team && f.root.position.distanceTo(this.player.root.position) < 20) this.onToast?.(`${f.name}攒够了钱，升到了 ${f.level} 级`, 1400);
      }
    const low = this.fighters
      .filter((f) => f.team === team && this.live(f) && f.hp < CH3.hp * CH3.treasury.emergencyHp)
      .sort((a, b) => (a === cap ? -1 : b === cap ? 1 : a.hurtAt - b.hurtAt));
    for (const f of low) {
      if (!st.milk && !st.tea) break;
      const tea = st.tea > 0;
      if (tea) st.tea--;
      else st.milk--;
      const heal = tea ? CH3.shop.tea.heal : CH3.shop.milk.heal;
      f.hp = Math.min(CH3.hp, f.hp + heal);
      this.fx.burst(f.root.position.clone().add(new THREE.Vector3(0, 1, 0)), 0xfff6d8, 10, 2.5, 0.07);
      if (team === this.player.team) this.onToast?.(`金库给${f.human ? '你' : f.name}发了一${tea ? '杯奶茶' : '瓶奶'}（血量危急）`, 1600);
    }
    // 育儿：有空窝、有蛋、有奶 → 开始养
    const N = this.nursery[team];
    while (N.length < CH3.nests && st.eggs > 0 && st.milk + st.tea > 0) {
      st.eggs--;
      if (st.milk) st.milk--;
      else st.tea--;
      const nest = [0, 1].find((k) => !N.some((x) => x.nest === k))!;
      const obj = this.P.egg.clone(true);
      obj.scale.multiplyScalar(0.8);
      const at = this.nestPos[team][nest];
      obj.position.set(at.x, this.groundY(at.x, at.z) + 0.25, at.z);
      this.scene.add(obj);
      N.push({ stage: 'egg', until: this.t + CH3.nursery.toFroglet, obj, nest });
      if (team === this.player.team) this.onToast?.('育儿室：一颗蛋喝了奶，开始长大', 1400);
    }
    // 养不了（窝满了，或者没有奶）的蛋：换成金币
    if (st.eggs > 0 && (N.length >= CH3.nests || st.milk + st.tea === 0)) {
      this.gold[team] += st.eggs * CH3.eggGold;
      if (team === this.player.team) this.onToast?.(`养不了的 ${st.eggs} 个蛋换成了 ${st.eggs * CH3.eggGold} 金币`, 1400);
      st.eggs = 0;
    }
  }

  /** 育儿室：蛋 → 小奶蛙（再喝一瓶奶）→ 替身奶蛙 */
  private updateNursery() {
    for (const team of ['good', 'dark'] as Team3[]) {
      const st = this.stock[team];
      for (const n of [...this.nursery[team]]) {
        if (this.t < n.until) continue;
        if (n.stage === 'egg') {
          this.scene.remove(n.obj);
          const at = this.nestPos[team][n.nest];
          n.obj = this.P.froglet.clone(true);
          n.obj.position.set(at.x, this.groundY(at.x, at.z) + 0.15, at.z);
          this.scene.add(n.obj);
          n.stage = 'froglet';
          n.until = Infinity;
          if (team === this.player.team) this.onToast?.('育儿室：奶蛋长成了小奶蛙！再喝一瓶奶就能长成替身奶蛙', 1800);
        }
        if (n.stage === 'froglet' && n.until === Infinity && st.milk + st.tea > 0) {
          if (st.milk) st.milk--;
          else st.tea--;
          n.until = this.t + CH3.nursery.toFrog;
        } else if (n.stage === 'froglet' && this.t >= n.until) {
          this.scene.remove(n.obj);
          this.nursery[team] = this.nursery[team].filter((x) => x !== n);
          this.standIns[team]++;
          if (team === this.player.team) this.onToast?.('育儿室：小奶蛙长成了替身奶蛙！队员倒下时它会顶上', 2000);
        }
      }
    }
  }

  /** 金矿：定时在中场的几个点里冒出一个；本队有人在旁边、对方没人时，每隔几秒产 1 金币进金库。队长提前 5 秒能看到在哪冒 */
  private updateMine(dt: number) {
    const M = CH3.mine;
    if (!this.mine && this.t >= this.nextMine - CH3.frog.minePredict && !this.predict) {
      const s = M.spots[(Math.random() * M.spots.length) | 0];
      this.nextSpot.set(s[0], 0, s[1]);
      // 预判：只有奶家队的奶蛙（重生者）看得到
      const p = this.player;
      if (p.team === 'good' && p.role === 'frog' && this.live(p)) {
        this.predict = new THREE.Group();
        const ring = new THREE.Mesh(new THREE.RingGeometry(1.8, 2.1, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffd84a, transparent: true, opacity: 0.8, depthWrite: false }));
        const coin = this.P.coin.clone(true);
        coin.position.y = 1.6;
        this.predict.add(ring, coin);
        this.predict.position.set(s[0], this.groundY(s[0], s[1]) + 0.06, s[1]);
        this.scene.add(this.predict);
        this.onToast?.('重生者的预判：5 秒后金矿会在黄圈那里冒出来！', 2200);
      }
    }
    if (this.predict) {
      this.predict.children[1].rotation.y += dt * 3;
      ((this.predict.children[0] as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 0.5 + Math.sin(this.t * 8) * 0.3;
    }
    if (!this.mine && this.t >= this.nextMine) {
      if (this.predict) this.scene.remove(this.predict);
      this.predict = null;
      const pos = this.nextSpot.clone();
      pos.y = this.groundY(pos.x, pos.z);
      const obj = this.P.mine.clone(true);
      obj.position.copy(pos);
      obj.scale.setScalar(0.01);
      this.scene.add(obj);
      const ring = new THREE.Mesh(new THREE.RingGeometry(M.range - 0.1, M.range, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffd84a, transparent: true, opacity: 0.5, depthWrite: false }));
      ring.position.copy(pos).add(new THREE.Vector3(0, 0.06, 0));
      this.scene.add(ring);
      this.mine = { pos, obj, until: this.t + M.life, nextGold: this.t + M.goldEvery, ring };
      this.nextMine = this.t + M.every;
      this.onToast?.('中场冒出了金矿！站在旁边就能挖金币', 2000);
    }
    const m = this.mine;
    if (!m) return;
    const grow = Math.min(1, Math.max(0.01, (this.t - (m.until - M.life)) / 0.6), Math.max(0.01, (m.until - this.t) / 0.6));
    m.obj.scale.setScalar(grow);
    if (this.t >= m.nextGold) {
      m.nextGold = this.t + M.goldEvery;
      const near = (team: Team3) => this.fighters.some((f) => f.team === team && this.live(f) && f.root.position.distanceTo(m.pos) < M.range);
      const g = near('good');
      const d = near('dark');
      if (g !== d) {
        // 挖出一枚金币：从金矿里蹦出来，落在旁边地上，谁走过去谁捡
        const a = Math.random() * Math.PI * 2;
        const to = m.pos.clone().add(new THREE.Vector3(Math.cos(a), 0, Math.sin(a)).multiplyScalar(1.8 + Math.random() * 1.2));
        to.y = this.groundY(to.x, to.z) + 0.35;
        const obj = this.P.coin.clone(true);
        obj.scale.multiplyScalar(0.45);
        this.scene.add(obj);
        this.coins.push({ obj, born: this.t, fly: { t: 0, from: m.pos.clone().add(new THREE.Vector3(0, 1.4, 0)), to } });
        this.fx.burst(m.pos.clone().add(new THREE.Vector3(0, 1.2, 0)), 0xffd84a, 8, 3, 0.07);
      }
    }
    if (this.t >= m.until) {
      this.scene.remove(m.obj, m.ring);
      this.mine = null;
    }
  }
  /** 地上的金币：转着，走过去就捡（进自己队的金库）；20 秒没人捡就消失 */
  private updateCoins(dt: number) {
    for (const c of [...this.coins]) {
      c.obj.rotation.y += dt * 3;
      if (c.fly) {
        c.fly.t += dt;
        const k = Math.min(1, c.fly.t / 0.5);
        c.obj.position.lerpVectors(c.fly.from, c.fly.to, k).add(new THREE.Vector3(0, Math.sin(k * Math.PI) * 1.2, 0));
        if (k >= 1) c.fly = null;
        continue;
      }
      const who = this.fighters.find((f) => this.live(f) && !f.fly && f.root.position.distanceTo(c.obj.position) < 1.0);
      if (who || this.t - c.born > (c.life ?? 20)) {
        this.scene.remove(c.obj);
        this.coins = this.coins.filter((x) => x !== c);
        if (!who) continue;
        // 谁捡到归谁（进自己的钱包，攒够了就能去小摊升级）
        who.wallet++;
        this.fx.burst(c.obj.position.clone(), 0xffd84a, 6, 2, 0.06);
        if (who.human) (sfx.coin(), this.onToast?.(`捡到 1 金币，钱包里有 ${who.wallet} 个了`, 900));
        else if (who.root.position.distanceTo(this.player.root.position) < 12) sfx.coin();
      }
    }
  }
  /** 野生金币：中场隔一会儿随机冒出几枚，谁先走过去谁的（开局就有钱赚） */
  private updateWildCoins() {
    const W = CH3.wildCoins;
    if (this.t < this.nextWild) return;
    this.nextWild = this.t + W.every;
    for (let i = 0; i < W.count; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 6 + Math.sqrt(Math.random()) * (W.radius - 6);
      const to = new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r);
      if (this.inBase('good', to) || this.inBase('dark', to)) continue;
      to.y = this.groundY(to.x, to.z) + 0.35;
      const obj = this.P.coin.clone(true);
      obj.scale.multiplyScalar(0.45);
      this.scene.add(obj);
      // 从天上掉下来
      this.coins.push({ obj, born: this.t, life: W.life, fly: { t: 0, from: to.clone().add(new THREE.Vector3(0, 6, 0)), to } });
    }
  }

  /** 降温：到点了下雪、变冷，暗奶蛙从此踢中会冰冻 */
  private updateCold(dt: number) {
    const F = CH3.freeze;
    if (!this.cold && this.t >= F.coldAt) {
      this.cold = true;
      this.onCold?.();
      // 雪：一大片白色的小点围着你，慢慢飘落、左右晃
      const N = 1800;
      const pos = new Float32Array(N * 3);
      const vel = new Float32Array(N);
      for (let i = 0; i < N; i++) {
        pos[i * 3] = (Math.random() - 0.5) * 44;
        pos[i * 3 + 1] = Math.random() * 18;
        pos[i * 3 + 2] = (Math.random() - 0.5) * 44;
        vel[i] = 0.9 + Math.random() * 1.1;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const cv = document.createElement('canvas');
      cv.width = cv.height = 32;
      const c2 = cv.getContext('2d')!;
      const grad = c2.createRadialGradient(16, 16, 0, 16, 16, 16);
      grad.addColorStop(0, 'rgba(255,255,255,1)');
      grad.addColorStop(0.5, 'rgba(255,255,255,0.7)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      c2.fillStyle = grad;
      c2.fillRect(0, 0, 32, 32);
      const mat = new THREE.PointsMaterial({ size: 0.24, map: new THREE.CanvasTexture(cv), transparent: true, opacity: 0, depthWrite: false });
      const pts = new THREE.Points(g, mat);
      pts.frustumCulled = false;
      this.scene.add(pts);
      this.snow = { pts, vel, k: 0 };
      for (const f of this.fighters) if (f.team === 'dark' && f.role === 'frog' && this.live(f)) this.cfx.sparkle(f.root, CH3.height.frog, 16);
    }
    const S = this.snow;
    if (!S) return;
    // 雪跟着你：落到底了从上面重新飘下来，跑出范围的从另一边补上
    S.k = Math.min(1, S.k + dt / 3);
    (S.pts.material as THREE.PointsMaterial).opacity = 0.9 * S.k;
    const c = this.player.root.position;
    S.pts.position.set(c.x, this.groundY(c.x, c.z) - 1, c.z);
    const a = S.pts.geometry.attributes.position as THREE.BufferAttribute;
    const arr = a.array as Float32Array;
    for (let i = 0; i < S.vel.length; i++) {
      arr[i * 3 + 1] -= S.vel[i] * dt;
      arr[i * 3] += Math.sin(this.t * 0.8 + i) * 0.25 * dt;
      if (arr[i * 3 + 1] < 0) {
        arr[i * 3 + 1] = 18;
        arr[i * 3] = (Math.random() - 0.5) * 44;
        arr[i * 3 + 2] = (Math.random() - 0.5) * 44;
      }
    }
    a.needsUpdate = true;
  }

  /** 离 f 最近的地上金币（电脑去捡用） */
  private nearestCoin(f: Fighter, within: number) {
    let best: THREE.Vector3 | null = null;
    let bd = within;
    for (const c of this.coins) {
      if (c.fly) continue;
      const d = c.obj.position.distanceTo(f.root.position);
      if (d < bd) (bd = d), (best = c.obj.position);
    }
    return best as THREE.Vector3 | null;
  }

  get mineInfo() {
    if (this.mine) return { open: true, sec: Math.ceil(this.mine.until - this.t), pos: this.mine.pos };
    return { open: false, sec: Math.ceil(this.nextMine - this.t), pos: null };
  }
  /** 一队的金币 + 物资折算（胜负、结算用） */
  worth(team: Team3) {
    const W = CH3.worth;
    const st = this.stock[team];
    const members = this.fighters.filter((f) => f.team === team);
    return (
      this.gold[team] +
      members.reduce((s, f) => s + f.wallet + f.privEggs * W.egg + (f.rod > 0 ? W.rod : 0), 0) +
      st.milk * W.milk +
      st.tea * W.tea +
      st.eggs * W.egg +
      this.standIns[team] * 5
    );
  }

  private speedOf(f: Fighter) {
    return CH3.speed[f.role] * (this.t < f.freezeUntil ? CH3.freeze.slow : 1);
  }

  private clampField(p: THREE.Vector3) {
    const R = CH3.field.radius;
    const r = Math.hypot(p.x, p.z);
    if (r > R) (p.x *= R / r), (p.z *= R / r);
  }

  /** 场地里随便一个点（离边缘留一点） */
  private randomSpot(margin = 3) {
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * (CH3.field.radius - margin);
    return new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r);
  }

  private walk(f: Fighter, dir: THREE.Vector3, speed: number, dt: number) {
    if (this.wading(f.root.position)) speed *= CH3.river.slow;
    const amt = Math.min(1, dir.length());
    const want = amt > 0.02 ? dir.clone().setY(0).normalize().multiplyScalar(speed * amt) : new THREE.Vector3();
    f.vel.lerp(want, Math.min(1, dt * 8));
    const pos = f.root.position;
    const prev = pos.clone();
    pos.addScaledVector(f.vel, dt);
    this.clampField(pos);
    this.collide(f, pos, prev);
    pos.y = this.groundY(pos.x, pos.z);
    // 在水里：身子往下沉一点，跟着水波上下浮动
    if (this.wading(pos)) pos.y += -CH3.river.sink + Math.sin(this.t * 4 + f.id * 1.7) * CH3.river.bob;
    if (f.vel.length() > 0.25) {
      const yaw = Math.atan2(f.vel.x, f.vel.z);
      const df = Math.atan2(Math.sin(yaw - f.root.rotation.y), Math.cos(yaw - f.root.rotation.y));
      f.root.rotation.y += df * Math.min(1, dt * 10);
    }
  }

  /** 碰撞：树、石头、房子挡路；对方基地进不去（奶鼠能钻进去） */
  private collide(f: Fighter, p: THREE.Vector3, prev?: THREE.Vector3) {
    // 小河：在桥上就只能沿着桥走（不会从侧面掉下去）；在水里（被撞飞落进去之类）就推回最近的岸上
    // 小河：可以蹚水过去（在水里上下浮动、走得慢）；桥是实心的——
    // 在桥上只能沿着桥走（不会从侧面穿下去），在水里也穿不过桥身（要绕过去）
    if (this.inRiver(p) && prev && this.inRiver(prev)) {
      const was = this.onDeck(prev);
      if (was) p.z = THREE.MathUtils.clamp(p.z, was.z - was.halfW, was.z + was.halfW);
      else if (this.onDeck(p)) p.z = prev.z;
    }
    // 金矿：不能钻进去
    if (this.mine) {
      const m = this.mine.pos;
      const dx = p.x - m.x;
      const dz = p.z - m.z;
      const d = Math.hypot(dx, dz);
      const r = 1.5;
      if (d < r && d > 1e-4) (p.x = m.x + (dx / d) * r), (p.z = m.z + (dz / d) * r);
    }
    for (const b of this.blockers) {
      const dx = p.x - b.x;
      const dz = p.z - b.z;
      const d = Math.hypot(dx, dz);
      const r = b.r + 0.35;
      if (d < r && d > 1e-4) {
        p.x = b.x + (dx / d) * r;
        p.z = b.z + (dz / d) * r;
      }
    }
    // 对方的奶啾像矮墙一样挡路（奶狗例外：走过去就吃掉）
    if (f.role !== 'dog')
      for (const q of this.poops) {
        if (q.team === f.team) continue;
        const dx = p.x - q.x;
        const dz = p.z - q.z;
        const d = Math.hypot(dx, dz);
        const r = CH3.dog.poopRadius + 0.35;
        if (d < r && d > 1e-4) (p.x = q.x + (dx / d) * r), (p.z = q.z + (dz / d) * r);
      }
    const other: Team3 = f.team === 'good' ? 'dark' : 'good';
    // 对方基地进不去；3 级奶鼠打洞钻进去以后可以在里面跑，出了对方院子就要重新打洞
    if (f.tunnel && !this.inBase(other, p, 0.6)) f.tunnel = false;
    if (!f.tunnel && this.inBase(other, p, 0.35)) {
      const r = this.baseRect(other);
      const pad = 0.4;
      const opts = [
        [r.x0 - pad - p.x, 0],
        [r.x1 + pad - p.x, 0],
        [0, r.z0 - pad - p.z],
        [0, r.z1 + pad - p.z],
      ].sort((a, b) => Math.abs(a[0] + a[1]) - Math.abs(b[0] + b[1]));
      p.x += opts[0][0];
      p.z += opts[0][1];
    }
  }

  /** 电脑：奶蛙追最近的敌人踢；其他角色在自家半场转，看到敌方奶蛙就躲开；看到天雷预警框就跑出去 */
  private think(f: Fighter, dt: number) {
    if (!this.live(f) || f.fly) return;
    if (this.t < f.stunUntil || this.t < f.onceUntil) {
      f.vel.multiplyScalar(0.8);
      return;
    }
    const pos = f.root.position;
    // 躲天雷
    if (f.dodge) {
      this.toward(f, f.dodge, this.speedOf(f) * 1.2, dt, 0.3);
      if (pos.distanceTo(f.dodge) < 0.5 || !this.strikes.length) f.dodge = null;
      return;
    }
    f.think -= dt;
    if (this.aiSkill(f)) return;
    const foes = this.seen(f);
    const nearest = foes.sort((a, b) => a.root.position.distanceTo(pos) - b.root.position.distanceTo(pos))[0];
    const nd = nearest ? nearest.root.position.distanceTo(pos) : Infinity;
    if (f.role === 'frog') {
      // 主攻：追、踢；血少了退回基地
      if (f.hp < CH3.hp * 0.25) {
        this.toward(f, new THREE.Vector3(this.baseRect(f.team).cx, 0, 0), this.speedOf(f), dt, 1);
        return;
      }
      if (nearest && nd < CH3.ai.chase) {
        if (nd < CH3.frog.kick.range * 0.85) {
          f.vel.multiplyScalar(0.7);
          f.root.rotation.y = Math.atan2(nearest.root.position.x - pos.x, nearest.root.position.z - pos.z);
          this.kick(f);
        } else this.toward(f, nearest.root.position, this.speedOf(f), dt, 0.8);
        return;
      }
    } else {
      // 其他角色：敌方奶蛙靠近就躲回自己奶蛙身边 / 基地
      const frog = foes.find((e) => e.role === 'frog' && e.root.position.distanceTo(pos) < CH3.ai.flee);
      if (frog) {
        const away = pos.clone().sub(frog.root.position).setY(0).normalize().multiplyScalar(3).add(pos);
        this.toward(f, away, this.speedOf(f), dt, 0.2);
        return;
      }
    }
    // 附近地上有金币：去捡（奶蛙忙着打架不捡）
    const coin = f.role !== 'frog' ? this.nearestCoin(f, 7) : null;
    if (coin) {
      this.toward(f, coin, this.speedOf(f), dt, 0);
      return;
    }
    // 抓着普通的蛋：带回自家基地（进门自动上交）
    if (f.carry.some((e) => e.kind === 'loose')) {
      const r = this.baseRect(f.team);
      this.toward(f, new THREE.Vector3(r.cx, 0, (r.z0 + r.z1) / 2), this.speedOf(f), dt, 0.5);
      return;
    }
    // 金矿开着：奶狗、奶鼠去占（奶狗在旁边拉奶啾围住它）
    if (this.mine && (f.role === 'dog' || f.role === 'mouse')) {
      const m = this.mine.pos;
      const off = new THREE.Vector3(Math.cos(f.id * 2.4) * 1.6, 0, Math.sin(f.id * 2.4) * 1.6);
      this.toward(f, m.clone().add(off), this.speedOf(f), dt, 0.4);
      if (f.role === 'dog' && pos.distanceTo(m) < CH3.mine.range + 1 && this.ready(f, 'poop') && Math.random() < 0.05) this.cast(f, 'poop');
      return;
    }
    // 按角色走位
    const myFrog = this.fighters.find((o) => o.team === f.team && o.role === 'frog' && this.live(o) && o !== f);
    if ((f.role === 'chicken' && f.team === 'good') || f.role === 'powder') {
      // 奶家队的奶鸡、奶粉：跟在自家奶蛙附近（下奶仆、迷惑贴上来的敌人、给它治愈）
      if (myFrog) {
        const off = new THREE.Vector3(Math.cos(f.id * 2.1) * 2.2, 0, Math.sin(f.id * 2.1) * 2.2);
        this.toward(f, myFrog.root.position.clone().add(off), this.speedOf(f), dt, 0.6);
        return;
      }
    }
    if (f.role === 'mouse') {
      // 奶鼠：去找对方的蛋（奶仆、奶鸡附近）；3 级直接去对方基地旁边打洞
      const other: Team3 = f.team === 'good' ? 'dark' : 'good';
      const egg = this.eggs
        .filter((e) => e.kind !== 'bomb' && (e.team !== f.team || e.kind === 'loose') && e.carrier !== f)
        .sort((x, y) => x.obj.position.distanceTo(pos) - y.obj.position.distanceTo(pos))[0];
      if (f.level >= CH3.mouse.dig.level && !f.tunnel) {
        const r = this.baseRect(other);
        this.toward(f, new THREE.Vector3(r.cx, 0, r.z1 + 1.5), this.speedOf(f), dt, 0.5);
        return;
      }
      if (f.tunnel) {
        const r = this.baseRect(other);
        this.toward(f, new THREE.Vector3(r.cx, 0, (r.z0 + r.z1) / 2), this.speedOf(f), dt, 1);
        return;
      }
      if (egg && egg.obj.position.distanceTo(pos) < 40) {
        this.toward(f, egg.obj.position, this.speedOf(f), dt, 0.8);
        return;
      }
    }
    if (f.role === 'chicken' && f.team === 'dark') {
      // 暗奶鸡：靠近奶家队的人下炸弹
      const prey = foes.filter((e) => e.role !== 'frog' && e.root.position.distanceTo(pos) < 30)[0];
      if (prey) {
        this.toward(f, prey.root.position, this.speedOf(f), dt, 3.2);
        return;
      }
    }
    // 闲逛：自家半场到中场之间随便找个地方走过去
    if (f.think <= 0 || pos.distanceTo(f.goal) < 0.8) {
      f.think = 2 + Math.random() * 3;
      const side = f.team === 'good' ? -1 : 1;
      const K = CH3.field.radius / 32;
      const x = side * (2 + Math.random() * (f.role === 'frog' ? 14 : 20) * K);
      f.goal.set(f.role === 'frog' ? -side * Math.random() * 10 * K + x * 0.3 : x, 0, (Math.random() * 2 - 1) * 16 * K);
      this.clampField(f.goal);
    }
    this.toward(f, f.goal, this.speedOf(f) * 0.7, dt, 0.5);
  }

  /** 电脑放技能：返回 true 表示这一帧用了技能（不再走动） */
  private aiSkill(f: Fighter): boolean {
    const pos = f.root.position;
    const foes = this.seen(f);
    const near = (r: number) => foes.filter((e) => e.root.position.distanceTo(pos) < r).sort((a, b) => a.root.position.distanceTo(pos) - b.root.position.distanceTo(pos));
    const face = (e: Fighter) => (f.root.rotation.y = Math.atan2(e.root.position.x - pos.x, e.root.position.z - pos.z));
    const can = (id: SkillId) => this.skills(f).includes(id) && this.ready(f, id);
    switch (f.role) {
      case 'frog': {
        const e = near(CH3.frog.glance.range * 0.8)[0];
        if (e && can('glance') && e.root.position.distanceTo(pos) > 2.5) return face(e), this.cast(f, 'glance'), true;
        return false;
      }
      case 'chicken': {
        // 抓着炸弹：扔出去；抓着普通蛋：带回家（think 里走回基地）
        if (f.carry.some((e) => e.kind === 'bomb') && can('grab')) return this.cast(f, 'grab'), true;
        const loose = this.eggs.find((x) => x.kind === 'loose' && !x.carrier && !x.fly && x.obj.position.distanceTo(pos) < CH3.chicken.grabRange);
        if (loose && f.team === 'good' && f.carry.length < CH3.chicken.grabPerLevel[f.level - 1] && can('grab')) return this.cast(f, 'grab'), true;
        const bomb = this.eggs.find((x) => x.kind === 'bomb' && x.team !== f.team && !x.carrier && x.obj.position.distanceTo(pos) < CH3.chicken.grabRange);
        if (bomb && can('grab')) return this.cast(f, 'grab'), true;
        // 奶家队：跟在自家奶蛙附近下奶仆；暗派：靠近敌人下炸弹
        if (can('lay') && (f.team === 'good' || near(4)[0])) return this.cast(f, 'lay'), true;
        return false;
      }
      case 'dog': {
        const e = near(CH3.dog.bite.range)[0];
        if (e && can('bite')) return face(e), this.cast(f, 'bite'), true;
        const far = near(6)[0];
        if (far && can('dash') && far.root.position.distanceTo(pos) > 2.5) return face(far), this.cast(f, 'dash'), true;
        if (can('poop') && Math.random() < 0.02) return this.cast(f, 'poop'), true;
        return false;
      }
      case 'powder': {
        const low = this.fighters.find((o) => o.team === f.team && this.live(o) && o.hp < CH3.hp * 0.4 && o.root.position.distanceTo(pos) < CH3.powder.heal.range);
        if (low && can('heal')) return this.cast(f, 'heal'), true;
        if (near(CH3.powder.confuse.range)[0] && can('confuse')) return this.cast(f, 'confuse'), true;
        return false;
      }
      case 'mouse': {
        if (f.carry.length) return false; // 顶着偷来的东西：先跑回家（think 里）
        const other: Team3 = f.team === 'good' ? 'dark' : 'good';
        if (f.tunnel && this.inBase(other, pos) && can('steal')) return this.cast(f, 'steal'), true;
        if (can('dig') && !f.tunnel && this.inBase(other, pos, CH3.mouse.dig.range)) return this.cast(f, 'dig'), true;
        const egg = this.eggs.find((e) => e.kind !== 'bomb' && (e.team !== f.team || e.kind === 'loose') && e.carrier !== f && e.obj.position.distanceTo(pos) < CH3.mouse.steal.range);
        if (egg && can('steal')) return this.cast(f, 'steal'), true;
        return false;
      }
    }
  }

  private toward(f: Fighter, target0: THREE.Vector3, speed: number, dt: number, stopAt = 0) {
    // 要过河：先走到最近那座桥的桥头，再沿着桥过去
    let target = target0;
    const p = f.root.position;
    const rx = this.river.halfX;
    // （已经在水里了就直接蹚过去）
    const cross = !this.wading(p) && Math.sign(p.x) !== Math.sign(target0.x) && Math.abs(target0.z) < this.river.halfZ + 3 && (Math.abs(p.x) < rx + 6 || Math.abs(target0.x) > 0);
    if (cross && this.decks.length && Math.abs(p.z) < this.river.halfZ + 2) {
      const deck = this.decks.reduce((a, b) => (Math.abs(b.z - p.z) < Math.abs(a.z - p.z) ? b : a));
      const onIt = Math.abs(p.z - deck.z) < deck.halfW * 0.7;
      if (onIt && Math.abs(p.x) < rx + 2) target = new THREE.Vector3(-Math.sign(p.x || 1) * (rx + 2.5), 0, deck.z);
      else if (!onIt) target = new THREE.Vector3(Math.sign(p.x || 1) * (rx + 2), 0, deck.z);
    }
    const d = target.clone().sub(f.root.position).setY(0);
    const len = d.length();
    this.walk(f, len > stopAt ? d.divideScalar(Math.max(len, 1e-3)) : new THREE.Vector3(), speed, dt);
  }

  private updateFighter(f: Fighter, dt: number) {
    this.updateBelly(f, dt);
    this.updateLaugh(f);
    if (f.dead) return;
    // 捧腹大笑的时候肚子一直抖
    if (f.cur === 'Laugh' && this.t < f.onceUntil && Math.random() < dt * 9) this.jiggle(f, 1.4);
    // 冰冻：每秒掉血，身上冒冰晶
    if (this.t < f.freezeUntil && this.live(f)) {
      this.damageQuiet(f, CH3.freeze.dps * dt);
      if (Math.random() < dt * 8) this.fx.burst(f.root.position.clone().add(new THREE.Vector3(0, CH3.height[f.role] * 0.6, 0)), 0xd8f2ff, 1, 0.8, 0.05);
    }
    // 治愈：慢慢回血
    if (this.t < f.healUntil && this.live(f)) f.hp = Math.min(CH3.hp, f.hp + f.healRate * dt);
    // 奶狗冲刺：冲过去，撞到的敌人掉血、被撞开
    if (f.dash) {
      const D = f.dash;
      D.t += dt;
      const k = Math.min(1, D.t / D.dur);
      f.root.position.lerpVectors(D.from, D.to, k);
      this.collide(f, f.root.position);
      f.root.position.y = this.groundY(f.root.position.x, f.root.position.z);
      for (const e of this.enemies(f)) {
        if (D.hit.has(e.id) || e.root.position.distanceTo(f.root.position) > 1.2) continue;
        D.hit.add(e.id);
        this.damage(e, D.dmg, f);
        if (this.live(e)) this.knock(e, e.root.position.clone().sub(f.root.position), 1.5);
        sfx.hit(true);
      }
      if (k >= 1) {
        f.dash = null;
        f.acts.Run?.setEffectiveTimeScale(1);
      }
      return;
    }
    // 2 级连踢的第二下
    if (f.kick2At >= 0 && this.t >= f.kick2At) {
      f.kick2At = -1;
      this.kick(f, true);
    }
    if (f.fly) {
      f.fly.t += dt;
      const k = Math.min(1, f.fly.t / f.fly.dur);
      f.root.position.lerpVectors(f.fly.from, f.fly.to, k);
      f.root.position.y = this.groundY(f.root.position.x, f.root.position.z) + Math.sin(k * Math.PI) * 0.6;
      if (k >= 1) {
        f.fly = null;
        this.jiggle(f, 2.2);
        this.collide(f, f.root.position);
        f.root.position.y = this.groundY(f.root.position.x, f.root.position.z);
      }
      return;
    }
    if (f.turning || this.t < f.onceUntil) return;
    if (this.t < f.stunUntil) return this.play(f, 'Stun');
    const sp = f.vel.length();
    const anim = sp > CH3.speed[f.role] * 1.15 ? 'Run' : sp > 0.3 ? 'Walk' : 'Idle';
    this.play(f, anim);
    // 脚步声：你自己的最清楚，附近的人越远越轻（12 米外听不到）；跑步更急更响
    if (anim !== 'Idle') {
      f.stepT -= dt;
      const d = f.human ? 0 : f.root.position.distanceTo(this.player.root.position);
      if (f.stepT <= 0) {
        if (d >= 12) {
          f.stepT = 0.35;
          this.jiggle(f, anim === 'Run' ? 1.1 : 0.55);
        }
      }
      if (f.stepT <= 0 && d < 12) {
        const running = anim === 'Run';
        f.stepT = (running ? 0.24 : 0.36) * (f.role === 'dog' || f.role === 'mouse' ? 0.75 : 1);
        const vol = f.human ? 1 : 0.5 * (1 - d / 12);
        // 在水里：哗啦的水声 + 溅起水花
        if (this.wading(f.root.position)) {
          sfx.splash(vol);
          this.fx.burst(f.root.position.clone().setY(this.ground(f.root.position.x, f.root.position.z) + 0.15), 0xcfeeff, 5, 1.6, 0.05);
        } else sfx.step(running, vol);
        this.jiggle(f, running ? 1.1 : 0.55);
      }
    }
    // 脚步跟上移动速度（不然看起来像在地上滑 / 飘）：动画原本对应的移动速度按身高换算，走多快腿就迈多快
    const a = f.acts[anim];
    if (a && anim !== 'Idle') {
      const natural = (anim === 'Run' ? NATURAL.run : NATURAL.walk)[f.role] * (CH3.height[f.role] / 1.5);
      a.timeScale = THREE.MathUtils.clamp(sp / natural, 0.5, 2.6);
    }
  }

  /** 持续掉血（冰冻）：不弹数字 */
  private damageQuiet(f: Fighter, n: number) {
    f.hp = Math.max(0, f.hp - n);
    if (f.hp <= 0) this.die(f, null);
  }

  private separate() {
    const live = this.fighters.filter((f) => this.live(f) && !f.fly);
    for (let i = 0; i < live.length; i++)
      for (let j = i + 1; j < live.length; j++) {
        const p = live[i].root.position;
        const q = live[j].root.position;
        const d = Math.hypot(p.x - q.x, p.z - q.z);
        const min = 0.8;
        if (d > 0 && d < min) {
          const k = (min - d) / 2 / d;
          const dx = (p.x - q.x) * k;
          const dz = (p.z - q.z) * k;
          p.x += dx;
          p.z += dz;
          q.x -= dx;
          q.z -= dz;
        }
      }
  }

  private updateBars(camera: THREE.Camera) {
    const me = this.player;
    // 草丛：躲在里面的敌人你看不见；你自己躲进去时提示一下
    for (const f of this.fighters) {
      if (f.team === me.team || f.dead) continue;
      const hide = this.hiddenFrom(f, me);
      f.root.visible = !hide;
      f.bar.visible = !hide;
    }
    const inB = this.live(me) && this.inBush(me);
    if (inB && !this.wasInBush) this.onToast?.('你躲进了草丛，离得远的敌人看不见你', 1600);
    this.wasInBush = inB;
    for (const f of this.fighters) {
      if (f.dead) continue;
      f.bar.position.copy(f.root.position).add(new THREE.Vector3(0, CH3.height[f.role] + 0.35, 0));
      f.bar.quaternion.copy(camera.quaternion);
      const k = THREE.MathUtils.clamp(f.hp / CH3.hp, 0, 1);
      f.barFill.scale.x = Math.max(0.001, k);
      f.barFill.position.x = -(1 - k) * 0.45;
      const m = f.barFill.material as THREE.MeshBasicMaterial;
      if (f.team === 'good' && !f.human) m.color.setHex(k < CH3.treasury.emergencyHp ? 0xff6a5a : 0x7ee07e);
      if (this.t < f.freezeUntil) m.color.setHex(0x9fdcff);
    }
  }

  // ───────── 天雷 ─────────

  get thunderIn() {
    return this.strikes.length ? 0 : Math.max(0, Math.ceil(this.nextWave - this.t));
  }

  private updateThunder() {
    const T = CH3.thunder;
    if (this.t >= this.nextWave) {
      this.nextWave += T.interval;
      const good = this.fighters.filter((f) => f.team === 'good' && this.live(f));
      for (let k = 0; k < T.perWave; k++) {
        let pos: THREE.Vector3;
        if (good.length && Math.random() < T.aimed) {
          const g = good[(Math.random() * good.length) | 0];
          pos = g.root.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 4, 0, (Math.random() - 0.5) * 4));
        } else pos = this.randomSpot();
        this.clampField(pos);
        pos.y = this.groundY(pos.x, pos.z);
        this.strikes.push({ pos, at: this.t + T.warn, warn: this.makeWarn(pos) });
      }
      this.onToast?.('天雷要来了！看清预警框，快躲开', 1800);
      // 电脑：注意到就跑出预警框
      for (const f of this.fighters) {
        if (f.human || !this.live(f) || Math.random() > CH3.ai.thunderDodge) continue;
        const s = this.strikes.find((x) => x.pos.distanceTo(f.root.position) < T.radius + 0.6);
        if (s) f.dodge = f.root.position.clone().add(f.root.position.clone().sub(s.pos).setY(0).normalize().multiplyScalar(T.radius + 1.2));
      }
    }
    for (const s of this.strikes) {
      const k = 1 - (s.at - this.t) / T.warn;
      const blink = Math.sin(this.t * (8 + k * 25));
      ((s.warn.children[0].children[0] as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 0.7 + blink * 0.3;
      ((s.warn.children[1] as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 0.15 + k * 0.2 + blink * 0.08;
    }
    const due = this.strikes.filter((s) => this.t >= s.at);
    this.strikes = this.strikes.filter((s) => this.t < s.at);
    for (const s of due) {
      this.scene.remove(s.warn);
      this.strike(s.pos);
    }
  }

  private makeWarn(pos: THREE.Vector3) {
    const R = CH3.thunder.radius;
    const g = new THREE.Group();
    const frame = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color: 0xe0b8ff, transparent: true, depthWrite: false });
    const t = 0.1;
    for (const [x, z, w, d] of [[0, -R, 2 * R, t], [0, R, 2 * R, t], [-R, 0, t, 2 * R], [R, 0, t, 2 * R]]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(w, 0.04, d), mat);
      bar.position.set(x, 0, z);
      frame.add(bar);
    }
    g.add(frame);
    g.add(new THREE.Mesh(new THREE.PlaneGeometry(2 * R, 2 * R).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x9a5cff, transparent: true, depthWrite: false })));
    g.position.copy(pos).add(new THREE.Vector3(0, 0.06, 0));
    this.scene.add(g);
    return g;
  }

  private strike(pos: THREE.Vector3) {
    const pts: THREE.Vector3[] = [];
    const top = pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 3, 14, (Math.random() - 0.5) * 3));
    for (let i = 0; i <= 12; i++) {
      const v = top.clone().lerp(pos, i / 12);
      if (i > 0 && i < 12) v.add(new THREE.Vector3((Math.random() - 0.5) * 0.9, 0, (Math.random() - 0.5) * 0.9));
      pts.push(v);
    }
    const bolt = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0), 48, 0.07, 5),
      new THREE.MeshBasicMaterial({ color: 0xf4e8ff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    const light = new THREE.PointLight(0xc8a8ff, 40, 12, 1.5);
    light.position.copy(pos).add(new THREE.Vector3(0, 1.5, 0));
    this.scene.add(bolt, light);
    this.bolts.push({ m: bolt, t: 0, life: 0.35, light });
    this.fx.flash(pos.clone().add(new THREE.Vector3(0, 0.4, 0)), 0xe8d8ff);
    const sc = new THREE.Mesh(new THREE.CircleGeometry(CH3.thunder.radius * 0.7, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x1a1020, transparent: true, opacity: 0.6, depthWrite: false }));
    sc.position.copy(pos).setY(pos.y + 0.03);
    this.scene.add(sc);
    this.scorch.push({ m: sc, t: 0 });
    if (pos.distanceTo(this.player.root.position) < 22) sfx.thunder();
    this.onStrike?.();
    const R = CH3.thunder.radius;
    for (const f of this.fighters) {
      if (!this.live(f) || f.fly || Math.abs(f.root.position.x - pos.x) > R || Math.abs(f.root.position.z - pos.z) > R) continue;
      if (this.inBase(f.team, f.root.position)) continue; // 自家基地里安全
      if (f.rod > 0) {
        f.rod--;
        this.onToast?.(f.human ? `避雷针挡住了天雷！还能挡 ${f.rod} 次` : `${f.name}的避雷针挡住了天雷`, 1400);
        continue;
      }
      this.cfx.thunder(f.root, CH3.height[f.role]).stop();
      this.damage(f, CH3.thunder.damage, null);
      if (f.team === 'good' && this.live(f)) {
        f.hits++;
        if (f.human) this.onToast?.(`你被天雷劈中了！（${f.hits}/${CH3.thunder.hitsToTurn}）`);
        if (f.hits >= CH3.thunder.hitsToTurn) this.turnDark(f);
      }
    }
  }

  /** 黑化：紫烟包住，换成暗派模型，加入暗派 */
  private turnDark(f: Fighter) {
    f.turning = true;
    this.onToast?.(f.human ? '你被天雷劈中太多次，黑化了！现在你在暗派' : `${f.name}被天雷劈中太多次，黑化加入了暗派！`, 2400);
    this.cfx.darken(f.root, CH3.height[f.role], () => {
      f.mixer.stopAllAction();
      f.root.remove(f.model);
      const { model, mixer, acts } = this.makeModel(this.rigs[f.role].dark, CH3.height[f.role]);
      f.model = model;
      f.mixer = mixer;
      f.acts = acts;
      f.cur = '';
      f.root.add(model);
      const bone = model.getObjectByName('belly');
      f.belly = bone ? { bone, x: 0, v: 0 } : null;
      f.team = 'dark';
      f.name = '暗·' + ROLE_NAME[f.role];
      (f.barFill.material as THREE.MeshBasicMaterial).color.setHex(f.human ? 0xffd84a : 0xc070ff);
      f.turning = false;
      this.play(f, 'Idle');
    });
  }

  private updateBolts(dt: number) {
    for (const b of this.bolts) {
      b.t += dt;
      const k = b.t / b.life;
      const op = k < 0.4 ? 1 : Math.max(0, (1 - k) / 0.6);
      // 闪电是一根管子，激光是一组（光柱 + 光晕）：组里每个材质都要淡出
      b.m.traverse((o) => {
        const mat = (o as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined;
        if (mat) mat.opacity = op * (mat.userData.base ?? (mat.userData.base = mat.opacity));
      });
      if (b.light) b.light.intensity = 40 * Math.max(0, 1 - k);
    }
    this.bolts = this.bolts.filter((b) => {
      if (b.t < b.life) return true;
      this.scene.remove(b.m);
      if (b.light) this.scene.remove(b.light);
      return false;
    });
    for (const s of this.scorch) {
      s.t += dt;
      (s.m.material as THREE.MeshBasicMaterial).opacity = 0.6 * Math.max(0, 1 - s.t / 8);
    }
    this.scorch = this.scorch.filter((s) => {
      if (s.t < 8) return true;
      this.scene.remove(s.m);
      return false;
    });
  }

  // ───────── 胜负 ─────────

  private checkEnd() {
    const a = { good: this.alive('good'), dark: this.alive('dark') };
    const time = this.t >= CH3.duration;
    if (!time && a.good > 0 && a.dark > 0) return;
    this.ended = true;
    let winner: Team3;
    let reason: string;
    if (a.good === 0 || a.dark === 0) {
      winner = a.good > 0 ? 'good' : 'dark';
      reason = `${TEAM_NAME[winner === 'good' ? 'dark' : 'good']}全部倒下了`;
    } else if (a.good !== a.dark) {
      winner = a.good > a.dark ? 'good' : 'dark';
      reason = `时间到！${TEAM_NAME[winner]}存活的人更多（${a[winner]} 人）`;
    } else {
      winner = this.worth('good') >= this.worth('dark') ? 'good' : 'dark';
      reason = `时间到！存活人数一样，${TEAM_NAME[winner]}的金币 + 物资更多`;
    }
    for (const f of this.fighters) if (!f.dead) this.play(f, f.team === winner ? 'WinStart' : 'Lose', f.team === winner);
    const worth = { good: this.worth('good'), dark: this.worth('dark') };
    const mole = this.player.team === 'dark' && winner === 'good' && this.moleHurt === 0;
    setTimeout(() => this.onEnd?.({ winner, alive: a, gold: { ...this.gold }, worth, reason, mole }), 1500);
  }
}

/**
 * 大笑模型的动作（模型原点在脚底）：腰前后来回折（0.8 秒一个来回），一下一下地颠，全身细细地抖，肚子一鼓一鼓
 */
function animateLaugh(o: THREE.Object3D, t: number) {
  o.rotation.x = Math.sin((t / 0.8) * Math.PI * 2) * 0.24 + 0.04;
  o.position.y = Math.abs(Math.sin((t / 0.2) * Math.PI)) * 0.05;
  o.rotation.z = (Math.random() - 0.5) * 0.05;
  o.rotation.y = (Math.random() - 0.5) * 0.04;
  const b = 1 + Math.sin(t * 26) * 0.025;
  o.scale.set(b, 1 / b, b);
}

let blobT: THREE.Texture | null = null;
/** 接触阴影的贴图：中间深、边缘渐淡 */
function blobTex() {
  if (blobT) return blobT;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const c = cv.getContext('2d')!;
  const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(0,0,0,0.8)');
  g.addColorStop(0.55, 'rgba(0,0,0,0.45)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = g;
  c.fillRect(0, 0, 64, 64);
  blobT = new THREE.CanvasTexture(cv);
  return blobT;
}

function textSprite(text: string, color: string, worldH: number) {
  const font = 'bold 44px "PingFang SC", "Microsoft YaHei", sans-serif';
  const probe = document.createElement('canvas').getContext('2d')!;
  probe.font = font;
  const w = Math.ceil(probe.measureText(text).width) + 30;
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = 64;
  const c = cv.getContext('2d')!;
  c.font = font;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.lineJoin = 'round';
  c.lineWidth = 10;
  c.strokeStyle = '#5a3a22';
  c.strokeText(text, w / 2, 34);
  c.fillStyle = color;
  c.fillText(text, w / 2, 34);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  sp.scale.set((worldH * w) / 64, worldH, 1);
  sp.renderOrder = 7;
  return sp;
}
