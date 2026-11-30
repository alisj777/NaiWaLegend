import * as THREE from 'three';
import { MarchingCubes } from 'three/examples/jsm/objects/MarchingCubes.js';

/**
 * 奶蛙 3D 模型（黏土融合版）。
 * 做法：身体、手臂、腿、手脚都写成"距离场"形状，用平滑融合（像黏土捏在一起）合成一整块，
 * 再用 Marching Cubes 生成一个无缝的网格 —— 没有拼接缝，动起来不会撕裂。
 * 然后按距离给每个顶点分配骨骼权重，做成可动画的 SkinnedMesh。
 *
 * 想改造型：改下面 SHAPE 里的数字（单位：米，脚底 y=0，身高约 2.4，面朝 +z）。
 */

export const COLORS = {
  body: 0xe2a92f, // 奶黄
  belly: 0xeadb9c, // 奶油色肚皮
  olive: 0x535a22, // 手、脚
  eye: 0x9cc05c, // 眼睛外圈
  pupil: 0x143d1a,
  mouth: 0x4a3512,
};

type V3 = [number, number, number];

/** 造型参数：改这里就能调形象 */
export const SHAPE = {
  /** 身体由三个椭球融合：下腹、胸口、头（中心, 半径） */
  belly: { c: [0, 1.02, 0] as V3, r: [0.59, 0.44, 0.53] as V3 },
  chest: { c: [0, 1.62, 0] as V3, r: [0.42, 0.48, 0.38] as V3 },
  head: { c: [0, 2.17, 0.01] as V3, r: [0.225, 0.26, 0.205] as V3 },
  /** 肚皮前凸（只是轻微鼓起，与身体一体） */
  bellyBulge: { c: [0, 1.25, 0.22] as V3, r: [0.48, 0.42, 0.25] as V3 },
  /** 肚皮奶油色区域（正面看的椭圆：中心 y、半宽、半高） */
  bellyPatch: { y: 1.27, w: 0.5, h: 0.43 },
  /** 手臂（T 字姿势，左边为正 x）：肩、肘、腕和各处粗细 */
  arm: { shoulder: [0.36, 1.66, 0] as V3, elbow: [0.7, 1.63, 0.02] as V3, wrist: [0.99, 1.6, 0] as V3, r: [0.15, 0.13, 0.085] },
  /** 腿：胯、膝、踝和各处粗细 */
  leg: { hip: [0.29, 0.82, 0.02] as V3, knee: [0.28, 0.47, 0.05] as V3, ankle: [0.33, 0.15, 0.04] as V3, r: [0.17, 0.12, 0.065] },
  /** 眼睛：位置（左眼 x 为正）、眼球半径 */
  eye: { x: 0.13, y: 2.27, r: 0.072 },
  mouth: { y: 2.145, w: 0.075 },
  /** 融合的圆滑程度（越大越"糊"在一起） */
  blend: { body: 0.3, head: 0.25, arm: 0.12, leg: 0.1, hand: 0.03, foot: 0.05 },
};

// ───────── 距离场工具 ─────────

const v = (a: V3) => new THREE.Vector3(...a);
const mirror = (a: V3, s: number): V3 => [a[0] * s, a[1], a[2]];

function sdEllipsoid(px: number, py: number, pz: number, c: V3, r: V3) {
  const x = px - c[0], y = py - c[1], z = pz - c[2];
  const k0 = Math.hypot(x / r[0], y / r[1], z / r[2]);
  const k1 = Math.hypot(x / (r[0] * r[0]), y / (r[1] * r[1]), z / (r[2] * r[2]));
  return k1 === 0 ? -Math.min(...r) : (k0 * (k0 - 1)) / k1;
}

