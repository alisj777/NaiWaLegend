import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { buildNaiwaSdf, COLORS, NaiwaRig } from './naiwaSdf';
import { buildEnvironment, FIELD, inField, shadow } from './env';
import { Coin, Fx, Nameplate, nameplate, sfx, spawnCoins, updateCoins } from './fx';

/**
 * 3D 战斗原型（scene3d.html）：奶蛙在草地上踢阴暗小奶蛙。
 * 重点是"3D 体验感"：镜头跟随、名字牌血条、伤害数字、受击闪白、击退、顿帧、镜头震动、粒子、金币掉落吸附、音效。
 * 操作：WASD / 方向键走路，J 或空格踢；手机用左下摇杆 + 右下"踢"按钮。
 * 网址参数（截图用）：?demo=1 自动打怪  ?t=秒 模拟到这一秒定格
 */

const q = new URLSearchParams(location.search);
const app = document.getElementById('app')!;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xcfe3ee, 35, 160);
const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 400);

// 灯光
scene.add(new THREE.HemisphereLight(0xdcecff, 0x5b7a3a, 1.15));
const sun = new THREE.DirectionalLight(0xffe2b8, 2.5);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.radius = 4;
sun.shadow.bias = -0.0005;
Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 1, far: 80 });
scene.add(sun, sun.target);
const SUN_DIR = new THREE.Vector3(-0.8, 1.1, -0.6).normalize();

const env = buildEnvironment(scene);
const fx = new Fx(scene);

// ───────── 玩家：奶蛙 ─────────

const rig = buildNaiwaSdf(140);
const hero = shadow(rig.root);
scene.add(hero);
hero.position.set(0, 0, 3);
const mixer = new THREE.AnimationMixer(hero);
const act = Object.fromEntries(rig.clips.map((c) => [c.name, mixer.clipAction(c)]));
act.idle.play();
act.walk.play().setEffectiveWeight(0);
act.kick.setLoop(THREE.LoopOnce, 1);
const player = { hp: 100, max: 100, vel: new THREE.Vector3(), kickCd: 0, kickT: -1, hitDone: false, hurtCd: 0, coins: 0 };

// ───────── 敌人：阴暗小奶蛙 ─────────

const DARK = { body: 0x5b3a82, belly: 0x9c7ccb, olive: 0x2b2040, eye: 0xd08cff, pupil: 0x2a0a3a, mouth: 0x1a0a20 } satisfies typeof COLORS;
const darkRig: NaiwaRig = buildNaiwaSdf(100, DARK);
document.getElementById('loading')?.remove();

interface Enemy {
  root: THREE.Object3D;
  mats: THREE.MeshPhysicalMaterial[];
  mixer: THREE.AnimationMixer;
  walk: THREE.AnimationAction;
  idle: THREE.AnimationAction;
  hp: number;
  max: number;
  level: number;
  plate: Nameplate;
  vel: THREE.Vector3;
  knock: THREE.Vector3;
  flash: number;
  squash: number;
  attackCd: number;
  wander: THREE.Vector3;
}
const enemies: Enemy[] = [];
const ENEMY_SCALE = 0.75;

function randomSpot(minFromPlayer = 6) {
  for (;;) {
    const p = new THREE.Vector3((Math.random() * 2 - 1) * FIELD.rx, 0, (Math.random() * 2 - 1) * FIELD.rz);
    if (!inField(p.x, p.z, 2)) continue;
    if (p.distanceTo(hero.position) < minFromPlayer) continue;
    if (env.blockers.some((b) => Math.hypot(p.x - b.x, p.z - b.z) < b.r + 1)) continue;
    return p;
  }
}

