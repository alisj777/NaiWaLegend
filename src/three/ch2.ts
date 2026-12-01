import * as THREE from 'three';
import { saveLevel } from '../progress';
import { GLTFLoader, GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { buildNightSky } from './nightSky';
import { heightMap } from './field';
import { createInput } from './input';
import { normalize } from './ch1Game';
import { Ch2Game, Outcome } from './ch2Game';
import { STAGE2 } from '../config/stage2';
import { UI_IMAGES, eventLine, hudTitle, introDialog, preload, roundButton, statusPanel, toast, title as titleEl, woodButton } from './ui3d';
import { playBgm } from './bgm3d';
import { BGM } from '../assets';
import { CH2_3D_TEXT as TX } from '../copy/ch2_3d';

/**
 * 第二章 3D 版（ch2.html）「天雷已废废」：草地场景 + 雷雨夜，玩法在 ch2Game.ts。
 * 操作：左半屏拖动走路、右半屏滑动转视角；电脑 WASD 走、Q/E 转视角、E 或空格 = 动作键（手拉手 / 抓蛋 / 放蛋 / 扔蛋）。
 * 网址参数（截图 / 测试）：?intro=0 跳过引导  ?t=秒 模拟到这一秒定格  ?demo=triangle|egg|bomb|dark|thunder  ?yaw ?pitch ?zoom 镜头
 */

const q = new URLSearchParams(location.search);
const FIELD_SIZE = 40;

const app = document.getElementById('app')!;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.22;
const sky = buildNightSky(scene, { radius: FIELD_SIZE / 2 });
// 雷雨夜：整体偏紫一点；天雷落下时用这盏灯把整个画面闪亮一下
const flashLight = new THREE.AmbientLight(0xd8c8ff, 0);
scene.add(flashLight, new THREE.AmbientLight(0x6a4aa0, 0.25));
const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 1200);

/** 竖屏（手机）时把视野放宽、镜头拉远，左右也能看清楚，自己的角色在画面中间 */
let camFar = 1;
function resize() {
  renderer.setSize(app.clientWidth, app.clientHeight);
  const aspect = app.clientWidth / app.clientHeight;
  camera.aspect = aspect;
  camera.fov = aspect >= 1 ? 42 : Math.min(68, THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(26)) / aspect)));
  camFar = aspect >= 1 ? 1 : 1 + (1 - aspect) * 0.5;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

const loader = new GLTFLoader();
const progress = new Map<string, [number, number]>();
const loadingEl = document.getElementById('loading');
const showProgress = () => {
  let done = 0;
  let total = 0;
  for (const [l, t] of progress.values()) {
    done += l;
    total += t;
  }
  if (loadingEl && total) loadingEl.textContent = `第二章加载中… ${Math.min(99, Math.round((done / total) * 100))}%`;
};
const load = (url: string) =>
  new Promise<GLTF>((ok, bad) =>
    loader.load(
      url,
      ok,
      (e) => {
        progress.set(url, [e.loaded, e.total || e.loaded]);
        showProgress();
      },
      bad,
    ),
  );

void preload([...UI_IMAGES, ...TX.intro.pages.flatMap((p) => p.icons.map((i) => i.src))]);
const bgm = playBgm(BGM.doom);

