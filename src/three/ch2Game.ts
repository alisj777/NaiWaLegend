import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { CharFx } from './charFx';
import { Fx, sfx } from './fx';
import { STAGE2 as C } from '../config/stage2';
import { STAGE2_TEXT as TX } from '../copy/stage2';

/**
 * 第二章 3D 玩法「天雷已废废」（规则照 2D 版 src/stage2/world.ts，数值沿用 src/config/stage2.ts）：
 *   你是小奶蛙。场上有没被感染的同伴小奶蛙，走到身边按「手拉手」；凑齐 2 只组成奶三角，绕着你转，撞飞阴暗生物。
 *   阴暗奶鸡：只会到处走、下蛋（不攻击）；被奶三角撞出场外就少一只，全部撞出去就提前过关。
 *   阴暗小奶蛙：贴身攻击你和同伴（连续 5 秒夭折）、攻击地上的奶蛋（2 秒感染）；凑满 3 只也会组成阴暗奶三角来撞人。
 *   天雷：每 8 秒一波 5 道，先出现紫色预警圈；劈中你累计 3 次夭折，劈中同伴会把它变成阴暗小奶蛙，劈中奶蛋会感染。
 *   奶蛋：感染后 3 秒爆炸，炸飞周围的人、炸毁庇护所的墙。按「抓蛋」用抓手把蛋抓过来，走进自己的庇护所按「放蛋」。
 *   庇护所：第一关的庇护所跟过来了（稻草小屋），躲在里面不会被天雷劈、不会被攻击。
 * 3D 才有的数值（米、米/秒）在 CH2 里；"格"换算成米 = 格 × CH2.cell。
 */
export const CH2 = {
  cell: 0.75,
  grid: 48,
  /** 身高（米） */
  frogH: 1.0,
  chickenH: 1.0,
  eggH: 0.42,
  /** 走路速度（米/秒） */
  speed: 4.0,
  /** 按住「跑」 */
  runSpeed: 8.0,
  buddyWander: 1.0,
  buddyFollow: 8.6,
  darkFrogSpeed: 1.9,
  chickenSpeed: 1.2,
  /** 开局就有几只阴暗小奶蛙【补充】 */
  darkFrogsAtStart: 2,
  /** 阴暗小奶蛙会不会凑成阴暗奶三角（已取消） */
  darkTriangles: false,
  /** 奶三角转多快（弧度/秒） */
  triSpin: 5,
  /** 天雷预警框提前多久出现（秒，手机上看清楚要久一点） */
  thunderWarn: 2.2,
  /** 投掷：健康的蛋扔多远；暗蛋（炸弹）自动扔向多远以内最近的阴暗生物 */
  throwDist: 3.5,
  bombRange: 9,
  /** 能手拉手的距离 */
  holdRange: 1.9,
  /** 天雷落点周围多大范围被劈中（2D 是 3×3 格） */
  thunderR: C.thunder.radius * 0.75 + 0.55,
  /** 瞄准你的天雷落在你周围多远以内 */
  thunderAim: 3,
  /** 阴暗小奶蛙：多远开始追、多近算在攻击 */
  chaseRange: C.dark.chaseRange * 0.75,
  attackRange: 1.05,
  /** 奶三角：伙伴离你多远、阴暗生物多近会被撞、撞飞多远 */
  tri: { radius: 1.05, hitRange: 1.75, pushFrog: 5, pushChicken: 2.8 },
  /** 阴暗奶三角：多远能凑到一起、撞人撞多远、撞一下相当于被攻击了几秒、被打散后多久才能再组 */
  darkTri: { gather: 9, push: 3.2, damage: 1.5, reform: 6 },
  /** 炸弹：范围、炸飞多远 */
  blast: { radius: C.egg.blastRadius * 0.75 + 0.4, push: C.egg.blastPush * 0.75 + 0.8 },
  /** 抓手能抓多远 */
  grabRange: C.grab.range * 0.75,
  /** 被撞飞在空中飞多久 */
  flyTime: 0.55,
  /** 庇护所室内多大（格） */
  /** 庇护所室内几格（每格只能放一颗蛋；同伴进来要占一整格；主人不占格子） */
  shelter: { w: 3, h: 2 },
  /** 抓手：多高、飞出去 / 收回来要多久（秒） */
  clawH: 0.5,
  clawOut: 0.24,
  clawBack: 0.32,
};

export interface Rig {
  scene: THREE.Object3D;
  animations: THREE.AnimationClip[];
}
export interface Ch2Models {
  froglet: Rig;
  frogletDark: Rig;
  chicken: Rig;
  egg: THREE.Object3D;
  /** 抓手（爪子朝下，高 0.5 米，带 Open / Closed 两个动作）、绳子（沿 x 方向长 1 米，按距离拉长） */
  claw: Rig;
  rope: THREE.Object3D;
  brick: THREE.Object3D;
  hut: THREE.Object3D;
}

type Kind = 'player' | 'buddy' | 'darkFrog' | 'chicken';

export interface Mob {
  id: number;
  kind: Kind;
  root: THREE.Group;
  model: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  acts: Record<string, THREE.AnimationAction>;
  cur: string;
  /** 一次性动作（下蛋、受击）播到什么时候 */
  onceUntil: number;
  vel: THREE.Vector3;
  joined: boolean;
  hits: number;
  attackT: number;
  thunderHit: boolean;
  lastLay: number;
  thinkAt: number;
  wander: THREE.Vector3;
  fly: { t: number; from: THREE.Vector3; to: THREE.Vector3; out: boolean } | null;
  hitCdUntil: number;
  gone: boolean;
  /** 夭折了（播夭折动作，过一会儿消失） */
  deadAt: number;
  /** 阴暗奶三角的编号（-1 = 不在） */
  group: number;
  /** 正在被换成阴暗模型 */
  turning: boolean;
  /** 同伴：已经占了庇护所里的一格 */
  inShelter: boolean;
}

interface Egg {
  obj: THREE.Group;
  mats: THREE.MeshStandardMaterial[];
  state: 'ground' | 'carried' | 'flying';
  infectedAt: number;
  attackT: number;
  roll: THREE.Vector3 | null;
}

/**
 * 抓手一次出手：out = 从手上飞出去，grip = 到了停一下（抓：爪子合拢夹住蛋；送：爪子张开放下蛋），back = 收回来。
 * grab：张着爪出去、夹着蛋回来（蛋一直挂在爪子上）；throw：夹着蛋出去、放下后张着爪回来。
 */
interface ClawShot {
  mode: 'grab' | 'throw';
  phase: 'out' | 'grip' | 'back';
  t: number;
  from: THREE.Vector3;
  to: THREE.Vector3;
  egg: Egg | null;
}

interface Strike {
  pos: THREE.Vector3;
  at: number;
  warn: THREE.Group;
}

interface DarkGroup {
  id: number;
  members: Mob[];
  formed: boolean;
  spin: number;
}

export type Outcome = { win: boolean; reason: string };

export class Ch2Game {
  readonly N = CH2.grid;
  private walls = new Int16Array(CH2.grid * CH2.grid).fill(-1);
  private wallObj = new Map<number, THREE.Object3D>();
  private shelterRing: number[] = [];
  private shelterCells = new Set<number>();
  private closed = false;
  private hut: THREE.Group | null = null;
  private hutMats: THREE.Material[] = [];
  private hutAlpha = 1;
  private sign: THREE.Sprite | null = null;
  private scorch: { m: THREE.Mesh; t: number }[] = [];
  readonly mobs: Mob[] = [];
  private eggs: Egg[] = [];
  private strikes: Strike[] = [];
  private groups: DarkGroup[] = [];
  private groupSeq = 0;
  private reformAt = 0;
  private bolts: { m: THREE.Object3D; t: number; life: number; light?: THREE.PointLight }[] = [];
  private clawG = new THREE.Group();
  private clawMixer: THREE.AnimationMixer;
  private clawActs: Record<string, THREE.AnimationAction>;
  private clawOpen = true;
  /** 长按抓手键：正在瞄准；瞄的是什么（奶蛋 / 庇护所 / 扔出去的落点） */
  aiming = false;
  private aim: { kind: 'egg'; egg: Egg } | null = null;
  private aimFrame = new THREE.Group();
  private aimBars: THREE.Mesh[] = [];
  private shelterMin = new THREE.Vector2();
  private shelterMax = new THREE.Vector2();
  private ropeG = new THREE.Group();
  private shot: ClawShot | null = null;

  private carry: Egg | null = null;
  private laying: { m: Mob; at: number }[] = [];
  private fx: Fx;
  private cfx: CharFx;
  private scales = new Map<Rig, number>();
  private lifts = new Map<Rig, number>();
  t = 0;
  spin = 0;
  ended = false;
  outcome: Outcome | null = null;
  private nextWave: number = C.thunder.firstAt;
  private nextBuddy: number = C.buddies.respawnEvery;
  private grabReadyAt = 0;
  private hurtSfxAt = 0;
  onToast?: (text: string, ms?: number) => void;
  /** 天雷落下（画面闪一下） */
  onStrike?: () => void;
  onEnd?: (o: Outcome, saved: number) => void;

