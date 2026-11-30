import * as THREE from 'three';

/**
 * 3D 场景的环境：草地、栅栏、树、灌木、小石子、小屋、奶瓶、天空和远山。
 * 都是代码生成的软陶风形状；以后有了 .glb 素材可以在这里替换。
 */

export const clay = (color: number, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, ...extra });

/** 固定随机数，每次打开场景摆放都一样 */
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const rand = (a: number, b: number) => a + rnd() * (b - a);

export function shadow<T extends THREE.Object3D>(o: T, cast = true, receive = true) {
  o.traverse((c) => {
    if ((c as THREE.Mesh).isMesh) {
      c.castShadow = cast;
      c.receiveShadow = receive;
    }
  });
  return o;
}

/** 场地：椭圆形草地，栅栏围起来 */
export const FIELD = { rx: 20, rz: 12 };
export const inField = (x: number, z: number, m = 0) => (x / (FIELD.rx - m)) ** 2 + (z / (FIELD.rz - m)) ** 2 < 1;

export interface Env {
  /** 障碍物（圆形碰撞） */
  blockers: { x: number; z: number; r: number }[];
  bottles: THREE.Object3D[];
  grassUniforms: { uTime: { value: number } };
}

export function buildEnvironment(scene: THREE.Scene): Env {
  const blockers: Env['blockers'] = [];
  const bottles: THREE.Object3D[] = [];
  const grassUniforms = { uTime: { value: 0 } };

  // ───────── 天空：上蓝下暖的渐变 + 远山 + 云 ─────────
  {
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(150, 32, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: { top: { value: new THREE.Color(0x6fa8dc) }, mid: { value: new THREE.Color(0xcfe3ee) }, bottom: { value: new THREE.Color(0xf4e6cc) } },
        vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader:
          'uniform vec3 top; uniform vec3 mid; uniform vec3 bottom; varying vec3 vP; void main(){ float h = normalize(vP).y; vec3 c = h > 0.08 ? mix(mid, top, smoothstep(0.08, 0.6, h)) : mix(bottom, mid, smoothstep(-0.05, 0.08, h)); gl_FragColor = vec4(c, 1.0); }',
      }),
    );
    scene.add(sky);
    // 远山：雾里淡蓝色的圆润山丘
    const hillMat = clay(0x8fb0c8, { roughness: 1 });
    for (let k = 0; k < 18; k++) {
      const a = (k / 18) * Math.PI * 2 + rand(-0.1, 0.1);
      const d = rand(85, 110);
      const h = new THREE.Mesh(new THREE.SphereGeometry(rand(14, 26), 24, 12), hillMat);
      h.scale.y = rand(0.35, 0.6);
      h.position.set(Math.cos(a) * d, -3, Math.sin(a) * d);
      scene.add(h);
    }
    // 云：几团白色软球
    const cloudMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, emissive: 0xffffff, emissiveIntensity: 0.35, fog: false });
    for (let k = 0; k < 14; k++) {
      const g = new THREE.Group();
      for (let j = 0; j < 5; j++) {
        const b = new THREE.Mesh(new THREE.SphereGeometry(rand(3, 6), 16, 10), cloudMat);
        b.position.set(j * 4 - 8 + rand(-1, 1), rand(-1, 1.5), rand(-2, 2));
        b.scale.y = 0.6;
        g.add(b);
      }
      const a = rand(0, Math.PI * 2);
      const d = rand(70, 120);
      g.position.set(Math.cos(a) * d, rand(28, 45), Math.sin(a) * d);
      g.lookAt(0, g.position.y, 0);
      scene.add(g);
    }
  }

  // ───────── 地面 ─────────
  {
    const g = new THREE.PlaneGeometry(160, 160, 160, 160);
    g.rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    const col = new Float32Array(p.count * 3);
    const inner = new THREE.Color(0x6f9a3c);
    const lit = new THREE.Color(0x9fbf4a);
    const outer = new THREE.Color(0x3f6a30);
    const c = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const z = p.getZ(i);
      const e = Math.sqrt((x / FIELD.rx) ** 2 + (z / FIELD.rz) ** 2);
      // 场外地面略有起伏
      if (e > 1.1) p.setY(i, Math.sin(x * 0.3) * Math.cos(z * 0.25) * 0.4 * Math.min(1, e - 1.1));
      c.copy(inner).lerp(outer, THREE.MathUtils.smoothstep(e, 0.9, 1.25));
      // 左上角被阳光照亮的一片
      const sunny = Math.exp(-(((x + 10) / 9) ** 2 + ((z + 5) / 6) ** 2));
      c.lerp(lit, sunny * 0.6);
      // 一点点斑驳
      const n = Math.sin(x * 1.3 + z * 0.7) * Math.sin(z * 1.1 - x * 0.4);
      c.offsetHSL(0, 0, n * 0.025);
      col.set([c.r, c.g, c.b], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeVertexNormals();
    const ground = new THREE.Mesh(g, clay(0xffffff, { vertexColors: true, roughness: 1 }));
    ground.receiveShadow = true;
    scene.add(ground);
  }

  // ───────── 草（几万根会随风摆动的草叶） ─────────
  {
    // 草叶：正反两面都朝上打光（避免背面发黑），往上变尖、颜色从深到浅
    const H = 0.3;
    const one = new THREE.PlaneGeometry(0.1, H, 1, 3).translate(0, H / 2, 0).toNonIndexed();
    const back = one.clone();
    const bp = back.attributes.position;
    for (let i = 0; i < bp.count; i += 3) {
      // 反转三角形顺序，做出背面
      const a = [bp.getX(i + 1), bp.getY(i + 1), bp.getZ(i + 1)];
      bp.setXYZ(i + 1, bp.getX(i + 2), bp.getY(i + 2), bp.getZ(i + 2));
      bp.setXYZ(i + 2, a[0], a[1], a[2]);
    }
    const blade = new THREE.BufferGeometry();
    const all = new Float32Array([...(one.attributes.position.array as Float32Array), ...(bp.array as Float32Array)]);
    blade.setAttribute('position', new THREE.BufferAttribute(all, 3));
    const p = blade.attributes.position;
    const col = new Float32Array(p.count * 3);
    const nor = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const t = p.getY(i) / H;
      p.setX(i, p.getX(i) * (1 - t * 0.85));
      const c = new THREE.Color(0x4a7a2a).lerp(new THREE.Color(0xc2dc64), t);
      col.set([c.r, c.g, c.b], i * 3);
      nor.set([0, 1, 0], i * 3);
    }
    blade.setAttribute('color', new THREE.BufferAttribute(col, 3));
    blade.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = grassUniforms.uTime;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vec3 ip = instanceMatrix[3].xyz;
          float sway = sin(uTime * 1.8 + ip.x * 0.35 + ip.z * 0.25) * 0.5 + sin(uTime * 3.1 + ip.x) * 0.15;
          transformed.x += sway * 0.5 * position.y * position.y;
          transformed.z += sway * 0.08 * position.y;`,
        );
    };
    const COUNT = 40000;
    const grass = new THREE.InstancedMesh(blade, mat, COUNT);
    const m = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const c = new THREE.Color();
    let i = 0;
    while (i < COUNT) {
      const x = rand(-FIELD.rx * 1.25, FIELD.rx * 1.25);
      const z = rand(-FIELD.rz * 1.3, FIELD.rz * 1.3);
      if ((x / (FIELD.rx * 1.25)) ** 2 + (z / (FIELD.rz * 1.3)) ** 2 > 1) continue;
      quat.setFromEuler(new THREE.Euler(rand(-0.15, 0.15), rand(0, Math.PI), rand(-0.2, 0.2)));
      const s = rand(0.7, 1.4);
      m.compose(new THREE.Vector3(x, 0, z), quat, new THREE.Vector3(s, s * rand(0.8, 1.3), s));
      grass.setMatrixAt(i, m);
      c.setHSL(rand(0.22, 0.27), rand(0.45, 0.6), rand(0.42, 0.55));
      grass.setColorAt(i, c);
      i++;
    }
    grass.receiveShadow = true;
    scene.add(grass);
  }

  // ───────── 木栅栏（沿椭圆一圈，有点歪歪扭扭） ─────────
  {
    const wood = clay(0x9a5a2e);
    const woodDark = clay(0x7a4422);
    const fence = new THREE.Group();
    const N = 64;
    const posts: THREE.Vector3[] = [];
    for (let k = 0; k < N; k++) {
      const a = (k / N) * Math.PI * 2;
      const pos = new THREE.Vector3(Math.cos(a) * FIELD.rx, 0, Math.sin(a) * FIELD.rz);
      posts.push(pos);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 1.3, 8), woodDark);
      post.position.set(pos.x, 0.6, pos.z);
      post.rotation.set(rand(-0.08, 0.08), rand(0, 3), rand(-0.08, 0.08));
      fence.add(post);
    }
    for (let k = 0; k < N; k++) {
      // 偶尔缺一段横杆，更自然
      if (rnd() < 0.08) continue;
      const a = posts[k];
      const b = posts[(k + 1) % N];
      for (const h of [0.45, 0.95]) {
        const len = a.distanceTo(b) + 0.2;
        const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, len, 6), wood);
        rail.position.copy(a).lerp(b, 0.5).setY(h + rand(-0.05, 0.05));
        rail.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
        fence.add(rail);
      }
    }
    scene.add(shadow(fence));
  }

  // ───────── 树和灌木（栅栏外一圈） ─────────
  function tree(x: number, z: number, s: number) {
    const g = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.4, 2.4, 8), clay(0x6b4226));
    trunk.position.y = 1.2;
    g.add(trunk);
    const leaf = clay(new THREE.Color().setHSL(rand(0.27, 0.33), 0.45, rand(0.22, 0.3)).getHex());
    for (let k = 0; k < 5; k++) {
      const r = rand(1.1, 1.7);
      const b = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 2), leaf);
      b.position.set(rand(-0.9, 0.9), rand(2.6, 4), rand(-0.9, 0.9));
      g.add(b);
    }
    g.position.set(x, 0, z);
    g.scale.setScalar(s);
    scene.add(shadow(g));
  }
  function bush(x: number, z: number, s: number) {
    const g = new THREE.Group();
    const m = clay(new THREE.Color().setHSL(rand(0.25, 0.32), 0.45, rand(0.25, 0.34)).getHex());
    for (let k = 0; k < 3; k++) {
      const b = new THREE.Mesh(new THREE.IcosahedronGeometry(rand(0.5, 0.8), 2), m);
      b.position.set(rand(-0.6, 0.6), rand(0.3, 0.6), rand(-0.4, 0.4));
      g.add(b);
    }
    g.position.set(x, 0, z);
    g.scale.setScalar(s);
    scene.add(shadow(g));
  }
  for (let k = 0; k < 46; k++) {
    const a = rand(0, Math.PI * 2);
    const e = rand(1.25, 1.9);
    tree(Math.cos(a) * FIELD.rx * e, Math.sin(a) * FIELD.rz * e, rand(0.9, 1.4));
  }
  for (let k = 0; k < 40; k++) {
    const a = rand(0, Math.PI * 2);
    const e = rand(1.06, 1.2);
    bush(Math.cos(a) * FIELD.rx * e, Math.sin(a) * FIELD.rz * e, rand(0.6, 1.1));
  }

  // ───────── 小石子和小花（栅栏边） ─────────
  {
    const stone = clay(0xdcd6ea, { roughness: 0.6 });
    const petals = [0xf4a6c0, 0xffd76a, 0xc7a8f0, 0xffffff].map((c) => clay(c));
    for (let k = 0; k < 70; k++) {
      const a = rand(0, Math.PI * 2);
      const e = rand(0.88, 1.08);
      const x = Math.cos(a) * FIELD.rx * e;
      const z = Math.sin(a) * FIELD.rz * e;
      if (k % 3 === 0) {
        const st = new THREE.Mesh(new THREE.SphereGeometry(rand(0.12, 0.3), 12, 8), stone);
        st.scale.y = 0.55;
        st.position.set(x, 0.05, z);
        scene.add(shadow(st));
      } else {
        const f = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), petals[k % petals.length]);
        f.position.set(x, rand(0.3, 0.5), z);
        scene.add(f);
      }
    }
  }

  // ───────── 庇护所：砖墙小屋 + 稻草屋顶（照 shelter.png） ─────────
  function canvasTex(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, rx = 1, ry = 1) {
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    draw(cv.getContext('2d')!);
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(rx, ry);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }
  const brickTex = canvasTex(256, 256, (c) => {
    c.fillStyle = '#f2c9a0';
    c.fillRect(0, 0, 256, 256);
    for (let row = 0; row < 8; row++)
      for (let col = -1; col < 5; col++) {
        const x = col * 64 + (row % 2) * 32 + 3;
        c.fillStyle = `hsl(${18 + rnd() * 8}, 62%, ${52 + rnd() * 8}%)`;
        c.beginPath();
        c.roundRect(x, row * 32 + 3, 58, 26, 7);
        c.fill();
      }
  }, 4, 2);
  const strawTex = canvasTex(256, 256, (c) => {
    c.fillStyle = '#d89a4a';
    c.fillRect(0, 0, 256, 256);
    for (let k = 0; k < 400; k++) {
      c.strokeStyle = `hsl(${32 + rnd() * 10}, 65%, ${48 + rnd() * 20}%)`;
      c.lineWidth = 2 + rnd() * 2;
      const x = rnd() * 256;
      c.beginPath();
      c.moveTo(x, rnd() * 256);
      c.lineTo(x + rnd() * 6 - 3, rnd() * 256);
      c.stroke();
    }
  }, 6, 2);
  function hut(x: number, z: number, rotY: number) {
    const g = new THREE.Group();
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.6, 1.9, 32), new THREE.MeshStandardMaterial({ map: brickTex, roughness: 0.9 }));
    wall.position.y = 0.95;
    g.add(wall);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(2.25, 1.8, 32), new THREE.MeshStandardMaterial({ map: strawTex, roughness: 1 }));
    roof.position.y = 2.75;
    g.add(roof);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(2.0, 0.22, 10, 40), new THREE.MeshStandardMaterial({ map: strawTex, roughness: 1 }));
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 1.95;
    g.add(rim);
    const door = new THREE.Mesh(new THREE.CapsuleGeometry(0.42, 0.55, 6, 16), clay(0xb25a2a));
    door.scale.z = 0.25;
    door.position.set(0, 0.75, 1.55);
    g.add(door);
    const win = new THREE.Mesh(new THREE.CircleGeometry(0.22, 20), clay(0x5a3a20));
    win.position.set(1.0, 1.35, 1.17);
    win.rotation.y = 0.7;
    g.add(win);
    g.position.set(x, 0, z);
    g.rotation.y = rotY;
    scene.add(shadow(g));
    blockers.push({ x, z, r: 1.9 });
  }
  hut(-9, -4, 0.4);
  hut(8, -5, -0.5);
  hut(4, 8, Math.PI + 0.2);

  // ───────── 奶瓶（散落的物资，轻轻上下浮动） ─────────
  function bottle(x: number, z: number) {
    const g = new THREE.Group();
    const glass = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.15, transmission: 0.6, thickness: 0.3 });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.24, 0.6, 20), glass);
    body.position.y = 0.3;
    const milk = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.42, 20), clay(0xfff8e8));
    milk.position.y = 0.23;
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 10), clay(0x6fb6e8));
    cap.position.y = 0.66;
    cap.scale.y = 0.8;
    g.add(milk, body, cap);
    g.position.set(x, 0, z);
    scene.add(shadow(g));
    bottles.push(g);
  }
  bottle(-4, 2);
  bottle(5, 1);
  bottle(-12, 4);
  bottle(13, 3);


  return { blockers, bottles, grassUniforms };
}