/** 两头半径不同的圆锥（两端是球） */
function sdRoundCone(px: number, py: number, pz: number, a: V3, b: V3, r1: number, r2: number) {
  const bax = b[0] - a[0], bay = b[1] - a[1], baz = b[2] - a[2];
  const l2 = bax * bax + bay * bay + baz * baz;
  const rr = r1 - r2;
  const a2 = l2 - rr * rr;
  const il2 = 1 / l2;
  const pax = px - a[0], pay = py - a[1], paz = pz - a[2];
  const y = pax * bax + pay * bay + paz * baz;
  const z = y - l2;
  const xx = pax * l2 - bax * y, xy = pay * l2 - bay * y, xz = paz * l2 - baz * y;
  const x2 = xx * xx + xy * xy + xz * xz;
  const y2 = y * y * l2;
  const z2 = z * z * l2;
  const k = Math.sign(rr) * rr * rr * x2;
  if (Math.sign(z) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - r2;
  if (Math.sign(y) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - r1;
  return (Math.sqrt(x2 * a2 * il2) + y * rr) * il2 - r1;
}

/** 平滑融合 */
function smin(a: number, b: number, k: number) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

/** 手（T 字姿势，掌心朝下，手指朝外），s=1 左手 / -1 右手 */
function sdHand(px: number, py: number, pz: number, s: number) {
  const W = SHAPE.arm.wrist;
  const hx = W[0] + 0.07;
  let d = sdEllipsoid(px * s, py, pz, [hx, W[1] - 0.01, 0], [0.085, 0.042, 0.078]);
  for (const fz of [-0.052, -0.018, 0.018, 0.052]) {
    const len = 0.1 - Math.abs(fz) * 0.25;
    d = smin(d, sdRoundCone(px * s, py, pz, [hx + 0.04, W[1] - 0.012, fz], [hx + 0.04 + len, W[1] - 0.025, fz * 1.25], 0.036, 0.032), SHAPE.blend.hand);
  }
  // 拇指朝前
  d = smin(d, sdRoundCone(px * s, py, pz, [hx - 0.02, W[1] - 0.01, 0.05], [hx + 0.02, W[1] - 0.02, 0.13], 0.036, 0.03), SHAPE.blend.hand);
  return d;
}

/** 脚：扁平脚掌 + 4 个脚趾，脚尖朝前略外撇 */
function sdFoot(px: number, py: number, pz: number, s: number) {
  const A = SHAPE.leg.ankle;
  // 转到脚的局部坐标（绕 y 轴外撇）
  const ang = 0.35;
  const lx0 = px * s - (A[0] + 0.02);
  const lz0 = pz - 0.06;
  const lx = lx0 * Math.cos(ang) - lz0 * Math.sin(ang);
  const lz = lx0 * Math.sin(ang) + lz0 * Math.cos(ang);
  let d = sdEllipsoid(lx, py, lz, [0, 0.055, 0.02], [0.12, 0.055, 0.17]);
  [-0.08, -0.028, 0.028, 0.08].forEach((tx, i) => {
    const tz = 0.17 - Math.abs(i - 1.5) * 0.02;
    d = smin(d, sdEllipsoid(lx, py, lz, [tx * 1.05, 0.04, tz], [0.042, 0.038, 0.058]), 0.02);
  });
  return d;
}

/** 不含眼睛的身体（用来找脸上的表面位置） */
function sdBase(x: number, y: number, z: number) {
  const S = SHAPE;
  let d = smin(sdEllipsoid(x, y, z, S.belly.c, S.belly.r), sdEllipsoid(x, y, z, S.chest.c, S.chest.r), S.blend.body);
  d = smin(d, sdEllipsoid(x, y, z, S.head.c, S.head.r), S.blend.head);
  d = smin(d, sdEllipsoid(x, y, z, S.bellyBulge.c, S.bellyBulge.r), 0.15);
  for (const s of [1, -1]) {
    const A = S.arm;
    const arm = Math.min(
      sdRoundCone(x, y, z, mirror(A.shoulder, s), mirror(A.elbow, s), A.r[0], A.r[1]),
      sdRoundCone(x, y, z, mirror(A.elbow, s), mirror(A.wrist, s), A.r[1], A.r[2]),
    );
    d = smin(d, smin(arm, sdHand(x, y, z, s), 0.05), S.blend.arm);
    const L = S.leg;
    const leg = smin(
      sdRoundCone(x, y, z, mirror(L.hip, s), mirror(L.knee, s), L.r[0], L.r[1]),
      sdRoundCone(x, y, z, mirror(L.knee, s), mirror(L.ankle, s), L.r[1], L.r[2]),
      0.04,
    );
    d = smin(d, smin(leg, sdFoot(x, y, z, s), S.blend.foot), S.blend.leg);
  }
  return d;
}

/** 从正前方往里找表面：返回表面点和法线 */
function surfaceFront(x: number, y: number, sdf: (x: number, y: number, z: number) => number) {
  let z = 1;
  while (z > -1 && sdf(x, y, z) > 0) z -= 0.002;
  const e = 0.003;
  const n = new THREE.Vector3(
    sdf(x + e, y, z) - sdf(x - e, y, z),
    sdf(x, y + e, z) - sdf(x, y - e, z),
    sdf(x, y, z + e) - sdf(x, y, z - e),
  ).normalize();
  return { p: new THREE.Vector3(x, y, z), n };
}

// ───────── 骨骼 ─────────

interface BoneDef {
  name: string;
  parent: string | null;
  head: V3; // 骨骼起点（关节位置）
  tail: V3; // 骨骼终点（用来算权重）
  r: number; // 这段骨骼带动的"肉"的粗细
}

function boneDefs(): BoneDef[] {
  const A = SHAPE.arm;
  const L = SHAPE.leg;
  const W = A.wrist;
  const defs: BoneDef[] = [
    { name: 'hips', parent: null, head: [0, 0.8, 0], tail: [0, 1.15, 0], r: 0.55 },
    { name: 'spine', parent: 'hips', head: [0, 1.15, 0], tail: [0, 1.6, 0], r: 0.55 },
    { name: 'chest', parent: 'spine', head: [0, 1.6, 0], tail: [0, 2.0, 0], r: 0.4 },
    { name: 'head', parent: 'chest', head: [0, 2.0, 0], tail: [0, 2.45, 0], r: 0.23 },
  ];
  for (const [s, side] of [[1, 'L'], [-1, 'R']] as const) {
    defs.push(
      { name: `upperArm${side}`, parent: 'chest', head: mirror(A.shoulder, s), tail: mirror(A.elbow, s), r: A.r[0] },
      { name: `foreArm${side}`, parent: `upperArm${side}`, head: mirror(A.elbow, s), tail: mirror(W, s), r: A.r[1] },
      { name: `hand${side}`, parent: `foreArm${side}`, head: mirror(W, s), tail: [s * (W[0] + 0.24), W[1] - 0.02, 0], r: 0.07 },
      { name: `thigh${side}`, parent: 'hips', head: mirror(L.hip, s), tail: mirror(L.knee, s), r: L.r[0] },
      { name: `shin${side}`, parent: `thigh${side}`, head: mirror(L.knee, s), tail: mirror(L.ankle, s), r: L.r[1] },
      { name: `foot${side}`, parent: `shin${side}`, head: mirror(L.ankle, s), tail: [s * 0.4, 0.05, 0.26], r: 0.07 },
    );
  }
  return defs;
}

/** 从 a 到 b 的平滑过渡（a、b 可以反着写：a 处为 0，b 处为 1） */
function ramp(x: number, a: number, b: number) {
  const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

function segDist(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3) {
  const ab = b.clone().sub(a);
  const t = THREE.MathUtils.clamp(p.clone().sub(a).dot(ab) / ab.lengthSq(), 0, 1);
  return p.distanceTo(a.clone().addScaledVector(ab, t));
}

// ───────── 生成 ─────────

export interface NaiwaRig {
  root: THREE.Group;
  mesh: THREE.SkinnedMesh;
  bones: Record<string, THREE.Bone>;
  pupils: THREE.Object3D[];
  clips: THREE.AnimationClip[];
}

function clay(opts: THREE.MeshPhysicalMaterialParameters) {
  return new THREE.MeshPhysicalMaterial({ roughness: 0.72, metalness: 0, sheen: 0.35, sheenRoughness: 0.8, sheenColor: new THREE.Color(0xfff4d6), ...opts });
}

/** resolution 越大越精细（也越慢）。160 大约 1～3 秒 */
export function buildNaiwaSdf(resolution = 160, palette: typeof COLORS = COLORS): NaiwaRig {
  const COLORS = palette;
  const S = SHAPE;
  // 眼球位置：贴在脸上
  const eyes = [1, -1].map((s) => {
    const { p, n } = surfaceFront(s * S.eye.x, S.eye.y, sdBase);
    const out = n.clone().lerp(new THREE.Vector3(0, 0, 1), 0.4).normalize();
    return { c: p.clone().addScaledVector(out, -S.eye.r * 0.45), n: out };
  });
  const sdf = (x: number, y: number, z: number) => {
    let d = sdBase(x, y, z);
    for (const e of eyes) d = smin(d, Math.hypot(x - e.c.x, y - e.c.y, z - e.c.z) - S.eye.r, 0.025);
    return d;
  };

  // 颜色：按部位上色，交界处柔和过渡
  const cBody = new THREE.Color(COLORS.body);
  const cBelly = new THREE.Color(COLORS.belly);
  const cOlive = new THREE.Color(COLORS.olive);
  const cEye = new THREE.Color(COLORS.eye);
  const tmp = new THREE.Color();
  const colorAt = (x: number, y: number, z: number) => {
    tmp.copy(cBody);
    // 肚皮
    const bp = S.bellyPatch;
    const q = (x / bp.w) ** 2 + ((y - bp.y) / bp.h) ** 2;
    if (z > 0.12) tmp.lerp(cBelly, ramp(q, 1.04, 0.94));
    // 手（手腕往外）
    if (y > 1.35) tmp.lerp(cOlive, ramp(Math.abs(x), S.arm.wrist[0] - 0.02, S.arm.wrist[0] + 0.05));
    // 小腿往下渐变成橄榄绿
    if (y < 0.5) tmp.lerp(cOlive, ramp(y, 0.38, 0.12));
    // 眼睛外圈
    for (const e of eyes) {
      const d = Math.hypot(x - e.c.x, y - e.c.y, z - e.c.z);
      tmp.lerp(cEye, ramp(d, S.eye.r + 0.012, S.eye.r - 0.004));
    }
    return tmp;
  };

  // Marching Cubes：在立方体网格上采样距离场
  const HALF = 1.3;
  const CY = 1.22;
  const mc = new MarchingCubes(resolution, new THREE.MeshBasicMaterial(), false, true, 400000);
  mc.isolation = 0;
  const n = resolution;
  for (let zi = 0; zi < n; zi++) {
    const z = ((zi - n / 2) / (n / 2)) * HALF;
    for (let yi = 0; yi < n; yi++) {
      const y = ((yi - n / 2) / (n / 2)) * HALF + CY;
      for (let xi = 0; xi < n; xi++) {
        const x = ((xi - n / 2) / (n / 2)) * HALF;
        const q = xi + yi * n + zi * n * n;
        // 明显在身体外面的点直接跳过，省时间
        const far = Math.abs(z) > 0.7 || (Math.abs(x) > 0.75 && (y < 1.3 || y > 1.95));
        const d = far ? 0.2 : sdf(x, y, z);
        mc.field[q] = -d;
        if (d < 0.05) {
          const c = colorAt(x, y, z);
          mc.palette[q * 3] = c.r;
          mc.palette[q * 3 + 1] = c.g;
          mc.palette[q * 3 + 2] = c.b;
        }
      }
    }
  }
  mc.update();

  // 拷贝成普通几何体（换回世界坐标）
  const count = mc.count;
  const pos = new Float32Array(count * 3);
  const nor = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const nv = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    pos[i * 3] = mc.positionArray[i * 3] * HALF;
    pos[i * 3 + 1] = mc.positionArray[i * 3 + 1] * HALF + CY;
    pos[i * 3 + 2] = mc.positionArray[i * 3 + 2] * HALF;
    nv.fromArray(mc.normalArray, i * 3).normalize();
    nv.toArray(nor, i * 3);
    col.set(mc.colorArray.subarray(i * 3, i * 3 + 3), i * 3);
  }
  mc.geometry.dispose();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));

  // 骨骼
  const defs = boneDefs();
  const bones: Record<string, THREE.Bone> = {};
  for (const d of defs) {
    const b = new THREE.Bone();
    b.name = d.name;
    const h = v(d.head);
    if (d.parent) {
      const ph = v(defs.find((x) => x.name === d.parent)!.head);
      b.position.copy(h.sub(ph));
      bones[d.parent].add(b);
    } else b.position.copy(h);
    bones[d.name] = b;
  }
  const boneList = defs.map((d) => bones[d.name]);

  // 蒙皮权重：离哪段骨骼的"肉"越近，越跟着那段骨骼动；取最近的 4 段并归一化
  const skinIndex = new Uint16Array(count * 4);
  const skinWeight = new Float32Array(count * 4);
  const segs = defs.map((d) => ({ a: v(d.head), b: v(d.tail), r: d.r }));
  const p = new THREE.Vector3();
  const scores = new Float32Array(defs.length);
  for (let i = 0; i < count; i++) {
    p.fromArray(pos, i * 3);
    for (let j = 0; j < segs.length; j++) {
      const s = segs[j];
      const d = Math.max(0, segDist(p, s.a, s.b) - s.r) + 0.025;
      scores[j] = 1 / d ** 4;
    }
    const order = [...scores.keys()].sort((a, b) => scores[b] - scores[a]).slice(0, 4);
    const sum = order.reduce((t, j) => t + scores[j], 0);
    order.forEach((j, k) => {
      skinIndex[i * 4 + k] = j;
      skinWeight[i * 4 + k] = scores[j] / sum;
    });
  }
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndex, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4));

  const mesh = new THREE.SkinnedMesh(geo, clay({ vertexColors: true }));
  mesh.name = 'naiwa_body';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  const root = new THREE.Group();
  root.name = 'naiwa';
  root.add(bones.hips);
  root.add(mesh);
  root.updateMatrixWorld(true); // 绑定前先算好骨骼位置，否则模型会被拉歪
  mesh.bind(new THREE.Skeleton(boneList));

  // 眼珠、高光、嘴、肚脐：小零件挂在骨骼上跟着动
  const headPos = v(defs.find((d) => d.name === 'head')!.head);
  const pupils: THREE.Object3D[] = [];
  const mPupil = new THREE.MeshPhysicalMaterial({ color: COLORS.pupil, roughness: 0.25, clearcoat: 0.6 });
  for (const e of eyes) {
    const g = new THREE.Group();
    g.position.copy(e.c.clone().addScaledVector(e.n, S.eye.r - 0.006).sub(headPos));
    g.lookAt(g.position.clone().add(e.n));
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), mPupil);
    pupil.scale.set(0.027, 0.033, 0.014);
    const hi = new THREE.Mesh(new THREE.SphereGeometry(0.008, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    hi.position.set(0.009, 0.013, 0.012);
    g.add(pupil, hi);
    bones.head.add(g);
    pupils.push(g);
  }
  const mouthPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 14; i++) {
    const x = -S.mouth.w + (i / 14) * S.mouth.w * 2;
    const sp = surfaceFront(x, S.mouth.y - 0.006 * Math.cos((x / S.mouth.w) * Math.PI * 0.5), sdf);
    mouthPts.push(sp.p.addScaledVector(sp.n, 0.002).sub(headPos));
  }
  bones.head.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(mouthPts), 28, 0.0055, 8), new THREE.MeshStandardMaterial({ color: COLORS.mouth, roughness: 0.9 })));
  const nav = surfaceFront(0, 1.1, sdf);
  const navel = new THREE.Mesh(new THREE.SphereGeometry(0.03, 20, 12), clay({ color: 0xdcc78a }));
  navel.scale.z = 0.35;
  navel.position.copy(nav.p.clone().sub(v(defs.find((d) => d.name === 'spine')!.head)));
  navel.lookAt(navel.position.clone().add(nav.n));
  bones.spine.add(navel);

  return { root, mesh, bones, pupils, clips: buildClips() };
}

