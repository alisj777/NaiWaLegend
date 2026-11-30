import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { buildNaiwaSdf } from './naiwaSdf';

/**
 * 3D 形象预览页（model3d.html）：拖动旋转、滚轮缩放，切换 T 字 / 待机 / 走路 / 蹦一下，可导出带骨骼和动作的 .glb。
 * 网址参数（截图对比用）：?view=front|side|back|34  ?anim=tpose|idle|walk|jump  ?t=秒（定格在这一帧）
 */

const app = document.getElementById('app')!;
const loading = document.getElementById('loading');
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.95;
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xf3f0ea);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.55;

const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
const q = new URLSearchParams(location.search);
const camPos: Record<string, [number, number, number]> = { front: [0, 1.3, 6.4], side: [6.4, 1.3, 0], back: [0, 1.3, -6.4], '34': [-4, 1.6, 5] };
camera.position.set(...(camPos[q.get('view') ?? ''] ?? camPos['34']));
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 1.2, 0);
controls.enableDamping = true;
controls.minDistance = 2.5;
controls.maxDistance = 12;
controls.update();

scene.add(new THREE.HemisphereLight(0xfff8ec, 0xc9b58e, 0.9));
const key = new THREE.DirectionalLight(0xfff1dc, 2.2);
key.position.set(2, 8, 4);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
key.shadow.radius = 6;
key.shadow.bias = -0.0004;
Object.assign(key.shadow.camera, { left: -2.5, right: 2.5, top: 3, bottom: -1, near: 0.5, far: 20 });
scene.add(key);
const rim = new THREE.DirectionalLight(0xffffff, 0.8);
rim.position.set(-4, 3, -5);
scene.add(rim);

const ground = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), new THREE.ShadowMaterial({ opacity: 0.18 }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

function resize() {
  renderer.setSize(app.clientWidth, app.clientHeight);
  camera.aspect = app.clientWidth / app.clientHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

// 先画一帧"生成中"，再开始算模型（要 1～3 秒）
setTimeout(() => {
  const t0 = performance.now();
  const rig = buildNaiwaSdf(Number(q.get('res')) || 160);
  console.info(`奶蛙模型生成：${Math.round(performance.now() - t0)} ms，${rig.mesh.geometry.attributes.position.count / 3} 个三角面`);
  loading?.remove();
  scene.add(rig.root);

  const mixer = new THREE.AnimationMixer(rig.root);
  const actions = Object.fromEntries(rig.clips.map((c) => [c.name, mixer.clipAction(c)]));
  let current: THREE.AnimationAction | null = null;
  const play = (name: string) => {
    const next = actions[name] ?? null;
    if (next === current) return;
    current?.fadeOut(0.25);
    if (next) next.reset().fadeIn(0.25).play();
    current = next;
    if (!next) rig.root.traverse((o) => (o as THREE.Bone).isBone && (o as THREE.Bone).quaternion.identity());
  };
  play(q.get('anim') ?? 'idle');
  const freeze = q.get('t');
  if (freeze !== null) {
    actions[q.get("anim") ?? "idle"]?.stopFading().setEffectiveWeight(1);
    mixer.setTime(Number(freeze));
  }

  document.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) => b.addEventListener('click', () => play(b.dataset.mode!)));
  document.getElementById('export')!.addEventListener('click', () => {
    new GLTFExporter().parse(
      rig.root,
      (glb) => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([glb as ArrayBuffer], { type: 'model/gltf-binary' }));
        a.download = 'naiwa.glb';
        a.click();
      },
      (err) => alert(`导出失败：${err}`),
      { binary: true, animations: rig.clips },
    );
  });

  const clock = new THREE.Clock();
  let nextBlink = 1.5;
  const loop = () => {
    const dt = clock.getDelta();
    const t = clock.elapsedTime;
    if (freeze === null) mixer.update(dt);
    // 眨眼：眼珠压扁一下
    if (t > nextBlink + 0.14) nextBlink = t + 2 + Math.random() * 2.5;
    rig.pupils.forEach((p) => (p.scale.y = t > nextBlink && freeze === null ? 0.15 : 1));
    controls.update();
    renderer.render(scene, camera);
    requestAnimationFrame(loop);
  };
  loop();
}, 30);
renderer.render(scene, camera);
