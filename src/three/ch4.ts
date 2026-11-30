import * as THREE from 'three';
import { GLTFLoader, GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { normalize } from './ch1Game';
import { heightMap } from './field';
import { CharFx } from './charFx';
import { Fx, playClip, sfx } from './fx';
import { playBgm } from './bgm3d';
import { createInput } from './input';
import { hudTitle, introDialog, roundButton, statusPanel, title as titleEl, toast, woodButton } from './ui3d';
import { JINGLES } from '../assets';
import { STAGE4 as C } from '../config/stage4';
import { STAGE4_TEXT as TX } from '../copy/stage4';
import { STAGE3_TEXT } from '../copy/stage3';
import { STORY_END_DARK, STORY_END_GOOD, STORY_END_MOLE_FAIL, STORY_END_PARTY, STORY_END_REBIRTH } from '../copy/story';
import { Duel, DuelEvent } from '../stage4/duel';
import { Ch3Result, loadCh3Result, unlockAchievement } from '../progress';

/**
 * 第四章 3D 版（ch4.html）「终极决斗」：西格玛竞技台上 1 对 1。规则和 2D 版一样（src/stage4/duel.ts，数值 src/config/stage4.ts）。
 *   奶家军（西格玛奶蛙）：点屏幕发射解毒针，瞄准对面肚脐上的黄色虚线框；针飞过去要一点时间，要预判它扭到哪
 *   暗派（阴暗西格玛）：拖动下面的滑杆（电脑 ← →）左右扭腰躲针；串子要故意被射中
 * 场景：竞技台在中间（拱门在后面，「西格玛」牌子在前面），观众席围一圈；开场红色幕布从中间往两边拉开。
 * 镜头：奶家军从自己身后看过去（对面背后是拱门）；暗派从自己身后看向奶家军。
 * 网址参数：?side=good|dark|mole 指定身份（不看第三章存档）  ?intro=0 跳过引导  ?t=秒 定格截图
 */

const q = new URLSearchParams(location.search);
const app = document.getElementById('app')!;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(1.5, devicePixelRatio));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
app.appendChild(renderer.domElement);
renderer.domElement.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  setTimeout(() => location.reload(), 1500);
});

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x140c22);
scene.fog = new THREE.Fog(0x140c22, 22, 48);
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.25;
scene.add(new THREE.HemisphereLight(0xb8a0ff, 0x2a1a3a, 0.9));
const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 200);
function resize() {
  renderer.setSize(app.clientWidth, app.clientHeight);
  const aspect = app.clientWidth / app.clientHeight;
  camera.aspect = aspect;
  // 竖屏：视野放宽，两个人都看得见
  camera.fov = aspect >= 1 ? 40 : Math.min(70, THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(24)) / aspect)));
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

/** 身份：网址 ?side= → 第三章的结果 → 都没有就让你选 */
function pickSide(): Promise<Ch3Result> {
  const s = q.get('side') as Ch3Result | null;
  if (s === 'good' || s === 'dark' || s === 'mole') return Promise.resolve(s);
  const saved = loadCh3Result();
  if (saved) return Promise.resolve(saved);
  return new Promise((done) => {
    const modal = document.createElement('div');
    modal.className = 't3-modal';
    const box = document.createElement('div');
    box.className = 't3-scroll';
    const body = document.createElement('div');
    body.className = 't3-body';
    body.textContent = '还没有第三章的结果，选一边开始终极决斗吧';
    const btns = document.createElement('div');
    btns.className = 't3-btns';
    (['good', 'dark', 'mole'] as Ch3Result[]).forEach((r) =>
      btns.append(
        woodButton(TX.devPick[r], () => {
          modal.remove();
          done(r);
        }),
      ),
    );
    box.append(titleEl('选择你的身份', 30), body, btns);
    modal.append(box);
    document.body.append(modal);
  });
}

const loader = new GLTFLoader();
const progress = new Map<string, [number, number]>();
const load = (url: string) =>
  new Promise<GLTF>((ok, bad) =>
    loader.load(
      url,
      ok,
      (e) => {
        progress.set(url, [e.loaded, e.total || e.loaded]);
        let done = 0;
        let total = 0;
        for (const [l, t] of progress.values()) (done += l), (total += t);
        const el = document.getElementById('loading');
        if (el && total) el.textContent = `第四章加载中… ${Math.min(99, Math.round((done / total) * 100))}%`;
      },
      bad,
    ),
  );

