import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { CharFx, FxHandle } from './charFx';
import { EGG_MODES, EggMode, EggMotion } from './eggMotion';

/**
 * 角色动作预览（chars3d.html）：Blender 绑好骨骼的角色（tools/blender/rig_*.py 生成），可切换角色和动作。
 * 走路、跑步时绕圈移动。网址参数：?c=角色 ?anim=动作 ?t=秒（定格截图）
 */
const CHARS: Record<string, { name: string; url: string; h: number; egg?: boolean; dark?: string }> = {
  froglet: { name: '小奶蛙', url: '/models/froglet.glb', h: 1.2 },
  froglet_dark: { name: '阴暗小奶蛙', url: '/models/froglet_dark.glb', h: 1.2 },
  frog: { name: '奶蛙', url: '/models/frog.glb', h: 2.0, dark: 'frog_dark' },
  frog_dark: { name: '阴暗奶蛙', url: '/models/frog_dark.glb', h: 2.0 },
  dog: { name: '奶狗', url: '/models/dog.glb', h: 1.3, dark: 'dog_dark' },
  dog_dark: { name: '阴暗奶狗', url: '/models/dog_dark.glb', h: 1.3 },
  chicken: { name: '奶鸡', url: '/models/chicken.glb', h: 1.3, dark: 'chicken_dark' },
  egg: { name: '奶仆', url: '/models/egg.glb', h: 0.9, egg: true },
  chicken_dark: { name: '阴暗奶鸡', url: '/models/chicken_dark.glb', h: 1.3 },
  egg_dark: { name: '阴暗奶蛋', url: '/models/egg_dark.glb', h: 1.2, egg: true },
  mouse: { name: '奶鼠', url: '/models/mouse.glb', h: 1.3, dark: 'mouse_dark' },
  mouse_dark: { name: '阴暗奶鼠', url: '/models/mouse_dark.glb', h: 1.3 },
  powder: { name: '奶粉', url: '/models/powder.glb', h: 2.0, dark: 'powder_dark' },
  powder_dark: { name: '阴暗奶粉', url: '/models/powder_dark.glb', h: 2.0 },
  claw: { name: '抓手', url: '/models/claw.glb', h: 1.2 },
  sigma: { name: '西格玛', url: '/models/sigma.glb', h: 2.4 },
  sigma_dark: { name: '阴暗西格玛', url: '/models/sigma_dark.glb', h: 2.4 },
};
const ANIM_NAME: Record<string, string> = {
  Idle: '待机', Walk: '走路', Run: '跑步', Hit: '受击', Thunder: '雷劈', Stun: '眩晕', Down: '倒下', GetUp: '起身', WinStart: '胜利', Lose: '失败',
  Kick: '踢腿', Glance: '惊鸿一瞥', Laugh: '大笑', Spell: '撒粉', Lay: '下蛋', Poop: '拉奶啾', EatPoop: '吃奶啾', Drink: '喝奶',
  Open: '张开', Closed: '合拢', Steal: '偷', Crawl: '钻墙', Gnaw: '啃砖', HandHold: '手拉手', Triangle: '奶三角', Tumble: '被撞飞', Die: '夭折',
  Shoot: '发射', TwistL: '向左扭', TwistR: '向右扭', NavelHit: '肚脐中针', Purified: '被净化',
  idle: '待机', walk: '走路', hop: '弹跳', hit: '受击', thunder: '雷劈', stun: '眩晕', down: '倒下', getup: '起身', win: '胜利', lose: '失败',
};
/** 只播一次、停在最后一帧的动作；胜利先倒立（WinStart）再接循环的大轮转（Win） */
const ONCE = new Set(['Hit', 'Down', 'GetUp', 'WinStart', 'Kick', 'Spell', 'Lay', 'Poop', 'Shoot', 'NavelHit', 'Purified', 'Steal', 'Die', 'Glance']);
const THEN: Record<string, string> = { WinStart: 'Win', Hit: 'Idle', Kick: 'Idle', Spell: 'Idle', Lay: 'Idle', Poop: 'Idle', NavelHit: 'Idle', Steal: 'Idle' };
/** 动作播到第几秒放特效（撒粉落地时撒出粉末） */
const FX_AT: Record<string, [number, 'powder' | 'stars']> = { Spell: [1.67, 'powder'], Kick: [0.27, 'stars'] };
const SPEED: Record<string, number> = { Walk: 1.3, Run: 3.4, walk: 1.2 };

