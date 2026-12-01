import * as THREE from 'three';
import { saveLevel } from '../progress';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { buildNightSky } from './nightSky';
import { heightMap } from './field';
import { createInput } from './input';
import { Ch1Game, Ranking, normalize } from './ch1Game';
import { STAGE1 } from '../config/stage1';
import { UI_IMAGES, eventLine, hudTitle, introDialog, preload, roundButton, statusPanel, toast, title as titleEl, woodButton } from './ui3d';
import { playBgm } from './bgm3d';
import { BGM } from '../assets';
import { CH1_3D_TEXT as TX } from '../copy/ch1_3d';

/**
 * 第一关 3D 版（ch1.html）：草地场景 + 夜空 + 你和 2 个电脑奶蛋，玩法在 ch1Game.ts。
 * 操作：左半屏拖动走路、右半屏滑动转视角；电脑 WASD 走、Q/E 转视角、空格跳、E 叼 / 放 / 啄。
 * 网址参数（截图 / 测试）：?intro=0 跳过引导  ?t=秒 模拟到这一秒定格  ?demo=…  ?yaw ?pitch ?zoom 镜头
 */

const q = new URLSearchParams(location.search);
const FIELD_URL = q.get('f') ?? 'models/chapter1_field.glb';
/** 场景模型放大到多宽（米） */
const FIELD_SIZE = 40;
/** 奶蛋身高（米） */
const EGG_H = 1.1;

const app = document.getElementById('app')!;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.25;
const sky = buildNightSky(scene, { radius: FIELD_SIZE / 2 });
const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 1200);

/** 竖屏（手机）时把视野放宽、镜头拉远，左右也能看清楚 */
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
// 加载进度：所有文件按字节加起来算百分比，显示在"加载中"上
const progress = new Map<string, [number, number]>();
const loadingEl = document.getElementById('loading');
const showProgress = () => {
  let done = 0;
  let total = 0;
  for (const [l, t] of progress.values()) {
    done += l;
    total += t;
  }
  if (loadingEl && total) loadingEl.textContent = `第一关加载中… ${Math.min(99, Math.round((done / total) * 100))}%`;
};
const load = (url: string) =>
  new Promise<THREE.Group>((ok, bad) =>
    loader.load(
      url,
      (g) => ok(g.scene),
      (e) => {
        progress.set(url, [e.loaded, e.total || e.loaded]);
        showProgress();
      },
      bad,
    ),
  );

// 模型还在下载时，先把界面图片、引导页图片、标题字体下好；背景音乐也先准备（第一次点屏幕开始放）
void preload([...UI_IMAGES, ...TX.intro.pages.flatMap((p) => p.icons.map((i) => i.src))]);
const bgm = playBgm(BGM.chapter1);