function spawnEnemy() {
  const root = SkeletonUtils.clone(darkRig.root);
  const mats: THREE.MeshPhysicalMaterial[] = [];
  root.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (m.isSkinnedMesh) {
      m.material = (m.material as THREE.MeshPhysicalMaterial).clone();
      mats.push(m.material as THREE.MeshPhysicalMaterial);
    }
  });
  shadow(root);
  root.scale.setScalar(ENEMY_SCALE);
  root.position.copy(randomSpot());
  scene.add(root);
  const mx = new THREE.AnimationMixer(root);
  const clip = (n: string) => mx.clipAction(darkRig.clips.find((c) => c.name === n)!);
  const idle = clip('idle').play();
  const walk = clip('walk').play().setEffectiveWeight(0);
  const level = 3 + Math.floor(Math.random() * 6);
  const max = 30 + level * 6;
  const plate = nameplate('阴暗小奶蛙', level);
  plate.obj.position.set(0, 2.3 / ENEMY_SCALE + 0.4, 0);
  plate.obj.scale.multiplyScalar(1 / ENEMY_SCALE);
  root.add(plate.obj);
  const e: Enemy = { root, mats, mixer: mx, walk, idle, hp: max, max, level, plate, vel: new THREE.Vector3(), knock: new THREE.Vector3(), flash: 0, squash: 0, attackCd: 1, wander: randomSpot(0) };
  enemies.push(e);
  // 出场：从地里"噗"地冒出来
  fx.burst(root.position.clone().setY(0.3), 0x9c7ccb, 10, 3);
  fx.shock(root.position, 0xc8a8ff, 1.4);
}
for (let i = 0; i < 6; i++) spawnEnemy();

// ───────── 输入 ─────────

const keys = new Set<string>();
addEventListener('keydown', (e) => {
  keys.add(e.key.toLowerCase());
  if (e.key === ' ' || e.key.toLowerCase() === 'j') attack();
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
const stick = { x: 0, y: 0, id: -1 };
{
  const base = document.getElementById('stick')!;
  const knob = document.getElementById('knob')!;
  const R = 50;
  const move = (e: PointerEvent) => {
    const r = base.getBoundingClientRect();
    let dx = e.clientX - (r.left + r.width / 2);
    let dy = e.clientY - (r.top + r.height / 2);
    const l = Math.hypot(dx, dy);
    if (l > R) {
      dx *= R / l;
      dy *= R / l;
    }
    stick.x = dx / R;
    stick.y = dy / R;
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
  };
  base.addEventListener('pointerdown', (e) => {
    stick.id = e.pointerId;
    base.setPointerCapture(e.pointerId);
    move(e);
  });
  base.addEventListener('pointermove', (e) => e.pointerId === stick.id && move(e));
  const up = () => {
    stick.id = -1;
    stick.x = stick.y = 0;
    knob.style.transform = '';
  };
  base.addEventListener('pointerup', up);
  base.addEventListener('pointercancel', up);
  document.getElementById('kick')!.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    attack();
  });
}

// ───────── 界面 ─────────

const hpFill = document.getElementById('hpfill')!;
const coinText = document.getElementById('coins')!;
const hurtFx = document.getElementById('hurt')!;
function updateHud() {
  hpFill.style.width = `${(player.hp / player.max) * 100}%`;
  coinText.textContent = String(player.coins);
}

// ───────── 战斗 ─────────

let hitStop = 0;
let shake = 0;

function nearestEnemy(range: number) {
  let best: Enemy | null = null;
  let bd = range;
  for (const e of enemies) {
    const d = e.root.position.distanceTo(hero.position);
    if (d < bd) {
      bd = d;
      best = e;
    }
  }
  return best;
}

function attack() {
  if (player.kickCd > 0) return;
  player.kickCd = 0.5;
  player.kickT = 0;
  player.hitDone = false;
  // 自动转向附近的敌人（手感更好）
  const t = nearestEnemy(3.2);
  if (t) hero.rotation.y = Math.atan2(t.root.position.x - hero.position.x, t.root.position.z - hero.position.z);
  act.kick.reset().setEffectiveWeight(1).fadeIn(0.04).play();
  sfx.swing();
}