// ───────── 动作 ─────────

function qTrack(bone: string, times: number[], eulers: V3[]) {
  const vals: number[] = [];
  const q = new THREE.Quaternion();
  for (const e of eulers) q.setFromEuler(new THREE.Euler(...e)).toArray(vals, vals.length);
  return new THREE.QuaternionKeyframeTrack(`${bone}.quaternion`, times, vals);
}

function buildClips(): THREE.AnimationClip[] {
  const hipsY = 0.8;
  const ARM_DOWN = 0.95; // 手臂从 T 字放下来的角度（弧度）
  const arms = (times: number[], swing: number[] = times.map(() => 0)) => [
    qTrack('upperArmL', times, swing.map((sw) => [sw, 0, -ARM_DOWN] as V3)),
    qTrack('upperArmR', times, swing.map((sw) => [-sw, 0, ARM_DOWN] as V3)),
    qTrack('foreArmL', times, times.map(() => [0, -0.35, -0.15] as V3)),
    qTrack('foreArmR', times, times.map(() => [0, 0.35, 0.15] as V3)),
  ];

  // 待机：手臂放下，呼吸时胸口一鼓一缩，身体轻轻晃
  const ti = [0, 1.5, 3];
  const idle = new THREE.AnimationClip('idle', 3, [
    ...arms(ti),
    new THREE.VectorKeyframeTrack('spine.scale', ti, [1, 1, 1, 1.015, 1.02, 1.025, 1, 1, 1]),
    qTrack('spine', ti, [[0, 0, 0.025], [0, 0, -0.025], [0, 0, 0.025]]),
  ]);

  // 走路：憨憨地左右摇摆
  const tw = [0, 0.3, 0.6, 0.9, 1.2];
  const sw = 0.45;
  const walk = new THREE.AnimationClip('walk', 1.2, [
    ...arms(tw, [0.25, 0, -0.25, 0, 0.25]),
    qTrack('thighL', tw, [[-sw, 0, 0], [0, 0, 0], [sw, 0, 0], [0, 0, 0], [-sw, 0, 0]]),
    qTrack('thighR', tw, [[sw, 0, 0], [0, 0, 0], [-sw, 0, 0], [0, 0, 0], [sw, 0, 0]]),
    qTrack('shinL', tw, [[0.1, 0, 0], [0.45, 0, 0], [0.05, 0, 0], [0.1, 0, 0], [0.1, 0, 0]]),
    qTrack('shinR', tw, [[0.05, 0, 0], [0.1, 0, 0], [0.1, 0, 0], [0.45, 0, 0], [0.05, 0, 0]]),
    qTrack('hips', tw, [[0.03, 0, 0.07], [0.03, 0, 0], [0.03, 0, -0.07], [0.03, 0, 0], [0.03, 0, 0.07]]),
    new THREE.VectorKeyframeTrack('hips.position', tw, [0, hipsY, 0, 0, hipsY + 0.05, 0, 0, hipsY, 0, 0, hipsY + 0.05, 0, 0, hipsY, 0]),
  ]);

  // 蹦一下：下蹲挤扁 → 起跳拉长 → 落地挤扁
  const tj = [0, 0.25, 0.55, 0.85, 1.05, 1.3, 1.7];
  const H = [0, -0.08, 0.55, 0, -0.08, 0, 0];
  const SY = [1, 0.88, 1.08, 1, 0.85, 1, 1];
  const SX = SY.map((y) => 1 + (1 - y) * 0.7);
  const jump = new THREE.AnimationClip('jump', 1.7, [
    ...arms(tj),
    new THREE.VectorKeyframeTrack('hips.position', tj, tj.flatMap((_, i) => [0, hipsY + H[i], 0])),
    new THREE.VectorKeyframeTrack('spine.scale', tj, tj.flatMap((_, i) => [SX[i], SY[i], SX[i]])),
    qTrack('thighL', tj, tj.map((_, i) => [H[i] > 0.1 ? -0.3 : H[i] < 0 ? -0.35 : 0, 0, 0] as V3)),
    qTrack('thighR', tj, tj.map((_, i) => [H[i] > 0.1 ? -0.3 : H[i] < 0 ? -0.35 : 0, 0, 0] as V3)),
    qTrack('shinL', tj, tj.map((_, i) => [H[i] !== 0 ? 0.6 : 0, 0, 0] as V3)),
    qTrack('shinR', tj, tj.map((_, i) => [H[i] !== 0 ? 0.6 : 0, 0, 0] as V3)),
  ]);

  // 踢腿：右腿往后收 → 猛地往前踢 → 收回（第三章奶蛙"一只脚走路，一只脚踢人"）
  const tk = [0, 0.1, 0.18, 0.32, 0.5];
  const kick = new THREE.AnimationClip('kick', 0.5, [
    ...arms(tk, [0, 0.3, -0.4, -0.3, 0]),
    qTrack('thighR', tk, [[0, 0, 0], [0.45, 0, 0], [-1.45, 0, 0.1], [-1.3, 0, 0.1], [0, 0, 0]]),
    qTrack('shinR', tk, [[0, 0, 0], [0.9, 0, 0], [-0.05, 0, 0], [0.1, 0, 0], [0, 0, 0]]),
    qTrack('thighL', tk, [[0, 0, 0], [-0.1, 0, 0], [0.15, 0, 0], [0.12, 0, 0], [0, 0, 0]]),
    qTrack('hips', tk, [[0, 0, 0], [0.12, 0, 0], [-0.22, 0, 0], [-0.18, 0, 0], [0, 0, 0]]),
  ]);

  return [idle, walk, jump, kick];
}