  constructor(
    private scene: THREE.Scene,
    private M: Ch2Models,
    private groundY: (x: number, z: number) => number,
    readonly walkR: number,
  ) {
    this.fx = new Fx(scene);
    this.cfx = new CharFx(scene);
    // 抓手：原点放在抓手顶上（绳子接在这里）
    const claw = M.claw.scene;
    claw.position.y = -CH2.clawH;
    claw.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) (o.castShadow = true), (o.frustumCulled = false);
    });
    this.clawG.add(claw);
    this.clawMixer = new THREE.AnimationMixer(claw);
    this.clawActs = Object.fromEntries(M.claw.animations.map((c) => [c.name, this.clawMixer.clipAction(c)]));
    this.clawActs.Open?.play();
    // 瞄准框：地上一个黄色的方框（四根细条），大小按瞄的东西变
    const barMat = new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, depthWrite: false });
    for (let i = 0; i < 4; i++) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(1, 0.04, 1), barMat);
      this.aimBars.push(b);
      this.aimFrame.add(b);
    }
    this.aimFrame.visible = false;
    scene.add(this.aimFrame);
    // 绳子：转到沿 z 方向，挂在一个组里，每帧把组的 z 方向对准抓手、按距离拉长
    const rope = M.rope.clone(true);
    const rb = new THREE.Box3().setFromObject(rope);
    rope.position.y -= (rb.max.y - rb.min.y) / 2;
    const axis = new THREE.Group();
    axis.rotation.y = Math.PI / 2;
    axis.add(rope);
    this.ropeG.add(axis);
    this.clawG.visible = this.ropeG.visible = false;
    scene.add(this.clawG, this.ropeG);
  }

  get player() {
    return this.mobs[0];
  }

  // ───────── 格子、庇护所 ─────────

  cellOf(x: number, z: number) {
    const i = Math.floor(x / CH2.cell + this.N / 2);
    const j = Math.floor(z / CH2.cell + this.N / 2);
    if (i < 0 || j < 0 || i >= this.N || j >= this.N) return -1;
    return j * this.N + i;
  }
  cellCenter(k: number) {
    const x = ((k % this.N) - this.N / 2 + 0.5) * CH2.cell;
    const z = (Math.floor(k / this.N) - this.N / 2 + 0.5) * CH2.cell;
    return new THREE.Vector3(x, this.groundY(x, z), z);
  }

  /** 以 (cx, cz) 为中心的庇护所：一圈墙的格子、里面的格子 */
  private shelterLayout(cx: number, cz: number) {
    const { w, h } = CH2.shelter;
    const k0 = this.cellOf(cx, cz);
    const i0 = (k0 % this.N) - Math.floor(w / 2) - 1;
    const j0 = Math.floor(k0 / this.N) - Math.floor(h / 2) - 1;
    const ring: number[] = [];
    const inner: number[] = [];
    for (let j = 0; j <= h + 1; j++)
      for (let i = 0; i <= w + 1; i++) {
        const k = (j0 + j) * this.N + i0 + i;
        if (i === 0 || j === 0 || i === w + 1 || j === h + 1) ring.push(k);
        else inner.push(k);
      }
    return { ring, inner };
  }

  /** 放得下吗：整个庇护所都在场地里 */
  private canPlace(cx: number, cz: number) {
    if (this.cellOf(cx, cz) < 0) return false;
    return this.shelterLayout(cx, cz).ring.every((k) => {
      const c = this.cellCenter(k);
      return k >= 0 && Math.hypot(c.x, c.z) < this.walkR - 0.6;
    });
  }

  /** 第一关的庇护所跟过来了：在 (cx, cz) 砌一圈闭合的墙，盖上稻草小屋 */
  placeShelter(cx: number, cz: number) {
    const { ring, inner } = this.shelterLayout(cx, cz);
    inner.forEach((k) => this.shelterCells.add(k));
    for (const k of ring) {
      this.shelterRing.push(k);
      this.walls[k] = 0;
      const b = this.M.brick.clone(true);
      const bb = new THREE.Box3().setFromObject(b).getSize(new THREE.Vector3());
      b.scale.multiply(new THREE.Vector3((CH2.cell * 0.96) / bb.x, 0.4 / bb.y, (CH2.cell * 0.96) / bb.z));
      const g = new THREE.Group();
      g.add(b);
      g.position.copy(this.cellCenter(k));
      this.scene.add(g);
      this.wallObj.set(k, g);
    }
    this.shelterMin.set(Infinity, Infinity);
    this.shelterMax.set(-Infinity, -Infinity);
    for (const k of ring) {
      const c = this.cellCenter(k);
      this.shelterMin.min(new THREE.Vector2(c.x - CH2.cell / 2, c.z - CH2.cell / 2));
      this.shelterMax.max(new THREE.Vector2(c.x + CH2.cell / 2, c.z + CH2.cell / 2));
    }
    this.refreshShelter();
    this.placing = false;
    if (this.ghost) this.scene.remove(this.ghost);
  }

  // ───────── 开局：先放庇护所 ─────────

  /** 开局放庇护所的阶段：只能走动，面前有一个绿色的预览（放不下是红色），按「放下庇护所」 */
  placing = true;
  private ghost: THREE.Group | null = null;
  private ghostAt = new THREE.Vector3();
  private ghostOk = false;

  private updatePlacing(dt: number, move: THREE.Vector3) {
    const p = this.player;
    this.walk(p, move, CH2.speed, dt);
    const yaw = p.root.rotation.y;
    const want = p.root.position.clone().add(new THREE.Vector3(Math.sin(yaw) * 2.6, 0, Math.cos(yaw) * 2.6));
    const k = this.cellOf(want.x, want.z);
    if (k >= 0) this.ghostAt.copy(this.cellCenter(k));
    this.ghostOk = this.canPlace(this.ghostAt.x, this.ghostAt.z);
    if (!this.ghost) {
      this.ghost = new THREE.Group();
      this.scene.add(this.ghost);
    }
    const { ring } = this.shelterLayout(this.ghostAt.x, this.ghostAt.z);
    const mat = new THREE.MeshBasicMaterial({ color: this.ghostOk ? 0x7dff9a : 0xff7a6a, transparent: true, opacity: 0.35 + Math.sin(this.t * 6) * 0.1, depthWrite: false });
    this.ghost.children.forEach((c) => ((c as THREE.Mesh).material as THREE.Material).dispose());
    this.ghost.clear();
    for (const r of ring) {
      if (r < 0) continue;
      const b = new THREE.Mesh(this.ghostBox, mat);
      b.position.copy(this.cellCenter(r)).add(new THREE.Vector3(0, 0.2, 0));
      this.ghost.add(b);
    }
    for (const m of this.mobs) this.updateMob(m, dt);
  }
  private ghostBox = new THREE.BoxGeometry(CH2.cell * 0.96, 0.4, CH2.cell * 0.96);

  /** 墙少了一块就不再闭合：小屋消失，露出剩下的砖 */
  private refreshShelter() {
    const wasClosed = this.closed;
    this.closed = this.shelterRing.every((k) => this.walls[k] === 0);
    for (const o of this.wallObj.values()) o.visible = !this.closed;
    if (this.closed && !this.hut) {
      const min = new THREE.Vector2(Infinity, Infinity);
      const max = new THREE.Vector2(-Infinity, -Infinity);
      for (const k of this.shelterRing) {
        const c = this.cellCenter(k);
        min.min(new THREE.Vector2(c.x - CH2.cell / 2, c.z - CH2.cell / 2));
        max.max(new THREE.Vector2(c.x + CH2.cell / 2, c.z + CH2.cell / 2));
      }
      const size = max.clone().sub(min);
      const mid = min.clone().add(max).multiplyScalar(0.5);
      const hut = this.M.hut.clone(true);
      this.hutMats = [];
      hut.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          m.material = (m.material as THREE.Material).clone();
          this.hutMats.push(m.material);
        }
      });
      const hb = new THREE.Box3().setFromObject(hut).getSize(new THREE.Vector3());
      const sx = size.x / hb.x;
      const sz = size.y / hb.z;
      const sy = THREE.MathUtils.clamp(Math.sqrt(sx * sz), Math.min(sx, sz), Math.min(sx, sz) * 1.4);
      hut.scale.multiply(new THREE.Vector3(sx, sy, sz));
      this.hut = new THREE.Group();
      this.hut.add(hut);
      this.hut.position.set(mid.x, this.groundY(mid.x, mid.y), mid.y);
      this.scene.add(this.hut);
      this.sign = textSprite('你的庇护所', '#ffe066', 0.36);
      this.sign.position.set(mid.x, this.hut.position.y + hb.y * sy + 0.5, mid.y);
      this.scene.add(this.sign);
    }
    if (!this.closed && this.hut) {
      this.scene.remove(this.hut);
      if (this.sign) this.scene.remove(this.sign);
      this.hut = null;
      this.sign = null;
      if (wasClosed) this.onToast?.('庇护所被炸开了！躲在里面不再安全');
    }
  }

  /** 这个位置在不在你闭合的庇护所里（安全区） */
  safe(p: THREE.Vector3) {
    return this.closed && this.shelterCells.has(this.cellOf(p.x, p.z));
  }

  /** 墙挡谁：你和手拉手的同伴能穿过自己庇护所的墙，其他人都挡 */
  private collide(m: Mob, p: THREE.Vector3, r: number) {
    if (m.kind === 'player' || (m.kind === 'buddy' && m.joined)) return;
    const k0 = this.cellOf(p.x, p.z);
    if (k0 < 0) return;
    for (const dj of [-1, 0, 1])
      for (const di of [-1, 0, 1]) {
        const k = k0 + dj * this.N + di;
        if (k < 0 || k >= this.N * this.N || this.walls[k] === -1) continue;
        const c = this.cellCenter(k);
        const h = CH2.cell / 2;
        const nx = THREE.MathUtils.clamp(p.x, c.x - h, c.x + h);
        const nz = THREE.MathUtils.clamp(p.z, c.z - h, c.z + h);
        const dx = p.x - nx;
        const dz = p.z - nz;
        const d = Math.hypot(dx, dz);
        if (d < r) {
          if (d < 1e-4) p.x += r;
          else {
            p.x = nx + (dx / d) * r;
            p.z = nz + (dz / d) * r;
          }
        }
      }
  }

  // ───────── 角色 ─────────

  private makeModel(rig: Rig, h: number) {
    const model = SkeletonUtils.clone(rig.scene);
    if (!this.scales.has(rig)) {
      const b = new THREE.Box3().setFromObject(rig.scene);
      this.scales.set(rig, h / (b.max.y - b.min.y));
    }
    model.scale.setScalar(this.scales.get(rig)!);
    // Blender 导出的角色原点在身体中间：往上挪，让脚底正好踩在地面上（不然下半身陷进地里）
    if (!this.lifts.has(rig)) {
      const b = new THREE.Box3().setFromObject(rig.scene);
      this.lifts.set(rig, -b.min.y * this.scales.get(rig)!);
    }
    model.position.y = this.lifts.get(rig)!;
    model.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = true;
        o.frustumCulled = false;
      }
    });
    const mixer = new THREE.AnimationMixer(model);
    const acts = Object.fromEntries(rig.animations.map((c) => [c.name, mixer.clipAction(c)]));
    return { model, mixer, acts };
  }

  spawn(kind: Kind, at: THREE.Vector3) {
    const rig = kind === 'chicken' ? this.M.chicken : kind === 'darkFrog' ? this.M.frogletDark : this.M.froglet;
    const { model, mixer, acts } = this.makeModel(rig, kind === 'chicken' ? CH2.chickenH : CH2.frogH);
    const root = new THREE.Group();
    root.add(model);
    root.position.set(at.x, this.groundY(at.x, at.z), at.z);
    root.rotation.y = Math.random() * Math.PI * 2;
    this.scene.add(root);
    const m: Mob = {
      id: this.mobs.length,
      kind,
      root,
      model,
      mixer,
      acts,
      cur: '',
      onceUntil: 0,
      vel: new THREE.Vector3(),
      joined: false,
      hits: 0,
      attackT: 0,
      thunderHit: false,
      lastLay: -Math.random() * C.chickens.layEvery,
      thinkAt: 0,
      wander: new THREE.Vector3(),
      fly: null,
      hitCdUntil: 0,
      gone: false,
      deadAt: -1,
      group: -1,
      turning: false,
      inShelter: false,
    };
    if (kind === 'player') {
      // 自己头上顶着名字
      const tag = textSprite(TX.names.player, '#ffe066', 0.34);
      tag.position.y = CH2.frogH + 0.04;
      root.add(tag);
    }
    this.mobs.push(m);
    this.play(m, 'Idle');
    m.mixer.update(Math.random() * 2);
    return m;
  }

  /** 播动作：循环的直接切（淡入淡出）；once = 播一遍停在最后（下蛋、夭折） */
  private play(m: Mob, name: string, once = false, fade = 0.2) {
    if (m.cur === name) return;
    const next = m.acts[name] ?? m.acts.Idle;
    if (!next) return;
    const prev = m.acts[m.cur];
    next.reset();
    if (once) {
      next.setLoop(THREE.LoopOnce, 1);
      next.clampWhenFinished = true;
    } else next.setLoop(THREE.LoopRepeat, Infinity);
    next.fadeIn(fade).play();
    prev?.fadeOut(fade);
    m.cur = name;
  }

  /** 把同伴换成阴暗小奶蛙：紫烟包住，换模型 */
  private infectBuddy(m: Mob) {
    m.kind = 'darkFrog';
    m.joined = false;
    m.turning = true;
    m.attackT = 0;
    this.cfx.darken(m.root, CH2.frogH, () => {
      m.mixer.stopAllAction();
      m.root.remove(m.model);
      const { model, mixer, acts } = this.makeModel(this.M.frogletDark, CH2.frogH);
      m.model = model;
      m.mixer = mixer;
      m.acts = acts;
      m.cur = '';
      m.root.add(model);
      m.turning = false;
      this.play(m, 'Idle');
    });
  }

  // ───────── 开局 ─────────

  randomSpot(minFromPlayer = 4, edge = false) {
    const p = this.player?.root.position ?? new THREE.Vector3();
    for (let tries = 0; tries < 80; tries++) {
      const a = Math.random() * Math.PI * 2;
      const r = edge ? this.walkR - 0.8 : Math.sqrt(Math.random()) * (this.walkR - 1.5);
      const v = new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r);
      const k = this.cellOf(v.x, v.z);
      if (k >= 0 && (this.walls[k] !== -1 || this.shelterCells.has(k))) continue;
      if (v.distanceTo(new THREE.Vector3(p.x, 0, p.z)) < minFromPlayer) continue;
      return v;
    }
    return new THREE.Vector3(0, 0, -6);
  }

  start() {
    for (let i = 0; i < C.chickens.count; i++) this.spawn('chicken', this.randomSpot(7));
    for (let i = 0; i < C.buddies.count; i++) {
      let v = this.randomSpot(2.5);
      for (let k = 0; k < 20 && v.length() > 12; k++) v = this.randomSpot(2.5);
      this.spawn('buddy', v);
    }
    for (let i = 0; i < CH2.darkFrogsAtStart; i++) this.spawn('darkFrog', this.randomSpot(8));
  }

  // ───────── 玩家指令 ─────────

  private live(m: Mob) {
    return !m.gone && m.deadAt < 0 && !m.turning;
  }
  private joined() {
    return this.mobs.filter((m) => m.kind === 'buddy' && m.joined && this.live(m));
  }
  get triangle() {
    return this.joined().length >= 2;
  }
  chickensLeft() {
    return this.mobs.filter((m) => m.kind === 'chicken' && !m.gone).length;
  }

  private buddyNearby() {
    if (this.joined().length >= 2) return null;
    const p = this.player.root.position;
    let best: Mob | null = null;
    let bd: number = CH2.holdRange;
    for (const m of this.mobs) {
      if (m.kind !== 'buddy' || m.joined || !this.live(m) || m.fly) continue;
      const d = m.root.position.distanceTo(p);
      if (d < bd) (bd = d), (best = m);
    }
    return best;
  }

  private grabbable() {
    if (this.carry || this.t < this.grabReadyAt) return null;
    const p = this.player.root.position;
    let best: Egg | null = null;
    let bd: number = CH2.grabRange;
    for (const e of this.eggs) {
      if (e.state !== 'ground' || this.safe(e.obj.position)) continue;
      const d = e.obj.position.distanceTo(p);
      if (d < bd) (bd = d), (best = e);
    }
    return best;
  }

  /** 蛋键现在是什么：放下庇护所（开局）/ 抓蛋 / 放蛋 / 扔蛋（没有能抓的蛋时显示「抓蛋」但变暗） */
  label() {
    return this.placing ? TX.place.button : '抓';
  }
  /** 「抓」键现在能不能按（开局时是放下庇护所） */
  canAct() {
    if (this.placing) return true;
    if (!this.live(this.player) || this.player.fly) return false;
    return !this.shot && !this.carry && !!this.grabbable();
  }
  /** 「投」键：爪子上有蛋才能按 */
  canThrow() {
    return !this.placing && this.live(this.player) && !this.player.fly && !this.shot && !!this.carry;
  }
  /** 正在瞄 / 送蛋进庇护所：小屋变透明，看得见蛋送进去 */
  get showInside() {
    return !!this.shot && this.shotToShelter;
  }
  /** 身边有没被感染的小奶蛙：显示「拉」键 */
  canHold() {
    return !this.placing && !this.ended && this.live(this.player) && !this.player.fly && !!this.buddyNearby();
  }
  /** 按「拉」：和身边的小奶蛙手拉手 */
  hold() {
    const b = this.canHold() ? this.buddyNearby() : null;
    if (!b) return;
    b.joined = true;
    sfx.coin();
    this.onToast?.(this.triangle ? TX.toast.triangle : TX.toast.joined);
    if (this.triangle) this.cfx.sparkle(this.player.root, CH2.frogH);
  }
  /** 按住「跑」：跑得更快 */
  run = false;
  private stepT = 0;

  /** 键盘 / 测试：按一下抓手键（长按 + 松开） */
  act() {
    this.aimStart();
    this.updateAim();
    this.aimRelease();
  }

  /** 按下抓手键：开局时是「放下庇护所」；之后开始瞄准（出现黄色瞄准框） */
  aimStart() {
    const p = this.player;
    if (this.placing) {
      if (!this.ghostOk) return void this.onToast?.(TX.place.blocked, 1400);
      this.placeShelter(this.ghostAt.x, this.ghostAt.z);
      sfx.coin();
      this.onToast?.(TX.place.done);
      this.start();
      return;
    }
    if (this.ended || !this.live(p) || p.fly || this.shot || this.carry) return;
    this.aiming = true;
  }

  /**
   * 按「投」：没有瞄准框。
   *   健康的蛋：离庇护所够近 → 庇护所变透明，蛋送进去；不够近 → 放到前面的地上。
   *   暗蛋（炸弹）：扔向附近最近的阴暗生物（空投炸弹），没有就往前扔远。
   */
  throwEgg() {
    const p = this.player;
    if (this.ended || !this.live(p) || p.fly || this.shot || !this.carry) return;
    const e = this.carry;
    const pos = p.root.position;
    const yaw = p.root.rotation.y;
    const ahead = (d: number) => {
      const v = pos.clone().add(new THREE.Vector3(Math.sin(yaw) * d, 0, Math.cos(yaw) * d));
      if (v.length() > this.walkR - 0.5) v.setLength(this.walkR - 0.5);
      return v;
    };
    let to: THREE.Vector3;
    let toShelter = false;
    if (e.infectedAt < 0) {
      const mid = this.shelterMin.clone().add(this.shelterMax).multiplyScalar(0.5);
      const spot = this.closed && Math.hypot(mid.x - pos.x, mid.y - pos.z) <= CH2.grabRange + 1 ? this.freeSpot() : null;
      const near = this.closed && Math.hypot(mid.x - pos.x, mid.y - pos.z) <= CH2.grabRange + 1;
      if (near && !spot) this.onToast?.('庇护所满了，放不下更多奶蛋', 1500);
      to = spot ?? ahead(CH2.throwDist);
      toShelter = !!spot;
    } else {
      let best: Mob | null = null;
      let bd = CH2.bombRange;
      for (const m of this.mobs) {
        if ((m.kind !== 'chicken' && m.kind !== 'darkFrog') || !this.live(m) || m.fly) continue;
        const d = m.root.position.distanceTo(pos);
        if (d < bd) (bd = d), (best = m);
      }
      to = best ? best.root.position.clone() : ahead(CH2.throwDist * 1.6);
    }
    this.carry = null;
    e.state = 'flying';
    to.y = this.groundY(to.x, to.z);
    this.shot = { mode: 'throw', phase: 'out', t: 0, from: this.clawHold(), to: to.add(new THREE.Vector3(0, CH2.clawH + 0.14, 0)), egg: e };
    this.shotToShelter = toShelter;
    sfx.swing();
  }

  /** 瞄准：长按「抓」时，最近的奶蛋（健康的、变暗的都能抓）上出现黄色瞄准框 */
  private updateAim() {
    if (!this.aiming || this.carry) return void ((this.aim = null), (this.aimFrame.visible = false));
    const egg = this.grabbable();
    this.aim = egg ? { kind: 'egg', egg } : null;
    // 画瞄准框
    this.aimFrame.visible = !!egg;
    if (!egg) return;
    this.setAimRect(egg.obj.position.x, egg.obj.position.z, 0.8, 0.8);
    ((this.aimBars[0].material as THREE.MeshBasicMaterial).opacity = 0.65 + Math.sin(this.t * 10) * 0.3);
  }

  private setAimRect(x: number, z: number, w: number, d: number) {
    const t = 0.07;
    this.aimFrame.position.set(x, this.groundY(x, z) + 0.06, z);
    const [a, b, c, e] = this.aimBars;
    a.scale.set(w, 1, t), a.position.set(0, 0, -d / 2);
    b.scale.set(w, 1, t), b.position.set(0, 0, d / 2);
    c.scale.set(t, 1, d), c.position.set(-w / 2, 0, 0);
    e.scale.set(t, 1, d), e.position.set(w / 2, 0, 0);
  }

  /** 庇护所里没放蛋的空地方（离你最近的那一格） */
  private freeSpot() {
    if (this.shelterRoom() <= 0) return null;
    const p = this.player.root.position;
    let best: THREE.Vector3 | null = null;
    let bd = Infinity;
    for (const k of this.shelterCells) {
      const c = this.cellCenter(k);
      if (this.eggs.some((e) => e.state === 'ground' && e.obj.position.distanceTo(c) < 0.4)) continue;
      const d = c.distanceTo(p);
      if (d < bd) (bd = d), (best = c);
    }
    return best;
  }

  /** 松开抓手键：抛出绳索和爪子 */
  aimRelease() {
    if (!this.aiming) return;
    this.aiming = false;
    this.aimFrame.visible = false;
    const A = this.aim;
    this.aim = null;
    if (!A) {
      if (!this.carry && this.eggs.some((x) => x.state === 'ground' && !this.safe(x.obj.position))) this.onToast?.(TX.toast.tooFar, 1400);
      return;
    }
    A.egg.state = 'flying';
    A.egg.roll = null;
    this.grabReadyAt = this.t + C.grab.cooldown;
    this.shot = { mode: 'grab', phase: 'out', t: 0, from: this.clawHold(), to: A.egg.obj.position.clone().add(new THREE.Vector3(0, CH2.clawH + 0.14, 0)), egg: A.egg };
    sfx.swing();
  }
  private shotToShelter = false;

  // ───────── 每帧 ─────────

  update(dt: number, move: THREE.Vector3) {
    if (this.ended) {
      for (const m of this.mobs) m.mixer.update(dt);
      this.cfx.update(dt);
      this.fx.update(dt);
      return;
    }
    if (this.placing) {
      this.updatePlacing(dt, move);
      this.cfx.update(dt);
      return;
    }
    this.t += dt;
    const p = this.player;
    const speed = (this.run ? CH2.runSpeed : CH2.speed) * (this.triangle ? 0.85 : 1);
    if (this.live(p) && !p.fly) this.walk(p, move, speed, dt);
    // 脚步声：走路慢一点、跑步快一点
    const ps = p.vel.length();
    this.stepT -= dt;
    if (ps > 0.8 && !p.fly && this.stepT <= 0) {
      const running = ps > 5.5;
      this.stepT = running ? 0.22 : 0.34;
      sfx.step(running);
    }
    this.layEggs();
    this.reinforce();
    this.updateThunder();
    this.thinkAll(dt);
    this.updateTriangle(dt);
    this.updateDarkGroups(dt);
    this.updateAttacks(dt);
    this.updateAim();
    this.updateEggs(dt);
    for (const m of this.mobs) this.updateMob(m, dt);
    this.separate();
    this.guardShelter();
    this.updateHut(dt);
    this.updateBolts(dt);
    this.cfx.update(dt);
    this.fx.update(dt);
    this.checkOutcome();
  }

  private walk(m: Mob, dir: THREE.Vector3, speed: number, dt: number) {
    const amt = Math.min(1, dir.length());
    const want = amt > 0.02 ? dir.clone().setY(0).normalize().multiplyScalar(speed * amt) : new THREE.Vector3();
    m.vel.lerp(want, Math.min(1, dt * 8));
    const pos = m.root.position;
    pos.addScaledVector(m.vel, dt);
    const r = Math.hypot(pos.x, pos.z);
    if (r > this.walkR) pos.multiplyScalar(this.walkR / r);
    this.collide(m, pos, 0.32);
    pos.y = this.groundY(pos.x, pos.z);
    if (m.vel.length() > 0.25) this.turnTo(m, Math.atan2(m.vel.x, m.vel.z), dt * 10);
  }

  private turnTo(m: Mob, yaw: number, k: number) {
    const df = Math.atan2(Math.sin(yaw - m.root.rotation.y), Math.cos(yaw - m.root.rotation.y));
    m.root.rotation.y += df * Math.min(1, k);
  }

  private toward(m: Mob, target: THREE.Vector3, speed: number, dt: number, stopAt = 0) {
    const d = target.clone().sub(m.root.position).setY(0);
    const len = d.length();
    this.walk(m, len > stopAt ? d.divideScalar(Math.max(len, 1e-3)) : new THREE.Vector3(), speed, dt);
  }

  /** 电脑：同伴闲逛 / 跟着你，阴暗小奶蛙追猎物，阴暗奶鸡闲逛 */
  private thinkAll(dt: number) {
    const p = this.player;
    for (const m of this.mobs) {
      if (m.kind === 'player' || !this.live(m) || m.fly || m.group >= 0) continue;
      if (this.t < m.onceUntil) {
        m.vel.multiplyScalar(0.8);
        continue;
      }
      if (m.kind === 'buddy' && m.joined) {
        if (this.triangle) continue; // 奶三角里的位置由 updateTriangle 摆
        // 只有 1 只：跟在你身后，手拉手
        const yaw = p.root.rotation.y;
        const spot = p.root.position.clone().add(new THREE.Vector3(Math.sin(yaw + 2.2) * 0.9, 0, Math.cos(yaw + 2.2) * 0.9));
        this.toward(m, spot, CH2.buddyFollow, dt, 0.15);
        continue;
      }
      if (m.kind === 'darkFrog') {
        const prey = this.nearestPrey(m);
        if (prey) {
          this.toward(m, prey, CH2.darkFrogSpeed, dt, CH2.attackRange * 0.7);
          continue;
        }
      }
      // 闲逛：隔一会儿换个方向，偶尔停下来
      if (this.t >= m.thinkAt) {
        m.thinkAt = this.t + 1 + Math.random() * 2.2;
        const a = Math.random() * Math.PI * 2;
        m.wander.set(Math.cos(a), 0, Math.sin(a)).multiplyScalar(Math.random() < 0.7 ? 1 : 0);
        // 走到边上了就往回走
        if (m.root.position.length() > this.walkR - 2.5) m.wander.copy(m.root.position).setY(0).normalize().multiplyScalar(-1);
      }
      const sp = m.kind === 'chicken' ? CH2.chickenSpeed : m.kind === 'darkFrog' ? CH2.darkFrogSpeed * 0.6 : CH2.buddyWander;
      this.walk(m, m.wander, sp, dt);
    }
  }

  /** 阴暗小奶蛙的猎物：不在庇护所里的你、同伴、地上的健康奶蛋 */
  private nearestPrey(m: Mob) {
    let best: THREE.Vector3 | null = null;
    let bd = CH2.chaseRange;
    const consider = (v: THREE.Vector3) => {
      const d = v.distanceTo(m.root.position);
      if (d < bd) (bd = d), (best = v);
    };
    for (const o of this.mobs) if ((o.kind === 'player' || o.kind === 'buddy') && this.live(o) && !o.fly && !this.safe(o.root.position)) consider(o.root.position);
    for (const e of this.eggs) if (e.state === 'ground' && e.infectedAt < 0 && !this.safe(e.obj.position)) consider(e.obj.position);
    return best as THREE.Vector3 | null;
  }

  // ───────── 奶三角 ─────────

  private updateTriangle(dt: number) {
    const buddies = this.joined();
    if (buddies.length < 2) return;
    const p = this.player;
    this.spin += dt * CH2.triSpin;
    const c = p.root.position;
    buddies.slice(0, 2).forEach((b, k) => {
      const ang = this.spin + (k + 1) * ((Math.PI * 2) / 3);
      const to = c.clone().add(new THREE.Vector3(Math.cos(ang) * CH2.tri.radius, 0, Math.sin(ang) * CH2.tri.radius));
      b.root.position.lerp(to, Math.min(1, dt * 12));
      b.root.position.y = this.groundY(b.root.position.x, b.root.position.z);
      b.vel.set(0, 0, 0);
      b.root.rotation.y = Math.atan2(c.x - b.root.position.x, c.z - b.root.position.z);
    });
    // 撞飞靠近的阴暗生物：小奶蛙飞得远，奶鸡更重只飞一半
    for (const d of this.mobs) {
      if ((d.kind !== 'darkFrog' && d.kind !== 'chicken') || !this.live(d) || d.fly || this.t < d.hitCdUntil) continue;
      const dist = d.root.position.distanceTo(c);
      if (dist > CH2.tri.hitRange) continue;
      d.hitCdUntil = this.t + C.triangle.hitCooldown;
      if (d.group >= 0) this.breakGroup(d.group);
      const out = this.knock(d, d.root.position.clone().sub(c), d.kind === 'chicken' ? CH2.tri.pushChicken : CH2.tri.pushFrog);
      this.fx.shock(d.root.position.clone(), 0xfff2c0, 1.2);
      sfx.hit(out);
      if (out && d.kind === 'chicken') this.onToast?.(TX.toast.chickenOut(this.chickensLeft() - 1));
    }
  }

  // ───────── 阴暗奶三角 ─────────

  private updateDarkGroups(dt: number) {
    // 组队：没在队里的阴暗小奶蛙凑满 3 只（离得不太远）就组成一队（CH2.darkTriangles 关掉就不组）
    if (CH2.darkTriangles && this.t >= this.reformAt) {
      const free = this.mobs.filter((m) => m.kind === 'darkFrog' && this.live(m) && !m.fly && m.group < 0);
      if (free.length >= 3) {
        const lead = free[0];
        const near = free.slice(1).sort((a, b) => a.root.position.distanceTo(lead.root.position) - b.root.position.distanceTo(lead.root.position));
        if (near[1].root.position.distanceTo(lead.root.position) < CH2.darkTri.gather) {
          const g: DarkGroup = { id: this.groupSeq++, members: [lead, near[0], near[1]], formed: false, spin: 0 };
          g.members.forEach((m) => (m.group = g.id));
          this.groups.push(g);
        }
      }
    }
    for (const g of this.groups) {
      const [lead, ...rest] = g.members;
      const c = lead.root.position;
      if (!g.formed) {
        // 两只往队长那边走，都到了就手拉手转起来
        rest.forEach((m) => this.toward(m, c, CH2.darkFrogSpeed * 1.2, dt, 0.9));
        lead.vel.multiplyScalar(0.8);
        if (rest.every((m) => m.root.position.distanceTo(c) < 1.5)) {
          g.formed = true;
          this.onToast?.('三只阴暗小奶蛙组成了阴暗奶三角！小心被撞飞');
        }
        continue;
      }
      // 队长追最近的猎物，另外两只绕着它转
      const prey = this.nearestPrey(lead) ?? this.player.root.position;
      this.toward(lead, prey, CH2.darkFrogSpeed * 0.9, dt, 0.2);
      g.spin -= dt * CH2.triSpin;
      rest.forEach((m, k) => {
        const ang = g.spin + (k + 1) * ((Math.PI * 2) / 3);
        const to = c.clone().add(new THREE.Vector3(Math.cos(ang) * CH2.tri.radius, 0, Math.sin(ang) * CH2.tri.radius));
        m.root.position.lerp(to, Math.min(1, dt * 12));
        m.root.position.y = this.groundY(m.root.position.x, m.root.position.z);
        m.vel.set(0, 0, 0);
        m.root.rotation.y = Math.atan2(c.x - m.root.position.x, c.z - m.root.position.z);
      });
      // 撞人：你和同伴（不在庇护所里）
      for (const o of this.mobs) {
        if ((o.kind !== 'player' && o.kind !== 'buddy') || !this.live(o) || o.fly || this.t < o.hitCdUntil || this.safe(o.root.position)) continue;
        if (o.root.position.distanceTo(c) > CH2.tri.hitRange) continue;
        // 你的奶三角正好撞上：你赢，阴暗奶三角被打散
        if (o.kind === 'player' && this.triangle) continue;
        o.hitCdUntil = this.t + 1;
        o.attackT += CH2.darkTri.damage;
        const out = this.knock(o, o.root.position.clone().sub(c), CH2.darkTri.push);
        this.fx.shock(o.root.position.clone(), 0xb070ff, 1.2);
        if (o.kind === 'player') {
          sfx.hurt();
          this.onToast?.('被阴暗奶三角撞飞了！', 1400);
          if (out) this.lose(TX.result.blownAway);
        }
      }
    }
    this.groups = this.groups.filter((g) => g.members.every((m) => this.live(m) && m.kind === 'darkFrog'));
    for (const m of this.mobs) if (m.group >= 0 && !this.groups.some((g) => g.id === m.group)) m.group = -1;
  }

  private breakGroup(id: number) {
    const g = this.groups.find((x) => x.id === id);
    if (!g) return;
    const c = g.members[0].root.position.clone();
    for (const m of g.members) {
      m.group = -1;
      if (!m.fly) this.knock(m, m.root.position.clone().sub(c).add(new THREE.Vector3(Math.random() - 0.5, 0, Math.random() - 0.5)), CH2.tri.pushFrog * 0.6);
    }
    this.groups = this.groups.filter((x) => x !== g);
    this.reformAt = this.t + CH2.darkTri.reform;
    this.onToast?.('阴暗奶三角被撞散了！', 1500);
  }

  /** 把角色沿 dir 方向撞飞 dist 米；飞出场地就出局（返回 true） */
  private knock(m: Mob, dir: THREE.Vector3, dist: number) {
    dir.setY(0);
    if (dir.length() < 0.01) dir.set(Math.random() - 0.5, 0, Math.random() - 0.5);
    dir.normalize();
    const from = m.root.position.clone();
    let to = from.clone().addScaledVector(dir, dist);
    const out = Math.hypot(to.x, to.z) > this.walkR;
    if (out) to = from.clone().addScaledVector(dir, dist + 4);
    m.fly = { t: 0, from, to, out };
    m.vel.set(0, 0, 0);
    m.attackT = m.kind === 'player' ? m.attackT : 0;
    if (m.kind === 'buddy' && m.joined && out) m.joined = false;
    return out;
  }

  // ───────── 阴暗生物的攻击 ─────────

  private updateAttacks(dt: number) {
    const darks = this.mobs.filter((d) => d.kind === 'darkFrog' && this.live(d) && !d.fly);
    const near = (v: THREE.Vector3) => darks.some((d) => d.root.position.distanceTo(v) <= CH2.attackRange);
    for (const m of this.mobs) {
      if ((m.kind !== 'player' && m.kind !== 'buddy') || !this.live(m)) continue;
      if (!m.fly && !this.safe(m.root.position) && near(m.root.position)) {
        m.attackT += dt;
        if (m.kind === 'player' && this.t >= this.hurtSfxAt) {
          this.hurtSfxAt = this.t + 0.6;
          sfx.hurt();
        }
        if (m.kind === 'buddy' && m.attackT >= C.dark.frogDie) this.die(m, TX.toast.buddyDied);
      } else if (!m.fly && m.kind !== 'player') m.attackT = 0;
      else if (m.kind === 'player' && !m.fly && !near(m.root.position)) m.attackT = Math.max(0, m.attackT - dt * 3);
    }
    for (const e of this.eggs) {
      if (e.state !== 'ground' || e.infectedAt >= 0) continue;
      if (!this.safe(e.obj.position) && near(e.obj.position)) {
        e.attackT += dt;
        if (e.attackT >= C.dark.eggInfect) this.infectEgg(e);
      } else e.attackT = 0;
    }
  }

  private die(m: Mob, toast?: string) {
    m.deadAt = this.t;
    m.joined = false;
    m.vel.set(0, 0, 0);
    this.play(m, 'Die', true);
    if (toast) this.onToast?.(toast);
  }

  // ───────── 奶鸡下蛋 ─────────

  private layEggs() {
    for (const m of this.mobs) {
      if (this.t > C.chickens.layUntil + 0.01) break;
      if (m.kind !== 'chicken' || !this.live(m) || m.fly || m.thunderHit) continue;
      if (this.t - m.lastLay < C.chickens.layEvery) continue;
      m.lastLay = this.t;
      m.onceUntil = this.t + 1.2;
      m.vel.set(0, 0, 0);
      this.play(m, 'Lay', true);
      // 下蛋动作播到一半（屁股抬起来时），蛋从身后滚出来
      this.laying.push({ m, at: this.t + 0.6 });
    }
    for (const l of this.laying.filter((x) => this.t >= x.at)) {
      if (!this.live(l.m)) continue;
      const yaw = l.m.root.rotation.y;
      const back = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
      const e = this.makeEgg(l.m.root.position.clone().addScaledVector(back, 0.3));
      e.roll = e.obj.position.clone().addScaledVector(back, 0.5);
    }
    this.laying = this.laying.filter((x) => this.t < x.at);
  }

  private makeEgg(at: THREE.Vector3) {
    const obj = new THREE.Group();
    const inner = this.M.egg.clone(true);
    const mats: THREE.MeshStandardMaterial[] = [];
    inner.traverse((o) => {
      const mm = o as THREE.Mesh;
      if (mm.isMesh) {
        mm.material = (mm.material as THREE.MeshStandardMaterial).clone();
        mats.push(mm.material as THREE.MeshStandardMaterial);
        mm.castShadow = true;
      }
    });
    obj.add(inner);
    obj.position.set(at.x, this.groundY(at.x, at.z), at.z);
    obj.rotation.y = Math.random() * Math.PI * 2;
    this.scene.add(obj);
    const e: Egg = { obj, mats, state: 'ground', infectedAt: -1, attackT: 0, roll: null };
    this.eggs.push(e);
    return e;
  }

  private infectEgg(e: Egg) {
    if (e.infectedAt >= 0) return;
    e.infectedAt = this.t;
    for (const m of e.mats) {
      m.color.setHex(0x9a5cff);
      m.emissive.setHex(0x6a1fd0);
    }
    if (e.obj.position.distanceTo(this.player.root.position) < 8) this.onToast?.(TX.toast.eggInfected, 1400);
  }

  /** 你手上（头顶）的位置：绳子从这里出去 */
  private hands() {
    return this.player.root.position.clone().add(new THREE.Vector3(0, CH2.frogH + 0.1, 0));
  }
  /** 抓手平时（夹着蛋时）挂在你头顶上方这里（抓手顶部的位置） */
  private clawHold() {
    return this.hands().add(new THREE.Vector3(0, CH2.clawH + CH2.eggH + 0.35, 0));
  }

  private updateEggs(dt: number) {
    this.updateClaw(dt);
    for (const e of this.eggs) {
      if (e.roll && e.state === 'ground') {
        // 刚下的蛋往后滚一小段
        e.obj.position.lerp(e.roll, Math.min(1, dt * 4));
        e.obj.position.y = this.groundY(e.obj.position.x, e.obj.position.z);
        e.obj.rotation.x += dt * 6;
        if (e.obj.position.distanceTo(e.roll) < 0.05) (e.roll = null), (e.obj.rotation.x = 0);
      }
      // 感染的蛋：越来越快地一闪一闪、抖动，3 秒后爆炸
      if (e.infectedAt >= 0) {
        const left = e.infectedAt + C.egg.bombAfter - this.t;
        const k = 1 - left / C.egg.bombAfter;
        const blink = Math.sin(this.t * (8 + k * 30)) * 0.5 + 0.5;
        for (const m of e.mats) m.emissiveIntensity = 0.3 + blink * (0.6 + k);
        e.obj.children[0].position.x = (Math.random() - 0.5) * 0.04 * k;
        if (left <= 0) this.explode(e);
      }
    }
  }

  private setClaw(open: boolean) {
    if (open === this.clawOpen) return;
    this.clawOpen = open;
    const [a, b] = open ? [this.clawActs.Closed, this.clawActs.Open] : [this.clawActs.Open, this.clawActs.Closed];
    b?.reset().fadeIn(0.12).play();
    a?.fadeOut(0.12);
  }

  /**
   * 抓手：张着爪飞出去 → 到了合拢夹住蛋 → 连蛋一起拉回来，挂在你头顶；
   * 送蛋：夹着蛋飞出去 → 到了张开放下蛋 → 空爪收回来。绳子从你手上连到抓手顶上。
   */
  private updateClaw(dt: number) {
    this.clawMixer.update(dt);
    const s = this.shot;
    const hold = this.clawHold();
    const holding = !s && !!this.carry;
    this.clawG.visible = this.ropeG.visible = !!s || holding;
    if (!s && !holding) return;
    let pos: THREE.Vector3;
    let attached = holding;
    if (s) {
      s.t += dt;
      const dist = s.from.distanceTo(s.to);
      const dur = s.phase === 'grip' ? 0.16 : CH2.clawOut + dist * 0.04;
      const f = Math.min(1, s.t / dur);
      const e = f * f * (3 - 2 * f);
      if (s.phase === 'out') pos = s.from.clone().lerp(s.to, e).add(new THREE.Vector3(0, Math.sin(f * Math.PI) * 0.6, 0));
      else if (s.phase === 'grip') pos = s.to.clone();
      else pos = s.to.clone().lerp(hold, e).add(new THREE.Vector3(0, Math.sin(f * Math.PI) * 0.4, 0));
      const grabbing = s.mode === 'grab';
      // 爪子：抓的时候出去张开、到了合拢；送的时候出去合拢、到了张开
      this.setClaw(grabbing ? s.phase === 'out' : s.phase !== 'out');
      attached = grabbing ? s.phase !== 'out' && (s.phase === 'back' || s.t > 0.08) : s.phase === 'out';
      if (f >= 1) {
        if (s.phase === 'out') {
          s.phase = 'grip';
          if (grabbing) sfx.coin();
        } else if (s.phase === 'grip') {
          if (!grabbing && s.egg) {
            // 松开：蛋落在地上
            const egg = s.egg;
            egg.state = 'ground';
            egg.obj.position.set(s.to.x, this.groundY(s.to.x, s.to.z), s.to.z);
            sfx.pop();
            if (this.safe(egg.obj.position) && egg.infectedAt < 0) this.onToast?.(`奶蛋送进庇护所了！已救下 ${this.savedEggs()} 颗`, 1500);
            s.egg = null;
          }
          s.phase = 'back';
          s.from = s.to.clone();
        } else {
          if (grabbing && s.egg) {
            s.egg.state = 'carried';
            this.carry = s.egg;
          }
          this.shot = null;
          this.shotToShelter = false;
        }
        s.t = 0;
      }
    } else {
      this.setClaw(false);
      pos = this.clawG.position.clone().lerp(hold, Math.min(1, dt * 14));
    }
    this.clawG.position.copy(pos);
    const hands = this.hands();
    this.clawG.rotation.y = this.player.root.rotation.y;
    // 爪子上的蛋
    const egg = s ? s.egg : this.carry;
    if (egg && attached) {
      egg.obj.position.copy(pos).add(new THREE.Vector3(0, -CH2.clawH - 0.14 - CH2.eggH * 0.5 + 0.1, 0));
      egg.obj.rotation.y = this.clawG.rotation.y;
    }
    // 绳子
    const len = pos.distanceTo(hands);
    this.ropeG.position.copy(hands).add(pos).multiplyScalar(0.5);
    this.ropeG.lookAt(pos);
    this.ropeG.scale.set(0.6, 0.6, Math.max(0.01, len));
  }

  savedEggs() {
    return this.eggs.filter((e) => e.state === 'ground' && e.infectedAt < 0 && this.safe(e.obj.position)).length;
  }

  /** 爆炸：范围内的人被炸飞，庇护所的墙被炸毁（焦土），其他奶蛋也炸没了 */
  private explode(e: Egg) {
    const c = e.obj.position.clone();
    if (this.carry === e) this.carry = null;
    if (this.shot?.egg === e) this.shot.egg = null;
    this.removeEgg(e);
    const R = CH2.blast.radius;
    this.fx.flash(c.clone().add(new THREE.Vector3(0, 0.5, 0)), 0xd8a0ff);
    this.fx.burst(c.clone().add(new THREE.Vector3(0, 0.3, 0)), 0x9a5cff, 22, 6, 0.1);
    this.fx.shock(c.clone(), 0xc89bff, R * 1.3);
    this.cfx.powder(c.clone(), true);
    if (c.distanceTo(this.player.root.position) < 16) {
      sfx.boom();
      this.onToast?.(TX.toast.bomb, 1500);
    }
    let broke = false;
    for (const k of [...this.wallObj.keys()]) {
      if (this.cellCenter(k).distanceTo(c) > R + 0.2) continue;
      this.walls[k] = -1;
      this.scene.remove(this.wallObj.get(k)!);
      this.wallObj.delete(k);
      this.addScorch(this.cellCenter(k), 0.5);
      broke = true;
    }
    if (broke) this.refreshShelter();
    for (const o of [...this.eggs]) if (o !== e && o.state === 'ground' && o.obj.position.distanceTo(c) < R) this.removeEgg(o);
    for (const m of this.mobs) {
      if (!this.live(m) || m.fly || m.root.position.distanceTo(c) > R) continue;
      if (m.group >= 0) this.breakGroup(m.group);
      const out = this.knock(m, m.root.position.clone().sub(c), CH2.blast.push);
      if (out && m.kind === 'player') this.lose(TX.result.blownAway);
      if (out && m.kind === 'chicken') this.onToast?.(TX.toast.chickenOut(this.chickensLeft() - 1));
    }
  }

  private removeEgg(e: Egg) {
    this.scene.remove(e.obj);
    this.eggs = this.eggs.filter((x) => x !== e);
  }

  // ───────── 天雷 ─────────

  get thunderIn() {
    return this.strikes.length ? 0 : Math.max(0, Math.ceil(this.nextWave - this.t));
  }

  private updateThunder() {
    const T = C.thunder;
    if (this.t >= this.nextWave) {
      this.nextWave += T.interval;
      const p = this.player.root.position;
      for (let k = 0; k < T.perWave; k++) {
        const aimed = Math.random() < T.aimedChance;
        const pos = aimed
          ? p.clone().add(new THREE.Vector3((Math.random() - 0.5) * 2 * CH2.thunderAim, 0, (Math.random() - 0.5) * 2 * CH2.thunderAim))
          : this.randomSpot(0);
        if (pos.length() > this.walkR) pos.setLength(this.walkR - 1);
        pos.y = this.groundY(pos.x, pos.z);
        this.strikes.push({ pos, at: this.t + CH2.thunderWarn, warn: this.makeWarn(pos) });
      }
      this.onToast?.(TX.toast.thunderComing);
    }
    for (const s of this.strikes) {
      // 预警圈：越接近落下闪得越快
      const k = 1 - (s.at - this.t) / CH2.thunderWarn;
      const blink = Math.sin(this.t * (8 + k * 25));
      (((s.warn.children[0].children[0] as THREE.Mesh).material) as THREE.MeshBasicMaterial).opacity = 0.7 + blink * 0.3;
      ((s.warn.children[1] as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 0.15 + k * 0.2 + blink * 0.08;
      s.warn.scale.setScalar(1.15 - k * 0.15);
    }
    const due = this.strikes.filter((s) => this.t >= s.at);
    this.strikes = this.strikes.filter((s) => this.t < s.at);
    for (const s of due) {
      this.scene.remove(s.warn);
      this.strike(s.pos);
    }
  }

  /** 天雷预警：落点上一个方框（和 2D 版一样标出会劈到的范围）+ 半透明的底，越接近落下闪得越快 */
  private makeWarn(pos: THREE.Vector3) {
    const R = CH2.thunderR;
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
    // 画面：一道闪电从天上劈下来 + 一团亮光 + 地上留一块焦黑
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
    this.fx.burst(pos.clone().add(new THREE.Vector3(0, 0.2, 0)), 0xd8c0ff, 10, 4, 0.06);
    this.addScorch(pos, CH2.thunderR * 0.7);
    if (pos.distanceTo(this.player.root.position) < 18) sfx.thunder();
    this.onStrike?.();
    // 劈中：不在闭合庇护所里的都算
    const R = CH2.thunderR;
    for (const m of this.mobs) {
      if (!this.live(m) || m.fly || m.root.position.distanceTo(pos) > R || this.safe(m.root.position)) continue;
      if (m.kind === 'player') {
        m.hits++;
        this.cfx.thunder(m.root, CH2.frogH).stop();
        this.onToast?.(TX.toast.youHit(m.hits, C.thunder.hitsToDie));
        sfx.hurt();
      } else if (m.kind === 'buddy') {
        this.infectBuddy(m);
        this.onToast?.(TX.toast.buddyInfected);
      } else if (m.kind === 'chicken') {
        m.thunderHit = true;
        m.onceUntil = this.t + 0.8;
        this.play(m, 'Thunder');
      }
    }
    for (const e of this.eggs) if (e.state === 'ground' && e.obj.position.distanceTo(pos) <= R && !this.safe(e.obj.position)) this.infectEgg(e);
    if (this.carry && this.player.root.position.distanceTo(pos) <= R && !this.safe(this.player.root.position)) this.infectEgg(this.carry);
  }

  private addScorch(pos: THREE.Vector3, r: number) {
    const m = new THREE.Mesh(new THREE.CircleGeometry(r, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x1a1020, transparent: true, opacity: 0.6, depthWrite: false }));
    m.position.copy(pos).setY(this.groundY(pos.x, pos.z) + 0.03);
    this.scene.add(m);
    this.scorch.push({ m, t: 0 });
  }

  private updateBolts(dt: number) {
    for (const b of this.bolts) {
      b.t += dt;
      const k = b.t / b.life;
      ((b.m as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = k < 0.4 ? 1 : Math.max(0, (1 - k) / 0.6);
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

  // ───────── 补充同伴 ─────────

  private reinforce() {
    if (this.t < this.nextBuddy) return;
    this.nextBuddy = this.t + C.buddies.respawnEvery;
    const buddies = this.mobs.filter((m) => m.kind === 'buddy' && this.live(m));
    const free = buddies.filter((m) => !m.joined).length;
    if (free >= C.buddies.minFree || buddies.length >= C.buddies.maxAlive) return;
    const n = Math.min(free <= 1 ? 2 : 1, C.buddies.maxAlive - buddies.length);
    for (let k = 0; k < n; k++) {
      const m = this.spawn('buddy', this.randomSpot(6, true));
      m.wander.copy(m.root.position).setY(0).normalize().multiplyScalar(-1);
      m.thinkAt = this.t + 3;
    }
    this.onToast?.(TX.toast.buddyArrived);
  }

  // ───────── 每个角色每帧：飞、动作、消失 ─────────

  private updateMob(m: Mob, dt: number) {
    if (m.gone) return;
    m.mixer.update(dt);
    if (m.fly) {
      m.fly.t += dt;
      const f = Math.min(1, m.fly.t / CH2.flyTime);
      const pos = m.fly.from.clone().lerp(m.fly.to, f);
      pos.y = this.groundY(pos.x, pos.z) + Math.sin(f * Math.PI) * 1.6;
      if (m.fly.out) pos.y -= f * f * 3;
      m.root.position.copy(pos);
      m.root.rotation.y += dt * 12;
      this.play(m, m.kind === 'chicken' ? 'Hit' : 'Tumble', m.kind === 'chicken', 0.08);
      if (f >= 1) {
        const out = m.fly.out;
        m.fly = null;
        if (out) {
          m.gone = true;
          m.root.visible = false;
          if (m.kind === 'player') this.lose(TX.result.blownAway);
          return;
        }
        this.collide(m, m.root.position, 0.32);
        m.root.position.y = this.groundY(m.root.position.x, m.root.position.z);
      }
      return;
    }
    if (m.deadAt >= 0) {
      // 夭折：躺 2 秒后慢慢沉下去消失（你自己不消失，等结算）
      if (m.kind !== 'player' && this.t - m.deadAt > 2) {
        m.root.position.y -= dt * 0.6;
        if (this.t - m.deadAt > 3.5) {
          m.gone = true;
          this.scene.remove(m.root);
        }
      }
      return;
    }
    if (m.turning || this.t < m.onceUntil) return;
    const sp = m.vel.length();
    const inTri = (m.kind === 'player' || (m.kind === 'buddy' && m.joined)) && this.triangle;
    const inDark = m.group >= 0 && this.groups.find((g) => g.id === m.group)?.formed;
    let anim = sp > 5.5 ? 'Run' : sp > 0.25 ? 'Walk' : 'Idle';
    if (inTri || inDark) anim = 'Triangle';
    else if (m.kind === 'buddy' && m.joined && sp < 0.25) anim = 'HandHold';
    this.play(m, anim);
    // 走得慢的时候动作也放慢一点，脚步和移动对得上
    const a = m.acts[anim];
    if (a && (anim === 'Walk' || anim === 'Run')) a.timeScale = THREE.MathUtils.clamp(sp / (anim === 'Run' ? 6.5 : 2.6), 0.6, 1.7);
  }

  // ───────── 庇护所的门禁和容量 ─────────

  /** 位置在不在庇护所的占地范围里（墙也算） */
  private inShelterArea(p: THREE.Vector3, pad = 0) {
    if (!this.shelterRing.length) return false;
    return p.x > this.shelterMin.x - pad && p.x < this.shelterMax.x + pad && p.z > this.shelterMin.y - pad && p.z < this.shelterMax.y + pad;
  }
  /** 庇护所里还空着几格：总格数 − 放着的蛋 − 进来的同伴（主人不占格子） */
  shelterRoom() {
    const eggs = this.eggs.filter((e) => e.state === 'ground' && this.shelterCells.has(this.cellOf(e.obj.position.x, e.obj.position.z))).length;
    const buddies = this.mobs.filter((m) => m.inShelter && this.live(m)).length;
    return this.shelterCells.size - eggs - buddies;
  }
  /** 把角色推到庇护所外面（离哪条边近就从哪边出去） */
  private pushOut(m: Mob) {
    const p = m.root.position;
    const pad = 0.38;
    const opts = [
      [this.shelterMin.x - pad - p.x, 0],
      [this.shelterMax.x + pad - p.x, 0],
      [0, this.shelterMin.y - pad - p.z],
      [0, this.shelterMax.y + pad - p.z],
    ].sort((a, b) => Math.abs(a[0] + a[1]) - Math.abs(b[0] + b[1]));
    p.x += opts[0][0];
    p.z += opts[0][1];
    p.y = this.groundY(p.x, p.z);
  }
  private fullToastAt = 0;
  /**
   * 门禁：只有你（主人，随时能进）和手拉手的同伴能进庇护所，阴暗生物和没拉手的同伴一律挡在外面。
   * 同伴进来要占一整格：庇护所里没有空格了就进不来（提示一下）。
   */
  private guardShelter() {
    if (!this.shelterRing.length) return;
    for (const m of this.mobs) {
      if (m.kind === 'player' || !this.live(m) || m.fly) continue;
      const inside = this.inShelterArea(m.root.position, 0.3);
      if (!inside) {
        m.inShelter = false;
        continue;
      }
      if (m.kind === 'buddy' && m.joined) {
        if (m.inShelter) continue;
        if (this.shelterRoom() > 0) {
          m.inShelter = true;
          continue;
        }
        if (this.t >= this.fullToastAt) {
          this.fullToastAt = this.t + 3;
          this.onToast?.('庇护所满了，小奶蛙伙伴进不来！（每只伙伴要占一格）', 1800);
        }
      }
      m.inShelter = false;
      this.pushOut(m);
    }
  }

  private separate() {
    const live = this.mobs.filter((m) => this.live(m) && !m.fly);
    for (let i = 0; i < live.length; i++)
      for (let j = i + 1; j < live.length; j++) {
        const a = live[i];
        const b = live[j];
        // 奶三角里的不互相推（位置由转圈决定）
        if ((a.joined || a.kind === 'player') && (b.joined || b.kind === 'player') && this.triangle) continue;
        if (a.group >= 0 && a.group === b.group) continue;
        const p = a.root.position;
        const q = b.root.position;
        const d = Math.hypot(p.x - q.x, p.z - q.z);
        const min = 0.7;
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

  private updateHut(dt: number) {
    if (!this.hut) return;
    const box = new THREE.Box3().setFromObject(this.hut).expandByScalar(0.6);
    const near = box.containsPoint(this.player.root.position.clone().setY(box.min.y + 0.1));
    // 你在庇护所里面：小屋几乎完全透明、牌子藏起来，镜头不会被屋顶挡住
    const inside = this.inShelterArea(this.player.root.position, 0.2);
    this.hutAlpha += ((inside ? 0.06 : near || this.showInside ? 0.25 : 1) - this.hutAlpha) * Math.min(1, dt * 8);
    if (this.sign) this.sign.visible = !inside;
    for (const m of this.hutMats) {
      m.transparent = this.hutAlpha < 0.99;
      m.opacity = this.hutAlpha;
      m.depthWrite = this.hutAlpha > 0.99;
    }
  }

  // ───────── 胜负 ─────────

  private checkOutcome() {
    const p = this.player;
    if (this.ended) return;
    if (p.hits >= C.thunder.hitsToDie) return this.lose(TX.result.thunder);
    if (p.attackT >= C.dark.frogDie) return this.lose(TX.result.attacked);
    if (this.chickensLeft() === 0) return this.win(TX.result.cleared);
    if (this.t >= C.duration) return this.win(TX.result.survived);
  }

  private lose(reason: string) {
    if (this.ended) return;
    if (this.player.deadAt < 0 && !this.player.gone) this.die(this.player);
    this.finish({ win: false, reason });
  }
  private win(reason: string) {
    this.finish({ win: true, reason });
  }
  private finish(o: Outcome) {
    if (this.ended) return;
    this.ended = true;
    this.outcome = o;
    for (const s of this.strikes) this.scene.remove(s.warn);
    this.strikes = [];
    const saved = this.savedEggs();
    // 结算前让动作播一会儿（夭折倒地、胜利）
    setTimeout(() => this.onEnd?.(o, saved), o.win ? 600 : 1600);
  }

  // ───────── 截图 / 测试 ─────────

  /** 让两只同伴直接和你手拉手（测试奶三角） */
  demoTriangle() {
    const bs = this.mobs.filter((m) => m.kind === 'buddy').slice(0, 2);
    bs.forEach((b) => {
      b.joined = true;
      b.root.position.copy(this.player.root.position).add(new THREE.Vector3(1, 0, 0));
    });
  }
  /** 在你附近放一颗蛋 */
  demoEgg(x: number, z: number, infected = false) {
    const e = this.makeEgg(new THREE.Vector3(x, 0, z));
    if (infected) this.infectEgg(e);
  }
  /** 三只阴暗小奶蛙组队（测试阴暗奶三角） */
  demoDarkTriangle(x: number, z: number) {
    for (let i = 0; i < 3; i++) this.spawn('darkFrog', new THREE.Vector3(x + i * 0.6, 0, z));
    this.reformAt = 0;
  }
  /** 你躲进庇护所（测试门禁和容量）：full = 先把庇护所放满蛋 */
  demoHome(full: boolean) {
    const c = this.shelterMin.clone().add(this.shelterMax).multiplyScalar(0.5);
    if (full) for (const k of this.shelterCells) this.makeEgg(this.cellCenter(k));
    this.player.root.position.set(c.x, 0, c.y);
    this.demoTriangle();
    this.spawn('darkFrog', new THREE.Vector3(c.x + 0.3, 0, c.y + 0.2));
  }
  /** 马上来一波天雷 */
  demoThunder() {
    this.nextWave = this.t;
  }
}

/** 头顶牌子：浅色描边字 */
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
  sp.renderOrder = 5;
  return sp;
}
