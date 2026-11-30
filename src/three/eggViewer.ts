import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { EggMode, EggMotion } from './eggMotion';

/**
 * 奶蛋动作预览页（egg3d.html）：待机 / 弹跳 / 走动（走动时绕圈走）。
 * 网址参数（截图用）：?anim=idle|hop|walk  ?t=秒 定格  ?view=front|side|34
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
scene.background = new THREE.Color(0xf3f0ea);
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.5;
scene.add(new THREE.HemisphereLight(0xfff8ec, 0xc9b58e, 0.8));
const key = new THREE.DirectionalLight(0xfff1dc, 2.2);
key.position.set(3, 8, 5);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
key.shadow.radius = 5;
Object.assign(key.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 0.5, far: 30 });
scene.add(key);
const ground = new THREE.Mesh(new THREE.CircleGeometry(8, 64), new THREE.MeshStandardMaterial({ color: 0xe9e2d3, roughness: 1 }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
const views: Record<string, [number, number, number]> = { front: [0, 2.2, 8], side: [8, 2.2, 0], '34': [-5, 3, 6.5] };
camera.position.set(...(views[q.get('view') ?? ''] ?? views['34']));
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0.9, 0);
controls.enableDamping = true;
controls.update();

function resize() {
  renderer.setSize(app.clientWidth, app.clientHeight);
  camera.aspect = app.clientWidth / app.clientHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

new GLTFLoader().load('/art/reference/egg/egg.glb', (gltf) => {
  document.getElementById('loading')?.remove();
  const model = gltf.scene;
  model.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  const egg = new EggMotion(model, Number(q.get('yaw') ?? 0));
  scene.add(egg.root);
  egg.setMode((q.get('anim') as EggMode) ?? 'idle');

  // 走动时绕一个圈，能看到转身
  const R = 2.2;
  let ang = 0;
  const step = (dt: number) => {
    egg.update(dt);
    if (egg.mode === 'walk') {
      ang += (dt * 1.3) / R;
      egg.root.position.set(Math.sin(ang) * R, 0, Math.cos(ang) * R - R);
      egg.root.rotation.y = ang + Math.PI / 2;
    } else {
      egg.root.position.lerp(new THREE.Vector3(0, 0, 0), Math.min(1, dt * 3));
      egg.root.rotation.y += (0 - egg.root.rotation.y) * Math.min(1, dt * 3);
    }
  };
  document.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) => b.addEventListener('click', () => egg.setMode(b.dataset.mode as EggMode)));

  const freeze = q.get('t');
  if (freeze !== null) {
    for (let t = 0; t < Number(freeze); t += 1 / 60) step(1 / 60);
    // 定格后也要持续刷新画面，截图才抓得到
    const still = () => {
      renderer.render(scene, camera);
      requestAnimationFrame(still);
    };
    still();
    return;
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
