import * as THREE from 'three';

/**
 * 第一关「狂风夜」的夜空环境（全部代码生成，不需要图片）：
 * 渐变夜空 + 星星 + 月亮光晕 + 飘动的云、远处一圈山和树林剪影、雾、月光、萤火虫。
 * update(t) 每帧调用，让云飘、星星闪、萤火虫飞。
 */

export interface NightSkyOptions {
  /** 场地半径：远山和树林摆在这个距离以外 */
  radius: number;
  /** 月亮方向（也是月光照过来的方向） */
  moonDir?: THREE.Vector3;
}

const SKY_VS = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;
}`;

const SKY_FS = /* glsl */ `
uniform float uTime;
uniform vec3 uMoon;
varying vec3 vDir;
float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = fract(sin(dot(i, vec2(127.1, 311.7))) * 43758.5);
  float b = fract(sin(dot(i + vec2(1, 0), vec2(127.1, 311.7))) * 43758.5);
  float c = fract(sin(dot(i + vec2(0, 1), vec2(127.1, 311.7))) * 43758.5);
  float d = fract(sin(dot(i + vec2(1, 1), vec2(127.1, 311.7))) * 43758.5);
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; } return v; }
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  // 渐变：头顶深蓝 → 中间靛蓝 → 地平线带一点紫和青的微光
  vec3 top = vec3(0.035, 0.05, 0.14);
  vec3 mid = vec3(0.09, 0.12, 0.28);
  vec3 hor = vec3(0.30, 0.30, 0.46);
  vec3 col = mix(hor, mid, smoothstep(-0.02, 0.25, h));
  col = mix(col, top, smoothstep(0.25, 0.85, h));
  // 星星：头顶多、地平线少，轻轻闪
  vec3 sp = d * 220.0;
  float s = hash(floor(sp));
  float star = step(0.9975, s) * smoothstep(0.05, 0.35, h);
  star *= 0.6 + 0.4 * sin(uTime * (2.0 + s * 5.0) + s * 40.0);
  col += vec3(0.95, 0.95, 1.0) * star;
  // 月亮 + 光晕
  float m = dot(d, normalize(uMoon));
  col += vec3(0.55, 0.6, 0.85) * pow(max(m, 0.0), 60.0) * 0.6;
  col += vec3(0.4, 0.45, 0.7) * pow(max(m, 0.0), 8.0) * 0.15;
  col = mix(col, vec3(1.0, 0.98, 0.88), smoothstep(0.99935, 0.99955, m));
  // 云：慢慢飘，被月光照亮一点边
  vec2 cp = d.xz / max(h, 0.06) * 1.4 + vec2(uTime * 0.012, uTime * 0.004);
  float cl = smoothstep(0.52, 0.82, fbm(cp)) * smoothstep(0.02, 0.2, h) * (1.0 - smoothstep(0.7, 1.0, h));
  vec3 cloudCol = mix(vec3(0.16, 0.18, 0.32), vec3(0.42, 0.44, 0.62), pow(max(m, 0.0), 4.0));
  col = mix(col, cloudCol, cl * 0.85);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