// 决斗背景音乐（第四章 3D 版专用；2D 版还是 bgm_sigma）
const bgm = playBgm('/audio/bgm_ch4_duel.mp3');
const NAMES = ['sigma', 'sigma_dark', 'arena_stage', 'arena_stands', 'curtain', 'needle'] as const;
Promise.all(NAMES.map((n) => load(`/models/${n}.glb`))).then(async (all) => {
  document.getElementById('loading')?.remove();
  const G = Object.fromEntries(NAMES.map((n, i) => [n, all[i]])) as Record<(typeof NAMES)[number], GLTF>;
  // 手机显存小：贴图最多 1024，去掉附加贴图（和第三章一样）
  for (const g of all)
    g.scene.traverse((c) => {
      const m = (c as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (!m?.isMeshStandardMaterial) return;
      for (const k of ['normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap'] as const) {
        m[k]?.dispose();
        m[k] = null;
      }
      m.metalness = 0;
      m.roughness = Math.max(m.roughness, 0.7);
      m.needsUpdate = true;
    });

  // ───── 场景 ─────
  // 竞技台：直径 12 米，拱门在后面（-z），「西格玛」牌子在前面（+z）
  const stage = normalize(G.arena_stage.scene, 12);
  scene.add(stage);
  const floorY = heightMap(stage, 140);
  // 观众席：一圈 6 段，都朝向竞技台
  const stands = normalize(G.arena_stands.scene, 13);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    const s = stands.clone(true);
    s.position.set(Math.sin(a) * 17, 0, Math.cos(a) * 17);
    s.rotation.y = a + Math.PI;
    scene.add(s);
  }
  // 地面：深紫色的场馆地板
  const ground = new THREE.Mesh(new THREE.CircleGeometry(40, 64).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x2a1c3c, roughness: 0.95 }));
  ground.receiveShadow = true;
  scene.add(ground);

  // 灯光：两盏聚光灯打在两个人身上，台上一圈暖光
  // 两个人离台中心多远：你站在前面（+z），对面站在后面（-z，背后是拱门）
  const AX = 1.7;
  const side = await pickSide();
  const mySide = side === 'good' ? 'good' : 'dark';
  const zGood = mySide === 'good' ? AX : -AX;
  const zDark = -zGood;
  const yGood = floorY(0, zGood);
  const yDark = floorY(0, zDark);
  const spot = (z: number, color: number) => {
    const l = new THREE.SpotLight(color, 120, 30, 0.42, 0.5, 1.6);
    l.position.set(0, 12, z * 1.6);
    l.target.position.set(0, 0, z);
    l.castShadow = true;
    l.shadow.mapSize.set(1024, 1024);
    scene.add(l, l.target);
  };
  spot(zGood, 0xfff0d0);
  spot(zDark, 0xe0c8ff);
  const key = new THREE.DirectionalLight(0xffe8d0, 1.2);
  key.position.set(6, 10, 8);
  scene.add(key);

  // ───── 两个西格玛 ─────
  const H = 1.75;
  const makeSigma = (g: GLTF) => {
    const model = SkeletonUtils.clone(g.scene);
    const b = new THREE.Box3().setFromObject(g.scene);
    const s = H / (b.max.y - b.min.y);
    model.scale.setScalar(s);
    model.position.y = -b.min.y * s;
    model.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) (o.castShadow = true), (o.frustumCulled = false);
    });
    const root = new THREE.Group();
    root.add(model);
    scene.add(root);
    const mixer = new THREE.AnimationMixer(model);
    const acts = Object.fromEntries(g.animations.map((c) => [c.name, mixer.clipAction(c)]));
    return { root, model, mixer, acts };
  };
  const good = makeSigma(G.sigma);
  // 模型正面朝 +z：站在前面的转过身朝向后面
  good.root.position.set(0, yGood, zGood);
  good.root.rotation.y = zGood > 0 ? Math.PI : 0;
  const dark = makeSigma(G.sigma_dark);
  dark.root.position.set(0, yDark, zDark);
  dark.root.rotation.y = zDark > 0 ? Math.PI : 0;
  // 待机
  good.acts.Idle?.play();
  for (const n of ['Idle', 'TwistL', 'TwistR']) {
    const a = dark.acts[n];
    if (!a) continue;
    a.play();
    a.setEffectiveWeight(n === 'Idle' ? 1 : 0);
  }

  // 镜头：从自己身后看向对面
  const look = new THREE.Vector3();
  const camAt = (forGood: boolean) => {
    const me = forGood ? good.root.position : dark.root.position;
    const you = forGood ? dark.root.position : good.root.position;
    const back = me.clone().sub(you).setY(0).normalize();
    // 往右偏一点，自己在画面左下，对面在正中
    const right = new THREE.Vector3(-back.z, 0, back.x);
    // 竖屏画面窄：镜头往前、往右少偏一点，对面才不会太小
    const portrait = innerWidth < innerHeight;
    return {
      pos: me.clone().addScaledVector(back, portrait ? 1.6 : 2.4).addScaledVector(right, portrait ? 0.75 : 1.15).add(new THREE.Vector3(0, portrait ? 2.3 : 2.5, 0)),
      look: you.clone().add(new THREE.Vector3(0, 0.95, 0)),
    };
  };
  const game = camAt(mySide === 'good');
  // 开场：观众席上远远看着拉着幕布的竞技台
  const openPos = new THREE.Vector3(0, 4.6, 21);
  const openLook = new THREE.Vector3(0, 3.2, 0);
  camera.position.copy(openPos);
  look.copy(openLook);
  camera.lookAt(look);
  // 扭腰的左右方向：你的镜头里的「右」（滑杆往右 = 肚脐往右）
  const latDir = new THREE.Vector3(1, 0, 0).applyQuaternion(new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(game.pos, game.look, new THREE.Vector3(0, 1, 0)))).setY(0).normalize();

  // ───── 幕布 ─────
  // 模型里的红色帷幔是绑好、拉开的样子：挂在竞技台前面当台口装饰。
  // 开场时另外有两片合着的红丝绒幕布挡住竞技台，从中间往两边拉开（一边拉一边收拢褶子），拉到帷幔后面藏起来。
  const CZ = 6.6; // 幕布挂在台前多远
  const curtain = normalize(G.curtain.scene, 14, 'x');
  curtain.position.set(0, 0, CZ);
  scene.add(curtain);
  const ch = new THREE.Box3().setFromObject(curtain).max.y; // 幕布多高
  const velvet = new THREE.MeshStandardMaterial({ color: 0xb3122a, roughness: 0.55, side: THREE.DoubleSide });
  const halves: THREE.Mesh[] = [];
  for (const sgn of [-1, 1]) {
    // 一片：宽 7 米，竖着的褶子（正弦起伏），外侧边缘当原点（往外收拢时外边不动）
    const w = 7.2;
    const g = new THREE.PlaneGeometry(w, ch, 72, 1);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      p.setZ(i, Math.sin((x / w) * Math.PI * 22) * 0.12);
      p.setX(i, x * -sgn + (sgn * w) / 2 - sgn * w); // 外边在 x=0，往中间伸
      p.setY(i, p.getY(i) + ch / 2);
    }
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, velvet);
    m.position.set(sgn * 7.2, 0, CZ - 0.25);
    m.castShadow = true;
    scene.add(m);
    halves.push(m);
  }
  let curtainK = 0; // 0 = 合着，1 = 全开
  let curtainOpen = false;

  // ───── 规则 ─────
  // 肚脐：挂在暗西格玛的脊椎骨上（模型上量的：身高一半、肚子前面）
  dark.root.updateMatrixWorld(true);
  const spine = dark.model.getObjectByName('spine') ?? dark.model;
  const navel = new THREE.Object3D();
  navel.position.copy(spine.worldToLocal(dark.model.localToWorld(new THREE.Vector3(0, 0.07, 0.15))));
  spine.add(navel);
  const navelRest = navel.getWorldPosition(new THREE.Vector3());
  /** 规则里的 1 个单位（肚脐虚线框边长）= 几米 */
  const U = 0.16;
  /** 扭腰动画本身让肚脐左右移动多少（米），不够 C.twist.max 个单位的部分让人往旁边挪一点补上 */
  let twistSign = 1;
  let slide = 0;
  {
    const w = (l: number, r: number, i: number) => {
      dark.acts.TwistL?.setEffectiveWeight(l);
      dark.acts.TwistR?.setEffectiveWeight(r);
      dark.acts.Idle?.setEffectiveWeight(i);
      dark.mixer.update(0.001);
      dark.root.updateMatrixWorld(true);
      return navel.getWorldPosition(new THREE.Vector3()).sub(navelRest).dot(latDir);
    };
    const l = w(1, 0, 0);
    w(0, 0, 1);
    twistSign = l >= 0 ? 1 : -1;
    slide = Math.max(0, C.twist.max * U - Math.abs(l));
  }
  class Duel3 extends Duel {
    /** 肚脐现在实际在哪（从模型上量，单位同规则） */
    measured = 0;
    navelX() {
      return this.measured;
    }
  }
  const duel = new Duel3(mySide);
  let running = false;
  let ended = false;
  let mix = 0; // 0 = 抱胸待机，1 = 举手扭腰
  let hitAnimUntil = -1;

  // ───── 画面元素 ─────
  const cfx = new CharFx(scene);
  const fx = new Fx(scene);
  // 肚脐上的黄色虚线框
  const boxTex = (() => {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 128;
    const g = cv.getContext('2d')!;
    g.strokeStyle = '#ffd84a';
    g.lineWidth = 12;
    g.shadowColor = '#000';
    g.shadowBlur = 6;
    g.setLineDash([18, 12]);
    g.strokeRect(8, 8, 112, 112);
    return new THREE.CanvasTexture(cv);
  })();
  const navelBox = new THREE.Sprite(new THREE.SpriteMaterial({ map: boxTex, transparent: true, depthTest: false, toneMapped: false, fog: false }));
  navelBox.scale.setScalar(U * 2);
  navelBox.renderOrder = 10;
  // 暗派从自己背后看，肚脐框在自己身上没用，不画
  navelBox.visible = mySide === 'good';
  scene.add(navelBox);
  // 解毒针：针尖朝模型的 -x
  const needleSrc = normalize(G.needle.scene, 0.55);
  type Fly = { obj: THREE.Object3D; from: THREE.Vector3; to: THREE.Vector3; t0: number; state: 'fly' | 'stuck' | 'miss'; t1: number };
  const flying = new Map<number, Fly>();
  const handR = good.model.getObjectByName('handR') ?? good.model.getObjectByName('hand.R') ?? good.model;
  /** 屏幕上飘一行字 */
  const float = (at: THREE.Vector3, text: string, color: string) => {
    const p = at.clone().project(camera);
    const d = document.createElement('div');
    d.className = 't3-outline';
    d.textContent = text;
    Object.assign(d.style, { position: 'fixed', left: `${((p.x + 1) / 2) * innerWidth}px`, top: `${((1 - p.y) / 2) * innerHeight - 40}px`, transform: 'translate(-50%, 0)', fontSize: '24px', color, zIndex: '30', pointerEvents: 'none', transition: 'transform 1s, opacity 1s' });
    document.body.append(d);
    requestAnimationFrame(() => Object.assign(d.style, { transform: 'translate(-50%, -50px)', opacity: '0' }));
    setTimeout(() => d.remove(), 1100);
  };
  const flash = document.createElement('div');
  Object.assign(flash.style, { position: 'fixed', inset: '0', background: '#fffbe8', opacity: '0', pointerEvents: 'none', zIndex: '20', transition: 'opacity .25s' });
  document.body.append(flash);

  const playOnce = (s: typeof good, name: string, fade = 0.1) => {
    const a = s.acts[name];
    if (!a) return;
    a.reset();
    a.setLoop(THREE.LoopOnce, 1);
    a.clampWhenFinished = true;
    a.setEffectiveWeight(1);
    a.fadeIn(fade).play();
    return a;
  };

  const onEvent = (e: DuelEvent) => {
    const n = duel.needles.find((x) => x.id === e.id);
    if (e.type === 'fire' && n) {
      // 西格玛奶蛙抬手发射：针从右手飞出去，飞向瞄准的点
      const sh = playOnce(good, 'Shoot', 0.06);
      if (sh) {
        good.acts.Idle?.fadeOut(0.06);
        setTimeout(() => {
          good.acts.Idle?.reset().fadeIn(0.25).play();
          sh.fadeOut(0.25);
        }, 800);
      }
      sfx.swing();
      good.root.updateMatrixWorld(true);
      const from = handR.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0.1, 0));
      const to = navelRest.clone().addScaledVector(latDir, n.x * U).add(new THREE.Vector3(0, -n.y * U, 0));
      const obj = needleSrc.clone(true);
      scene.add(obj);
      flying.set(n.id, { obj, from, to, t0: duel.t, state: 'fly', t1: 0 });
    } else if (e.type === 'hit' || e.type === 'miss') {
      const f = flying.get(e.id);
      const at = f ? f.to.clone() : navel.getWorldPosition(new THREE.Vector3());
      if (e.type === 'hit') {
        float(at, TX.float.hit, '#fff6a0');
        flash.style.opacity = '0.55';
        setTimeout(() => (flash.style.opacity = '0'), 120);
        sfx.hit(true);
        fx.burst(navel.getWorldPosition(new THREE.Vector3()), 0xfff2a0, 16, 3, 0.06);
        cfx.sparkle(dark.root, H, 10);
        // 中针：针插在肚脐上，暗西格玛弯腰捂肚子
        if (f) {
          f.state = 'stuck';
          f.t1 = duel.t;
          navel.attach(f.obj);
        }
        hitAnimUntil = duel.t + 0.8;
        playOnce(dark, 'NavelHit', 0.05);
      } else {
        float(at, TX.float.miss, '#d8c8ff');
        // 电脑暗西格玛躲开后有时候得意地冒个颜文字
        if (mySide === 'good' && Math.random() < 0.5) say(1.3);
        if (f) (f.state = 'miss'), (f.t1 = duel.t);
      }
    }
  };

  // ───── 界面 ─────
  const setTime = hudTitle(TX.title, TX.levelTag);
  // 竖屏手机：右上角放不下卷轴，针数和命中数写在标题下面的提示行里
  const narrow = innerWidth < 640;
  const panel = narrow ? null : statusPanel(TX.hud.you(TX.sides[mySide]));
  const tip = document.createElement('div');
  tip.className = 't3-outline';
  Object.assign(tip.style, { position: 'fixed', left: '50%', top: narrow ? '84px' : '64px', transform: 'translateX(-50%)', fontSize: narrow ? '14px' : '17px', color: '#e8dcff', whiteSpace: 'nowrap', pointerEvents: 'none', zIndex: '10', textAlign: 'center', lineHeight: '1.6' });
  const tipText = mySide === 'good' ? '左手推摇杆瞄准肚脐，按右边「射击」发射' : '左手推摇杆左右扭腰躲针，按「挑衅」气气对面';
  tip.textContent = tipText;
  document.body.append(tip);
  const refresh = () => {
    setTime(TX.hud.timeLeft(Math.max(0, C.duration - duel.t)), C.duration - duel.t < 10);
    if (panel) panel([TX.hud.needles(duel.needlesLeft), TX.hud.hits(duel.hits)]);
    else tip.innerHTML = `${TX.hud.needles(duel.needlesLeft)} · ${TX.hud.hits(duel.hits)}<br>${tipText}`;
  };
  refresh();

  // ───── 操作：和前三章一样的 360° 透明摇杆（左半屏按下哪里，摇杆就出现在哪里）；右边一个半透明圆键 ─────
  //   奶家军：推摇杆，准星往那个方向移动（上下左右任意方向，松手准星停在原地），右边「射击」发射（电脑：WASD / 方向键移动，空格发射）
  //   暗派：摇杆左右推 = 往左 / 右扭腰躲针，松手回到中间；右边「挑衅」：头顶冒白色聊天气泡（颜文字），电脑射手被激怒，下一针来得快但更不准
  const input = createInput();
  const aim = { x: 0, y: 0 };
  /** 准星最远能移到哪（规则单位） */
  const AIM_X = C.twist.max + 0.8;
  const AIM_Y = 2.2;
  /** 准星移动速度（单位 / 秒，摇杆推到底时） */
  const AIM_SPEED = 3.2;
  const actBtn = roundButton(mySide === 'good' ? '射击' : '挑衅', 22, 22, 92);
  actBtn.style.zIndex = '15';
  const fire = () => {
    if (!running || !duel.canFire()) return;
    duel.fire(aim.x, aim.y);
  };
  // 准星：对面肚脐高度上的十字圈，跟着滑杆左右移动；能发射时白色，冷却中灰色
  const reticleTex = (() => {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 128;
    const g = cv.getContext('2d')!;
    g.strokeStyle = '#fff';
    g.shadowColor = '#000';
    g.shadowBlur = 6;
    g.lineWidth = 9;
    g.beginPath();
    g.arc(64, 64, 40, 0, Math.PI * 2);
    g.stroke();
    g.lineWidth = 7;
    for (const [x0, y0, x1, y1] of [[64, 4, 64, 34], [64, 94, 64, 124], [4, 64, 34, 64], [94, 64, 124, 64]]) {
      g.beginPath();
      g.moveTo(x0, y0);
      g.lineTo(x1, y1);
      g.stroke();
    }
    return new THREE.CanvasTexture(cv);
  })();
  const reticle = new THREE.Sprite(new THREE.SpriteMaterial({ map: reticleTex, transparent: true, depthTest: false, toneMapped: false, fog: false }));
  reticle.scale.setScalar(U * 2.6);
  reticle.renderOrder = 11;
  reticle.visible = false;
  scene.add(reticle);
  // 暗派挑衅：头顶的白色聊天气泡
  const KAOMOJI = ['略略略 ( ´▽` )ﾉ', '(￣▽￣)~*', '打不着~ (≧∇≦)ﾉ', '┐(￣ヘ￣)┌', '(｡•̀ᴗ-)✧', '( ͡° ͜ʖ ͡°)', '略~ (๑•́ ₃ •̀๑)', 'ε=ε=┌( >_<)┘', '就这？(￣ε(#￣)', '扭扭~ ♪(´ε｀ )', '(｡>﹏<｡) 好怕怕哦', 'ヾ(≧▽≦*)o 来呀'];
  const bubble = document.createElement('div');
  Object.assign(bubble.style, { position: 'fixed', zIndex: '14', padding: '8px 14px', borderRadius: '18px', background: '#fff', color: '#4a2a6a', fontSize: '17px', fontWeight: 'bold', whiteSpace: 'nowrap', boxShadow: '0 3px 10px #0006', pointerEvents: 'none', transform: 'translate(-50%, -100%) scale(0)', transition: 'transform .18s cubic-bezier(.3,1.6,.5,1)', display: 'none' });
  const tail = document.createElement('div');
  Object.assign(tail.style, { position: 'absolute', left: '50%', bottom: '-9px', marginLeft: '-8px', width: '0', height: '0', borderLeft: '8px solid transparent', borderRight: '8px solid transparent', borderTop: '10px solid #fff' });
  const bubbleText = document.createElement('span');
  bubble.append(bubbleText, tail);
  document.body.append(bubble);
  const headBone = dark.model.getObjectByName('head') ?? dark.model;
  let bubbleUntil = 0;
  let tauntReady = 0;
  let lastKao = -1;
  const say = (sec = 1.6) => {
    let k = (Math.random() * KAOMOJI.length) | 0;
    if (k === lastKao) k = (k + 1) % KAOMOJI.length;
    lastKao = k;
    bubbleText.textContent = KAOMOJI[k];
    bubble.style.display = 'block';
    bubble.style.transform = 'translate(-50%, -100%) scale(0)';
    requestAnimationFrame(() => (bubble.style.transform = 'translate(-50%, -100%) scale(1)'));
    bubbleUntil = performance.now() + sec * 1000;
    sfx.pop();
  };
  const taunt = () => {
    if (!running || performance.now() < tauntReady) return;
    tauntReady = performance.now() + 1500;
    say();
    // 电脑射手被激怒：马上来一针，但手抖得厉害
    duel.provoke();
  };
  actBtn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (mySide === 'good') fire();
    else taunt();
  });
  addEventListener('keydown', (e) => {
    if (e.key === ' ' || e.key === 'Enter') mySide === 'good' ? fire() : taunt();
  });
  /** 每帧：准星位置、气泡跟着暗西格玛的头 */
  const updateUi = () => {
    if (mySide === 'good') {
      reticle.visible = running;
      reticle.position.copy(navelRest).addScaledVector(latDir, aim.x * U).add(new THREE.Vector3(0, -aim.y * U, 0)).addScaledVector(camera.position.clone().sub(navelRest).normalize(), 0.2);
      (reticle.material as THREE.SpriteMaterial).color.setHex(duel.canFire() ? 0xffffff : 0x8a8a8a);
      actBtn.style.opacity = duel.canFire() ? '1' : '0.45';
    } else actBtn.style.opacity = performance.now() >= tauntReady ? '1' : '0.45';
    if (bubble.style.display === 'block') {
      if (performance.now() > bubbleUntil) bubble.style.display = 'none';
      // 气泡在头顶上方（头骨骼的位置在脖子附近，取它和身高顶端里更高的那个，再往上一点）
      const hp = headBone.getWorldPosition(new THREE.Vector3());
      hp.y = Math.max(hp.y + 0.5, dark.root.position.y + H + 0.3);
      const p = hp.project(camera);
      // 气泡不能跑出屏幕（竖屏时头在画面边上）
      const half = bubble.offsetWidth / 2 + 8;
      bubble.style.left = `${THREE.MathUtils.clamp(((p.x + 1) / 2) * innerWidth, half, innerWidth - half)}px`;
      bubble.style.top = `${THREE.MathUtils.clamp(((1 - p.y) / 2) * innerHeight, 70, innerHeight - 120)}px`;
    }
  };

  // ───── 开场：引导 → 幕布拉开、镜头推到你身后 → 一句台词 → 开打 ─────
  const pages = [...TX.intro[mySide], ...(side === 'mole' ? [TX.intro.mole] : [])].map((p) => ({ ...p, text: p.text.replace('点屏幕上的位置发射解毒针', '左半屏按住推摇杆移动准星，按右边「射击」发射解毒针').replace('拖动下面的滑杆左右扭腰（电脑上也可以按 ← →）', '左半屏按住推摇杆左右扭腰（电脑上按 A / D 或 ← →）').replace('躲开飞来的解毒针。', '躲开飞来的解毒针。右边「挑衅」可以冒颜文字气对面，被激怒的对面射得快但更不准。') }));
  const startDuel = async () => {
    if (q.get('intro') !== '0') await introDialog(pages, { prev: '上一页', next: '下一页', start: TX.intro.start });
    curtainOpen = true;
    sfx.swing();
    // 幕布拉开以后镜头推过去，然后开打
    setTimeout(() => {
      camMove = { t: 0, dur: 1.6, from: openPos, fromLook: openLook, to: game.pos, toLook: game.look };
    }, 900);
    setTimeout(() => {
      running = true;
      const t = titleEl(TX.tagline[mySide], 40);
      Object.assign(t.style, { position: 'fixed', left: '50%', top: '38%', transform: 'translate(-50%, -50%)', zIndex: '30', transition: 'opacity .4s', pointerEvents: 'none' });
      document.body.append(t);
      setTimeout(() => (t.style.opacity = '0'), 1600);
      setTimeout(() => t.remove(), 2100);
    }, 2700);
  };
  let camMove: { t: number; dur: number; from: THREE.Vector3; fromLook: THREE.Vector3; to: THREE.Vector3; toLook: THREE.Vector3 } | null = null;
  void startDuel();

  // ───── 结算 ─────
  const finish = () => {
    if (ended) return;
    ended = true;
    running = false;
    reticle.visible = false;
    bubble.style.display = 'none';
    const w = duel.winner!;
    // 结束动作：奶家军赢 → 暗西格玛被净化跪下，西格玛奶蛙倒立大轮转；暗派赢 → 反过来
    const [winner, loser] = w === 'good' ? [good, dark] : [dark, good];
    for (const a of Object.values(dark.acts)) a.fadeOut(0.2);
    for (const a of Object.values(good.acts)) a.fadeOut(0.2);
    const ws = playOnce(winner, 'WinStart', 0.2);
    winner.mixer.addEventListener('finished', (ev) => {
      if (ev.action === ws) winner.acts.Win?.reset().setLoop(THREE.LoopRepeat, Infinity).fadeIn(0.1).play();
    });
    if (w === 'good') {
      playOnce(dark, 'Purified', 0.2);
      cfx.sparkle(dark.root, H, 24);
      setTimeout(() => cfx.sparkle(dark.root, H, 24), 600);
    } else playOnce(loser, 'Lose', 0.3);
    navelBox.visible = false;
    bgm.duck(0.2);
    const R = TX.result;
    const won = w === mySide;
    const ids: string[] = [];
    if (w === 'good' && (side === 'good' || side === 'mole')) ids.push('saveVillage');
    if (w === 'good' && side === 'mole') ids.push('superMoleX3');
    if (w === 'dark' && mySide === 'dark' && side !== 'mole') ids.push('goodTwist');
    // 你是奶家军却输了 → 再次重生；你是暗派却输了 → 虽败犹荣；串子没串成（暗派赢了）→ 邪恶正太
    if (w === 'good' && side === 'dark') ids.push('gloriousLoss');
    if (w === 'dark' && side === 'good') ids.push('rebirthAgain');
    if (w === 'dark' && side === 'mole') ids.push('evilShota');
    const fresh = ids.filter((id) => unlockAchievement(id));
    // 你赢了放第四章胜利音乐；串子让奶家军赢了 = 超级串子（第四章的串子），放「串子第二次结算」（jingle_mole2）。
    // 注意：第三章的串子是「超能串子」（card_mole + jingle_mole1），别弄混
    const youWin = side === 'mole' ? w === 'good' : won;
    const superMole = side === 'mole' && w === 'good';
    if (youWin) {
      bgm.duck(0.1);
      playClip(superMole ? '/' + JINGLES.mole2 : '/audio/jingle_ch4_win.mp3', { vol: 0.9 });
    }
    // 镜头拉到侧面远一点，两个人都看得见（不然赢家倒立大轮转就贴在镜头前，像画面突然放大）
    camMove = { t: 0, dur: 1.4, from: camera.position.clone(), fromLook: look.clone(), to: new THREE.Vector3(2.6, (yGood + yDark) / 2 + 3.0, 6.0), toLook: new THREE.Vector3(0, (yGood + yDark) / 2 + 0.8, 0) };
    // 结束了：滑杆和按钮收起来
    actBtn.style.display = 'none';
    const stickEl = document.getElementById('stick');
    if (stickEl) stickEl.style.display = 'none';
    setTimeout(() => {
      if (q.get('nomodal')) return;
      const modal = document.createElement('div');
      modal.className = 't3-modal';
      const box = document.createElement('div');
      box.className = 't3-scroll';
      const sub = document.createElement('div');
      sub.className = 't3-body';
      const goodEnd = side === 'mole' ? w === 'good' : won;
      Object.assign(sub.style, { fontSize: '22px', fontWeight: 'bold', color: goodEnd ? '#2e7d32' : '#c0392b' });
      sub.textContent = side === 'mole' ? (w === 'good' ? R.moleWin : R.moleFail) : won ? R.youWin : R.youLose;
      const rows = document.createElement('div');
      rows.className = 't3-body';
      rows.innerHTML = [TX.hud.hits(duel.hits), ...fresh.map((id) => `<b style="color:#c0601a">解锁成就：${(STAGE3_TEXT.achievements[id as 'saveVillage'] as { name: string }).name}</b>`)].join('<br>');
      const btns = document.createElement('div');
      btns.className = 't3-btns';
      btns.append(
        woodButton(R.ending, () => {
          modal.remove();
          playEnding(w);
        }),
      );
      btns.append(
        woodButton(R.retry, () => location.reload()),
        woodButton(R.menu, () => (location.href = '/')),
      );
      if (superMole) {
        // 超级串子：卡牌（底部横幅写名字）+「恭喜你解锁隐藏彩蛋！」
        const card = document.createElement('div');
        Object.assign(card.style, { position: 'relative', height: 'min(240px, 34vh)', aspectRatio: '1 / 2', borderRadius: '8px', boxShadow: '0 4px 16px #0006', background: 'url(/assets/stage4/card_mole_x3.jpg) center / cover' });
        const name = document.createElement('div');
        Object.assign(name.style, { position: 'absolute', left: '0', right: '0', bottom: '3.5%', textAlign: 'center', fontSize: '15px', fontWeight: 'bold', color: '#8a5a1a' });
        name.textContent = STAGE3_TEXT.achievements.superMoleX3.name;
        card.append(name);
        sub.style.color = '#c0601a';
        sub.textContent = `${STAGE3_TEXT.achievements.hiddenEgg}${R.moleWin}`;
        box.append(titleEl(STAGE3_TEXT.achievements.superMoleX3.name, 34), card, sub, rows, btns);
      } else box.append(titleEl(w === 'good' ? R.goodWin : R.darkWin, 38), sub, rows, btns);
      modal.append(box);
      document.body.append(modal);
    }, 2600);
    toast(w === 'good' ? TX.float.purified : TX.tagline.dark, 2400);
  };

  // ───── 结局：全屏插图 + 逐字打出的字，点一下翻页 ─────
  // 奶家军赢（包括串子让奶家军赢）→ 拯救奶家村；暗派赢 → 奶家村沦陷。文案在 src/copy/story.ts，插图在 public/assets/story/。
  // 正派赢了（拯救奶家村）的结局：配「多人大笑」（sfx_laugh_group，循环）
  const playEnding = (w: 'good' | 'dark') => {
    // 四种结局（第三章结果决定你在哪边 + 决斗谁赢）：
    //   奶家军赢、你是奶家军 / 串子 → 拯救奶家村　　暗派赢、你是暗派 → 很会扭啊
    //   暗派赢、你是奶家军 → 再次重生（卡牌）　　奶家军赢、你是暗派 → 虽败犹荣（卡牌）
    //   暗派赢、你是串子（没串成）→ 很会扭啊 → 邪恶正太（卡牌）
    const story = w === 'good' ? (side === 'dark' ? STORY_END_PARTY : STORY_END_GOOD) : side === 'good' ? STORY_END_REBIRTH : side === 'mole' ? STORY_END_MOLE_FAIL : STORY_END_DARK;
    // 插图：public/assets/story/ 里的横图；结局卡牌是 public/assets/stage4/ 里的方图（字画在图上），整张居中显示，配「不小心输了」
    const IMG: Record<string, string> = { end_reward: 'village', end_celebrate: 'end_celebrate', end_eyes: 'end_eyes', end_occupied: 'end_occupied', end_jiejie: 'end_jiejie' };
    const CARD: Record<string, string> = { end_rebirth: 'card_rebirth_again', end_party: 'card_glorious_loss', end_evil_shota: 'card_evil_shota' };
    bgm.stop();
    // 结局音乐：拯救奶家村 = 多人大笑；很会扭啊 = 阴森的 doom
    let music = { stop() {} };
    const setMusic = (url: string, fallback?: string) => {
      music.stop();
      music = playClip(url, { vol: 0.55, loop: true, onFail: fallback ? () => setMusic(fallback) : undefined });
    };
    // 结局卡牌那一页换成「不小心输了」（在 show 里）；拯救奶家村先放大结局音乐，很会扭啊放 doom
    if (!CARD[story.panels[0].id]) setMusic(story === STORY_END_GOOD ? '/audio/sfx_laugh_group.mp3' : '/audio/bgm_doom.mp3');
    const box = document.createElement('div');
    Object.assign(box.style, { position: 'fixed', inset: '0', zIndex: '60', background: '#000', overflow: 'hidden', cursor: 'pointer' });
    // 卡牌页：后面垫一层模糊放大的同一张图，卡牌整张放在上方
    const blur = document.createElement('img');
    Object.assign(blur.style, { position: 'absolute', inset: '-5%', width: '110%', height: '110%', objectFit: 'cover', filter: 'blur(24px) brightness(0.55)', opacity: '0', transition: 'opacity .8s' });
    const img = document.createElement('img');
    Object.assign(img.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', objectFit: 'cover', opacity: '0', transition: 'opacity .8s, transform 7s linear' });
    const sys = document.createElement('img');
    sys.src = '/assets/story/system.png';
    Object.assign(sys.style, { position: 'absolute', left: '4%', bottom: '24%', height: '32%', opacity: '0', transition: 'opacity .5s', pointerEvents: 'none' });
    const panel = document.createElement('div');
    panel.className = 't3-scroll';
    Object.assign(panel.style, { position: 'absolute', left: '50%', bottom: '4%', transform: 'translateX(-50%)', width: 'min(760px, 92vw)', padding: '22px 44px 20px', textAlign: 'center' });
    const head = document.createElement('div');
    const body = document.createElement('div');
    Object.assign(body.style, { fontSize: '19px', lineHeight: '1.8', whiteSpace: 'pre-line', minHeight: '68px', color: '#5a3a22' });
    const next = document.createElement('div');
    Object.assign(next.style, { fontSize: '13px', color: '#9a6a3c', marginTop: '4px' });
    panel.append(head, body, next);
    box.append(blur, img, sys, panel);
    document.body.append(box);
    let k = -1;
    let typing = 0;
    let full = '';
    const show = () => {
      k++;
      const pg = story.panels[k];
      if (!pg) return done();
      const card = CARD[pg.id];
      img.style.opacity = '0';
      blur.style.opacity = '0';
      img.style.transform = 'scale(1)';
      setTimeout(() => {
        if (card) {
          // 卡牌：整张显示在面板上方，轻轻放大一点
          const src = `/assets/stage4/${card}.jpg`;
          img.src = blur.src = src;
          Object.assign(img.style, { inset: 'auto', left: '50%', top: '3%', width: 'auto', height: 'calc(97% - 150px)', maxWidth: '94%', objectFit: 'contain', translate: '-50% 0', borderRadius: '14px', boxShadow: '0 8px 40px #000c' });
          blur.style.opacity = '1';
          img.style.opacity = '1';
          img.style.transform = 'scale(1.03)';
        } else {
          Object.assign(img.style, { inset: '0', left: '', top: '', width: '100%', height: '100%', maxWidth: '', objectFit: 'cover', translate: '', borderRadius: '', boxShadow: '' });
          img.src = `/assets/story/${IMG[pg.id] ?? 'village'}.jpg`;
          img.style.opacity = '1';
          img.style.transform = 'scale(1.08)';
        }
      }, k ? 350 : 0);
      if (card) {
        setMusic('/audio/jingle_ending_card.mp3');
        if (pg.id === 'end_party') setTimeout(() => playClip('/audio/sfx_laugh_group.mp3', { vol: 0.7 }), 800);
      }
      sys.style.opacity = pg.id === 'end_reward' ? '1' : '0';
      // 「在暗处盯着你」：换阴森的音乐；「桀桀桀」：笑声
      if (pg.id === 'end_eyes') setMusic('/audio/bgm_doom.mp3');
      if (pg.id === 'end_jiejie') playClip('/audio/sfx_jiejie.mp3', { vol: 0.9 });
      head.innerHTML = '';
      // 没有标题的页（「暗处的眼睛」）不画标题
      if (pg.title) head.append(titleEl(pg.title, 28));
      // 卡牌上已经写着字：面板里只放标题
      full = card ? '' : pg.text;
      body.textContent = '';
      body.style.minHeight = card ? '0' : '68px';
      next.textContent = card ? (k === story.panels.length - 1 ? '点一下结束' : '点一下继续') : '';
      const my = ++typing;
      [...full].forEach((ch, i) =>
        setTimeout(() => {
          if (my !== typing) return;
          body.textContent += ch;
          if (i === full.length - 1) next.textContent = k === story.panels.length - 1 ? '点一下结束' : '点一下继续';
        }, 400 + i * 70),
      );
    };
    const done = () => {
      box.onclick = null;
      panel.innerHTML = '';
      panel.append(titleEl('完', 34));
      const btns = document.createElement('div');
      btns.className = 't3-btns';
      Object.assign(btns.style, { display: 'flex', gap: '16px', justifyContent: 'center', marginTop: '10px' });
      btns.append(woodButton(TX.result.retry, () => location.reload()), woodButton(story.finish, () => (location.href = '/')));
      panel.append(btns);
    };
    box.onclick = () => {
      // 字还没打完：先一下子显示完整
      if (body.textContent !== full) {
        typing++;
        body.textContent = full;
        next.textContent = k === story.panels.length - 1 ? '点一下结束' : '点一下继续';
        return;
      }
      show();
    };
    show();
  };

  // ───── 主循环 ─────
  const freeze = q.get('t');
  let last = performance.now();
  const tick = (dt: number) => {
    // 幕布
    if (curtainOpen && curtainK < 1) curtainK = Math.min(1, curtainK + dt / 1.6);
    const e = curtainK < 0.5 ? 2 * curtainK * curtainK : 1 - Math.pow(-2 * curtainK + 2, 2) / 2;
    // 往两边收拢（宽度缩到 1/5），拉完就藏起来
    for (const h of halves) {
      h.scale.x = THREE.MathUtils.lerp(1, 0.18, e);
      h.visible = curtainK < 1;
    }
    // 镜头：开场的远景 → 推到你身后
    if (camMove) {
      camMove.t = Math.min(camMove.dur, camMove.t + dt);
      const k = camMove.t / camMove.dur;
      const s = k * k * (3 - 2 * k);
      camera.position.lerpVectors(camMove.from, camMove.to, s);
      look.lerpVectors(camMove.fromLook, camMove.toLook, s);
    }
    camera.lookAt(look);

    if (running) {
      const mv = input.read();
      if (mySide === 'dark') duel.twistTarget = THREE.MathUtils.clamp(mv.x, -1, 1);
      else {
        // 准星：摇杆往哪推就往哪移（屏幕的下 = 规则里的 y 正方向）
        aim.x = THREE.MathUtils.clamp(aim.x + mv.x * AIM_SPEED * dt, -AIM_X, AIM_X);
        aim.y = THREE.MathUtils.clamp(aim.y + mv.z * AIM_SPEED * dt, -AIM_Y, AIM_Y);
      }
      duel.update(dt);
      for (const ev of duel.events) onEvent(ev);
      duel.events.length = 0;
      refresh();
      if (duel.winner) setTimeout(finish, 700), (running = false);
    }
    // 暗西格玛：按扭的位置混合「左扭 / 右扭」，扭的时候举手摇花手，不扭就抱胸
    if (!ended) {
      const tw = duel.twist;
      const want = Math.abs(tw) > 0.08 || Math.abs(duel.twistTarget - tw) > 0.05 ? 1 : 0;
      mix += (want - mix) * Math.min(1, dt * 6);
      const hit = duel.t < hitAnimUntil;
      const k = hit ? 0 : 1;
      dark.acts.Idle?.setEffectiveWeight((1 - mix) * k);
      dark.acts.TwistL?.setEffectiveWeight(mix * ((1 + tw * twistSign) / 2) * k);
      dark.acts.TwistR?.setEffectiveWeight(mix * ((1 - tw * twistSign) / 2) * k);
      if (!hit && dark.acts.NavelHit?.isRunning()) dark.acts.NavelHit.fadeOut(0.2);
      dark.root.position.set(0, yDark, zDark).addScaledVector(latDir, tw * slide);
    }
    good.mixer.update(dt);
    dark.mixer.update(dt);
    dark.root.updateMatrixWorld(true);
    const np = navel.getWorldPosition(new THREE.Vector3());
    duel.measured = np.clone().sub(navelRest).dot(latDir) / U;
    navelBox.position.copy(np).addScaledVector(camera.position.clone().sub(np).normalize(), 0.15);
    (navelBox.material as THREE.SpriteMaterial).opacity = 0.75 + Math.sin(performance.now() / 150) * 0.25;
    // 飞行中的针
    for (const [id, f] of flying) {
      if (f.state === 'fly') {
        const k = Math.min(1, (duel.t - f.t0) / C.needleFlight);
        const p = new THREE.Vector3().lerpVectors(f.from, f.to, k).add(new THREE.Vector3(0, Math.sin(Math.PI * k) * 0.25, 0));
        const dir = f.to.clone().sub(f.from).normalize();
        f.obj.position.copy(p);
        f.obj.quaternion.setFromUnitVectors(new THREE.Vector3(-1, 0, 0), dir);
      } else if (f.state === 'miss') {
        // 没中：接着往后飞，淡出
        const dir = f.to.clone().sub(f.from).normalize();
        f.obj.position.addScaledVector(dir, dt * 8);
        if (duel.t - f.t1 > 0.5) (scene.remove(f.obj), flying.delete(id));
      } else if (duel.t - f.t1 > 1.2) (f.obj.removeFromParent(), flying.delete(id));
    }
    cfx.update(dt);
    updateUi();
    fx.update(dt);
  };
  if (freeze) {
    // ?t=秒：直接跳过开场，跑到那一刻定格（截图测试）
    curtainOpen = true;
    curtainK = 1;
    camMove = { t: 0, dur: 0.01, from: openPos, fromLook: openLook, to: game.pos, toLook: game.look };
    running = true;
    for (let i = 0; i < Number(freeze) * 30; i++) tick(1 / 30);
    // ?taunt=1：截图看挑衅气泡
    if (q.get('taunt')) (say(5), updateUi());
    // ?win=good|dark：直接结束，看结束时的镜头和动作（再跑 2 秒）
    if (q.get('win')) {
      duel.winner = q.get('win') === 'dark' ? 'dark' : 'good';
      finish();
      for (let i = 0; i < 60; i++) tick(1 / 30);
    }
    // ?ending=good|dark：截图看结局
    if (q.get('ending')) playEnding(q.get('ending') === 'dark' ? 'dark' : 'good');
    // 一直重画这一帧（着色器第一次编译要一点时间）
    const still = () => {
      renderer.render(scene, camera);
      requestAnimationFrame(still);
    };
    still();
    return;
  }
  const loop = () => {
    const now = performance.now();
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    tick(dt);
    renderer.render(scene, camera);
    requestAnimationFrame(loop);
  };
  loop();
});