const URLS = ['chapter1_field', 'froglet', 'froglet_dark', 'chicken_dark', 'egg', 'brick', 'shelter_hut', 'claw', 'rope'].map((n) => `models/${n}.glb`);
Promise.all(URLS.map(load)).then(([field, froglet, frogletDark, chicken, egg, brick, hut, claw, rope]) => {
  document.getElementById('loading')?.remove();

  const f = field.scene;
  const fb = new THREE.Box3().setFromObject(f);
  const s = FIELD_SIZE / Math.max(fb.max.x - fb.min.x, fb.max.z - fb.min.z);
  f.scale.setScalar(s);
  const fc = fb.getCenter(new THREE.Vector3()).multiplyScalar(s);
  f.position.set(-fc.x, -fb.min.y * s, -fc.z);
  f.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.receiveShadow = true;
      o.castShadow = true;
      const mat = (o as THREE.Mesh).material as THREE.MeshStandardMaterial;
      mat.side = THREE.FrontSide;
      mat.metalness = 0;
    }
  });
  scene.add(f);
  const groundY = heightMap(f);

  // ───── 玩法 ─────
  const game = new Ch2Game(
    scene,
    {
      froglet,
      frogletDark,
      chicken,
      egg: normalize(egg.scene, 0.42, 'y'),
      claw: { scene: normalize(claw.scene, 0.5, 'y'), animations: claw.animations },
      rope: normalize(rope.scene, 1, 'x'),
      brick: normalize(brick.scene, 0.55),
      hut: normalize(hut.scene, 3),
    },
    groundY,
    FIELD_SIZE * 0.42,
  );
  game.spawn('player', new THREE.Vector3(0, 0, 2.2)).root.rotation.y = Math.PI;
  // 开局先放庇护所（测试时 ?place=0 或 ?demo=… 直接放好）
  if (q.get('place') === '0' || q.get('demo')) {
    game.placeShelter(0, -1.5);
    game.start();
  }

  // ───── 界面 ─────
  const setTimer = hudTitle(TX.title, TX.levelTag);
  const setEvent = eventLine();
  const setStatus = statusPanel(TX.hud.status);
  // 右下角：跑（按住，最大）、抓（长按出现瞄准框、松手抛出抓手）、投（爪子上有蛋才亮）、拉（身边有小奶蛙才出现）
  // 跑是最大的键；开局时它是「放下庇护所」
  const runBtn = roundButton('跑', 30, 56, 96);
  runBtn.style.fontSize = '28px';
  const actBtn = roundButton('抓', 140, 36, 72);
  const throwBtn = roundButton('投', 140, 126, 72);
  const holdBtn = roundButton('拉', 30, 166, 72);
  holdBtn.style.background = '#ffe06655';
  game.onToast = (t, ms) => toast(t, ms);
  game.onStrike = () => (flashLight.intensity = 2.2);
  const P = game.player;
  const refreshHud = () => {
    const left = Math.max(0, STAGE2.duration - game.t);
    setTimer(TX.hud.timeLeft(Math.floor(left / 60), String(Math.floor(left % 60)).padStart(2, '0')), left < 20);
    const th = game.thunderIn;
    if (game.placing) setEvent(TX.place);
    else setEvent(th === 0 ? TX.hud.thunderNow : game.t + th < STAGE2.duration ? TX.hud.thunderIn(th) : '');
    const joined = game.mobs.filter((m) => m.kind === 'buddy' && m.joined && m.deadAt < 0 && !m.gone).length;
    const lines = [TX.hud.hits(P.hits, STAGE2.thunder.hitsToDie), TX.hud.buddies(joined), TX.hud.eggs(game.savedEggs()), TX.hud.chickens(game.chickensLeft())];
    if (P.attackT > 0.05) lines.splice(1, 0, `<span style="color:#c0392b">${TX.hud.attacked(P.attackT)}</span>`);
    setStatus(lines.map((l) => l.replace(/(\d+)/, '<b>$1</b>')));
    const runLabel = game.placing ? '放下庇护所' : '跑';
    if (runBtn.textContent !== runLabel) {
      runBtn.textContent = runLabel;
      runBtn.style.fontSize = game.placing ? '17px' : '28px';
    }
    actBtn.style.display = game.placing ? 'none' : '';
    actBtn.style.opacity = game.canAct() ? '1' : '0.4';
    throwBtn.style.display = game.placing ? 'none' : '';
    throwBtn.style.opacity = game.canThrow() ? '1' : '0.4';
    holdBtn.style.display = game.canHold() ? '' : 'none';
  };
  refreshHud();

  game.onEnd = (o: Outcome, saved: number) => {
    bgm.duck();
    const R = TX.result;
    const modal = document.createElement('div');
    modal.className = 't3-modal';
    modal.dataset.ui = '1';
    const box = document.createElement('div');
    box.className = 't3-scroll';
    const sub = document.createElement('div');
    sub.className = 't3-body';
    Object.assign(sub.style, { fontSize: '20px', fontWeight: 'bold', color: o.win ? '#2e7d32' : '#c0392b' });
    sub.textContent = o.reason;
    const eggs = document.createElement('div');
    eggs.className = 't3-body';
    eggs.textContent = R.eggs(saved);
    const btns = document.createElement('div');
    btns.className = 't3-btns';
    btns.append(woodButton(R.retry, () => location.reload()), woodButton(R.menu, () => (location.href = './')));
    // 过关：首页解锁第三章
    if (o.win) {
      saveLevel(3);
      btns.append(woodButton('进入第三章', () => (location.href = 'ch3.html')));
    }
    box.append(titleEl(o.win ? R.win : R.lose, 34), sub, eggs, btns);
    modal.append(box);
    document.body.append(modal);
  };

  // ───── 操作 ─────
  const input = createInput({ pitch: Number(q.get('pitch') ?? 0.45) });
  input.look.yaw = Number(q.get('yaw') ?? 0);
  let started = q.get('intro') === '0';
  actBtn.addEventListener('pointerdown', (e) => {
    if (!started) return;
    actBtn.setPointerCapture(e.pointerId);
    game.aimStart();
  });
  for (const ev of ['pointerup', 'pointercancel']) actBtn.addEventListener(ev, () => started && game.aimRelease());
  holdBtn.addEventListener('pointerdown', () => started && game.hold());
  throwBtn.addEventListener('pointerdown', () => started && game.throwEgg());
  const setRun = (v: boolean) => (game.run = v);
  runBtn.addEventListener('pointerdown', () => {
    if (game.placing) return void (started && game.aimStart());
    setRun(true);
  });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) runBtn.addEventListener(ev, () => setRun(false));
  addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (k === 'shift') setRun(true);
    if (!started) return;
    if (['j', ' '].includes(k) && !e.repeat) game.aimStart();
    if (k === 'k') game.throwEgg();
    if (k === 'r') game.hold();
  });
  addEventListener('keyup', (e) => {
    if (e.key === 'Shift') setRun(false);
    if (started && ['j', ' '].includes(e.key.toLowerCase())) game.aimRelease();
  });
  if (!started)
    void introDialog(TX.intro.pages, TX.intro).then(() => {
      started = true;
      toast(game.placing ? TX.place : TX.toast.start);
    });

  // ───── 截图演示 ─────
  const demo = q.get('demo');
  if (demo === 'triangle') game.demoTriangle();
  if (demo === 'egg') game.demoEgg(0.8, 3.4);
  if (demo === 'bomb') game.demoEgg(1.5, 4.5, true);
  if (demo === 'dark') game.demoDarkTriangle(3, 6);
  if (demo === 'thunder') game.demoThunder();
  if (demo === 'home' || demo === 'full') game.demoHome(demo === 'full');
  const acts = (q.get('act') ?? '').split(',').filter(Boolean).map(Number);
  // ?aimAt=秒：到这一秒按住抓手键不松（截图看瞄准框）
  let aimAt = q.get('aimAt') === null ? -1 : Number(q.get('aimAt'));
  // ?throwAt=秒：到这一秒按一下「投」
  let throwAt = q.get('throwAt') === null ? -1 : Number(q.get('throwAt'));

  // ───── 镜头 ─────
  const camTarget = P.root.position.clone();
  let zoom = Number(q.get('zoom') ?? 1);
  addEventListener('wheel', (e) => (zoom = THREE.MathUtils.clamp(zoom + e.deltaY * 0.001, 0.5, 2.5)));
  const CAM_DIST = 7.5;
  let camYaw = input.look.yaw;
  let camPitch = input.look.pitch;

  const step = (dt: number, t: number) => {
    sky.update(t);
    flashLight.intensity *= Math.max(0, 1 - dt * 6);
    if (throwAt >= 0 && game.t >= throwAt) {
      throwAt = -1;
      game.throwEgg();
    }
    if (aimAt >= 0 && game.t >= aimAt) {
      aimAt = -1;
      game.aimStart();
    }
    while (acts.length && game.t >= acts[0]) {
      acts.shift();
      game.act();
    }
    const i = input.read(dt);
    const w = input.toWorld(i.x, i.z);
    const move = started ? new THREE.Vector3(w.x, 0, w.z) : new THREE.Vector3();
    if (started) game.update(dt, move);
    refreshHud();
    camTarget.lerp(P.root.position.clone().add(new THREE.Vector3(0, 0.7, 0)), Math.min(1, dt * 5));
    // 镜头角度平滑跟上手指（手机上滑动事件一顿一顿的，直接用会抖）
    const k = Math.min(1, dt * 14);
    camYaw += Math.atan2(Math.sin(input.look.yaw - camYaw), Math.cos(input.look.yaw - camYaw)) * k;
    camPitch += (input.look.pitch - camPitch) * k;
    const yaw = camYaw;
    const pitch = camPitch;
    const d = CAM_DIST * zoom * camFar;
    camera.position.copy(camTarget).add(new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(d));
    camera.lookAt(camTarget);
  };

  const freeze = q.get('t');
  if (freeze !== null) {
    started = true;
    for (let t = 0; t < Number(freeze); t += 1 / 30) step(1 / 30, t);
    const still = () => {
      renderer.render(scene, camera);
      requestAnimationFrame(still);
    };
    still();
    return;
  }
  const clock = new THREE.Clock();
  const loop = () => {
    step(Math.min(0.05, clock.getDelta()), clock.elapsedTime);
    renderer.render(scene, camera);
    requestAnimationFrame(loop);
  };
  loop();
});