/** 踢腿打到脚的那一刻（动作第 0.16 秒）结算伤害 */
function kickImpact() {
  const fwd = new THREE.Vector3(Math.sin(hero.rotation.y), 0, Math.cos(hero.rotation.y));
  const foot = hero.position.clone().addScaledVector(fwd, 1.1).setY(0.9);
  let any = false;
  for (const e of [...enemies]) {
    const to = e.root.position.clone().sub(hero.position).setY(0);
    const d = to.length();
    if (d > 2.4 || to.normalize().dot(fwd) < 0.3) continue;
    any = true;
    const crit = Math.random() < 0.2;
    const dmg = Math.round((10 + Math.random() * 6) * (crit ? 2 : 1));
    e.hp -= dmg;
    e.plate.set(e.hp, e.max);
    e.flash = 0.12;
    e.squash = 1;
    e.knock.copy(to).multiplyScalar(crit ? 11 : 7).setY(0);
    e.attackCd = Math.max(e.attackCd, 0.8);
    const head = e.root.position.clone().setY(2.1);
    fx.damage(head, dmg, crit ? 'crit' : 'normal');
    const contact = e.root.position.clone().addScaledVector(fwd, -0.4).setY(1);
    fx.flash(contact, crit ? 0xfff0a0 : 0xffffff);
    fx.burst(contact, 0xb48cff, crit ? 18 : 10, crit ? 6 : 4.5);
    fx.burst(contact, 0xffffff, 5, 5, 0.05);
    if (crit) fx.shock(e.root.position, 0xffd84a, 2.2);
    sfx.hit(crit);
    hitStop = Math.max(hitStop, crit ? 0.12 : 0.07);
    shake = Math.max(shake, crit ? 0.35 : 0.18);
    if (e.hp <= 0) killEnemy(e);
  }
  if (!any) fx.burst(foot.setY(0.2), 0xd8e8a0, 5, 2, 0.05); // 踢空：扬起一点草屑
}

function killEnemy(e: Enemy) {
  enemies.splice(enemies.indexOf(e), 1);
  const p = e.root.position.clone();
  // 先被踢飞一小段再"噗"地消失
  const v = e.knock.clone().multiplyScalar(0.6).setY(6);
  let t = 0;
  const tick = (dt: number) => {
    t += dt;
    v.y -= 20 * dt;
    e.root.position.addScaledVector(v, dt);
    e.root.rotation.x -= dt * 8;
    if (t < 0.35) return false;
    scene.remove(e.root);
    const at = e.root.position.clone().setY(Math.max(0.6, e.root.position.y));
    fx.burst(at, 0x7a52b0, 26, 6, 0.12);
    fx.burst(at, 0xffffff, 10, 4, 0.06);
    fx.shock(p, 0xc8a8ff, 3);
    sfx.pop();
    spawnCoins(scene, coins, at, 3 + Math.floor(Math.random() * 4));
    setTimeout(spawnEnemy, 3500);
    return true;
  };
  dying.push(tick);
}
const dying: ((dt: number) => boolean)[] = [];
const coins: Coin[] = [];

function hurtPlayer(from: Enemy) {
  if (player.hurtCd > 0) return;
  player.hurtCd = 0.6;
  const dmg = Math.round(4 + Math.random() * 4 + from.level * 0.5);
  player.hp = Math.max(0, player.hp - dmg);
  fx.damage(hero.position.clone().setY(2.6), dmg, 'hurt');
  player.vel.add(hero.position.clone().sub(from.root.position).setY(0).normalize().multiplyScalar(6));
  shake = Math.max(shake, 0.2);
  sfx.hurt();
  hurtFx.style.opacity = '1';
  setTimeout(() => (hurtFx.style.opacity = '0'), 120);
  if (player.hp <= 0) {
    // 原型：倒下后直接满血继续
    player.hp = player.max;
    fx.burst(hero.position.clone().setY(1), 0xfff2c0, 30, 5);
  }
  updateHud();
}

// ───────── 镜头 ─────────

let zoom = 0.72;
addEventListener('wheel', (e) => (zoom = THREE.MathUtils.clamp(zoom + e.deltaY * 0.001, 0.55, 1.8)));
const CAM_OFFSET = new THREE.Vector3(0, 7.5, 10);
const camTarget = new THREE.Vector3().copy(hero.position);

