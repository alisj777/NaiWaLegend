import * as THREE from 'three';
import { EggMotion } from './eggMotion';
import { sfx } from './fx';
import { STAGE1 } from '../config/stage1';

/**
 * 第一关 3D 玩法：你 + 2 个电脑奶蛋，4 分钟后按庇护所物资排名，3 进 2。
 *   叼：嘴巴（喙）伸长够到道具，叼回嘴边；再按一次放下（砖块放进面前的格子砌墙）。
 *   庇护所：自己的砖围成闭合的一圈 → 变成稻草小屋（按庇护所的长宽拉伸）。主人可以穿墙进出，小屋会变半透明；别人要用铁锹挖开。
 *   铁锹：对着砖块啄三下，砖块碎掉、掉出一块散砖。
 *   灵泉：定时出现，冒蓝色粒子，叼着空瓶靠近自动装满。
 *   狂风：定时来袭，先出现白色预警圈；卷走不在自己庇护所里的奶蛋（有几率卷出场外直接出局），吹散没闭合的砖墙。
 *   电脑：先围庇护所、再捡瓶子去灵泉装满；庇护所盖好后更想去抢别人，最后一分钟最凶。
 * 时间、狂风、灵泉、分数沿用 2D 版的 src/config/stage1.ts；3D 才有的数值在 CH1 里。
 */

const S1 = STAGE1;
export const CH1 = {
  /** 一个格子的边长（米），砖墙一格一块 */
  cell: 0.75,
  /** 砌好的砖墙多高（米） */
  wallH: 0.4,
  /** 格子数（正方形，居中，要盖住整个场地） */
  grid: 48,
  /** 嘴最远能伸多长（米，从奶蛋中心算） */
  reach: 2.3,
  reachTime: 0.18,
  retractTime: 0.2,
  /** 铁锹啄几下砖块碎掉 */
  digHits: 3,
  /** 走路速度（米/秒），电脑是玩家的几倍 */
  speed: 3.2,
  aiSpeed: 0.75,
  /** 道具：开局数量、每次刷新补充多少、场上上限 */
  items: {
    brick: { initial: 30, perRefresh: 10, cap: 40 },
    bottle: { initial: 9, perRefresh: 4, cap: 12 },
    shovel: { initial: 2, perRefresh: 1, cap: 3 },
  },
  /** 灵泉离多近能装满（米） */
  fillRange: 1.9,
  /** 狂风：半径、移动速度（米、米/秒），其余沿用 2D 版 */
  wind: { radius: S1.wind.radius * 1.2, drift: S1.wind.drift * 1.2 },
  ai: {
    think: S1.ai.thinkInterval,
    actDelay: 0.3,
    /** 去抢劫的概率（每次掷骰子）：还没盖好庇护所 / 盖好后 / 最后一分钟 */
    raidChance: { building: 0.05, built: 0.4, lastMinute: 0.85 },
    /** 多久掷一次骰子（秒）：平时 / 最后一分钟 */
    rollEvery: { normal: 8, lastMinute: 4 },
    /** 对手庇护所里至少几分才值得去抢：平时 / 最后一分钟 */
    raidMinScore: { normal: S1.ai.raidMinScore, lastMinute: 1 },
    /** 挖开别人的庇护所后，多少秒内优先去抢那附近的瓶子 */
    lootTime: 20,
  },
};

/** 伸嘴变形：喙的范围（占蛋高的比例）和拉伸曲线（越大越只拉喙尖） */
const BEAK = { depth: 0.1, radius: 0.1, curve: 1.6 };

type Kind = 'brick' | 'empty' | 'milk' | 'tea' | 'shovel';
const isBottle = (k: Kind) => k === 'empty' || k === 'milk' || k === 'tea';
interface Item {
  kind: Kind;
  hold: THREE.Object3D;
  carried: boolean;
}

export interface Ch1Models {
  brick: THREE.Object3D;
  empty: THREE.Object3D;
  milk: THREE.Object3D;
  tea: THREE.Object3D;
  shovel: THREE.Object3D;
  spring: THREE.Object3D;
  hut: THREE.Object3D;
}

/** 把模型底部中心挪到原点，并按最长边（或宽 / 高）缩放到 size 米 */
export function normalize(m: THREE.Object3D, size: number, by: 'max' | 'x' | 'y' = 'max') {
  const b = new THREE.Box3().setFromObject(m);
  const s = b.getSize(new THREE.Vector3());
  const k = size / (by === 'x' ? s.x : by === 'y' ? s.y : Math.max(s.x, s.y, s.z));
  m.scale.multiplyScalar(k);
  const b2 = new THREE.Box3().setFromObject(m);
  const c = b2.getCenter(new THREE.Vector3());
  m.position.sub(new THREE.Vector3(c.x, b2.min.y, c.z));
  const g = new THREE.Group();
  g.add(m);
  g.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
      const mat = (o as THREE.Mesh).material as THREE.MeshStandardMaterial;
      if (mat.metalness > 0.5 && !mat.metalnessMap) mat.metalness = 0;
    }
  });
  return g;
}

const height = (o: THREE.Object3D) => {
  const b = new THREE.Box3().setFromObject(o);
  return b.max.y - b.min.y;
};

// ───────── 贴图 ─────────

