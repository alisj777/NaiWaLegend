import * as THREE from 'three';
import { GLTFLoader, GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { buildNightSky } from './nightSky';
import { heightMap } from './field';
import { createInput } from './input';
import { normalize } from './ch1Game';
import { Ch3Game, Result3, Rigs, ShopItem, SkillId } from './ch3Game';
import { CH3, Role3 } from '../config/ch3_3d';
import { UI_IMAGES, eventLine, hudTitle, introDialog, preload, roundButton, statusPanel, toast, title as titleEl, woodButton } from './ui3d';
import { playBgm } from './bgm3d';
import { playClip, sfx } from './fx';
import { BGM, JINGLES } from '../assets';
import { saveCh3Result, saveLevel, unlockAchievement } from '../progress';
import { STAGE3_TEXT } from '../copy/stage3';

/**
 * 第三章 3D 版（ch3.html）「分化」：大场地，奶家队 5 人 vs 暗派 3 人。玩法在 ch3Game.ts，规则数值在 src/config/ch3_3d.ts。
 * 操作：左半屏拖动走路、右半屏滑动转视角；按钮：技能（奶蛙 = 踢）、跑（按住）。电脑：WASD 走、J / 空格 = 技能、Shift = 跑。
 * 网址参数：?intro=0 跳过引导  ?t=秒 定格截图  ?role=frog… 你的角色  ?yaw ?pitch ?zoom 镜头
 */

const q = new URLSearchParams(location.search);
// ?cold=秒：提前降温（测试用）
if (q.get('cold')) (CH3.freeze as { coldAt: number }).coldAt = Number(q.get('cold'));
const app = document.getElementById('app')!;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
// 手机像素密度高，全分辨率渲染大场景会卡：最多 1.5 倍
renderer.setPixelRatio(Math.min(1.5, devicePixelRatio));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.3;
const sky = buildNightSky(scene, { radius: CH3.field.radius + 30 });
const flashLight = new THREE.AmbientLight(0xd8c8ff, 0);
scene.add(flashLight, new THREE.AmbientLight(0x8a7ab0, 0.45));
const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 1500);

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
// 万一显存不够画面丢了：提示一下，自动刷新（不会一直停在蓝屏）
renderer.domElement.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  const tip = document.createElement('div');
  tip.textContent = '画面加载出了点问题，正在重新加载…';
  Object.assign(tip.style, { position: 'fixed', inset: '0', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontSize: '18px', zIndex: '99' });
  document.body.append(tip);
  setTimeout(() => location.reload(), 1500);
});

const loader = new GLTFLoader();
const progress = new Map<string, [number, number]>();
const loadingEl = document.getElementById('loading');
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
        if (loadingEl && total) loadingEl.textContent = `第三章加载中… ${Math.min(99, Math.round((done / total) * 100))}%`;
      },
      bad,
    ),
  );

const INTRO = [
  {
    title: '分化',
    text: `成年的你已经具备和阴暗战斗的能力！奶家队 5 人组成庇护基地，对抗暗派 3 人。\n奶蛙是队长，全队只有它能出手打人。\n${CH3.duration / 60} 分钟结束时，先比谁活下来的人多，再比金币和物资。倒下了就不能复活！\n（这一章藏着一个隐藏彩蛋……）`,
    icons: [{ src: 'assets/stage3/afrog_down.png', label: '奶蛙（队长）' }, { src: 'assets/stage3/dafrog_down.png', label: '暗奶蛙' }],
  },
  {
    title: '天雷 · 黑化',
    text: `天雷还在落：地上出现紫色预警框，快躲开。比赛进行到一半会「降温」下雪，之后暗奶蛙踢中会把人冻住。\n被劈中会掉血，奶家队的人被劈中 ${CH3.thunder.hitsToTurn} 次就会黑化，加入暗派！\n躲进自家基地（浅色木地板的院子）最安全，对方的人也进不来。`,
    icons: [{ src: 'assets/stage1/thunder.png', label: '天雷' }],
  },
  {
    title: '金库 · 商店 · 金矿',
    text: `加入庇护基地时，前两关攒的金币和物资上交 50% 进团队金库，剩下的是你自己的。\n抓到的蛋带回基地，可以私藏（自己的）也可以上交（团队的）。上交的奶瓶奶茶会在队员血量危急时先发，然后才拿去育儿室养替身奶蛙——替身能让倒下的队员原地复活！\n门口的小摊能买奶瓶、奶茶、升级（${CH3.upgrade.cost} 金币一级）、避雷针；天平桌能把私藏的蛋换成金币。\n捡到的金币进你自己的钱包：中场会冒出金矿，站在旁边就能挖金币；天上也会不时掉下金币；打倒敌人也有金币。队长奶蛙是重生者，能提前 ${CH3.frog.minePredict} 秒看到金矿会在哪里冒出来。`,
    icons: [{ src: 'assets/stage3/coin.png', label: '金币' }, { src: 'assets/stage1/egg_down.png', label: '奶蛋' }],
  },
  {
    title: '踢 · 体重',
    text: '按「踢」：跳起转一圈，落地后往前踢，踢中面前的敌人。\n被踢中、被炸到都会往后飞——越轻的角色飞得越远，奶粉最轻。\n放招时地上会出现金色的范围圈，敌人在圈里才打得到。',
    icons: [{ src: 'assets/stage3/afrog_kick.png', label: '踢' }],
  },
];
void preload([...UI_IMAGES, ...INTRO.flatMap((p) => p.icons.map((i) => i.src))]);
const bgm = playBgm(BGM.chapter3);

