import * as THREE from 'three';

/**
 * 奶蛋的动作（不用骨骼）：整颗蛋做位移、倾斜、轻微缩放。
 * 为了尽量不扭曲模型：走动完全不缩放，只靠左右摇摆 + 一前一后转动；弹跳只在起跳、落地时压扁一点点（≤7%）。
 *
 * 层级：root（世界位置、朝向，由外面控制）→ scaleG（以蛋底为支点缩放）→ tiltG（以蛋底上方一点为支点摇摆）→ 模型
 */

export type EggMode = 'idle' | 'hop' | 'walk' | 'hit' | 'thunder' | 'stun' | 'down' | 'getup' | 'win' | 'lose';
export const EGG_MODES: EggMode[] = ['idle', 'hop', 'walk', 'hit', 'thunder', 'stun', 'down', 'getup', 'win', 'lose'];

/** 动作参数：想调幅度改这里 */
export const EGG_MOTION = {
  idle: { sway: 0.035, swaySpeed: 1.3, breath: 0.01, lookEvery: [2.5, 4], look: 0.25 },
  walk: { stepTime: 0.42, rock: 0.11, twist: 0.09, lift: 0.03, lean: 0.07 },
  hop: { period: 1.2, height: 0.55, squash: 0.07, lean: 0.1 },
  /** 受击：往后仰（弧度）、时长 */
  hit: { tilt: 0.35, time: 0.45 },
  /** 被雷劈：高频抖动 */
  thunder: { shake: 0.06, speed: 55 },
  /** 眩晕：绕圈晃 */
  stun: { tilt: 0.16, speed: 4 },
  /** 倒下：往侧面倒，躺平 */
  down: { time: 0.45 },
  /** 起身：立起来 → 跳起快速转一圈 → 站好 */
  getup: { rise: 0.3, spin: 0.45, height: 0.35 },
  /** 胜利：没有手，用头倒立（翻过来头朝下），倒立着转圈 */
  win: { flip: 0.55, spinSpeed: 7, bounce: 0.04 },
  /** 失败：低头（往前倾） */
  lose: { tilt: 0.38 },
  /** 动作切换的过渡速度 */
  blend: 6,
};

interface Pose {
  y: number;
  rx: number;
  ry: number;
  rz: number;
  sx: number;
  sy: number;
}
const ZERO: Pose = { y: 0, rx: 0, ry: 0, rz: 0, sx: 1, sy: 1 };

const ease = (x: number) => x * x * (3 - 2 * x);
const seg = (t: number, a: number, b: number) => THREE.MathUtils.clamp((t - a) / (b - a), 0, 1);

export class EggMotion {
  readonly root = new THREE.Group();
  private scaleG = new THREE.Group();
  private tiltG = new THREE.Group();
  /** 蛋的高度（模型自动量出来） */
  readonly height: number;
  private weights = Object.fromEntries(EGG_MODES.map((m) => [m, m === 'idle' ? 1 : 0])) as Record<EggMode, number>;
  /** 当前动作开始了多久（一次性的动作用） */
  private modeT = 0;
  /** 蛋的半宽（算翻倒后离地多高用） */
  private halfW: number;
  private pivotH: number;
  mode: EggMode = 'idle';
  private t = 0;
  private walkT = 0;
  private hopT = 0;
  private look = 0;
  private lookTarget = 0;
  private nextLook = 2;