const MODELS = ['brick', 'bottle_empty', 'bottle_milk', 'bottle_tea', 'shovel', 'spring', 'shelter_hut'].map((n) => load(`models/${n}.glb`));
const EGG_URL = 'models/egg.glb';
Promise.all([load(FIELD_URL), ...MODELS, load(EGG_URL)]).then(([field, brick, empty, milk, tea, shovel, spring, hut, eggSrc]) => {
  // 奶蛋模型只下载一次，三个奶蛋各复制一份（喙要单独变形）
  const [egg0, egg1, egg2] = [eggSrc, eggSrc.clone(true), eggSrc.clone(true)];
  document.getElementById('loading')?.remove();

  // 场景：放大到 FIELD_SIZE 宽，底部放在 y=0
  const fb = new THREE.Box3().setFromObject(field);
  const s = FIELD_SIZE / Math.max(fb.max.x - fb.min.x, fb.max.z - fb.min.z);
  field.scale.setScalar(s);
  const fc = fb.getCenter(new THREE.Vector3()).multiplyScalar(s);
  field.position.set(-fc.x, -fb.min.y * s, -fc.z);
  field.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.receiveShadow = true;
      o.castShadow = true;
      const mat = (o as THREE.Mesh).material as THREE.MeshStandardMaterial;
      mat.side = THREE.FrontSide;
      mat.metalness = 0; // Meshy 导出的金属度是 1，夜里会发黑
    }
  });
  scene.add(field);
  const groundY = heightMap(field);

  // ───── 玩法 ─────
  const game = new Ch1Game(
    scene,
    {
      brick: normalize(brick, 0.55),
      empty: normalize(empty, 0.5, 'y'),
      milk: normalize(milk, 0.5, 'y'),
      tea: normalize(tea, 0.5, 'y'),
      shovel: normalize(shovel, 0.75, 'y'),
      spring: normalize(spring, 2, 'x'),
      hut: normalize(hut, 3),
    },
    (x, z) => groundY(x, z),
    FIELD_SIZE * 0.42,
  );
  // 你在场地中间偏南，两个对手在左上、右上各自的家旁边（颜色稍微区分）
  game.addActor(TX.playerName, true, egg0, EGG_H, new THREE.Vector3(0, 0, 4));
  const homes = [new THREE.Vector3(-8, 0, -4), new THREE.Vector3(8, 0, -4)];
  const tints = [0xffc6c6, 0xc6dcff];
  homes.forEach((h, i) => {
    const a = game.addActor(TX.rivalNames[i], false, [egg1, egg2][i], EGG_H, h.clone().add(new THREE.Vector3(0, 0, 2)), tints[i]);
    game.addAI(a, h);
  });
  game.start();

  // ───── 界面（和 2D 版风格统一）─────
  const setTimer = hudTitle(TX.title, TX.levelTag);
  const setEvent = eventLine();
  const setStatus = statusPanel(TX.hud.myStatus);
  const jumpBtn = roundButton(TX.buttons.jump, 150, 46, 76);
  const actBtn = roundButton(TX.buttons.pick, 40, 70, 100);
  actBtn.style.fontSize = '32px';
  const LABEL: Record<string, string> = { 叼: TX.buttons.pick, 放: TX.buttons.drop, 啄: TX.buttons.peck };
  game.onLabel = (l) => {
    const t = LABEL[l] ?? l;
    if (actBtn.textContent !== t) actBtn.textContent = t;
  };
  const itemName = (k?: string | null) => (k ? TX.items[k as keyof typeof TX.items] : '');
  // ?debug=1：左下角显示事件记录（测试电脑行为用）
  const dbg = q.get('debug') ? document.body.appendChild(Object.assign(document.createElement('pre'), { style: 'position:fixed;left:8px;top:120px;z-index:99;color:#fff;font:12px monospace;background:#0008;padding:6px;max-height:60vh;overflow:hidden' })) : null;
  const log = (s: string) => dbg && (dbg.textContent = `${Math.round(game.t)}s ${s}\n${dbg.textContent}`);
  game.onEvent = (e, d) => {
    log(`${e} ${d ?? ''}`);
    if (e === 'shelter') toast(TX.toast.shelterDone);
    if (e === 'spring') toast(TX.toast.springAppear(itemName(d)));
    if (e === 'wind') toast(TX.toast.windComing);
    if (e === 'filled') toast(TX.toast.filled(itemName(d)), 1600);
    if (e === 'broken') toast(TX.toast.brickBroken, 1600);
    if (e === 'dug' && d) {
      const [who, victim] = d.split('|');
      toast(TX.toast.dug(who, victim === TX.playerName ? '你' : victim));
    }
    if (e === 'out' && d) toast(TX.toast.blownOut(d));
    if (e === 'brickStolen' && d) {
      const [who, victim] = d.split('|');
      if (victim === TX.playerName) toast(TX.toast.brickStolen(who), 1800);
    }
  };
  const refreshHud = () => {
    const left = Math.max(0, STAGE1.duration - game.t);
    setTimer(TX.hud.timeLeft(Math.floor(left / 60), String(Math.floor(left % 60)).padStart(2, '0')), left < 20);
    // 顶部正中：狂风 / 灵泉（和 2D 版一样）
    const w = game.windInfo;
    const sp = game.springInfo;
    const parts: string[] = [];
    if (w.now) parts.push(TX.hud.windNow);
    else if (game.t + w.sec < STAGE1.duration) parts.push(TX.hud.windIn(w.sec));
    if (sp.open) parts.push(TX.hud.springNow);
    else if (game.t + sp.sec < STAGE1.duration) parts.push(TX.hud.springIn(sp.sec));
    setEvent(parts.join('　·　'));
    setStatus([TX.hud.myScore(game.score(0)).replace(/(\d+)/, '<b>$1</b>')]);
  };
  refreshHud();

  // 结算：卷轴里列排名，3 进 2
  game.onEnd = (rank: Ranking[], playerOut: boolean) => showResult(rank, playerOut);
  function showResult(rank: Ranking[], playerOut: boolean) {
    bgm.duck();
    const R = TX.result;
    const modal = document.createElement('div');
    modal.className = 't3-modal';
    modal.dataset.ui = '1';
    const box = document.createElement('div');
    box.className = 't3-scroll';
    const myRank = rank.findIndex((r) => r.actor.human);
    const passed = !playerOut && myRank < rank.length - STAGE1.eliminate;
    const sub = document.createElement('div');
    sub.className = 't3-body';
    sub.style.fontSize = '22px';
    sub.style.fontWeight = 'bold';
    sub.style.color = passed ? '#2e7d32' : '#c0392b';
    sub.textContent = playerOut ? R.blown : passed ? R.pass : R.out;
    const rows = document.createElement('div');
    rows.className = 't3-body';
    rows.innerHTML = rank
      .map((r, k) => {
        const name = r.actor.human ? `<b style="color:#c0601a">${r.actor.name}</b>` : r.actor.name;
        const line = r.actor.gone ? `${k + 1}. ${name}　出局` : R.row(k + 1, name, r.score);
        return k >= rank.length - STAGE1.eliminate ? `<span style="opacity:.6">${line}</span>` : line;
      })
      .join('<br>');
    const btns = document.createElement('div');
    btns.className = 't3-btns';
    btns.append(woodButton(R.retry, () => location.reload()), woodButton(R.menu, () => (location.href = './')));
    // 晋级：首页解锁第二关；「进入第二关」先放第二章开头的剧情
    if (passed) {
      saveLevel(2);
      btns.append(woodButton('进入第二关', () => (location.href = 'index.html?story=ch2')));
    }
    box.append(titleEl(R.title, 34), sub, rows, btns);
    modal.append(box);
    document.body.append(modal);
  }

  // ───── 操作 ─────
  const input = createInput({ pitch: Number(q.get('pitch') ?? 0.64) });
  input.look.yaw = Number(q.get('yaw') ?? 0);
  let started = q.get('intro') === '0';
  let jumpPressed = false;
  jumpBtn.addEventListener('pointerdown', () => (jumpPressed = true));
  actBtn.addEventListener('pointerdown', () => started && game.act());
  addEventListener('keydown', (e) => {
    if (!started) return;
    if (e.key === ' ') jumpPressed = true;
    if (['e', 'j'].includes(e.key.toLowerCase())) game.act();
  });
  if (!started)
    void introDialog(TX.intro.pages, TX.intro).then(() => {
      started = true;
      toast(TX.toast.start);
    });

  // ───── 截图演示 ─────
  const demo = q.get('demo');
  const acts: number[] = [];
  const P = game.player;
  if (demo === 'shelter') game.demoShelter(0, 0, 3, 2);
  if (demo === 'long') {
    game.demoShelter(-3, 1, 5, 1);
    game.demoShelter(4, 1, 1, 3);
  }
  if (demo === 'wind') game.demoGust(0, 7);
  if (demo === 'owner') {
    // 归属测试：3×3 的庇护所一圈 16 块砖
    game.demoShelter(-4, 0, 3, 3, (n) => (n < 9 ? 0 : 1)); // 你 9 块、奶1蛋 7 块 → 你的
    game.demoShelter(0.4, -1, 3, 3, (n) => (n < 8 ? 0 : 1)); // 各 8 块 → 没人过半，不算庇护所
    game.demoShelter(5, 0, 3, 3, (n) => (n < 1 ? 0 : 1)); // 你只补了 1 块 → 还是奶1蛋的
  }
  if (demo === 'raid') {
    // 你有一个装了瓶子的庇护所，自己躲在里面：看电脑会不会来挖
    game.demoShelter(0, 0, 3, 2);
    P.egg.root.position.set(0, 0, 0);
    game.demoItem('milk', -1.1, -0.4);
    game.demoItem('tea', 1.1, -0.4);
    game.demoItem('empty', 0, 0.5);
  }
  if (demo === 'steal') {
    // 面前是奶1蛋正在盖、还没闭合的墙：按「叼」把砖偷走
    for (const x of [-0.9, 0, 0.9]) game.demoWall(x, 5.5, 1);
    acts.push(0.3);
  }
  if (demo === 'pick') {
    game.demoItem('milk', 0, 5.7);
    acts.push(0.3);
  }

  // ───── 镜头 ─────
  const camTarget = P.egg.root.position.clone();
  let zoom = Number(q.get('zoom') ?? 1);
  addEventListener('wheel', (e) => (zoom = THREE.MathUtils.clamp(zoom + e.deltaY * 0.001, 0.5, 2.5)));
  /** 镜头离奶蛋的距离（米） */
  const CAM_DIST = 7;

  const step = (dt: number, t: number) => {
    sky.update(t);
    while (acts.length && game.t >= acts[0]) {
      acts.shift();
      game.act();
    }
    // 摇杆方向跟着镜头转：往上推 = 朝镜头看的方向走
    const i = input.read(dt);
    const w = input.toWorld(i.x, i.z);
    const move = started ? new THREE.Vector3(w.x, 0, w.z) : new THREE.Vector3();
    if (started) {
      game.update(dt, move, jumpPressed);
      refreshHud();
    }
    jumpPressed = false;
    camTarget.lerp(P.egg.root.position.clone().add(new THREE.Vector3(0, 0.6, 0)), Math.min(1, dt * 5));
    const { yaw, pitch } = input.look;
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