function canvasTex(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  draw(cv.getContext('2d')!);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function crackTex(level: number) {
  return canvasTex(256, 256, (c) => {
    c.strokeStyle = 'rgba(60,25,10,0.9)';
    c.lineCap = 'round';
    let seed = 11;
    const r = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const n = level === 1 ? 2 : 5;
    for (let k = 0; k < n; k++) {
      let x = 128 + (r() - 0.5) * 60;
      let y = 128 + (r() - 0.5) * 60;
      c.lineWidth = 5 - k * 0.5;
      c.beginPath();
      c.moveTo(x, y);
      const a0 = r() * Math.PI * 2;
      for (let s = 0; s < 6; s++) {
        const a = a0 + (r() - 0.5) * 1.2;
        x += Math.cos(a) * 22;
        y += Math.sin(a) * 22;
        c.lineTo(x, y);
      }
      c.stroke();
    }
  });
}
const CRACKS = [crackTex(1), crackTex(2)];

const radial = (stops: [number, string][]) =>
  canvasTex(64, 64, (c) => {
    const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    stops.forEach(([o, col]) => g.addColorStop(o, col));
    c.fillStyle = g;
    c.fillRect(0, 0, 64, 64);
  });
const dustTex = radial([[0, 'rgba(240,232,215,0.9)'], [0.6, 'rgba(220,210,190,0.45)'], [1, 'rgba(220,210,190,0)']]);
const glowTex = radial([[0, 'rgba(220,245,255,1)'], [0.35, 'rgba(110,190,255,0.7)'], [1, 'rgba(60,140,255,0)']]);
const leafTex = radial([[0, 'rgba(235,245,220,1)'], [0.5, 'rgba(200,225,180,0.6)'], [1, 'rgba(200,225,180,0)']]);

/** 龙卷风表面：一道道斜着的白色风纹 */
const windTex = (() => {
  const t = canvasTex(256, 256, (c) => {
    c.clearRect(0, 0, 256, 256);
    for (let k = 0; k < 14; k++) {
      c.strokeStyle = `rgba(255,255,255,${0.25 + Math.random() * 0.45})`;
      c.lineWidth = 3 + Math.random() * 6;
      const y = Math.random() * 256;
      c.beginPath();
      c.moveTo(0, y);
      c.bezierCurveTo(80, y - 30, 170, y + 30, 256, y - 10);
      c.stroke();
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
})();

/** 头顶名字 / 庇护所牌子：浅色描边字（和 2D 版 outlineText 一样） */
function textSprite(text: string, color = '#fffaf0', worldH = 0.32) {
  const font = 'bold 44px "PingFang SC", "Microsoft YaHei", sans-serif';
  const probe = document.createElement('canvas').getContext('2d')!;
  probe.font = font;
  const w = Math.ceil(probe.measureText(text).width) + 30;
  const tex = canvasTex(w, 64, (c) => {
    c.font = font;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineJoin = 'round';
    c.lineWidth = 10;
    c.strokeStyle = '#5a3a22';
    c.strokeText(text, w / 2, 34);
    c.fillStyle = color;
    c.fillText(text, w / 2, 34);
  });
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  sp.scale.set((worldH * w) / 64, worldH, 1);
  sp.renderOrder = 5;
  return sp;
}

// ───────── 数据 ─────────

type Action =
  | { type: 'reach'; t: number; target: THREE.Vector3; item: Item | null; wall?: number }
  | { type: 'retract'; t: number; from: THREE.Vector3 }
  | { type: 'place'; t: number; target: THREE.Vector3; item: Item; cell: number | null }
  | { type: 'peck'; t: number; cell: number; hit: boolean };

export interface Actor {
  id: number;
  name: string;
  human: boolean;
  egg: EggMotion;
  mesh: THREE.Mesh;
  basePos: Float32Array;
  beakW: Float32Array;
  mouth: THREE.Object3D;
  stretched: boolean;
  carry: Item | null;
  action: Action | null;
  vel: THREE.Vector3;
  jumpT: number;
  gone: boolean;
  fly: { t: number; from: THREE.Vector3; to: THREE.Vector3; out: boolean } | null;
  tag: THREE.Sprite;
  /** 这个奶蛋上一次啄碎砖块的位置（电脑抢劫用） */
  lastDug: THREE.Vector3 | null;
}

interface Shelter {
  owner: number;
  cells: number[];
  walls: number[];
  min: THREE.Vector2;
  max: THREE.Vector2;
  hut: THREE.Object3D;
  hutMats: THREE.Material[];
  sign: THREE.Sprite;
  alpha: number;
}

interface Gust {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  activeAt: number;
  until: number;
  hit: Set<number>;
  warn: THREE.Mesh;
  body: THREE.Group;
  leaves: THREE.Points;
}

export interface Ranking {
  actor: Actor;
  score: number;
}

// ───────── 主体 ─────────

export class Ch1Game {
  readonly N = CH1.grid;
  /** 每个格子上的墙属于谁（-1 = 没有） */
  private walls = new Int16Array(CH1.grid * CH1.grid).fill(-1);
  private wallObj = new Map<number, THREE.Object3D>();
  private wallHits = new Map<number, number>();
  private crackObj = new Map<number, THREE.Mesh>();
  private closedWalls = new Set<number>();
  /** 闭合的墙属于哪些庇护所的主人（两个庇护所可能共用一块墙） */
  private wallShelterOwners = new Map<number, Set<number>>();
  /** 每个格子是谁的庇护所里面（-1 = 不是） */
  private interior = new Int16Array(CH1.grid * CH1.grid).fill(-1);
  private shelters: Shelter[] = [];
  private items: Item[] = [];
  readonly actors: Actor[] = [];
  private ais: AI[] = [];
  private ghost: THREE.Mesh;
  private debris: { m: THREE.Object3D; v: THREE.Vector3; spin: THREE.Vector3; life: number; t: number; dust?: boolean }[] = [];
  private spring: { obj: THREE.Object3D; fill: 'milk' | 'tea'; until: number; pts: THREE.Points; light: THREE.PointLight; base: Float32Array; t0: number } | null = null;
  private gusts: Gust[] = [];
  t = 0;
  ended = false;
  /** 演示 / 截图：灵泉出现在指定位置 */
  springAt: THREE.Vector3 | null = null;
  onLabel?: (label: string) => void;
  /** 给界面的事件 */
  onEvent?: (e: 'shelter' | 'spring' | 'filled' | 'broken' | 'wind' | 'dug' | 'out' | 'brickStolen', detail?: string) => void;
  onEnd?: (ranking: Ranking[], playerOut: boolean) => void;

  constructor(
    private scene: THREE.Scene,
    private M: Ch1Models,
    private groundY: (x: number, z: number) => number,
    readonly walkR: number,
  ) {
    this.ghost = new THREE.Mesh(
      new THREE.BoxGeometry(CH1.cell * 0.96, CH1.wallH, CH1.cell * 0.96),
      new THREE.MeshBasicMaterial({ color: 0x7dff9a, transparent: true, opacity: 0.25, depthWrite: false }),
    );
    this.ghost.visible = false;
    scene.add(this.ghost);
  }

  get player() {
    return this.actors[0];
  }

  // ───── 加入奶蛋 ─────

  /** 加一个奶蛋。model 每个奶蛋要用自己的一份（喙要单独变形）。tint：给对手染一点颜色区分 */
  addActor(name: string, human: boolean, model: THREE.Object3D, eggH: number, at: THREE.Vector3, tint?: number) {
    model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry = m.geometry.clone();
      m.castShadow = true;
      m.receiveShadow = true;
      if (tint !== undefined) {
        m.material = (m.material as THREE.MeshStandardMaterial).clone();
        (m.material as THREE.MeshStandardMaterial).color.setHex(tint);
      }
    });
    const eb = new THREE.Box3().setFromObject(model);
    model.scale.multiplyScalar(eggH / (eb.max.y - eb.min.y));
    const egg = new EggMotion(model);
    egg.root.rotation.order = 'YXZ';
    egg.root.position.copy(at);
    this.scene.add(egg.root);

    // 嘴：最靠前的那个点（喙尖），喙周围的顶点按距离标出权重，伸嘴时往前拉
    egg.root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model);
    const v = new THREE.Vector3();
    let best = -Infinity;
    let mesh: THREE.Mesh | null = null;
    let tipIdx = -1;
    model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const p = m.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld);
        const h = (v.y - box.min.y) / (box.max.y - box.min.y);
        if (h > 0.4 && h < 0.85 && v.z > best) {
          best = v.z;
          mesh = m;
          tipIdx = i;
        }
      }
    });
    const ms = mesh! as THREE.Mesh;
    const pos = ms.geometry.attributes.position as THREE.BufferAttribute;
    pos.setUsage(THREE.DynamicDrawUsage);
    const tipL = new THREE.Vector3().fromBufferAttribute(pos, tipIdx);
    const mouth = new THREE.Object3D();
    mouth.position.copy(tipL);
    ms.add(mouth);
    ms.geometry.computeBoundingBox();
    const H = ms.geometry.boundingBox!.max.y - ms.geometry.boundingBox!.min.y;
    const L = H * BEAK.depth;
    const R = H * BEAK.radius;
    const beakW = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      const along = THREE.MathUtils.clamp((v.z - (tipL.z - L)) / L, 0, 1);
      const lat = Math.hypot(v.x - tipL.x, v.y - tipL.y);
      beakW[i] = Math.pow(along, BEAK.curve) * (1 - THREE.MathUtils.smoothstep(lat, R * 0.55, R));
    }
    const tag = textSprite(name, human ? '#ffe066' : '#fffaf0');
    this.scene.add(tag);
    const a: Actor = {
      id: this.actors.length,
      name,
      human,
      egg,
      mesh: ms,
      basePos: Float32Array.from(pos.array as Float32Array),
      beakW,
      mouth,
      stretched: false,
      carry: null,
      action: null,
      vel: new THREE.Vector3(),
      jumpT: 0,
      gone: false,
      fly: null,
      tag,
      lastDug: null,
    };
    this.actors.push(a);
    return a;
  }

  /** 让一个奶蛋由电脑控制，home 是它庇护所 2×2 室内的位置 */
  addAI(a: Actor, home: THREE.Vector3) {
    this.ais.push(new AI(this, a, home));
  }

  // ───── 格子 ─────

  cellOf(x: number, z: number) {
    const i = Math.floor(x / CH1.cell + this.N / 2);
    const j = Math.floor(z / CH1.cell + this.N / 2);
    if (i < 0 || j < 0 || i >= this.N || j >= this.N) return -1;
    return j * this.N + i;
  }
  cellCenter(k: number) {
    const i = k % this.N;
    const j = Math.floor(k / this.N);
    const x = (i - this.N / 2 + 0.5) * CH1.cell;
    const z = (j - this.N / 2 + 0.5) * CH1.cell;
    return new THREE.Vector3(x, this.groundY(x, z), z);
  }
  inField(k: number) {
    if (k < 0) return false;
    const c = this.cellCenter(k);
    return Math.hypot(c.x, c.z) < this.walkR - CH1.cell * 0.6;
  }
  wallOwner(k: number) {
    return k < 0 ? -1 : this.walls[k];
  }
  interiorOwner(k: number) {
    return k < 0 ? -1 : this.interior[k];
  }
  isClosedWall(k: number) {
    return this.closedWalls.has(k);
  }
  /** 这个奶蛋能不能走进这个格子：空地，或者自己庇护所的墙 */
  passable(a: Actor, k: number) {
    if (!this.inField(k)) return false;
    return this.walls[k] === -1 || this.ownsWall(a, k);
  }
  itemAtCell(k: number) {
    return this.items.find((it) => !it.carried && this.cellOf(it.hold.position.x, it.hold.position.z) === k) ?? null;
  }
  /** 能不能在这个格子放砖：空地、没有道具、没有奶蛋站着 */
  cellFreeForWall(k: number) {
    if (!this.inField(k) || this.walls[k] !== -1 || this.itemAtCell(k)) return false;
    return !this.actors.some((a) => !a.gone && this.cellOf(a.egg.root.position.x, a.egg.root.position.z) === k);
  }

  // ───── 道具 ─────

  private makeItem(kind: Kind) {
    const src = { brick: this.M.brick, empty: this.M.empty, milk: this.M.milk, tea: this.M.tea, shovel: this.M.shovel }[kind];
    const hold = new THREE.Group();
    hold.add(src.clone(true));
    const it: Item = { kind, hold, carried: false };
    this.items.push(it);
    this.scene.add(hold);
    return it;
  }

  private removeItem(it: Item) {
    this.items.splice(this.items.indexOf(it), 1);
    this.scene.remove(it.hold);
  }

  private putOnGround(it: Item, p: THREE.Vector3) {
    it.carried = false;
    it.hold.rotation.set(0, Math.random() * Math.PI * 2, 0);
    it.hold.children[0].position.set(0, 0, 0);
    it.hold.position.set(p.x, this.groundY(p.x, p.z), p.z);
  }

  /** 这个奶蛋能不能叼这个道具：别人闭合庇护所里的东西，要先挖开才行 */
  canTake(a: Actor, it: Item) {
    if (it.carried) return false;
    const o = this.interiorOwner(this.cellOf(it.hold.position.x, it.hold.position.z));
    return o === -1 || o === a.id;
  }

  get looseItems() {
    return this.items.filter((it) => !it.carried);
  }

  randomSpot(avoid = 2) {
    for (let tries = 0; ; tries++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * (this.walkR - 1.5);
      const p = new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r);
      const k = this.cellOf(p.x, p.z);
      if (tries < 60) {
        if (this.actors.some((x) => Math.hypot(x.egg.root.position.x - p.x, x.egg.root.position.z - p.z) < avoid)) continue;
        if (k >= 0 && (this.walls[k] !== -1 || this.interior[k] !== -1)) continue;
      }
      return p;
    }
  }

  /** 补充物资（开局、每隔 20 秒），不超过上限 */
  private spawnItems(initial: boolean) {
    const I = CH1.items;
    const count = (pred: (k: Kind) => boolean) => this.items.filter((it) => pred(it.kind)).length;
    const fill = (k: keyof typeof I, pred: (x: Kind) => boolean, pick: () => Kind) => {
      const n = Math.max(0, Math.min(initial ? I[k].initial : I[k].perRefresh, I[k].cap - count(pred)));
      for (let i = 0; i < n; i++) this.putOnGround(this.makeItem(pick()), this.randomSpot());
    };
    fill('brick', (k) => k === 'brick', () => 'brick');
    fill('bottle', isBottle, () => (Math.random() < 0.7 ? 'empty' : Math.random() < 0.5 ? 'milk' : 'tea'));
    fill('shovel', (k) => k === 'shovel', () => 'shovel');
  }

  start() {
    this.spawnItems(true);
  }

  // ───── 墙和庇护所 ─────

  private makeWallObj(k: number) {
    const b = this.M.brick.clone(true);
    const bb = new THREE.Box3().setFromObject(b).getSize(new THREE.Vector3());
    b.scale.multiply(new THREE.Vector3((CH1.cell * 0.96) / bb.x, CH1.wallH / bb.y, (CH1.cell * 0.96) / bb.z));
    const g = new THREE.Group();
    g.add(b);
    g.position.copy(this.cellCenter(k));
    this.scene.add(g);
    this.wallObj.set(k, g);
  }

  private addWall(k: number, owner: number) {
    this.walls[k] = owner;
    this.makeWallObj(k);
    this.recomputeShelters();
  }

  private removeWall(k: number) {
    this.walls[k] = -1;
    const o = this.wallObj.get(k);
    if (o) this.scene.remove(o);
    this.wallObj.delete(k);
    this.wallHits.delete(k);
    const cr = this.crackObj.get(k);
    if (cr) this.scene.remove(cr);
    this.crackObj.delete(k);
    this.recomputeShelters();
  }

  private nb(k: number) {
    const N = this.N;
    const i = k % N;
    const out: number[] = [];
    if (i > 0) out.push(k - 1);
    if (i < N - 1) out.push(k + 1);
    if (k >= N) out.push(k - N);
    if (k < N * (N - 1)) out.push(k + N);
    return out;
  }

  /**
   * 庇护所归属（按砖块贡献）：
   *   所有人的砖一起算：从地图边缘往里灌水，灌不到的空格子就是一个围起来的区域。
   *   围住这个区域的砖里，谁放的砖超过一半，庇护所就归谁；没人超过一半就不算庇护所（墙还是开放的，谁都能叼砖）。
   *   所以：挖开别人的庇护所再自己补上，砖还是别人的多 → 还是别人的；
   *         在别人剩不到一半砖的废墟上重建，你的砖过半 → 归你。
   */
  private recomputeShelters() {
    const before = new Map<number, number>();
    for (const s of this.shelters) {
      before.set(s.owner, (before.get(s.owner) ?? 0) + 1);
      this.scene.remove(s.hut, s.sign);
    }
    this.shelters = [];
    this.closedWalls.clear();
    this.wallShelterOwners.clear();
    this.interior.fill(-1);
    const N = this.N;
    const wall = (k: number) => this.walls[k] !== -1;
    const seen = new Uint8Array(N * N);
    const q: number[] = [];
    for (let i = 0; i < N; i++)
      for (const k of [i, (N - 1) * N + i, i * N, i * N + N - 1])
        if (!wall(k) && !seen[k]) {
          seen[k] = 1;
          q.push(k);
        }
    while (q.length) {
      const k = q.pop()!;
      for (const n of this.nb(k))
        if (!wall(n) && !seen[n]) {
          seen[n] = 1;
          q.push(n);
        }
    }
    const done = new Uint8Array(N * N);
    for (let k = 0; k < N * N; k++) {
      if (wall(k) || seen[k] || done[k]) continue;
      const cells: number[] = [];
      const st = [k];
      done[k] = 1;
      while (st.length) {
        const c = st.pop()!;
        cells.push(c);
        for (const n of this.nb(c))
          if (!wall(n) && !seen[n] && !done[n]) {
            done[n] = 1;
            st.push(n);
          }
      }
      const walls = new Set<number>();
      for (const c of cells) {
        const i = c % N;
        for (const dj of [-1, 0, 1])
          for (const di of [-1, 0, 1]) {
            const n = c + dj * N + di;
            if (i + di < 0 || i + di >= N || n < 0 || n >= N * N) continue;
            if (wall(n)) walls.add(n);
          }
      }
      // 数一数每个人贡献了几块砖，超过一半的才是主人
      const count = new Map<number, number>();
      for (const w of walls) count.set(this.walls[w], (count.get(this.walls[w]) ?? 0) + 1);
      let owner = -1;
      for (const [o, n] of count) if (n * 2 > walls.size) owner = o;
      if (owner < 0 || !this.actors[owner]) continue;
      for (const w of walls) {
        if (!this.wallShelterOwners.has(w)) this.wallShelterOwners.set(w, new Set());
        this.wallShelterOwners.get(w)!.add(owner);
      }
      cells.forEach((c) => (this.interior[c] = owner));
      this.buildShelter(this.actors[owner], cells, [...walls]);
    }
    for (const [k, o] of this.wallObj) o.visible = !this.closedWalls.has(k);
    const p = this.actors[0];
    if (p && this.shelters.filter((s) => s.owner === p.id).length > (before.get(p.id) ?? 0)) {
      sfx.coin();
      this.onEvent?.('shelter');
    }
  }

  /** 某个奶蛋的庇护所的所有墙（电脑去挖用） */
  shelterWalls(owner: number) {
    return this.shelters.filter((s) => s.owner === owner).flatMap((s) => s.walls);
  }

  /** 这块闭合的墙是不是 a 的庇护所的（主人可以穿过） */
  private ownsWall(a: Actor, k: number) {
    return this.wallShelterOwners.get(k)?.has(a.id) ?? false;
  }

  /**
   * 稻草小屋：按庇护所外框的长、宽拉伸（变大 / 变长 / 变宽都跟着变形），
   * 门朝向场地中心那一边（只转 0 / 90 / 180 / 270 度，拉伸方向才和外框对得上）。
   */
  private buildShelter(a: Actor, cells: number[], walls: number[]) {
    walls.forEach((w) => this.closedWalls.add(w));
    const min = new THREE.Vector2(Infinity, Infinity);
    const max = new THREE.Vector2(-Infinity, -Infinity);
    for (const w of walls) {
      const c = this.cellCenter(w);
      min.min(new THREE.Vector2(c.x - CH1.cell / 2, c.z - CH1.cell / 2));
      max.max(new THREE.Vector2(c.x + CH1.cell / 2, c.z + CH1.cell / 2));
    }
    const size = max.clone().sub(min);
    const mid = min.clone().add(max).multiplyScalar(0.5);
    const hut = this.M.hut.clone(true);
    const hutMats: THREE.Material[] = [];
    hut.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.material = (m.material as THREE.Material).clone();
        hutMats.push(m.material);
      }
    });
    const hb = new THREE.Box3().setFromObject(hut).getSize(new THREE.Vector3());
    // 门朝哪边：离场地中心最近的方向（取整到 90 度）
    const quarter = Math.round(Math.atan2(-mid.x, -mid.y) / (Math.PI / 2));
    const swap = Math.abs(quarter) % 2 === 1;
    const sx = (swap ? size.y : size.x) / hb.x; // 小屋自己的宽（左右）
    const sz = (swap ? size.x : size.y) / hb.z; // 小屋自己的深（前后）
    // 高度：跟着面积长高一点，但不会比短边的 1.4 倍还高
    const sy = THREE.MathUtils.clamp(Math.sqrt(sx * sz), Math.min(sx, sz), Math.min(sx, sz) * 1.4);
    hut.scale.multiply(new THREE.Vector3(sx, sy, sz));
    const holder = new THREE.Group();
    holder.add(hut);
    holder.rotation.y = quarter * (Math.PI / 2);
    holder.position.set(mid.x, this.groundY(mid.x, mid.y), mid.y);
    this.scene.add(holder);
    const sign = textSprite(a.human ? '你的庇护所' : `${a.name}庇护所`, a.human ? '#ffe066' : '#fffaf0', 0.36);
    sign.position.set(mid.x, holder.position.y + hb.y * sy + 0.5, mid.y);
    this.scene.add(sign);
    this.shelters.push({ owner: a.id, cells, walls, min, max, hut: holder, hutMats, sign, alpha: 1 });
  }

  score(owner: number) {
    let s = 0;
    for (const it of this.items) {
      if (it.carried || !isBottle(it.kind)) continue;
      if (this.interiorOwner(this.cellOf(it.hold.position.x, it.hold.position.z)) === owner)
        s += it.kind === 'empty' ? S1.score.emptyBottle : S1.score.fullBottle;
    }
    return s;
  }
  hasShelter(owner: number) {
    return this.shelters.some((s) => s.owner === owner);
  }
  ranking(): Ranking[] {
    return this.actors.map((a) => ({ actor: a, score: a.gone ? -1 : this.score(a.id) })).sort((x, y) => y.score - x.score);
  }

  // ───── 动作（玩家和电脑共用） ─────

  ahead(a: Actor, d: number) {
    const y = a.egg.root.rotation.y;
    const p = a.egg.root.position;
    return new THREE.Vector3(p.x + Math.sin(y) * d, 0, p.z + Math.cos(y) * d);
  }
  private faceTo(a: Actor, p: THREE.Vector3) {
    const e = a.egg.root.position;
    a.egg.root.rotation.y = Math.atan2(p.x - e.x, p.z - e.z);
  }
  busy(a: Actor) {
    return !!a.action || !!a.fly || a.gone;
  }

  startPick(a: Actor, it: Item) {
    if (this.busy(a) || a.carry || !this.canTake(a, it)) return false;
    if (Math.hypot(it.hold.position.x - a.egg.root.position.x, it.hold.position.z - a.egg.root.position.z) > CH1.reach + 0.3) return false;
    this.faceTo(a, it.hold.position);
    a.action = { type: 'reach', t: 0, target: it.hold.position.clone().add(new THREE.Vector3(0, height(it.hold) * 0.85, 0)), item: it };
    return true;
  }
  /** 没闭合的墙上的砖可以直接叼走（自己的、别人正在盖的都行） */
  canTakeWall(k: number) {
    return k >= 0 && this.walls[k] !== -1 && !this.closedWalls.has(k);
  }
  /** 离奶蛋 maxD 以内最近的、能叼走的墙砖 */
  nearestTakeableWall(a: Actor, maxD: number) {
    let best = -1;
    let bd = maxD;
    const e = a.egg.root.position;
    for (const k of this.wallObj.keys()) {
      if (!this.canTakeWall(k)) continue;
      const c = this.cellCenter(k);
      const d = Math.hypot(c.x - e.x, c.z - e.z);
      if (d < bd) (bd = d), (best = k);
    }
    return best;
  }
  /** 所有能叼走的墙砖（电脑找砖用） */
  takeableWalls() {
    return [...this.wallObj.keys()].filter((k) => this.canTakeWall(k));
  }
  startPickWall(a: Actor, k: number) {
    if (this.busy(a) || a.carry || !this.canTakeWall(k)) return false;
    const c = this.cellCenter(k);
    if (Math.hypot(c.x - a.egg.root.position.x, c.z - a.egg.root.position.z) > CH1.reach + 0.3) return false;
    this.faceTo(a, c);
    a.action = { type: 'reach', t: 0, target: c.add(new THREE.Vector3(0, CH1.wallH, 0)), item: null, wall: k };
    return true;
  }

  startPlaceWall(a: Actor, k: number) {
    if (this.busy(a) || a.carry?.kind !== 'brick' || !this.cellFreeForWall(k)) return false;
    this.faceTo(a, this.cellCenter(k));
    a.action = { type: 'place', t: 0, target: this.cellCenter(k).add(new THREE.Vector3(0, CH1.wallH, 0)), item: a.carry, cell: k };
    return true;
  }
  startDrop(a: Actor, p: THREE.Vector3) {
    if (this.busy(a) || !a.carry) return false;
    this.faceTo(a, p);
    const tp = p.clone();
    tp.y = this.groundY(p.x, p.z) + 0.2;
    a.action = { type: 'place', t: 0, target: tp, item: a.carry, cell: null };
    return true;
  }
  startPeck(a: Actor, k: number) {
    if (this.busy(a) || a.carry?.kind !== 'shovel' || this.walls[k] === -1) return false;
    this.faceTo(a, this.cellCenter(k));
    a.action = { type: 'peck', t: 0, cell: k, hit: false };
    return true;
  }

  /** 玩家正前方要放砖的格子 */
  private targetCell(a: Actor) {
    const p = this.ahead(a, CH1.cell * 1.05);
    const k = this.cellOf(p.x, p.z);
    return this.cellFreeForWall(k) ? k : -1;
  }
  /** 正前方能啄的砖 */
  targetWall(a: Actor) {
    let best = -1;
    let bd = CH1.reach;
    const e = a.egg.root.position;
    const fwd = this.ahead(a, 1).sub(new THREE.Vector3(e.x, 0, e.z));
    for (const k of this.wallObj.keys()) {
      const c = this.cellCenter(k);
      const to = new THREE.Vector3(c.x - e.x, 0, c.z - e.z);
      const d = to.length();
      if (d < bd && to.normalize().dot(fwd) > 0.3) {
        bd = d;
        best = k;
      }
    }
    return best;
  }

  /** 玩家按「叼 / 放 / 啄」 */
  act() {
    const a = this.player;
    if (this.busy(a) || this.ended) return;
    const c = a.carry;
    if (!c) {
      let best: Item | null = null;
      let bd = CH1.reach;
      for (const it of this.items) {
        if (!this.canTake(a, it)) continue;
        const d = it.hold.position.distanceTo(a.egg.root.position);
        if (d < bd) {
          bd = d;
          best = it;
        }
      }
      // 没闭合的墙（自己的、别人正在盖的）也能叼走一块砖
      const wall = this.nearestTakeableWall(a, bd);
      if (wall >= 0) return void this.startPickWall(a, wall);
      if (best) this.startPick(a, best);
      return;
    }
    if (c.kind === 'shovel') {
      const k = this.targetWall(a);
      if (k >= 0) return void this.startPeck(a, k);
    }
    if (c.kind === 'brick') {
      const k = this.targetCell(a);
      if (k >= 0) return void this.startPlaceWall(a, k);
    }
    this.startDrop(a, this.ahead(a, 1.1));
  }

  label() {
    const a = this.player;
    const c = a.carry;
    if (!c) return '叼';
    if (c.kind === 'shovel' && this.targetWall(a) >= 0) return '啄';
    return '放';
  }

  // ───── 每帧 ─────

  /** move：玩家这一帧想走的方向（世界坐标，长度 0～1）；jump：按了跳 */
  update(dt: number, move: THREE.Vector3, jump: boolean) {
    if (this.ended) return;
    this.t += dt;
    const p = this.player;
    if (jump && !this.busy(p)) p.jumpT = 1.2;
    this.moveActor(p, this.busy(p) ? new THREE.Vector3() : move, CH1.speed, dt);
    for (const ai of this.ais) ai.update(dt);
    for (const a of this.actors) this.updateActor(a, dt);
    this.separate();

    // 放砖预览（玩家）
    const tc = p.carry?.kind === 'brick' && !p.action ? this.targetCell(p) : -1;
    this.ghost.visible = tc >= 0;
    if (tc >= 0) this.ghost.position.copy(this.cellCenter(tc)).add(new THREE.Vector3(0, CH1.wallH / 2, 0));

    // 玩家碰到庇护所范围：小屋变半透明（方便看清里面、进出）
    const e = p.egg.root.position;
    for (const s of this.shelters) {
      const near = e.x > s.min.x - 0.5 && e.x < s.max.x + 0.5 && e.z > s.min.y - 0.5 && e.z < s.max.y + 0.5;
      s.alpha += ((near ? 0.28 : 1) - s.alpha) * Math.min(1, dt * 8);
      for (const m of s.hutMats) {
        m.transparent = s.alpha < 0.99;
        m.opacity = s.alpha;
        m.depthWrite = s.alpha > 0.99;
      }
    }

    this.updateDebris(dt);
    this.updateSpring();
    this.updateWind(dt);
    if (Math.floor(this.t / S1.refreshInterval) > Math.floor((this.t - dt) / S1.refreshInterval)) this.spawnItems(false);
    this.onLabel?.(this.label());
    if (this.t >= S1.duration) this.finish(false);
  }

  /** 走路：速度平滑、转身、碰撞、贴地 */
  moveActor(a: Actor, dir: THREE.Vector3, speed: number, dt: number) {
    if (a.gone || a.fly) return;
    const amt = Math.min(1, dir.length());
    const d = amt > 0.02 ? dir.clone().normalize().multiplyScalar(speed * amt) : new THREE.Vector3();
    a.vel.lerp(d, Math.min(1, dt * 8));
    const pos = a.egg.root.position;
    pos.addScaledVector(a.vel, dt);
    const r = Math.hypot(pos.x, pos.z);
    if (r > this.walkR) pos.multiplyScalar(this.walkR / r);
    this.collide(a, pos, 0.32);
    pos.y = this.groundY(pos.x, pos.z);
    const sp = a.vel.length();
    if (sp > 0.3 && !a.action) {
      const yaw = Math.atan2(a.vel.x, a.vel.z);
      const df = Math.atan2(Math.sin(yaw - a.egg.root.rotation.y), Math.cos(yaw - a.egg.root.rotation.y));
      a.egg.root.rotation.y += df * Math.min(1, dt * 10);
    }
  }

  private updateActor(a: Actor, dt: number) {
    if (a.gone) return;
    a.jumpT -= dt;
    // 被狂风卷起来：沿弧线飞到落点（卷出场外的直接出局）
    if (a.fly) {
      a.fly.t += dt;
      const f = Math.min(1, a.fly.t / S1.wind.flyTime);
      const pos = a.fly.from.clone().lerp(a.fly.to, f);
      pos.y += Math.sin(f * Math.PI) * 4;
      a.egg.root.position.copy(pos);
      a.egg.root.rotation.y += dt * 14;
      if (f >= 1) {
        const out = a.fly.out;
        a.fly = null;
        if (out) {
          a.gone = true;
          a.egg.root.visible = false;
          a.tag.visible = false;
          this.onEvent?.('out', a.name);
          if (a.human) return this.finish(true);
          return;
        }
        a.egg.root.position.y = this.groundY(pos.x, pos.z);
      }
    }
    const sp = a.vel.length();
    a.egg.setMode(a.jumpT > 0 ? 'hop' : sp > 0.3 ? 'walk' : 'idle');
    a.egg.update(dt);

    const mouthW = a.mouth.getWorldPosition(new THREE.Vector3());
    const rest = mouthW.clone();
    let tip = rest.clone();
    let tilt = 0;
    const act = a.action;
    if (act) {
      act.t += dt;
      if (act.type === 'reach') {
        const f = Math.min(1, act.t / CH1.reachTime);
        tip = rest.clone().lerp(act.target, f * f * (3 - 2 * f));
        tilt = 0.25 * f;
        if (f >= 1) {
          // 叼住（东西可能刚被别人叼走了）
          if (act.item && this.canTake(a, act.item)) {
            act.item.carried = true;
            a.carry = act.item;
            if (a.human) sfx.coin();
          } else if (act.wall !== undefined && this.canTakeWall(act.wall)) {
            // 从没闭合的墙上叼走一块砖
            const owner = this.walls[act.wall];
            this.removeWall(act.wall);
            const it = this.makeItem('brick');
            it.carried = true;
            a.carry = it;
            if (a.human) sfx.coin();
            if (owner !== a.id && owner >= 0) this.onEvent?.('brickStolen', `${a.name}|${this.actors[owner].name}`);
          }
          a.action = { type: 'retract', t: 0, from: tip.clone() };
        }
      } else if (act.type === 'retract') {
        const f = Math.min(1, act.t / CH1.retractTime);
        tip = act.from.clone().lerp(rest, f * f * (3 - 2 * f));
        tilt = 0.25 * (1 - f);
        if (f >= 1) a.action = null;
      } else if (act.type === 'place') {
        const f = Math.min(1, act.t / CH1.reachTime);
        tip = rest.clone().lerp(act.target, f * f * (3 - 2 * f));
        tilt = 0.25 * f;
        if (f >= 1) {
          const it = act.item;
          a.carry = null;
          if (act.cell !== null && this.cellFreeForWall(act.cell)) {
            this.removeItem(it);
            this.addWall(act.cell, a.id);
            if (a.human) sfx.hit(false);
          } else {
            this.putOnGround(it, act.target);
            if (a.human) sfx.pop();
          }
          a.action = { type: 'retract', t: 0, from: tip.clone() };
        }
      } else if (act.type === 'peck') {
        tilt = act.t < 0.1 ? (act.t / 0.1) * 0.55 : Math.max(0, 0.55 * (1 - (act.t - 0.1) / 0.15));
        if (!act.hit && act.t >= 0.1) {
          act.hit = true;
          this.hitWall(a, act.cell);
        }
        if (act.t > 0.28) a.action = null;
      }
    }
    a.egg.root.rotation.x = tilt;
    this.stretchBeak(a, tip.clone().sub(mouthW));

    if (a.carry) {
      const h = a.carry.hold;
      h.position.copy(tip);
      const shovel = a.carry.kind === 'shovel';
      h.rotation.set(shovel ? -0.95 + tilt * 0.6 : Math.sin(this.t * 6 + a.id) * 0.06, a.egg.root.rotation.y, Math.sin(this.t * 4 + a.id) * 0.05, 'YXZ');
      const inner = h.children[0];
      inner.position.set(0, -height(inner) * (shovel ? 1 : 0.92), 0);
    }
    a.tag.position.copy(a.egg.root.position).add(new THREE.Vector3(0, a.egg.height + 0.45, 0));
  }

  /** 奶蛋之间不重叠 */
  private separate() {
    const live = this.actors.filter((a) => !a.gone && !a.fly);
    for (let i = 0; i < live.length; i++)
      for (let j = i + 1; j < live.length; j++) {
        const p = live[i].egg.root.position;
        const q = live[j].egg.root.position;
        const d = Math.hypot(p.x - q.x, p.z - q.z);
        if (d > 0 && d < 0.8) {
          const k = (0.8 - d) / 2 / d;
          const dx = (p.x - q.x) * k;
          const dz = (p.z - q.z) * k;
          p.x += dx;
          p.z += dz;
          q.x -= dx;
          q.z -= dz;
        }
      }
  }

  /** 把喙拉长 d（世界坐标的向量）；很短时恢复原样 */
  private stretchBeak(a: Actor, d: THREE.Vector3) {
    const pos = a.mesh.geometry.attributes.position as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    const len = d.length();
    if (len < 0.01) {
      if (a.stretched) {
        arr.set(a.basePos);
        pos.needsUpdate = true;
        a.stretched = false;
      }
      return;
    }
    a.mesh.updateMatrixWorld();
    const inv = new THREE.Matrix4().copy(a.mesh.matrixWorld).invert();
    const dl = d.clone().transformDirection(inv);
    const s = len / a.mesh.matrixWorld.getMaxScaleOnAxis();
    const w = a.beakW;
    const b = a.basePos;
    for (let i = 0; i < w.length; i++) {
      const k = w[i] * s;
      arr[i * 3] = b[i * 3] + dl.x * k;
      arr[i * 3 + 1] = b[i * 3 + 1] + dl.y * k;
      arr[i * 3 + 2] = b[i * 3 + 2] + dl.z * k;
    }
    pos.needsUpdate = true;
    a.stretched = true;
  }

  // ───── 铁锹啄砖 ─────

  private hitWall(a: Actor, k: number) {
    const o = this.wallObj.get(k);
    if (!o) return;
    o.visible = true; // 闭合的墙被啄：先把这块砖露出来
    const n = (this.wallHits.get(k) ?? 0) + 1;
    this.wallHits.set(k, n);
    const base = this.cellCenter(k);
    let st = 0;
    const shake = () => {
      st += 1 / 60;
      o.position.copy(base).add(new THREE.Vector3((Math.random() - 0.5) * 0.12, 0, (Math.random() - 0.5) * 0.12));
      if (st < 0.2) requestAnimationFrame(shake);
      else o.position.copy(base);
    };
    shake();
    this.dust(base.clone().add(new THREE.Vector3(0, CH1.wallH, 0)), 3, 0.5);
    if (this.near(base)) sfx.hit(n >= CH1.digHits);
    if (n < CH1.digHits) {
      let cr = this.crackObj.get(k);
      if (!cr) {
        cr = new THREE.Mesh(
          new THREE.BoxGeometry(CH1.cell * 0.98, CH1.wallH * 1.03, CH1.cell * 0.98),
          new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
        );
        cr.position.copy(base).add(new THREE.Vector3(0, CH1.wallH / 2, 0));
        this.scene.add(cr);
        this.crackObj.set(k, cr);
      }
      (cr.material as THREE.MeshBasicMaterial).map = CRACKS[Math.min(n, 2) - 1];
      (cr.material as THREE.MeshBasicMaterial).needsUpdate = true;
      return;
    }
    // 第三下：碎成小块飞散 + 一阵灰尘，掉出一块散砖
    const victim = this.walls[k];
    const wasClosed = this.closedWalls.has(k);
    const c = base.clone().add(new THREE.Vector3(0, CH1.wallH / 2, 0));
    this.shatter(c);
    this.removeWall(k);
    const loose = this.makeItem('brick');
    this.putOnGround(loose, c.clone().add(new THREE.Vector3(0.3, 0, 0.3)));
    a.lastDug = c.clone();
    if (wasClosed && victim !== a.id) this.onEvent?.('dug', `${a.name}|${this.actors[victim]?.name ?? ''}`);
    else if (a.human) this.onEvent?.('broken');
  }

  private near(p: THREE.Vector3) {
    return p.distanceTo(this.player.egg.root.position) < 14;
  }

  private shatter(c: THREE.Vector3) {
    const chunkMat = new THREE.MeshStandardMaterial({ color: 0xf07a3a, roughness: 0.8 });
    for (let i = 0; i < 14; i++) {
      const s = 0.12 + Math.random() * 0.14;
      const m = new THREE.Mesh(new THREE.BoxGeometry(s, s * 0.7, s), chunkMat);
      m.position.copy(c).add(new THREE.Vector3((Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.8));
      m.castShadow = true;
      this.scene.add(m);
      const v = m.position.clone().sub(c).setY(0).normalize().multiplyScalar(2 + Math.random() * 3);
      v.y = 3 + Math.random() * 3;
      this.debris.push({ m, v, spin: new THREE.Vector3(Math.random() * 10, Math.random() * 10, 0), life: 1.2, t: 0 });
    }
    this.dust(c, 10, 1.2);
  }

  private dust(at: THREE.Vector3, n: number, size: number) {
    for (let i = 0; i < n; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: dustTex, transparent: true, depthWrite: false }));
      sp.position.copy(at).add(new THREE.Vector3((Math.random() - 0.5) * size, Math.random() * 0.3, (Math.random() - 0.5) * size));
      sp.scale.setScalar(size * (0.5 + Math.random() * 0.5));
      this.scene.add(sp);
      const v = new THREE.Vector3((Math.random() - 0.5) * 1.2, 0.6 + Math.random() * 0.6, (Math.random() - 0.5) * 1.2);
      this.debris.push({ m: sp, v, spin: new THREE.Vector3(), life: 0.9 + Math.random() * 0.5, t: 0, dust: true });
    }
  }

  private updateDebris(dt: number) {
    for (const d of this.debris) {
      d.t += dt;
      if (d.dust) {
        d.m.position.addScaledVector(d.v, dt);
        d.v.multiplyScalar(1 - dt * 2);
        d.m.scale.multiplyScalar(1 + dt * 1.2);
        (d.m as THREE.Sprite).material.opacity = Math.max(0, 1 - d.t / d.life);
        continue;
      }
      d.v.y -= 14 * dt;
      d.m.position.addScaledVector(d.v, dt);
      const gy = this.groundY(d.m.position.x, d.m.position.z) + 0.05;
      if (d.m.position.y < gy) {
        d.m.position.y = gy;
        d.v.multiplyScalar(0.35);
        d.v.y = Math.abs(d.v.y);
      }
      d.m.rotation.x += d.spin.x * dt;
      d.m.rotation.y += d.spin.y * dt;
      if (d.t > d.life * 0.6) d.m.scale.multiplyScalar(1 - dt * 3);
    }
    this.debris = this.debris.filter((d) => {
      if (d.t < d.life) return true;
      this.scene.remove(d.m);
      return false;
    });
  }

  // ───── 灵泉 ─────

  /** 下一次（first 起每 every 秒）发生的时刻 */
  private next(first: number, every: number) {
    return this.t < first ? first : first + Math.ceil((this.t - first + 0.001) / every) * every;
  }
  /** 这一帧有没有跨过某个"first 起每 every 秒"的时刻 */
  private crossed(first: number, every: number, dt: number) {
    if (this.t < first) return false;
    const k = Math.floor((this.t - first) / every);
    return this.t - dt < first + k * every;
  }
  get springInfo() {
    return this.spring ? { open: true, sec: Math.ceil(this.spring.until - this.t), fill: this.spring.fill } : { open: false, sec: Math.ceil(this.next(S1.spring.firstAt, S1.spring.interval) - this.t), fill: null };
  }
  get springPos() {
    return this.spring?.obj.position ?? null;
  }
  get springLeft() {
    return this.spring ? this.spring.until - this.t : 0;
  }
  get windInfo() {
    return this.gusts.length ? { now: true, sec: 0 } : { now: false, sec: Math.ceil(this.next(S1.wind.firstAt, S1.wind.interval) - this.t) };
  }

  private springDt = 0;
  private updateSpring() {
    const S = S1.spring;
    const dt = this.t - this.springDt;
    this.springDt = this.t;
    if (!this.spring && this.crossed(S.firstAt, S.interval, dt)) {
      let p = this.springAt?.clone() ?? this.randomSpot(3);
      for (let tries = 0; !this.springAt && tries < 40; tries++) {
        const clear =
          this.items.every((it) => it.carried || Math.hypot(it.hold.position.x - p.x, it.hold.position.z - p.z) > 1.6) &&
          [...this.wallObj.keys()].every((k) => {
            const c = this.cellCenter(k);
            return Math.hypot(c.x - p.x, c.z - p.z) > 1.8;
          });
        if (clear) break;
        p = this.randomSpot(3);
      }
      p.y = this.groundY(p.x, p.z);
      const obj = this.M.spring.clone(true);
      obj.position.copy(p);
      obj.scale.setScalar(0.01);
      this.scene.add(obj);
      const n = 70;
      const base = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) base.set([Math.random() * Math.PI * 2, Math.random(), 0.2 + Math.random() * 0.6], i * 3);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
      const pts = new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.28, map: glowTex, color: 0x9fd8ff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      pts.position.copy(p);
      this.scene.add(pts);
      const light = new THREE.PointLight(0x6ab8ff, 6, 7, 1.5);
      light.position.copy(p).add(new THREE.Vector3(0, 1, 0));
      this.scene.add(light);
      const fill = Math.random() < S.teaChance ? 'tea' : 'milk';
      this.spring = { obj, fill, until: this.t + S.duration, pts, light, base, t0: this.t };
      this.onEvent?.('spring', fill);
    }
    const sp = this.spring;
    if (!sp) return;
    const age = this.t - sp.t0;
    const left = sp.until - this.t;
    const grow = Math.min(1, age / 0.6, Math.max(0, left / 0.6));
    sp.obj.scale.setScalar(Math.max(0.01, grow));
    sp.light.intensity = 6 * grow * (0.85 + Math.sin(this.t * 5) * 0.15);
    const pos = sp.pts.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const [a0, ph, r] = [sp.base[i * 3], sp.base[i * 3 + 1], sp.base[i * 3 + 2]];
      const k = (this.t * 0.35 + ph) % 1;
      const ang = a0 + this.t * 0.8;
      pos.setXYZ(i, Math.cos(ang) * r * (1 + k * 0.6), 0.2 + k * 2.4, Math.sin(ang) * r * (1 + k * 0.6));
    }
    pos.needsUpdate = true;
    (sp.pts.material as THREE.PointsMaterial).opacity = grow;
    // 叼着空瓶靠近：装满（谁都可以）
    for (const a of this.actors) {
      if (a.gone || a.carry?.kind !== 'empty' || a.egg.root.position.distanceTo(sp.obj.position) > CH1.fillRange) continue;
      const old = a.carry;
      const full = this.makeItem(sp.fill);
      full.carried = true;
      this.removeItem(old);
      a.carry = full;
      if (a.human) {
        sfx.coin();
        setTimeout(sfx.coin, 90);
        this.onEvent?.('filled', sp.fill);
      }
    }
    if (left <= 0) {
      this.scene.remove(sp.obj, sp.pts, sp.light);
      this.spring = null;
    }
  }

  // ───── 狂风 ─────

  private updateWind(dt: number) {
    const W = S1.wind;
    const R = CH1.wind.radius;
    // 每一波：第 10 秒起每 30 秒，同时来 3 股
    if (this.crossed(W.firstAt, W.interval, dt)) {
      for (let i = 0; i < W.gustsPerWave; i++) this.spawnGust();
      this.onEvent?.('wind');
    }
    for (const g of this.gusts) {
      const active = this.t >= g.activeAt;
      g.pos.addScaledVector(g.vel, dt);
      // 碰到场地边缘就弹回来
      if (Math.hypot(g.pos.x, g.pos.z) > this.walkR - 1) g.vel.multiplyScalar(-1);
      g.pos.y = this.groundY(g.pos.x, g.pos.z);
      // 预警圈：一闪一闪的白圈，风来了就淡掉
      g.warn.position.set(g.pos.x, g.pos.y + 0.05, g.pos.z);
      (g.warn.material as THREE.MeshBasicMaterial).opacity = active ? 0.15 : 0.45 + Math.sin(this.t * 14) * 0.3;
      // 龙卷风本体：几层旋转的风纹，从地里长出来、结束时缩回去
      const grow = active ? Math.min(1, (this.t - g.activeAt) / 0.4, Math.max(0, (g.until - this.t) / 0.4)) : 0;
      g.body.visible = grow > 0.01;
      g.body.position.copy(g.pos);
      g.body.scale.setScalar(Math.max(0.01, grow));
      g.body.children.forEach((c, k) => (c.rotation.y += dt * (6 + k * 2)));
      g.leaves.visible = g.body.visible;
      g.leaves.position.copy(g.pos);
      const lp = g.leaves.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < lp.count; i++) {
        const h = ((this.t * 0.8 + i * 0.137) % 1) * 4;
        const ang = this.t * 7 + i * 1.7;
        const r = (0.4 + h * 0.35) * grow;
        lp.setXYZ(i, Math.cos(ang) * r, h * grow, Math.sin(ang) * r);
      }
      lp.needsUpdate = true;
      if (!active) continue;
      // 卷走奶蛋：在自己闭合的庇护所里面就安全
      for (const a of this.actors) {
        if (a.gone || a.fly || g.hit.has(a.id)) continue;
        const p = a.egg.root.position;
        if (Math.hypot(p.x - g.pos.x, p.z - g.pos.z) > R) continue;
        if (this.interiorOwner(this.cellOf(p.x, p.z)) === a.id) continue;
        g.hit.add(a.id);
        this.blowAway(a);
      }
      // 吹散没闭合的墙：变成散砖飞到附近
      for (const k of [...this.wallObj.keys()]) {
        if (this.closedWalls.has(k)) continue;
        const c = this.cellCenter(k);
        if (Math.hypot(c.x - g.pos.x, c.z - g.pos.z) > R) continue;
        this.removeWall(k);
        const it = this.makeItem('brick');
        const ang = Math.random() * Math.PI * 2;
        this.putOnGround(it, c.clone().add(new THREE.Vector3(Math.cos(ang) * 3, 0, Math.sin(ang) * 3)));
        this.dust(c.clone().add(new THREE.Vector3(0, 0.4, 0)), 3, 0.8);
      }
    }
    this.gusts = this.gusts.filter((g) => {
      if (this.t < g.until) return true;
      this.scene.remove(g.warn, g.body, g.leaves);
      return false;
    });
  }

  private spawnGust(at?: THREE.Vector3) {
    const W = S1.wind;
    const R = CH1.wind.radius;
    const pos = at?.clone() ?? this.randomSpot(0);
    const ang = Math.random() * Math.PI * 2;
    const vel = new THREE.Vector3(Math.cos(ang), 0, Math.sin(ang)).multiplyScalar(CH1.wind.drift);
    const warn = new THREE.Mesh(new THREE.RingGeometry(R - 0.12, R, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false }));
    warn.add(new THREE.Mesh(new THREE.CircleGeometry(R, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.12, depthWrite: false })));
    const body = new THREE.Group();
    for (let k = 0; k < 3; k++) {
      const h = 4.2 - k * 0.5;
      body.add(
        new THREE.Mesh(
          new THREE.CylinderGeometry(R * (0.75 - k * 0.12), R * 0.18, h, 32, 1, true).translate(0, h / 2, 0),
          new THREE.MeshBasicMaterial({ map: windTex, color: 0xe8f4ff, transparent: true, opacity: 0.55 - k * 0.1, side: THREE.DoubleSide, depthWrite: false }),
        ),
      );
    }
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(40 * 3), 3));
    const leaves = new THREE.Points(lg, new THREE.PointsMaterial({ size: 0.22, map: leafTex, transparent: true, depthWrite: false }));
    this.scene.add(warn, body, leaves);
    this.gusts.push({ pos, vel, activeAt: this.t + W.warnTime, until: this.t + W.warnTime + W.duration, hit: new Set(), warn, body, leaves });
  }

  private blowAway(a: Actor) {
    // 叼着的东西掉在原地
    if (a.carry) {
      this.putOnGround(a.carry, a.egg.root.position.clone());
      a.carry = null;
    }
    a.action = null;
    a.egg.root.rotation.x = 0;
    this.stretchBeak(a, new THREE.Vector3());
    const from = a.egg.root.position.clone();
    const out = Math.random() < S1.wind.outChance;
    let to: THREE.Vector3;
    if (out) {
      const ang = Math.atan2(from.z, from.x) + (Math.random() - 0.5) * 0.6;
      to = new THREE.Vector3(Math.cos(ang) * (this.walkR + 6), 0, Math.sin(ang) * (this.walkR + 6));
    } else {
      to = this.randomSpot(0);
      to.y = this.groundY(to.x, to.z);
    }
    a.fly = { t: 0, from, to, out };
    a.vel.set(0, 0, 0);
    if (a.human) sfx.hurt();
  }

  // ───── 碰撞：没闭合的墙谁都挡；庇护所的墙只有主人能穿过 ─────

  collide(a: Actor, p: THREE.Vector3, r: number) {
    const k0 = this.cellOf(p.x, p.z);
    if (k0 < 0) return;
    const N = this.N;
    for (const dj of [-1, 0, 1])
      for (const di of [-1, 0, 1]) {
        const k = k0 + dj * N + di;
        if (k < 0 || k >= N * N || this.walls[k] === -1) continue;
        if (this.ownsWall(a, k)) continue;
        const c = this.cellCenter(k);
        const h = CH1.cell / 2;
        const nx = THREE.MathUtils.clamp(p.x, c.x - h, c.x + h);
        const nz = THREE.MathUtils.clamp(p.z, c.z - h, c.z + h);
        const dx = p.x - nx;
        const dz = p.z - nz;
        const d = Math.hypot(dx, dz);
        if (d < r) {
          if (d < 1e-4) {
            p.x += r;
            continue;
          }
          p.x = nx + (dx / d) * r;
          p.z = nz + (dz / d) * r;
        }
      }
  }

  private finish(playerOut: boolean) {
    if (this.ended) return;
    this.ended = true;
    this.ghost.visible = false;
    this.onEnd?.(this.ranking(), playerOut);
  }

  // ───── 截图演示 ─────

  demoItem(kind: Kind, x: number, z: number) {
    this.putOnGround(this.makeItem(kind), new THREE.Vector3(x, 0, z));
  }
  demoWall(x: number, z: number, owner: number) {
    const k = this.cellOf(x, z);
    if (k >= 0 && this.walls[k] === -1) this.addWall(k, owner);
  }
  demoGust(x: number, z: number) {
    this.spawnGust(new THREE.Vector3(x, 0, z));
  }
  /** 在 (cx, cz) 周围直接砌一圈闭合的墙；w、h 是室内格子数 */
  demoShelter(cx: number, cz: number, w = 3, h = 3, owner: number | ((n: number) => number) = 0) {
    let n = 0;
    const k0 = this.cellOf(cx, cz);
    const N = this.N;
    const i0 = (k0 % N) - Math.floor(w / 2) - 1;
    const j0 = Math.floor(k0 / N) - Math.floor(h / 2) - 1;
    for (let j = 0; j <= h + 1; j++)
      for (let i = 0; i <= w + 1; i++)
        if (i === 0 || j === 0 || i === w + 1 || j === h + 1) {
          const k = (j0 + j) * N + i0 + i;
          if (this.walls[k] === -1) {
            this.walls[k] = typeof owner === 'number' ? owner : owner(n++);
            this.makeWallObj(k);
          }
        }
    this.recomputeShelters();
  }
}

