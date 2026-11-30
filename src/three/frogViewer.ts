import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * 小奶蛙动作预览（frog3d.html）：Blender 绑好骨骼的 public/models/froglet.glb。
 * 按钮：待机 / 走路 / 跑步（走路、跑步时绕圈移动）。网址参数：?anim=Idle|Walk|Run ?t=秒（定格截图）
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
Object.assign(key.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 0.5, far: 30 });
scene.add(key);
const ground = new THREE.Mesh(new THREE.CircleGeometry(10, 64), new THREE.MeshStandardMaterial({ color: 0xbfd99a, roughness: 1 }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);
const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
camera.position.set(-5, 3, 6.5);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0.9, 0);
controls.update();
const resize = () => {
  renderer.setSize(app.clientWidth, app.clientHeight);
  camera.aspect = app.clientWidth / app.clientHeight;
  camera.updateProjectionMatrix();
};
addEventListener('resize', resize);
resize();

new GLTFLoader().load('/models/froglet.glb', (gltf) => {
  document.getElementById('loading')?.remove();
  const root = gltf.scene;
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
      o.frustumCulled = false;
    }
  });
  // 脚底放在地面上，身高 1.8 米
  const b = new THREE.Box3().setFromObject(root);
  root.scale.setScalar(1.8 / (b.max.y - b.min.y));
  const b2 = new THREE.Box3().setFromObject(root);
  root.position.y = -b2.min.y;
  const holder = new THREE.Group();
  holder.add(root);
  scene.add(holder);
  const mixer = new THREE.AnimationMixer(root);
  const acts = Object.fromEntries(gltf.animations.map((c) => [c.name, mixer.clipAction(c)]));
  let mode = q.get('anim') ?? 'Run';
  let cur: THREE.AnimationAction | null = null;
  const play = (name: string) => {
    mode = name;
    const next = acts[name];
    if (!next || next === cur) return;
    cur?.fadeOut(0.25);
    next.reset().fadeIn(0.25).play();
    cur = next;
  };
  play(mode);
  document.querySelectorAll<HTMLButtonElement>('[data-anim]').forEach((btn) => btn.addEventListener('click', () => play(btn.dataset.anim!)));
  const R = 2.6;
  let ang = 0;
  const step = (dt: number) => {
    mixer.update(dt);
    const speed = mode === 'Run' ? 3.4 : mode === 'Walk' ? 1.3 : 0;
    if (speed) {
      ang += (speed * dt) / R;
      holder.position.set(Math.sin(ang) * R, 0, Math.cos(ang) * R - R);
      holder.rotation.y = ang + Math.PI / 2;
    }
  };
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
