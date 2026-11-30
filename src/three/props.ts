import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

/**
 * 道具陈列页（props3d.html）：把压缩后的道具排成两排看效果，可以拖动转、双指 / 滚轮缩放，模型自己慢慢转。
 * ?set=ch3 / ch4 看第三、四章场景素材（默认第一关道具）；?src=1 看第一关压缩前的原稿
 */
const q = new URLSearchParams(location.search);
const SETS: Record<string, [string, string][]> = {
  ch1: [['brick', '砖'], ['bottle_tea', '奶茶'], ['bottle_milk', '奶瓶'], ['bottle_empty', '空瓶'], ['shovel', '铁锹'], ['spring', '灵泉'], ['shelter_hut', '小屋']],
  ch4: [['arena_stage', '竞技台'], ['arena_stands', '观众席'], ['curtain', '幕布'], ['needle', '解毒针']],
  ch3: [['base', '基地'], ['stall', '小摊'], ['scale', '天平桌'], ['nest', '稻草窝'], ['gold_mine', '金矿'], ['tree', '大树'], ['rock', '大石头'], ['grass_small', '草丛'], ['bridge', '木桥'], ['stream', '小溪']],
};
const LIST = SETS[q.get('set') ?? 'ch1'] ?? SETS.ch1;
const NAMES = LIST.map((x) => x[0]);
const base = q.get('src') ? '/art/reference/chapter1/' : '/models/';
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xf3f0ea);
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.add(new THREE.HemisphereLight(0xffffff, 0xbbaa88, 1));
const sun = new THREE.DirectionalLight(0xffffff, 1.5);
sun.position.set(2, 5, 4);
scene.add(sun);
const camera = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 0.1, 100);
const cols = Math.ceil(NAMES.length / 2);
camera.position.set(0, 4, cols * 2.6 + 4);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0.6, 0);
controls.update();
addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
});
const spinners: THREE.Object3D[] = [];
/** 名字牌 */
const label = (text: string) => {
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 64;
  const c = cv.getContext('2d')!;
  c.font = 'bold 40px "PingFang SC", sans-serif';
  c.textAlign = 'center';
  c.fillStyle = '#5a3a22';
  c.fillText(text, 128, 46);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), transparent: true }));
  sp.scale.set(1.2, 0.3, 1);
  return sp;
};
const loader = new GLTFLoader();
NAMES.forEach((n, i) => {
  loader.load(base + n + '.glb', (g) => {
    const m = g.scene;
    const b = new THREE.Box3().setFromObject(m);
    const size = b.getSize(new THREE.Vector3());
    m.scale.setScalar(1.7 / Math.max(size.x, size.y, size.z));
    const b2 = new THREE.Box3().setFromObject(m);
    const c = b2.getCenter(new THREE.Vector3());
    m.position.set(-c.x, -b2.min.y, -c.z);
    m.traverse((o) => {
      const mat = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (mat && mat.metalness > 0.5 && !mat.metalnessMap) mat.metalness = 0;
    });
    // 两排摆开，每个放在一个会自己慢慢转的架子上
    const holder = new THREE.Group();
    holder.add(m);
    holder.rotation.y = Number(q.get('rot') ?? 0);
    const row = i < cols ? 0 : 1;
    const col = i % cols;
    holder.position.set((col - (cols - 1) / 2) * 2.4, 0, row * 2.8 - 1.4);
    const tag = label(LIST[i][1]);
    tag.position.set(holder.position.x, -0.25, holder.position.z + 0.9);
    scene.add(holder, tag);
    spinners.push(holder);
  });
});
const loop = () => {
  if (!q.get('still')) for (const h of spinners) h.rotation.y += 0.006;
  controls.update();
  renderer.render(scene, camera);
  requestAnimationFrame(loop);
};
loop();