// ───────── 电脑奶蛋 ─────────

type Goal =
  | { type: 'pick'; item: Item }
  | { type: 'pickWall'; cell: number }
  | { type: 'wall'; cell: number }
  | { type: 'dig'; cell: number }
  | { type: 'drop'; at: THREE.Vector3 }
  | { type: 'goto'; at: THREE.Vector3; near: number };

/**
 * 电脑奶蛋（照 2D 版 src/stage1/ai.ts 的思路）：
 *   1. 在 home 选一块 2×2 的空地，用 8 块砖围成庇护所（砖位上有东西先叼走）；
 *   2. 捡瓶子，空瓶趁灵泉开着去装满，放进自己的庇护所；
 *   3. 每隔几秒掷一次骰子决定要不要去抢：盖好庇护所后概率变大，最后一分钟最凶、掷得更勤、门槛更低。
 *      抢 = 叼铁锹 → 去分数最高的对手（包括你）庇护所外啄开一块墙 → 放下铁锹，进去叼瓶子带回家。
 */
class AI {
  private interiorCells: number[] = [];
  private ring: number[] = [];
  private goal: Goal | null = null;
  private path: number[] = [];
  private thinkT = Math.random() * CH1.ai.think;
  private arrivedAt = -1;
  private raiding = false;
  private rollAt = 0;
  private lootUntil = -1;
  private lootAt: THREE.Vector3 | null = null;