export function buildNightSky(scene: THREE.Scene, opt: NightSkyOptions) {
  const R = opt.radius;
  const moonDir = (opt.moonDir ?? new THREE.Vector3(-0.5, 0.45, -0.75)).clone().normalize();
  const FOG = new THREE.Color(0x2a2f52);
  scene.fog = new THREE.Fog(FOG, R * 1.2, R * 6);
  scene.background = FOG;

  // 夜空球
  const skyU = { uTime: { value: 0 }, uMoon: { value: moonDir } };
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(500, 48, 24),
    new THREE.ShaderMaterial({ uniforms: skyU, vertexShader: SKY_VS, fragmentShader: SKY_FS, side: THREE.BackSide, depthWrite: false, fog: false }),
  );
  sky.renderOrder = -1;
  scene.add(sky);

  // 灯光：冷色月光（有影子）+ 夜空补光
  scene.add(new THREE.HemisphereLight(0x5a6aa8, 0x1e2a22, 1.0));
  const moon = new THREE.DirectionalLight(0xc8d4ff, 1.8);
  moon.position.copy(moonDir).multiplyScalar(R * 2);
  moon.castShadow = true;
  moon.shadow.mapSize.set(2048, 2048);
  moon.shadow.radius = 4;
  moon.shadow.bias = -0.0005;
  const sc = moon.shadow.camera;
  sc.left = sc.bottom = -R * 1.1;
  sc.right = sc.top = R * 1.1;
  sc.near = 1;
  sc.far = R * 5;
  scene.add(moon);

  // 远山：两圈深蓝色圆润山丘，越远越淡（雾）
  const hillNear = new THREE.MeshStandardMaterial({ color: 0x1d2a3a, roughness: 1 });
  const hillFar = new THREE.MeshStandardMaterial({ color: 0x2a3456, roughness: 1 });
  let seed = 3;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  for (const [n, dist, size, mat] of [
    [16, R * 4.2, R * 0.9, hillFar],
    [22, R * 2.4, R * 0.45, hillNear],
  ] as const) {
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + rnd() * 0.2;
      const h = new THREE.Mesh(new THREE.SphereGeometry(size * (0.7 + rnd() * 0.6), 20, 10), mat);
      h.scale.y = 0.35 + rnd() * 0.3;
      h.position.set(Math.cos(a) * dist * (0.9 + rnd() * 0.2), -size * 0.1, Math.sin(a) * dist * (0.9 + rnd() * 0.2));
      scene.add(h);
    }
  }
  // 树林剪影：场地外一圈圆润的树
  const leafMats = [0x16302a, 0x1b3a30, 0x13281f].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 1 }));
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x2a1f1a, roughness: 1 });
  const treeGeo = new THREE.IcosahedronGeometry(1, 2);
  for (let k = 0; k < 70; k++) {
    const a = rnd() * Math.PI * 2;
    const dist = R * (1.25 + rnd() * 0.7);
    const s = R * (0.05 + rnd() * 0.05);
    const g = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(s * 0.18, s * 0.25, s * 1.6, 6), trunkMat);
    trunk.position.y = s * 0.8;
    g.add(trunk);
    for (let j = 0; j < 3; j++) {
      const b = new THREE.Mesh(treeGeo, leafMats[(k + j) % 3]);
      b.scale.setScalar(s * (0.7 + rnd() * 0.4));
      b.position.set((rnd() - 0.5) * s, s * (1.7 + rnd() * 0.8), (rnd() - 0.5) * s);
      g.add(b);
    }
    g.position.set(Math.cos(a) * dist, 0, Math.sin(a) * dist);
    g.traverse((o) => ((o as THREE.Mesh).isMesh ? (o.castShadow = true) : 0));
    scene.add(g);
  }
  // 场地外的深色地面，接到远山
  const ground = new THREE.Mesh(new THREE.CircleGeometry(R * 8, 64), new THREE.MeshStandardMaterial({ color: 0x1c2e22, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.02;
  ground.receiveShadow = true;
  scene.add(ground);

  // 萤火虫：发光小点，慢慢绕圈飘
  const N = 90;
  const fg = new THREE.BufferGeometry();
  const base = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) {
    const a = rnd() * Math.PI * 2;
    const r = R * (0.2 + rnd() * 1.0);
    base.set([Math.cos(a) * r, 0.3 + rnd() * 2.2, Math.sin(a) * r, rnd() * 100], i * 4);
  }
  const fpos = new Float32Array(N * 3);
  fg.setAttribute('position', new THREE.BufferAttribute(fpos, 3));
  const dot = document.createElement('canvas');
  dot.width = dot.height = 64;
  const c = dot.getContext('2d')!;
  const grad = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,200,1)');
  grad.addColorStop(0.3, 'rgba(220,255,140,0.6)');
  grad.addColorStop(1, 'rgba(200,255,120,0)');
  c.fillStyle = grad;
  c.fillRect(0, 0, 64, 64);
  const fireflies = new THREE.Points(
    fg,
    new THREE.PointsMaterial({ size: 0.35, map: new THREE.CanvasTexture(dot), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }),
  );
  scene.add(fireflies);

  return {
    moon,
    update(t: number) {
      skyU.uTime.value = t;
      for (let i = 0; i < N; i++) {
        const [x, y, z, ph] = [base[i * 4], base[i * 4 + 1], base[i * 4 + 2], base[i * 4 + 3]];
        fpos[i * 3] = x + Math.sin(t * 0.4 + ph) * 1.2;
        fpos[i * 3 + 1] = y + Math.sin(t * 0.9 + ph * 2) * 0.3;
        fpos[i * 3 + 2] = z + Math.cos(t * 0.33 + ph) * 1.2;
      }
      fg.attributes.position.needsUpdate = true;
      (fireflies.material as THREE.PointsMaterial).opacity = 0.75 + Math.sin(t * 3) * 0.15;
    },
  };
}