  /** yawOffset：模型自身朝向和 +z 不一致时用来校正 */
  constructor(model: THREE.Object3D, yawOffset = 0) {
    const box = new THREE.Box3().setFromObject(model);
    const c = box.getCenter(new THREE.Vector3());
    this.height = box.max.y - box.min.y;
    // 把模型底部中心挪到原点
    model.position.sub(new THREE.Vector3(c.x, box.min.y, c.z));
    const pivotH = this.height * 0.2;
    this.pivotH = pivotH;
    this.halfW = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) / 2;
    const inner = new THREE.Group();
    inner.rotation.y = yawOffset;
    inner.position.y = -pivotH;
    inner.add(model);
    this.tiltG.position.y = pivotH;
    this.tiltG.add(inner);
    this.scaleG.add(this.tiltG);
    this.root.add(this.scaleG);
  }

  setMode(m: EggMode) {
    if (m === 'hop' && this.mode !== 'hop') this.hopT = 0;
    this.mode = m;
    this.modeT = 0;
    // 一次性的动作立刻切过去（不慢慢混合），避免转圈、翻倒时混出奇怪的角度
    if (m === 'down' || m === 'getup' || m === 'win') for (const k of EGG_MODES) this.weights[k] = k === m ? 1 : 0;
  }

  /** 倾斜 theta 弧度后，蛋最低点会陷进地里多少（按椭圆算），往上补回来 */
  private lift(theta: number) {
    const a = this.halfW;
    const b = this.height / 2;
    const p = this.pivotH;
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    return -(p + (b - p) * c - Math.sqrt(a * a * s * s + b * b * c * c));
  }

  private hitPose(): Pose {
    const H = EGG_MOTION.hit;
    const k = Math.min(1, this.modeT / H.time);
    const s = Math.sin(Math.PI * k) * (1 - k * 0.3);
    return { y: 0, rx: -H.tilt * s, ry: 0, rz: 0, sx: 1, sy: 1 };
  }

  private thunderPose(): Pose {
    const T = EGG_MOTION.thunder;
    const a = Math.sin(this.t * T.speed) * T.shake;
    return { y: Math.abs(a) * this.height * 0.15, rx: 0, ry: 0, rz: a, sx: 1 + a * 0.3, sy: 1 - a * 0.3 };
  }

  private stunPose(): Pose {
    const S = EGG_MOTION.stun;
    return { y: 0, rx: Math.sin(this.t * S.speed) * S.tilt, ry: 0, rz: Math.cos(this.t * S.speed) * S.tilt, sx: 1, sy: 1 };
  }

  private downPose(): Pose {
    const k = Math.min(1, this.modeT / EGG_MOTION.down.time);
    // 倒下去，碰地后弹一下
    const rz = (Math.PI / 2) * (k < 0.75 ? ease(k / 0.75) * 1.05 : 1.05 - 0.05 * seg(k, 0.75, 1));
    return { y: 0, rx: 0, ry: 0, rz, sx: 1, sy: 1 };
  }

  private getupPose(): Pose {
    const G = EGG_MOTION.getup;
    const t = this.modeT;
    if (t < G.rise) return { y: 0, rx: 0, ry: 0, rz: (Math.PI / 2) * (1 - ease(t / G.rise)), sx: 1, sy: 1 };
    const k = Math.min(1, (t - G.rise) / G.spin);
    return { y: Math.sin(Math.PI * k) * G.height * this.height, rx: 0, ry: ease(k) * Math.PI * 2, rz: 0, sx: 1, sy: 1 };
  }

  private winPose(): Pose {
    const W = EGG_MOTION.win;
    const t = this.modeT;
    if (t < W.flip) {
      // 跳起来往前翻，头朝下落地
      const k = t / W.flip;
      return { y: Math.sin(Math.PI * k) * 0.45 * this.height, rx: Math.PI * ease(k), ry: 0, rz: 0, sx: 1, sy: 1 };
    }
    const u = t - W.flip;
    return { y: Math.abs(Math.sin(u * 6)) * W.bounce * this.height, rx: Math.PI, ry: (u * W.spinSpeed) % (Math.PI * 2), rz: Math.sin(u * 3) * 0.08, sx: 1, sy: 1 };
  }

  private losePose(): Pose {
    const L = EGG_MOTION.lose;
    return { y: 0, rx: L.tilt + Math.sin(this.t * 1.2) * 0.03, ry: 0, rz: 0, sx: 1, sy: 1 };
  }

  private idlePose(): Pose {
    const I = EGG_MOTION.idle;
    const b = Math.sin(this.t * 2.2) * I.breath;
    return { y: 0, rx: 0, ry: this.look, rz: Math.sin(this.t * I.swaySpeed) * I.sway, sx: 1 - b * 0.5, sy: 1 + b };
  }

  /** 走动：左边一步、右边一步。迈哪边，身体就往另一边倾、迈的那边往前转一点 */
  private walkPose(): Pose {
    const W = EGG_MOTION.walk;
    const cycle = W.stepTime * 2;
    const p = (this.walkT % cycle) / cycle;
    const side = p < 0.5 ? 1 : -1;
    const s = Math.sin(((p % 0.5) / 0.5) * Math.PI);
    return { y: s * W.lift * this.height, rx: W.lean, ry: side * s * W.twist, rz: side * s * W.rock, sx: 1, sy: 1 };
  }

  /** 弹跳：蓄力压扁 → 起跳 → 空中 → 落地压扁 → 回弹 → 停一下 */
  private hopPose(): Pose {
    const H = EGG_MOTION.hop;
    const k = this.hopT % H.period;
    const sq = H.squash;
    let y = 0;
    let sy = 1;
    let rx = 0;
    if (k < 0.12) {
      sy = 1 - sq * ease(seg(k, 0, 0.12));
    } else if (k < 0.55) {
      const f = seg(k, 0.12, 0.55);
      y = Math.sin(f * Math.PI) * H.height * this.height;
      sy = 1 - sq * (1 - ease(seg(k, 0.12, 0.2))) + Math.sin(f * Math.PI) * sq * 0.5;
      rx = Math.sin(f * Math.PI) * H.lean;
    } else if (k < 0.67) {
      sy = 1 - sq * Math.sin(seg(k, 0.55, 0.67) * Math.PI * 0.5);
      rx = -H.lean * 0.4 * (1 - seg(k, 0.55, 0.67));
    } else if (k < 0.9) {
      const f = seg(k, 0.67, 0.9);
      sy = 1 - sq * (1 - f) + Math.sin(f * Math.PI) * sq * 0.35;
    }
    // 保持体积：变矮就变宽
    return { y, rx, ry: 0, rz: 0, sx: 1 / Math.sqrt(sy), sy };
  }

  update(dt: number) {
    this.t += dt;
    this.walkT += dt;
    this.hopT += dt;
    this.modeT += dt;
    // 待机时偶尔左右看看
    if (this.t > this.nextLook) {
      const [a, b] = EGG_MOTION.idle.lookEvery;
      this.nextLook = this.t + a + Math.random() * (b - a);
      this.lookTarget = [-1, 0, 0, 1][Math.floor(Math.random() * 4)] * EGG_MOTION.idle.look;
    }
    this.look += (this.lookTarget - this.look) * Math.min(1, dt * 3);

    const k = Math.min(1, dt * EGG_MOTION.blend);
    for (const m of EGG_MODES) this.weights[m] += ((m === this.mode ? 1 : 0) - this.weights[m]) * k;
    const W = this.weights;
    const poses: [Pose, number][] = [
      [this.idlePose(), W.idle],
      [this.walkPose(), W.walk],
      [this.hopPose(), W.hop],
      [this.hitPose(), W.hit],
      [this.thunderPose(), W.thunder],
      [this.stunPose(), W.stun],
      [this.downPose(), W.down],
      [this.getupPose(), W.getup],
      [this.winPose(), W.win],
      [this.losePose(), W.lose],
    ].filter(([, w]) => (w as number) > 1e-3) as [Pose, number][];
    const sum = poses.reduce((s, [, w]) => s + w, 0) || 1;
    const out = { ...ZERO, sx: 0, sy: 0 };
    for (const [p, w] of poses) {
      const f = w / sum;
      out.y += p.y * f;
      out.rx += p.rx * f;
      out.ry += p.ry * f;
      out.rz += p.rz * f;
      out.sx += p.sx * f;
      out.sy += p.sy * f;
    }
    // 倾斜、翻倒后把蛋抬回地面上
    this.scaleG.position.y = out.y + this.lift(Math.min(Math.PI, Math.hypot(out.rx, out.rz)));
    this.scaleG.scale.set(out.sx, out.sy, out.sx);
    this.tiltG.rotation.set(out.rx, out.ry, out.rz);
  }
}