  constructor(private g: Ch1Game, readonly a: Actor, home: THREE.Vector3) {
    const N = g.N;
    const k0 = g.cellOf(home.x, home.z);
    const hx = k0 % N;
    const hy = Math.floor(k0 / N);
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) this.interiorCells.push((hy + dy) * N + hx + dx);
    const ring: [number, number][] = [
      [hx, hy - 1], [hx + 1, hy - 1], [hx, hy + 2], [hx + 1, hy + 2],
      [hx - 1, hy], [hx - 1, hy + 1], [hx + 2, hy], [hx + 2, hy + 1],
    ];
    this.ring = ring.map(([x, y]) => y * N + x);
  }

  private get pos() {
    return this.a.egg.root.position;
  }

  update(dt: number) {
    const g = this.g;
    const a = this.a;
    if (a.gone || g.ended) return;
    if (g.busy(a)) {
      g.moveActor(a, new THREE.Vector3(), 0, dt);
      return;
    }
    this.thinkT -= dt;
    if (this.thinkT <= 0 || !this.goal) {
      this.thinkT = CH1.ai.think;
      this.plan();
    }
    this.follow(dt);
  }

  /** 目标点，以及"走到离它多近就能动手" */
  private targetOf(goal: Goal): { at: THREE.Vector3; near: number } {
    const g = this.g;
    if (goal.type === 'pick') return { at: goal.item.hold.position, near: 1.4 };
    if (goal.type === 'wall' || goal.type === 'dig' || goal.type === 'pickWall') return { at: g.cellCenter(goal.cell), near: CH1.cell * 1.3 };
    if (goal.type === 'drop') return { at: goal.at, near: 1.1 };
    return { at: goal.at, near: goal.near };
  }

  private follow(dt: number) {
    const g = this.g;
    const a = this.a;
    const goal = this.goal;
    if (!goal) return g.moveActor(a, new THREE.Vector3(), 0, dt);
    const { at, near } = this.targetOf(goal);
    const d = Math.hypot(at.x - this.pos.x, at.z - this.pos.z);
    if (d <= near) {
      g.moveActor(a, new THREE.Vector3(), 0, dt);
      if (this.arrivedAt < 0) this.arrivedAt = g.t;
      if (g.t - this.arrivedAt < CH1.ai.actDelay) return;
      this.arrivedAt = -1;
      this.perform(goal);
      return;
    }
    this.arrivedAt = -1;
    // 沿格子路径走；到了下一格中心就换下一格
    const here = g.cellOf(this.pos.x, this.pos.z);
    while (this.path.length && this.path[0] === here) this.path.shift();
    const next = this.path[0];
    const aim = next !== undefined ? g.cellCenter(next) : at;
    const dir = new THREE.Vector3(aim.x - this.pos.x, 0, aim.z - this.pos.z);
    g.moveActor(a, dir.normalize(), CH1.speed * CH1.aiSpeed, dt);
  }

  private perform(goal: Goal) {
    const g = this.g;
    const a = this.a;
    let ok = false;
    if (goal.type === 'pick') ok = g.startPick(a, goal.item);
    else if (goal.type === 'pickWall') ok = g.startPickWall(a, goal.cell);
    else if (goal.type === 'wall') ok = g.startPlaceWall(a, goal.cell);
    else if (goal.type === 'dig') {
      // 一直啄到砖块碎掉（目标不变，下次站定了接着啄）
      if (g.startPeck(a, goal.cell)) return;
    } else if (goal.type === 'drop') ok = g.startDrop(a, goal.at);
    else ok = true;
    this.goal = null;
    this.thinkT = ok ? 0.05 : 0;
  }

  // ───── 决策 ─────

  private plan() {
    const g = this.g;
    const a = this.a;
    const lastMinute = S1.duration - g.t <= 60;
    const built = g.hasShelter(a.id);
    // 掷骰子：要不要去抢（盖好庇护所后概率变大；最后一分钟最凶、掷得更勤）
    if (g.t >= this.rollAt) {
      this.rollAt = g.t + (lastMinute ? CH1.ai.rollEvery.lastMinute : CH1.ai.rollEvery.normal);
      const c = CH1.ai.raidChance;
      this.raiding = Math.random() < (!built ? c.building : lastMinute ? c.lastMinute : c.built);
    }
    // 砖位：没有砖的格子（别人的砖也算占了位置；但砖不过半庇护所就不算自己的，见下面"抢回砖位"）
    const missing = this.ring.filter((k) => g.wallOwner(k) === -1);
    const foreign = this.ring.filter((k) => g.wallOwner(k) !== -1 && g.wallOwner(k) !== a.id && g.canTakeWall(k));
    const carry = a.carry;
    let goal: Goal | null = null;
    const bottle = (k: Kind) => k === 'empty' || k === 'milk' || k === 'tea';

    if (carry?.kind === 'brick') {
      const k = this.nearestCell(missing.filter((c) => g.cellFreeForWall(c)));
      if (k !== null) goal = { type: 'wall', cell: k };
      else if (!missing.length) goal = { type: 'drop', at: g.ahead(a, 1) };
    } else if (carry && bottle(carry.kind)) {
      const sp = g.springPos;
      if (carry.kind === 'empty' && sp) {
        const dist = Math.hypot(sp.x - this.pos.x, sp.z - this.pos.z);
        if (dist / (CH1.speed * CH1.aiSpeed) < g.springLeft) goal = { type: 'goto', at: sp.clone(), near: CH1.fillRange * 0.8 };
      }
      if (!goal) {
        // 放进自己庇护所里没东西的格子；还没盖好就先在家附近等着
        const home = this.interiorCells.find((k) => !g.itemAtCell(k) && g.interiorOwner(k) === a.id);
        if (home !== undefined) goal = { type: 'drop', at: g.cellCenter(home) };
        else if (!built) goal = { type: 'goto', at: g.cellCenter(this.interiorCells[0]), near: 2.5 };
        else goal = { type: 'drop', at: g.ahead(a, 1) };
      }
    } else if (carry?.kind === 'shovel') {
      if (a.lastDug) {
        // 刚啄开：放下铁锹，去抢那附近的瓶子
        this.lootAt = a.lastDug;
        this.lootUntil = g.t + CH1.ai.lootTime;
        a.lastDug = null;
        goal = { type: 'drop', at: g.ahead(a, 1) };
      } else {
        const victim = this.raiding ? this.richestRival(lastMinute) : null;
        const wall = victim !== null ? this.nearestWallOf(victim) : null;
        goal = wall !== null ? { type: 'dig', cell: wall } : { type: 'drop', at: g.ahead(a, 1) };
      }
    } else {
      const items = g.looseItems.filter((it) => g.canTake(a, it));
      const notHome = (it: Item) => !this.interiorCells.includes(g.cellOf(it.hold.position.x, it.hold.position.z));
      const blocked = missing.map((k) => g.itemAtCell(k)).filter((x): x is Item => !!x && g.canTake(a, x));
      if (blocked.length) goal = { type: 'pick', item: this.nearestItem(blocked)! };
      // 抢回砖位：自己家的圈上有别人的砖、庇护所又不归自己 → 把那块砖叼走，换成自己的
      if (!goal && !built && !missing.length && foreign.length) goal = { type: 'pickWall', cell: this.nearestCell(foreign)! };
      if (!goal && this.lootAt && g.t < this.lootUntil) {
        const loot = items.filter((it) => bottle(it.kind) && notHome(it) && it.hold.position.distanceTo(this.lootAt!) < 4.5);
        if (loot.length) goal = { type: 'pick', item: this.nearestItem(loot)! };
      }
      if (!goal && missing.length) {
        // 找砖：地上的散砖，或者别人正在盖、还没闭合的墙（偷砖要多走点路也值得，按 1.3 倍距离算）
        const bricks = items.filter((it) => it.kind === 'brick' && notHome(it));
        const loose = this.nearestItem(bricks);
        const steal = this.nearestCell(g.takeableWalls().filter((k) => g.wallOwner(k) !== a.id));
        const dl = loose ? loose.hold.position.distanceTo(this.pos) : Infinity;
        const ds = steal !== null ? g.cellCenter(steal).distanceTo(this.pos) * 1.3 : Infinity;
        if (steal !== null && ds < dl) goal = { type: 'pickWall', cell: steal };
        else if (loose) goal = { type: 'pick', item: loose };
      }
      if (!goal && this.raiding && this.richestRival(lastMinute) !== null) {
        const shovels = items.filter((it) => it.kind === 'shovel');
        if (shovels.length) goal = { type: 'pick', item: this.nearestItem(shovels)! };
      }
      if (!goal) {
        const bottles = items.filter((it) => bottle(it.kind) && notHome(it));
        if (bottles.length) goal = { type: 'pick', item: this.nearestItem(bottles)! };
      }
      if (!goal) goal = { type: 'goto', at: g.cellCenter(this.interiorCells[0]), near: 1 };
    }
    this.goal = goal;
    this.path = goal ? this.route(this.targetOf(goal)) : [];
  }

  private nearestItem(list: Item[]) {
    let best: Item | null = null;
    let bd = Infinity;
    for (const it of list) {
      const d = it.hold.position.distanceTo(this.pos);
      if (d < bd) (bd = d), (best = it);
    }
    return best;
  }
  private nearestCell(list: number[]) {
    let best: number | null = null;
    let bd = Infinity;
    for (const k of list) {
      const d = this.g.cellCenter(k).distanceTo(this.pos);
      if (d < bd) (bd = d), (best = k);
    }
    return best;
  }

  /** 分数最高、值得抢的对手（你也算）；最后一分钟门槛更低 */
  private richestRival(lastMinute: boolean) {
    const g = this.g;
    let pick: number | null = null;
    let top = (lastMinute ? CH1.ai.raidMinScore.lastMinute : CH1.ai.raidMinScore.normal) - 1;
    for (const o of g.actors) {
      if (o.id === this.a.id || o.gone || !g.hasShelter(o.id)) continue;
      const s = g.score(o.id);
      if (s > top) (top = s), (pick = o.id);
    }
    return pick;
  }

  /** 对手庇护所离自己最近的一块闭合墙 */
  private nearestWallOf(owner: number) {
    return this.nearestCell(this.g.shelterWalls(owner));
  }

  /** 网格寻路：从脚下的格子走到离目标 near 以内的格子 */
  private route(t: { at: THREE.Vector3; near: number }) {
    const g = this.g;
    const N = g.N;
    const start = g.cellOf(this.pos.x, this.pos.z);
    if (start < 0) return [];
    const prev = new Int32Array(N * N).fill(-2);
    prev[start] = -1;
    const q = [start];
    for (let h = 0; h < q.length; h++) {
      const k = q[h];
      const c = g.cellCenter(k);
      if (Math.hypot(c.x - t.at.x, c.z - t.at.z) <= t.near) {
        const out: number[] = [];
        for (let i = k; i !== -1; i = prev[i]) out.unshift(i);
        return out;
      }
      for (const n of [k - 1, k + 1, k - N, k + N]) {
        if (n < 0 || n >= N * N || prev[n] !== -2) continue;
        if (Math.abs((n % N) - (k % N)) > 1) continue;
        if (!g.passable(this.a, n)) continue;
        prev[n] = k;
        q.push(n);
      }
    }
    return [];
  }
}