const q = new URLSearchParams(location.search);
const cid = q.get('c') ?? 'frog';
const C = CHARS[cid] ?? CHARS.frog;
const app = document.getElementById('app')!;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
app.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xf3f0ea);
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.5;
scene.add(new THREE.HemisphereLight(0xfff8ec, 0xc9b58e, 0.8));
const key = new THREE.DirectionalLight(0xfff1dc, 2.2);
key.position.set(3, 8, 5);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
Object.assign(key.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 0.5, far: 30 });
scene.add(key);
const ground = new THREE.Mesh(new THREE.CircleGeometry(10, 64), new THREE.MeshStandardMaterial({ color: 0xbfd99a, roughness: 1 }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);
const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
// ?cam=角度：绕角色转镜头（0 = 默认的左前方，90 = 侧面）
const camA = THREE.MathUtils.degToRad(-37.6 + Number(q.get('cam') ?? 0));
// 镜头离角色的远近按角色身高算（西格玛高、手还要举过头顶）
const camD = 8.2 * Math.max(1, (C.h + 0.6) / 2.6);
camera.position.set(Math.sin(camA) * camD, 3 * Math.max(1, C.h / 2.2), Math.cos(camA) * camD);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, Math.max(0.9, C.h * 0.5), 0);
controls.update();
const resize = () => {
  renderer.setSize(app.clientWidth, app.clientHeight);
  camera.aspect = app.clientWidth / app.clientHeight;
  camera.updateProjectionMatrix();
};
addEventListener('resize', resize);
resize();

// 角色切换按钮
const top = document.getElementById('chars')!;
for (const [k, v] of Object.entries(CHARS)) {
  const a = document.createElement('a');
  a.textContent = v.name;
  a.href = `?c=${k}`;
  if (k === cid) a.className = 'on';
  top.append(a);
}