function resize() {
  renderer.setSize(app.clientWidth, app.clientHeight);
  camera.aspect = app.clientWidth / app.clientHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

// ───────── 主循环 ─────────

const SPEED = 4.2;
const demo = q.get('demo') === '1';
let walkW = 0;
let nextBlink = 2;

function collide(p: THREE.Vector3, r: number) {
  if (!inField(p.x, p.z, 1)) {
    const a = Math.atan2(p.z / FIELD.rz, p.x / FIELD.rx);
    p.set(Math.cos(a) * (FIELD.rx - 1.01), p.y, Math.sin(a) * (FIELD.rz - 1.01));
  }
  for (const b of env.blockers) {
    const dx = p.x - b.x;
    const dz = p.z - b.z;
    const d = Math.hypot(dx, dz);
    if (d < b.r + r) p.set(b.x + (dx / d) * (b.r + r), p.y, b.z + (dz / d) * (b.r + r));
  }
}

function step(rawDt: number, t: number) {
  env.grassUniforms.uTime.value = t;
  // 顿帧：打中的一瞬间世界停住，只有镜头在抖
  let dt = rawDt;
  if (hitStop > 0) {
    hitStop -= rawDt;
    dt = 0;
  }

  // 输入
  const dir = new THREE.Vector3(
    (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0) + stick.x,
    0,
    (keys.has('s') || keys.has('arrowdown') ? 1 : 0) - (keys.has('w') || keys.has('arrowup') ? 1 : 0) + stick.y,
  );
  if (demo) {
    const tg = nearestEnemy(99);
    if (tg) {
      const to = tg.root.position.clone().sub(hero.position).setY(0);
      if (to.length() > 1.7) dir.copy(to);
      else attack();
    }
  }
  const amt = Math.min(1, dir.length());
  if (amt > 0.05) dir.normalize();
  // 踢腿时移动变慢
  const slow = player.kickT >= 0 ? 0.25 : 1;
  player.vel.lerp(dir.multiplyScalar(SPEED * amt * slow), Math.min(1, dt * 10));
  hero.position.addScaledVector(player.vel, dt);
  collide(hero.position, 0.6);
  const sp = player.vel.length();
  if (sp > 0.3 && player.kickT < 0) {
    const yaw = Math.atan2(player.vel.x, player.vel.z);
    const diff = Math.atan2(Math.sin(yaw - hero.rotation.y), Math.cos(yaw - hero.rotation.y));
    hero.rotation.y += diff * Math.min(1, dt * 12);
  }

  // 踢腿进度
  player.kickCd -= dt;
  player.hurtCd -= dt;
  if (player.kickT >= 0) {
    player.kickT += dt;
    if (!player.hitDone && player.kickT >= 0.16) {
      player.hitDone = true;
      kickImpact();
    }
    if (player.kickT > 0.45) {
      player.kickT = -1;
      act.kick.fadeOut(0.12);
    }
  }
  walkW = THREE.MathUtils.lerp(walkW, sp > 0.3 ? 1 : 0, Math.min(1, dt * 8));
  act.walk.setEffectiveWeight(walkW);
  act.idle.setEffectiveWeight(1 - walkW);
  act.walk.timeScale = Math.max(0.6, sp / SPEED) * 1.1;
  mixer.update(dt);

  // 敌人
  for (const e of enemies) {
    const to = hero.position.clone().sub(e.root.position).setY(0);
    const d = to.length();
    let want = new THREE.Vector3();
    if (d < 9) {
      if (d > 1.3) want = to.normalize().multiplyScalar(2.3);
      e.attackCd -= dt;
      if (d < 1.6 && e.attackCd <= 0) {
        e.attackCd = 1.4 + Math.random() * 0.6;
        e.squash = -1; // 往前扑一下
        hurtPlayer(e);
      }
    } else {
      const tw = e.wander.clone().sub(e.root.position).setY(0);
      if (tw.length() < 1) e.wander = randomSpot(0);
      want = tw.normalize().multiplyScalar(1.2);
    }
    e.vel.lerp(want, Math.min(1, dt * 4));
    e.knock.multiplyScalar(Math.max(0, 1 - dt * 7));
    e.root.position.addScaledVector(e.vel, dt).addScaledVector(e.knock, dt);
    collide(e.root.position, 0.5);
    // 敌人之间别重叠
    for (const o of enemies) {
      if (o === e) continue;
      const s = e.root.position.clone().sub(o.root.position).setY(0);
      const l = s.length();
      if (l < 1 && l > 0) e.root.position.addScaledVector(s.normalize(), (1 - l) * 0.5);
    }
    if (e.vel.length() > 0.2) {
      const yaw = Math.atan2(e.vel.x, e.vel.z);
      const diff = Math.atan2(Math.sin(yaw - e.root.rotation.y), Math.cos(yaw - e.root.rotation.y));
      e.root.rotation.y += diff * Math.min(1, dt * 8);
    }
    const ww = Math.min(1, e.vel.length() / 1.5);
    e.walk.setEffectiveWeight(ww);
    e.idle.setEffectiveWeight(1 - ww);
    e.mixer.update(dt);
    // 受击闪白 + 挤扁回弹
    e.flash -= rawDt;
    for (const m of e.mats) {
      m.emissive.setHex(e.flash > 0 ? 0xffffff : 0x000000);
      m.emissiveIntensity = e.flash > 0 ? 0.9 : 0;
    }
    e.squash *= Math.max(0, 1 - dt * 9);
    const s = ENEMY_SCALE;
    e.root.scale.set(s * (1 + e.squash * 0.25), s * (1 - e.squash * 0.3), s * (1 + e.squash * 0.25));
  }
  for (let i = dying.length - 1; i >= 0; i--) if (dying[i](dt)) dying.splice(i, 1);

  // 金币
  const got = updateCoins(scene, coins, dt, hero.position);
  if (got) {
    player.coins += got;
    for (let i = 0; i < got; i++) setTimeout(sfx.coin, i * 60);
    coinText.parentElement!.classList.remove('pop');
    void coinText.parentElement!.offsetWidth;
    coinText.parentElement!.classList.add('pop');
    updateHud();
  }
  fx.update(dt);

  // 眨眼、奶瓶
  if (t > nextBlink + 0.14) nextBlink = t + 2 + Math.random() * 2.5;
  rig.pupils.forEach((p) => (p.scale.y = t > nextBlink ? 0.15 : 1));
  env.bottles.forEach((b, k) => {
    b.position.y = 0.15 + Math.sin(t * 2 + k) * 0.12;
    b.rotation.y = t * 0.8 + k;
  });

  // 镜头跟随 + 震动
  camTarget.lerp(hero.position.clone().add(new THREE.Vector3(0, 1.3, 0)), Math.min(1, rawDt * 5));
  camera.position.copy(camTarget).add(CAM_OFFSET.clone().multiplyScalar(zoom));
  if (shake > 0) {
    shake = Math.max(0, shake - rawDt * 1.6);
    camera.position.add(new THREE.Vector3((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake, 0));
  }
  camera.lookAt(camTarget);
  sun.position.copy(hero.position).addScaledVector(SUN_DIR, 40);
  sun.target.position.copy(hero.position);
}

updateHud();
const freeze = q.get('t');
if (freeze !== null) {
  const T = Number(freeze);
  for (let t = 0; t < T; t += 1 / 30) step(1 / 30, t);
  // 定格后也要持续刷新画面，截图才抓得到
  const still = () => {
    renderer.render(scene, camera);
    requestAnimationFrame(still);
  };
  still();
} else {
  const clock = new THREE.Clock();
  const loop = () => {
    step(Math.min(0.05, clock.getDelta()), clock.elapsedTime);
    renderer.render(scene, camera);
    requestAnimationFrame(loop);
  };
  loop();
}