const ROLES: Role3[] = ['frog', 'chicken', 'dog', 'powder', 'mouse'];
const RIG_URLS = ROLES.flatMap((r) => [`models/${r}.glb`, `models/${r}_dark.glb`]);
const PROP_NAMES = ['chapter1_field', 'hills', 'base', 'stall', 'scale', 'nest', 'tree', 'rock', 'bridge', 'stream', 'gold_mine', 'egg', 'poop', 'froglet', 'gold_coin', 'mouse_hole', 'frog_laugh'];
Promise.all([...RIG_URLS, ...PROP_NAMES.map((n) => `models/${n}.glb`)].map(load)).then(async (all) => {
  document.getElementById('loading')?.remove();
  const rigs = {} as Rigs;
  ROLES.forEach((r, i) => (rigs[r] = { good: all[i * 2], dark: all[i * 2 + 1] }));
  const P = Object.fromEntries(PROP_NAMES.map((n, i) => [n, all[RIG_URLS.length + i].scene]));
  const metal0 = (o: THREE.Object3D) => {
    o.traverse((c) => {
      const m = (c as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (m) m.metalness = 0;
    });
    return o;
  };
  // 手机显存小：所有贴图缩到最多 1024，去掉法线 / 粗糙度 / 金属度 / AO 这些附加贴图（卡通画风看不出区别），不然手机会崩成蓝屏
  const slim = (o: THREE.Object3D) => {
    o.traverse((c) => {
      const m = (c as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (!m || !(m as THREE.MeshStandardMaterial).isMeshStandardMaterial) return;
      for (const k of ['normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap'] as const) {
        m[k]?.dispose();
        m[k] = null;
      }
      const t = m.map;
      const img = t?.image as (HTMLImageElement | ImageBitmap) | undefined;
      if (t && img && img.width > 1024) {
        const cv = document.createElement('canvas');
        cv.width = cv.height = 1024;
        cv.getContext('2d')!.drawImage(img as CanvasImageSource, 0, 0, 1024, 1024);
        t.image = cv;
        t.needsUpdate = true;
      }
      m.roughness = Math.max(m.roughness, 0.7);
      m.needsUpdate = true;
    });
  };
  for (const g of all) slim(g.scene);
  // 地面：第一、二章的圆形草地，放大到 CH3.field.size 米宽，底部放在 y=0
  const field = P.chapter1_field;
  const fb = new THREE.Box3().setFromObject(field);
  const fs = CH3.field.size / Math.max(fb.max.x - fb.min.x, fb.max.z - fb.min.z);
  field.scale.setScalar(fs);
  const fc = fb.getCenter(new THREE.Vector3()).multiplyScalar(fs);
  field.position.set(-fc.x, -fb.min.y * fs, -fc.z);
  field.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.receiveShadow = true;
      const mat = (o as THREE.Mesh).material as THREE.MeshStandardMaterial;
      mat.side = THREE.FrontSide;
      mat.metalness = 0;
    }
  });
  // 场地大，高度图用细一点的格子，脚才贴得住地面
  const groundY = heightMap(field, 360);
  const game = new Ch3Game(scene, rigs, {
    field,
    hills: metal0(normalize(P.hills, 40)),
    base: metal0(normalize(P.base, 14)),
    stall: metal0(normalize(P.stall, 2.6)),
    scale: metal0(normalize(P.scale, 1.5, 'y')),
    nest: metal0(normalize(P.nest, 1.3)),
    tree: metal0(normalize(P.tree, 5.5, 'y')),
    rock: metal0(normalize(P.rock, 2.0)),
    bridge: metal0(normalize(P.bridge, 4.5)),
    stream: metal0(normalize(P.stream, 9)),
    mine: metal0(normalize(P.gold_mine, 3)),
    egg: metal0(normalize(P.egg, 0.5, 'y')),
    poop: metal0(normalize(P.poop, 0.6)),
    froglet: metal0(normalize(P.froglet, 0.6, 'y')),
    coin: metal0(normalize(P.gold_coin, 1.0)),
    hole: metal0(normalize(P.mouse_hole, 1.6)),
    frogLaugh: metal0(normalize(P.frog_laugh, CH3.height.frog, 'y')),
  }, groundY);
  // 选角色（网址带 ?role= 或 ?intro=0 时跳过）
  // 引导：先看规则卷轴，最后一页选角色（网址带 ?role= 或 ?intro=0 时跳过）
  const skipIntro = q.get('intro') === '0' || q.get('role') !== null || q.get('select') === '1';
  if (!skipIntro) await introDialog(INTRO, { prev: '上一页', next: '下一页', start: '选角色' });
  const myRole: Role3 = (q.get('role') as Role3) ?? (q.get('intro') === '0' ? 'frog' : await chooseRole(game));
  game.setup(ROLES.includes(myRole) ? myRole : 'frog');
  const P0 = game.player;
  // ?demo=shop：把你放到自家小摊旁边
  if (q.get('demo') === 'shop') {
    const sp = game.stallPos[P0.team]!.clone().add(new THREE.Vector3(0, 0, 1.6));
    P0.root.position.set(sp.x, groundY(sp.x, sp.z), sp.z);
  }
  // ?demo=bridge：把你放到桥中间（看过桥会不会穿模）；?demo=dig：把你放到对方基地门口（奶鼠打洞）
  if (q.get('demo') === 'bridge') P0.root.position.set(-1.5, groundY(-1.5, 12), 12);
  // ?demo=wade：把你放到河里（看蹚水）
  if (q.get('demo') === 'wade') P0.root.position.set(2, groundY(2, 6), 6);
  if (q.get('demo') === 'dig') {
    const r = game.baseRect('dark');
    P0.root.position.set(r.cx, groundY(r.cx, r.z1 + 2), r.z1 + 2);
  }
  // ?demo=duel（截图测试）：把暗派的人挪到你面前
  if (q.get('demo') === 'duel') {
    const fwd = new THREE.Vector3(1, 0, 0);
    game.fighters.filter((f) => f.team === 'dark').forEach((f, k) => {
      const p = P0.root.position.clone().addScaledVector(fwd, 3 + k * 1.2).add(new THREE.Vector3(0, 0, (k - 1) * 1.1));
      f.root.position.set(p.x, groundY(p.x, p.z), p.z);
      f.level = 1;
    });
    P0.root.rotation.y = Math.PI / 2;
  }
  // 等级（升级要等商店做好；先用网址试）：?level=你的等级  ?ailevel=电脑的等级
  P0.level = THREE.MathUtils.clamp(Number(q.get('level') ?? 1), 1, CH3.upgrade.maxLevel);
  const aiLevel = THREE.MathUtils.clamp(Number(q.get('ailevel') ?? 1), 1, CH3.upgrade.maxLevel);
  for (const f of game.fighters) if (!f.human) f.level = aiLevel;
  const joinMsg = game.setupEconomy();

  // ───── 界面 ─────
  const setTimer = hudTitle('第三章 · 分化', 'Lv.3 分化期');
  const setEvent = eventLine();
  const setStatus = statusPanel('战况');
  const runBtn = roundButton('跑', 30, 56, 96);
  runBtn.style.fontSize = '28px';
  // 技能键：按你的角色和等级，最多三个（第一个最常用，放在「跑」左边）
  const SLOTS: [number, number][] = [[140, 36], [140, 126], [30, 166], [250, 36]];
  let skillBtns: { id: SkillId; b: HTMLButtonElement }[] = [];
  let skillIds: SkillId[] = [];
  const buildSkills = () => {
    for (const { b } of skillBtns) b.remove();
    skillIds = game.skills(P0);
    skillBtns = skillIds.map((id, k) => {
      const b = roundButton(game.label(P0, id), SLOTS[k][0], SLOTS[k][1], 72);
      b.style.fontSize = '22px';
      b.addEventListener('pointerdown', () => started && game.use(id));
      return { id, b };
    });
  };
  buildSkills();
  // 抓着蛋回到基地：私藏 / 上交
  const sceneBtn = (text: string, right: number) => {
    const b = roundButton(text, right, 210, 78);
    Object.assign(b.style, { fontSize: '19px', background: '#ffe06655', display: 'none' });
    return b;
  };
  const keepBtn = sceneBtn('私藏', 230);
  const saveBtn = sceneBtn('上交', 140);
  keepBtn.addEventListener('pointerdown', () => toast(game.deposit(P0, 'self'), 1400));
  saveBtn.addEventListener('pointerdown', () => toast(game.deposit(P0, 'team'), 1400));

  // 商店：左上角一个小的半透明圆圈，随时能点；点开是一个小卷轴（再点一次收起）
  const shopIcon = document.createElement('button');
  shopIcon.className = 't3-round';
  shopIcon.textContent = '商店';
  Object.assign(shopIcon.style, { left: '16px', top: '104px', width: '52px', height: '52px', fontSize: '14px', fontWeight: '700', borderWidth: '2px', zIndex: '12' });
  shopIcon.dataset.ui = '1';
  document.body.append(shopIcon);
  let shopPanel: HTMLElement | null = null;
  let renderShop = () => {};
  shopIcon.addEventListener('pointerdown', () => (shopPanel ? closeShop() : openShop()));
  function closeShop() {
    shopPanel?.remove();
    shopPanel = null;
  }
  /** 小卷轴：我的资产；队长还能看基地物资；下面一格一格的商品，点一下就买 / 换 */
  function openShop() {
    const box = document.createElement('div');
    box.className = 't3-ui t3-scroll';
    box.dataset.ui = '1';
    // 太高放不下时可以在卷轴上上下滑（整个页面禁了触摸滚动，这里单独打开）
    Object.assign(box.style, { left: '12px', top: '160px', width: 'min(270px, 80vw)', maxHeight: 'calc(100vh - 180px)', overflowY: 'auto', touchAction: 'pan-y', padding: '18px 24px 16px', fontSize: '12px', lineHeight: '1.5', zIndex: '12' });
    const info = document.createElement('div');
    const grid = document.createElement('div');
    Object.assign(grid.style, { display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '4px', marginTop: '6px' });
    const CELLS: { key: ShopItem | 'exchange'; name: string; sub: string; price: () => string }[] = [
      { key: 'milk', name: '奶瓶', sub: `回 ${CH3.shop.milk.heal} 血`, price: () => `${CH3.shop.milk.price} 金币` },
      { key: 'tea', name: '奶茶', sub: `回 ${CH3.shop.tea.heal} 血`, price: () => `${CH3.shop.tea.price} 金币` },
      { key: 'upgrade', name: '升级', sub: '', price: () => (P0.level >= CH3.upgrade.maxLevel ? '已满级' : `${CH3.upgrade.cost} 金币`) },
      { key: 'rod', name: '避雷针', sub: `挡 ${CH3.rod.blocks} 次天雷`, price: () => `${CH3.rod.cost} 金币` },
      { key: 'exchange', name: '蛋换金币', sub: '私藏的蛋', price: () => `${P0.privEggs} 个 → ${P0.privEggs * CH3.eggGold}` },
    ];
    const cells = CELLS.map((c) => {
      const cell = document.createElement('button');
      Object.assign(cell.style, { border: '1.5px solid #c9a46a', borderRadius: '8px', background: '#fff7e4', color: '#5a3a22', padding: '3px 1px', font: '700 12px "PingFang SC", sans-serif', cursor: 'pointer', lineHeight: '1.25' });
      cell.addEventListener('pointerdown', () => {
        toast(c.key === 'exchange' ? game.exchange(P0) : game.buy(P0, c.key), 1600);
        renderShop();
      });
      grid.append(cell);
      return { c, cell };
    });
    renderShop = () => {
      const st = game.stock[P0.team];
      const cap = game.isCaptain(P0);
      info.innerHTML =
        `<div style="font-family:TitleFont;color:#9a6a3c;font-size:14px">我的资产</div>` +
        `钱包 <b>${P0.wallet}</b> 金币 · 私藏蛋 <b>${P0.privEggs}</b> · Lv.${P0.level} · 避雷针 ${P0.rod}` +
        (cap
          ? `<div style="font-family:TitleFont;color:#9a6a3c;font-size:14px;margin-top:4px">基地物资（队长可见）</div>` +
            `金库 <b>${game.gold[P0.team]}</b> 金币 · 奶瓶 ${st.milk} · 奶茶 ${st.tea} · 蛋 ${st.eggs}<br>替身 ${game.standIns[P0.team]} · 育儿中 ${game.raising(P0.team)}<br>` +
            `<span style="color:#9a6a3c;font-size:12px">你是队长：钱包不够时用金库付</span>`
          : '');
      for (const { c, cell } of cells) cell.innerHTML = `${c.name}<br><span style="font-size:10px;font-weight:400">${c.sub}</span>${c.sub ? '<br>' : ''}<span style="color:#c0601a;font-size:11px">${c.price()}</span>`;
    };
    renderShop();
    box.append(info, grid);
    document.body.append(box);
    shopPanel = box;
  }
  game.onToast = (t, ms) => toast(t, ms);
  // 你自己放招说台词：背景音乐压低 2.5 秒
  let duckTimer = 0;
  game.onVoice = () => {
    bgm.duck(0.3);
    clearTimeout(duckTimer);
    duckTimer = window.setTimeout(() => bgm.restore(), 2500);
  };
  game.onStrike = () => (flashLight.intensity = 2);
  // 降温：语音提示（public/audio/voice/cold_snap.mp3，没有这个文件就只有字）、一阵冷风、画面变成冷色调、开始下雪
  const coldLight = new THREE.AmbientLight(0xbfe4ff, 0);
  scene.add(coldLight);
  let coldK = 0;
  game.onCold = () => {
    coldK = 0.001;
    bgm.duck(0.3);
    setTimeout(() => bgm.restore(), 3500);
    loudVoice('cold_snap');
    sfx.wind();
    const t = titleEl('降温了！', 46);
    Object.assign(t.style, { position: 'fixed', left: '50%', top: '34%', transform: 'translate(-50%, -50%)', zIndex: '30', transition: 'opacity .5s', pointerEvents: 'none' });
    document.body.append(t);
    setTimeout(() => (t.style.opacity = '0'), 2200);
    setTimeout(() => t.remove(), 2800);
    toast(P0.team === 'dark' && P0.role === 'frog' ? '降温了！你获得了冰冰冰：踢中敌人会把它冻住（每秒掉血、减速）' : '降温了！暗奶蛙获得了冰冰冰：被它踢中会被冻住，小心！', 3600);
  };
  const refreshHud = () => {
    const left = Math.max(0, CH3.duration - game.t);
    setTimer(`剩余 ${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`, left < 20);
    const th = game.thunderIn;
    const mi = game.mineInfo;
    const cold = Math.ceil(CH3.freeze.coldAt - game.t);
    setEvent([th === 0 ? '天雷来了！快躲开' : `天雷 ${th} 秒后落下`, mi.open ? `金矿开着（还剩 ${mi.sec} 秒）` : `金矿 ${mi.sec} 秒后出现`, ...(!game.cold && cold <= 20 ? [`${cold} 秒后降温`] : [])].join('　·　'));
    const hp = Math.max(0, Math.ceil(P0.hp));
    const st = game.stock[P0.team];
    const mine = P0.team === 'good' ? 'good' : 'dark';
    const other = mine === 'good' ? 'dark' : 'good';
    const tn = { good: '奶家队', dark: '暗派' };
    setStatus([
      `${tn[mine]} 存活 <b>${game.alive(mine)}</b> · 金库 <b>${game.gold[mine]}</b>`,
      `　奶瓶 ${st.milk} · 奶茶 ${st.tea} · 蛋 ${st.eggs} · 替身 ${game.standIns[mine]}`,
      `${tn[other]} 存活 <b>${game.alive(other)}</b> · 金库 <b>${game.gold[other]}</b>`,
      `你 Lv.${P0.level} · 血量 <b>${hp}</b>/${CH3.hp} · 避雷针 ${P0.rod}`,
      `　钱包 <b>${P0.wallet}</b> · 私藏蛋 ${P0.privEggs}${P0.team === 'good' ? ` · 天雷 ${P0.hits}/${CH3.thunder.hitsToTurn}` : ''}`,
    ]);
    // 私藏 / 上交（抓着蛋回到基地）；商店卷轴开着时每半秒刷新一次数字
    if (shopPanel && Math.floor(game.t * 2) !== Math.floor((game.t - 1 / 60) * 2)) renderShop();
    keepBtn.style.display = saveBtn.style.display = game.depositPending ? '' : 'none';
    // 升级后技能可能变多：重新排技能键
    if (game.skills(P0).join() !== skillIds.join()) buildSkills();
    for (const { id, b } of skillBtns) {
      if (!b.isConnected) continue;
      const l = game.label(P0, id);
      if (b.textContent !== l) b.textContent = l;
      b.style.opacity = game.ready(P0, id) ? '1' : '0.4';
    }
  };

  game.onEnd = (r: Result3) => {
    bgm.duck();
    const win = r.winner === P0.team;
    const modal = document.createElement('div');
    modal.className = 't3-modal';
    modal.dataset.ui = '1';
    const box = document.createElement('div');
    box.className = 't3-scroll';
    const sub = document.createElement('div');
    sub.className = 't3-body';
    Object.assign(sub.style, { fontSize: '20px', fontWeight: 'bold', color: win ? '#2e7d32' : '#c0392b' });
    sub.textContent = r.reason;
    const rows = document.createElement('div');
    rows.className = 't3-body';
    rows.innerHTML = `奶家队 存活 ${r.alive.good} 人 · 金币 + 物资 ${r.worth.good}<br>暗派 存活 ${r.alive.dark} 人 · 金币 + 物资 ${r.worth.dark}`;
    const btns = document.createElement('div');
    btns.className = 't3-btns';
    btns.append(woodButton('重新挑战', () => location.reload()), woodButton('返回菜单', () => (location.href = './')));
    // 赢了：记下你在哪边（奶家队赢 → 第四章你是奶家军；你黑化到暗派、暗派赢 → 第四章你是暗派），解锁终极决斗
    // 超能串子（隐藏彩蛋）：你黑化到暗派，一下都没伤到奶家队，奶家队赢了 → 第四章继续当串子
    if (win || r.mole) {
      saveCh3Result(r.mole ? 'mole' : P0.team === 'good' ? 'good' : 'dark');
      saveLevel(4); // 首页解锁第四章
      btns.append(woodButton('进入第四章', () => (location.href = 'ch4.html')));
    }
    // 成就：奶家队赢 → 成长为西格玛奶蛙；暗派赢、你在暗派 → 自我折磨；超能串子
    const fresh = [...(win && P0.team === 'good' ? ['sigma'] : []), ...(win && P0.team === 'dark' ? ['selfTorment'] : []), ...(r.mole ? ['superMole'] : [])].filter((id) => unlockAchievement(id));
    if (fresh.length) rows.innerHTML += '<br>' + fresh.map((id) => `<b style="color:#c0601a">解锁成就：${(STAGE3_TEXT.achievements[id as 'sigma'] as { name: string }).name}</b>`).join('<br>');
    if (r.mole) {
      // 隐藏彩蛋：专属结算曲 + 超能串子卡牌
      playClip(JINGLES.mole1, { vol: 0.9 });
      const card = document.createElement('img');
      card.src = 'assets/stage3/card_mole.jpg';
      Object.assign(card.style, { height: 'min(220px, 32vh)', borderRadius: '10px', boxShadow: '0 4px 16px #0006' });
      sub.style.color = '#c0601a';
      sub.textContent = '恭喜你解锁隐藏彩蛋！你在暗派一下都没伤到奶家队，奶家队赢了';
      box.append(titleEl('超能串子', 34), card, sub, rows, btns);
    } else box.append(titleEl(win ? '你们赢了！' : '你们输了……', 34), sub, rows, btns);
    modal.append(box);
    document.body.append(modal);
  };

  // ?end=mole|good|dark（截图测试）：直接弹结算（mole = 超能串子）
  if (q.get('end')) {
    const e = q.get('end')!;
    if (e !== 'good') P0.team = 'dark';
    setTimeout(() => game.onEnd?.({ winner: e === 'dark' ? 'dark' : 'good', alive: { good: 3, dark: 1 }, gold: { good: 0, dark: 0 }, worth: { good: 10, dark: 6 }, reason: '测试', mole: e === 'mole' }), 500);
  }

  // ───── 操作 ─────
  // 镜头：俯视，能看到自己整个身体
  const input = createInput({ pitch: Number(q.get('pitch') ?? 0.82) });
  input.look.yaw = Number(q.get('yaw') ?? -Math.PI / 2);
  let started = q.get('intro') === '0';
  const setRun = (v: boolean) => (game.run = v);
  runBtn.addEventListener('pointerdown', () => setRun(true));
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) runBtn.addEventListener(ev, () => setRun(false));
  addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (k === 'shift') setRun(true);
    // J / 空格 = 第一个技能，K = 第二个，L = 第三个
    const slot = ['j', 'k', 'l'].indexOf(k === ' ' ? 'j' : k);
    if (started && slot >= 0 && !e.repeat && skillBtns[slot]) game.use(skillBtns[slot].id as SkillId);
  });
  addEventListener('keyup', (e) => e.key === 'Shift' && setRun(false));
  /** 开局：上交家当 → 队长决定要不要用金库给全队买避雷针（电脑队长金库够就买） */
  const opening = () => {
    toast(joinMsg, 2600);
    const cap = game.captainOf('good');
    const total = CH3.rod.cost * game.alive('good');
    if (cap && cap.human) {
      const modal = document.createElement('div');
      modal.className = 't3-modal';
      modal.dataset.ui = '1';
      const box = document.createElement('div');
      box.className = 't3-scroll';
      const body = document.createElement('div');
      body.className = 't3-body';
      body.textContent = `你是队长。要不要用团队金库给全队买避雷针？\n每人一根（挡 ${CH3.rod.blocks} 次天雷），${game.alive('good')} 人共 ${total} 金币。\n金库现在有 ${game.gold.good} 金币，不够的话先给你，再按顺序买到没钱为止。`;
      const btns = document.createElement('div');
      btns.className = 't3-btns';
      const done = (buy: boolean) => {
        modal.remove();
        if (buy) toast(`给 ${game.buyRodsForTeam('good')} 个队员买了避雷针`, 2000);
        started = true;
        toast('开打！右下角是你的技能键', 2000);
      };
      btns.append(woodButton('买', () => done(true)), woodButton('不买', () => done(false)));
      box.append(titleEl('避雷针', 32), body, btns);
      modal.append(box);
      document.body.append(modal);
      return;
    }
    if (cap && game.gold.good >= 15) toast(`队长用金库给 ${game.buyRodsForTeam('good')} 个队员买了避雷针`, 2000);
    started = true;
    toast('开打！右下角是你的技能键', 2000);
  };
  if (q.get('shop') === '1') openShop();
  if (!started) opening();
  else if (q.get('rods') === '1') game.buyRodsForTeam('good');
  const kickAt = (q.get('kick') ?? '').split(',').filter(Boolean).map(Number);
  // ?use=技能@秒,…（截图测试）：比如 use=lay@0.5,grab@3
  const useAt = (q.get('use') ?? '').split(',').filter(Boolean).map((x) => ({ id: x.split('@')[0] as SkillId, t: Number(x.split('@')[1]) }));

  // ───── 镜头 ─────
  const camTarget = P0.root.position.clone();
  let zoom = Number(q.get('zoom') ?? 1);
  addEventListener('wheel', (e) => (zoom = THREE.MathUtils.clamp(zoom + e.deltaY * 0.001, 0.5, 2.5)));
  const CAM_DIST = 8.5;
  let camYaw = input.look.yaw;
  let camPitch = input.look.pitch;

  const step = (dt: number, t: number) => {
    sky.update(t);
    flashLight.intensity *= Math.max(0, 1 - dt * 6);
    // 降温后慢慢变冷：一层淡蓝色的光
    if (coldK > 0 && coldK < 1) {
      coldK = Math.min(1, coldK + dt / 4);
      coldLight.intensity = coldK * 0.55;
    }
    while (kickAt.length && game.t >= kickAt[0]) {
      kickAt.shift();
      game.skill();
    }
    while (useAt.length && game.t >= useAt[0].t) game.use(useAt.shift()!.id);
    const i = input.read(dt);
    const w = input.toWorld(i.x, i.z);
    const move = started ? new THREE.Vector3(w.x, 0, w.z) : new THREE.Vector3();
    if (started) game.update(dt, move, camera);
    refreshHud();
    camTarget.lerp(P0.root.position.clone().add(new THREE.Vector3(0, CH3.height[P0.role] * 0.5, 0)), 1 - Math.exp(-dt * 6));
    // 镜头角度：按时间平滑跟上手指（和帧率无关，掉帧时也不会一顿一顿地跳）
    const k = 1 - Math.exp(-dt * 10);
    camYaw += Math.atan2(Math.sin(input.look.yaw - camYaw), Math.cos(input.look.yaw - camYaw)) * k;
    camPitch += (input.look.pitch - camPitch) * k;
    const d = CAM_DIST * zoom * camFar;
    camera.position.copy(camTarget).add(new THREE.Vector3(Math.sin(camYaw) * Math.cos(camPitch), Math.sin(camPitch), Math.cos(camYaw) * Math.cos(camPitch)).multiplyScalar(d));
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

/** 选角色的卡片：图片、名字、小标签（强攻 / 辅助 / 经济 / 控制 / 偷袭）、一句话说明、大招时的语音（按顺序放，[名字, 第几秒]） */
const CARDS: { role: Role3; img: string; name: string; tag: string; desc: string; voice: [string, number, number?][]; dur: number }[] = [
  { role: 'frog', img: 'assets/stage3/afrog_down.png', name: '奶蛙', tag: '强攻', desc: '队长，唯一能出手打人的。重生者，能提前看到金矿。3 级大招：惊鸿一瞥 + 捧腹大笑', voice: [['frog_noisy', 0], ['frog_glance', 1.6], ['frog_laugh_big', 3.4, 2.8]], dur: 6.5 },
  { role: 'chicken', img: 'assets/stage1/chicken.png', name: '奶鸡', tag: '辅助', desc: '下蛋：奶仆给奶蛙回血。抓蛋高手，3 级一次抓 4 个、下蛋快一倍', voice: [['chicken_lay', 0]], dur: 2.6 },
  { role: 'dog', img: 'assets/stage3/dog.png', name: '奶狗', tag: '经济', desc: '跑得最快。拉奶啾挡路、围金矿，吃对面的奶啾；2 级狂冲、3 级猛犬暴冲', voice: [['dog_bite', 0]], dur: 2.8 },
  { role: 'powder', img: 'assets/stage3/powder_down.png', name: '奶粉', tag: '控制', desc: '迷惑身边的对手；3 级还能 5 秒把队友血回满。最轻，最容易被炸飞', voice: [['powder_confuse', 0]], dur: 2.8 },
  { role: 'mouse', img: 'assets/stage3/mouse.png', name: '奶鼠', tag: '偷袭', desc: '速度 1.5 倍，偷蛋；2 级一次偷 2 个，3 级打洞钻进对方基地偷金库', voice: [['mouse_steal', 0.4]], dur: 2.6 },
];
const TAG_COLOR: Record<string, string> = { 强攻: '#d9534f', 辅助: '#5cb85c', 经济: '#e0a020', 控制: '#9b6bd6', 偷袭: '#4a8fd6' };

/**
 * 选角色（引导的最后一页）：下面是卷轴里的一排卡片，上面是 3D 角色。
 * 点一下：选中，角色出现在上面，打出 slogan；长按：角色放一遍大招，配出击的声音和台词。点「就是它了」开始。
 */
function chooseRole(game: Ch3Game) {
  return new Promise<Role3>((done) => {
    let sel = 0;
    // 角色浮在卷轴上方：一块独立的透明画布，只画这一个角色（自己的灯光、镜头、循环）
    const stage = makeStage();
    // 平时不显示角色；点卡片时只有那一个角色从卡片飞到屏幕正中间、放大招，放完飞回去淡出
    let show: ReturnType<Ch3Game['showcase']> | null = null;
    let hideTimer = 0;
    const ui = document.createElement('div');
    ui.dataset.ui = '1';
    Object.assign(ui.style, { position: 'fixed', inset: '0', zIndex: '40', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'center', pointerEvents: 'none' });
    const box = document.createElement('div');
    box.className = 't3-scroll';
    Object.assign(box.style, { width: 'min(620px, 94vw)', padding: '18px 26px 14px', marginBottom: '10px', pointerEvents: 'auto', textAlign: 'center' });
    const nameEl = document.createElement('div');
    Object.assign(nameEl.style, { fontSize: '18px', fontWeight: '800', color: '#5a3a22', marginTop: '4px' });
    const sloganEl = document.createElement('div');
    Object.assign(sloganEl.style, { fontSize: '17px', color: '#c0601a', fontWeight: '800', minHeight: '24px' });
    const descEl = document.createElement('div');
    Object.assign(descEl.style, { fontSize: '13px', color: '#5a3a22', lineHeight: '1.55', minHeight: '40px' });
    const hint = document.createElement('div');
    Object.assign(hint.style, { fontSize: '12px', color: '#9a6a3c', margin: '2px 0 6px' });
    hint.textContent = '点一下角色，看它放大招';
    const row = document.createElement('div');
    Object.assign(row.style, { display: 'flex', justifyContent: 'center', gap: '8px', flexWrap: 'wrap' });
    const cards = CARDS.map((c, i) => {
      const b = document.createElement('button');
      Object.assign(b.style, { webkitTouchCallout: 'none', position: 'relative', width: '84px', padding: '6px 3px 6px', borderRadius: '12px', border: '3px solid #c9a46a', background: '#fff7e4', cursor: 'pointer', transition: 'transform .2s', font: '700 14px "PingFang SC", sans-serif', color: '#5a3a22', touchAction: 'none', userSelect: 'none', webkitUserSelect: 'none' });
      b.innerHTML = `<span style="position:absolute;left:3px;top:3px;padding:0 3px;border-radius:4px;font-size:8px;line-height:13px;color:#fff;background:${TAG_COLOR[c.tag]}">${c.tag}</span><img src="${c.img}" draggable="false" style="width:60px;height:60px;object-fit:contain;pointer-events:none"><br><span style="font-size:17px">${c.name}</span>`;
      // 点一下（或长按）：选中这个角色，它马上放一遍大招
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        pick(i);
        ultimate(i);
      });
      b.addEventListener('contextmenu', (e) => e.preventDefault());
      row.append(b);
      return b;
    });
    const go = document.createElement('div');
    Object.assign(go.style, { display: 'flex', justifyContent: 'center', marginTop: '8px' });
    go.append(woodButton('就是它了', () => finish()));
    box.append(titleEl('选择你的角色', 26), nameEl, sloganEl, descEl, hint, row, go);
    ui.append(box);
    document.body.append(ui);
    stage.resize(); // 卷轴放进页面以后，按卷轴上沿重新算画布大小
    const stickEl = document.getElementById('stick');
    if (stickEl) stickEl.style.visibility = 'hidden';

    let typing = 0;
    const timers: number[] = [];
    const stopAudio = () => {
      stopVoices();
      timers.forEach((t) => clearTimeout(t));
      timers.length = 0;
    };
    function pick(i: number) {
      sel = i;
      highlight();
    }
    function highlight() {
      const c = CARDS[sel];
      cards.forEach((b, k) => {
        b.style.transform = k === sel ? 'translateY(-8px) scale(1.1)' : '';
        b.style.borderColor = k === sel ? '#ffb02e' : '#c9a46a';
      });
      nameEl.innerHTML = `<span style="font-size:22px">${c.name}</span> <span style="font-size:10px;padding:1px 4px;border-radius:4px;color:#fff;background:${TAG_COLOR[c.tag]};vertical-align:middle">${c.tag}</span>`;
      descEl.textContent = c.desc;
      const text = CH3.slogan[c.role];
      const my = ++typing;
      sloganEl.textContent = '';
      [...text].forEach((ch, k) => setTimeout(() => my === typing && (sloganEl.textContent += ch), k * 60));
    }
    /** 长按：角色放一遍大招 + 出击的声音 + 台词 */
    function ultimate(i: number) {
      const c = CARDS[i];
      stopAudio();
      show?.dispose();
      show = game.showcase(c.role, true, stage.scene);
      // 从这张卡片的位置飞到屏幕正中间、放大
      clearTimeout(hideTimer);
      stage.flyFrom(cards[i]);
      // 大招放完（奶蛙最长：瞥 + 大笑）就飞回卡片、淡出
      // （?ult= 截图测试时不飞回去）
      if (!new URLSearchParams(location.search).get('ult')) hideTimer = window.setTimeout(() => {
        stage.flyTo(cards[i]);
        const old = show;
        setTimeout(() => {
          if (show === old) {
            show?.dispose();
            show = null;
          }
        }, 400);
      }, c.dur * 1000);
      sfx.swing();
      timers.push(window.setTimeout(() => sfx.hit(true), 280));
      // 说台词时背景音乐压低，3.5 秒后恢复；台词用 Web Audio 放大（iPhone 上 audio.volume 不管用）
      bgm.duck(0.2);
      timers.push(window.setTimeout(() => bgm.restore(), c.dur * 1000));
      for (const [name, at, max] of c.voice) timers.push(window.setTimeout(() => loudVoice(name, max ?? 0), at * 1000));
    }
    highlight();
    // 先把台词都下载、解码好，点卡片时声音和动作才对得上
    for (const c of CARDS) for (const [name] of c.voice) preloadVoice(name);
    // ?ult=角色（截图测试）：进来就替你点一下这个角色
    const ultQ = new URLSearchParams(location.search).get('ult');
    if (ultQ) {
      const k = CARDS.findIndex((c) => c.role === ultQ);
      if (k >= 0) setTimeout(() => (pick(k), ultimate(k)), 300);
    }

    // 背后的场景：画一帧当背景（镜头对着奶家队基地前面的空地）
    {
      const spot = game.showcaseSpot();
      const target = spot.clone().setY(game.groundY(spot.x, spot.z));
      camera.position.copy(target).add(new THREE.Vector3(-7, 2.4, 2.5));
      camera.lookAt(target.clone().add(new THREE.Vector3(0, 0.8, 0)));
      renderer.render(scene, camera);
    }
    // 浮在卷轴上方的角色：自己的循环（按真实时间算，掉帧也不会停）
    let alive = true;
    let last = performance.now();
    const loop = () => {
      if (!alive) return;
      const now = performance.now();
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (show) {
        // ?ultT=秒（截图测试）：大招停在第几秒那一帧
        const freeze = Number(new URLSearchParams(location.search).get('ultT') || 0);
        if (freeze) {
          if (!(show as { frozen?: boolean }).frozen) for (let k = 0; k < freeze * 30; k++) show.update(1 / 30);
          (show as { frozen?: boolean }).frozen = true;
        } else show.update(dt);
        show.root.rotation.y = Math.sin(now / 1500) * 0.25;
        stage.render();
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    function finish() {
      alive = false;
      stopAudio();
      show?.dispose();
      stage.dispose();
      ui.remove();
      if (stickEl) stickEl.style.visibility = '';
      done(CARDS[sel].role);
    }
  });
}

/** 选角色页的台词：Web Audio 放大 3 倍（iPhone 上 audio.volume 不管用）；maxSec > 0 只放前几秒、结尾淡出 */
let vctx: AudioContext | null = null;
const vcache = new Map<string, Promise<AudioBuffer | null>>();
const vplaying: AudioBufferSourceNode[] = [];
function voiceBuf(name: string) {
  vctx ??= new AudioContext();
  const ctx = vctx;
  const url = `audio/voice/${name}.mp3`;
  if (!vcache.has(url))
    vcache.set(
      url,
      fetch(url)
        .then((r) => r.arrayBuffer())
        .then((b) => ctx.decodeAudioData(b))
        .catch(() => null),
    );
  return vcache.get(url)!;
}
function preloadVoice(name: string) {
  try {
    void voiceBuf(name);
  } catch {
    /* 没有声音也不影响 */
  }
}
function loudVoice(name: string, maxSec = 0) {
  try {
    const buf0 = voiceBuf(name);
    const ctx = vctx!;
    void ctx.resume();
    void buf0.then((buf) => {
      if (!buf) return;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const g = ctx.createGain();
      g.gain.value = 3;
      src.connect(g).connect(ctx.destination);
      src.start();
      vplaying.push(src);
      if (maxSec > 0 && buf.duration > maxSec) {
        g.gain.setValueAtTime(3, ctx.currentTime + maxSec - 0.4);
        g.gain.linearRampToValueAtTime(0, ctx.currentTime + maxSec);
        src.stop(ctx.currentTime + maxSec + 0.05);
      }
    });
  } catch {
    /* 没有声音也不影响 */
  }
}
function stopVoices() {
  for (const s of vplaying.splice(0))
    try {
      s.stop();
    } catch {
      /* 已经停了 */
    }
}

/**
 * 选角色页浮在卷轴上方的小舞台：透明背景的独立画布，只画一个角色（放大），有自己的灯光和镜头。
 * 画布大小 = 屏幕顶部到卷轴上沿之间的空间。
 */
function makeStage() {
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  r.setPixelRatio(Math.min(2, devicePixelRatio));
  r.setClearColor(0x000000, 0);
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.toneMappingExposure = 1.2;
  const el = r.domElement;
  // 屏幕正中间的一块方形画布；平时藏着，点卡片时从卡片位置飞过来
  Object.assign(el.style, { position: 'fixed', left: '50%', top: '50%', zIndex: '45', pointerEvents: 'none', opacity: '0', transform: 'translate(-50%, -50%) scale(0.2)', transition: 'transform .38s cubic-bezier(.2,1.4,.4,1), opacity .25s' });
  document.body.append(el);
  const sc = new THREE.Scene();
  sc.add(new THREE.HemisphereLight(0xfff8ec, 0x9a8a70, 2.6));
  const key = new THREE.DirectionalLight(0xfff1dc, 3.2);
  key.position.set(2, 4, 5);
  sc.add(key);
  const rim = new THREE.DirectionalLight(0xc8d8ff, 1.2);
  rim.position.set(-3, 3, -4);
  sc.add(rim);
  // 脚下一圈柔和的光（像舞台）
  const glow = new THREE.Mesh(new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffe9a8, transparent: true, opacity: 0.35, depthWrite: false }));
  glow.position.y = 0.01;
  sc.add(glow);
  const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
  const resize = () => {
    const h = Math.min(innerHeight * 0.8, innerWidth * 0.9);
    // 画布横向放宽一些：奶蛙侧身射激光时，激光不会被画布边缘切掉
    const w = Math.min(innerWidth, h * 1.5);
    r.setSize(w, h);
    cam.aspect = w / h;
    // 让角色（最高 1.6 米左右）占满画布的大部分，头顶留出跳起来的空间（奶蛙跳起转圈踢不会出画）
    cam.position.set(0, 1.3, 4.7);
    cam.lookAt(0, 1.05, 0);
    cam.updateProjectionMatrix();
  };
  resize();
  addEventListener('resize', resize);
  return {
    scene: sc,
    resize,
    render: () => r.render(sc, cam),
    /** 从卡片的位置飞到屏幕正中间、放大 */
    flyFrom(card: HTMLElement) {
      const b = card.getBoundingClientRect();
      const dx = b.left + b.width / 2 - innerWidth / 2;
      const dy = b.top + b.height / 2 - innerHeight / 2;
      el.style.transition = 'none';
      el.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(0.15)`;
      el.style.opacity = '0.4';
      void el.offsetWidth;
      el.style.transition = 'transform .45s cubic-bezier(.2,1.3,.4,1), opacity .25s';
      el.style.transform = 'translate(-50%, -50%) scale(1)';
      el.style.opacity = '1';
    },
    /** 飞回卡片、淡出 */
    flyTo(card: HTMLElement) {
      const b = card.getBoundingClientRect();
      const dx = b.left + b.width / 2 - innerWidth / 2;
      const dy = b.top + b.height / 2 - innerHeight / 2;
      el.style.transition = 'transform .38s ease-in, opacity .38s';
      el.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(0.15)`;
      el.style.opacity = '0';
    },
    dispose: () => {
      removeEventListener('resize', resize);
      r.dispose();
      el.remove();
    },
  };
}