new GLTFLoader().load(C.url, async (gltf) => {
  document.getElementById('loading')?.remove();
  const root = gltf.scene;
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
      o.frustumCulled = false;
    }
  });
  const b = new THREE.Box3().setFromObject(root);
  root.scale.setScalar(C.h / (b.max.y - b.min.y));
  const b2 = new THREE.Box3().setFromObject(root);
  root.position.y = -b2.min.y;
  const holder = new THREE.Group();
  scene.add(holder);

  // 代码特效：眩晕烟雾、雷劈电光（持续到换动作）
  const cfx = new CharFx(scene);
  const dark = cid.includes('dark');
  let running: FxHandle | null = null;
  const fxFor = (n: string) => {
    running?.stop();
    running = null;
    const k = n.toLowerCase();
    if (k === 'stun') running = cfx.stun(holder, C.h, dark);
    if (k === 'thunder') running = cfx.thunder(holder, C.h);
  };

  // 有骨骼动作的用 AnimationMixer；奶蛋没有骨骼，用 EggMotion
  let names: string[];
  let play: (n: string) => void;
  let tick: (dt: number) => void;
  let mode = q.get('anim') ?? '';
  if (C.egg) {
    const egg = new EggMotion(root);
    holder.add(egg.root);
    names = [...EGG_MODES];
    play = (n) => ((mode = n), egg.setMode(n as EggMode), fxFor(n));
    tick = (dt) => egg.update(dt);
  } else {
    holder.add(root);
    const mixer = new THREE.AnimationMixer(root);
    const acts = Object.fromEntries(gltf.animations.map((c) => [c.name, mixer.clipAction(c)]));
    names = gltf.animations.map((c) => c.name).filter((n) => n !== 'Win');
    const order = Object.keys(ANIM_NAME);
    names.sort((a, b) => order.indexOf(a) - order.indexOf(b));
    for (const [n, a] of Object.entries(acts)) {
      if (ONCE.has(n)) {
        a.setLoop(THREE.LoopOnce, 1);
        a.clampWhenFinished = true;
      }
    }
    let cur: THREE.AnimationAction | null = null;
    let curT = 0;
    play = (n) => {
      mode = n;
      curT = 0;
      fxFor(n);
      const next = acts[n];
      if (!next) return;
      // 倒下 → 起身、倒立 → 大轮转 直接接上，不混合（否则会混出半躺半站的姿势）
      const fade = n === 'GetUp' || n === 'Win' ? 0.05 : 0.2;
      if (next === cur) return void next.reset().play();
      cur?.fadeOut(fade);
      next.reset().fadeIn(fade).play();
      cur = next;
    };
    mixer.addEventListener('finished', (e) => {
      const n = (e.action as THREE.AnimationAction).getClip().name;
      if (THEN[n] && acts[THEN[n]] && mode === n) {
        const m = mode;
        play(THEN[n]);
        if (n === 'WinStart') mode = m;
      }
    });
    tick = (dt) => {
      mixer.update(dt);
      const fx = FX_AT[mode];
      if (fx && curT < fx[0] && curT + dt >= fx[0]) {
        if (fx[1] === 'powder') cfx.powder(holder.position.clone(), dark);
        else cfx.sparkle(holder, C.h);
      }
      curT += dt;
    };
  }
  const bar = document.getElementById('bar')!;
  for (const n of names) {
    const btn = document.createElement('button');
    btn.textContent = ANIM_NAME[n] ?? n;
    btn.onclick = () => play(n);
    bar.append(btn);
  }
  // 演示：黑化（紫烟包住后换成阴暗模型）、奶仆补血（奶蛋发光后飞进身体）
  if (C.dark) {
    const btn = document.createElement('button');
    btn.textContent = '黑化';
    btn.onclick = () => {
      play('Thunder');
      new GLTFLoader().load(CHARS[C.dark!].url, () => {
        setTimeout(() => cfx.darken(holder, C.h, () => (location.search = `?c=${C.dark}&anim=Idle`)), 600);
      });
    };
    bar.append(btn);
  }
  // 每帧额外要更新的东西（演示里的奶蛋）
  const extras: ((dt: number) => void)[] = [];
  const eggGltf = C.egg ? null : new GLTFLoader().loadAsync(CHARS.egg.url);
  const healDemo = async () => {
    const m = (await eggGltf!).scene.clone();
    const bb = new THREE.Box3().setFromObject(m);
    m.scale.setScalar(0.6 / (bb.max.y - bb.min.y));
    const e = new EggMotion(m);
    e.setMode('hop');
    e.root.position.copy(holder.position).add(new THREE.Vector3(1.2, 0, 0.6));
    scene.add(e.root);
    let t = 0;
    extras.push((dt) => {
      if (!e.root.parent) return;
      e.update(dt);
      if (t < 1.3 && (t += dt) >= 1.3) cfx.heal(e.root, holder, C.h);
    });
  };
  if (!C.egg) {
    const btn = document.createElement('button');
    btn.textContent = '奶仆补血';
    btn.onclick = () => void healDemo();
    bar.append(btn);
  }

  play(names.includes(mode) ? mode : names.includes('Run') ? 'Run' : names[0]);

  const R = 2.6;
  let ang = 0;
  const step = (dt: number) => {
    tick(dt);
    cfx.update(dt);
    for (const f of extras) f(dt);
    const sp = SPEED[mode] ?? 0;
    if (sp) {
      ang += (sp * dt) / R;
      holder.position.set(Math.sin(ang) * R, 0, Math.cos(ang) * R - R);
      holder.rotation.y = ang + Math.PI / 2;
    }
  };
  // ?demo=heal / darken：自动点演示按钮（截图测试用）
  const demo = q.get('demo');
  if (demo === 'heal') await healDemo();
  else if (demo) Array.from(bar.querySelectorAll('button')).find((b) => b.textContent === '黑化')?.click();
  const freeze = q.get('t');
  if (freeze !== null) {
    for (let t = 0; t < Number(freeze); t += 1 / 60) step(1 / 60);
    const still = () => (renderer.render(scene, camera), requestAnimationFrame(still));
    return still();
  }
  const clock = new THREE.Clock();
  const loop = () => {
    step(Math.min(0.05, clock.getDelta()));
    controls.update();
    renderer.render(scene, camera);
    requestAnimationFrame(loop);
  };
  loop();
});
