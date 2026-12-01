import * as THREE from 'three';

/**
 * 打击感特效：伤害数字、粒子飞溅、冲击波圈、金币掉落、名字牌血条、合成音效。
 * 全部用代码生成，不需要图片和音频文件。
 */

// ───────── 文字贴图 ─────────

function textSprite(draw: (c: CanvasRenderingContext2D, w: number, h: number) => void, w: number, h: number, worldH: number) {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true });
  const sp = new THREE.Sprite(mat);
  sp.scale.set((worldH * w) / h, worldH, 1);
  sp.renderOrder = 10;
  const redraw = () => {
    const c = cv.getContext('2d')!;
    c.clearRect(0, 0, w, h);
    draw(c, w, h);
    tex.needsUpdate = true;
  };
  redraw();
  return { sp, redraw };
}

const FONT = '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';

// ───────── 名字牌 + 血条 ─────────

export interface Nameplate {
  obj: THREE.Sprite;
  set(hp: number, max: number): void;
}

export function nameplate(name: string, level: number, color = '#3b2a6a'): Nameplate {
  let ratio = 1;
  const { sp, redraw } = textSprite(
    (c, w) => {
      c.fillStyle = color;
      c.beginPath();
      c.roundRect(4, 4, w - 8, 76, 14);
      c.fill();
      c.font = `bold 34px ${FONT}`;
      c.fillStyle = '#fff';
      c.textBaseline = 'middle';
      c.fillText(name, 22, 30);
      c.font = `bold 24px ${FONT}`;
      c.fillStyle = '#ffd84a';
      c.textAlign = 'right';
      c.fillText(`Lv ${level}`, w - 20, 30);
      // 血条
      c.fillStyle = '#00000066';
      c.fillRect(22, 56, w - 44, 12);
      c.fillStyle = ratio > 0.5 ? '#7dff9a' : ratio > 0.25 ? '#ffd84a' : '#ff6a5a';
      c.fillRect(22, 56, (w - 44) * ratio, 12);
    },
    320,
    84,
    0.5,
  );
  return {
    obj: sp,
    set(hp, max) {
      ratio = Math.max(0, hp / max);
      redraw();
    },
  };
}

// ───────── 特效系统 ─────────

interface Live {
  obj: THREE.Object3D;
  t: number;
  life: number;
  update(k: number, dt: number): void;
}

export class Fx {
  private live: Live[] = [];
  private spark = new THREE.IcosahedronGeometry(1, 0);
  private ring = new THREE.TorusGeometry(1, 0.06, 6, 32);
  constructor(private scene: THREE.Scene) {}

  private add(obj: THREE.Object3D, life: number, update: Live['update']) {
    this.scene.add(obj);
    this.live.push({ obj, t: 0, life, update });
  }

  update(dt: number) {
    for (const l of this.live) {
      l.t += dt;
      l.update(Math.min(1, l.t / l.life), dt);
    }
    this.live = this.live.filter((l) => {
      if (l.t < l.life) return true;
      this.scene.remove(l.obj);
      l.obj.traverse((o) => {
        const m = (o as THREE.Mesh | THREE.Sprite).material as THREE.Material | undefined;
        m?.dispose();
        if ((o as THREE.Sprite).isSprite) ((o as THREE.Sprite).material as THREE.SpriteMaterial).map?.dispose();
      });
      return false;
    });
  }

  /** 伤害数字：弹出来放大一下，往上飘再消失；暴击更大、金色 */
  damage(pos: THREE.Vector3, value: number, kind: 'normal' | 'crit' | 'hurt' = 'normal') {
    const color = kind === 'crit' ? '#ffcf3a' : kind === 'hurt' ? '#ff5a4a' : '#ffffff';
    const size = kind === 'crit' ? 0.75 : 0.5;
    const text = kind === 'crit' ? `${value}!` : `${value}`;
    const { sp } = textSprite(
      (c, w, h) => {
        c.font = `900 ${h * 0.78}px ${FONT}`;
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.lineJoin = 'round';
        c.lineWidth = h * 0.16;
        c.strokeStyle = '#3a2a14';
        c.strokeText(text, w / 2, h / 2);
        c.fillStyle = color;
        c.fillText(text, w / 2, h / 2);
      },
      220,
      100,
      size,
    );
    const base = pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.6, 0, 0));
    const s0 = sp.scale.clone();
    this.add(sp, 0.9, (k) => {
      const pop = k < 0.15 ? 1 + Math.sin((k / 0.15) * Math.PI) * 0.6 : 1;
      sp.scale.copy(s0).multiplyScalar(pop);
      sp.position.copy(base).add(new THREE.Vector3(0, k * 1.1, 0));
      sp.material.opacity = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
    });
  }

  /** 粒子飞溅：一圈小碎块往外喷，受重力落下 */
  burst(pos: THREE.Vector3, color: number, n = 12, speed = 4, size = 0.08) {
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(this.spark, new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.6, transparent: true }));
      m.scale.setScalar(size * (0.6 + Math.random() * 0.8));
      m.position.copy(pos);
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.8 + 0.3, Math.random() - 0.5).normalize().multiplyScalar(speed * (0.5 + Math.random() * 0.7));
      const spin = new THREE.Vector3(Math.random(), Math.random(), Math.random()).multiplyScalar(10);
      this.add(m, 0.6 + Math.random() * 0.3, (k, dt) => {
        v.y -= 12 * dt;
        m.position.addScaledVector(v, dt);
        if (m.position.y < 0.05) {
          m.position.y = 0.05;
          v.multiplyScalar(0.4);
          v.y = Math.abs(v.y);
        }
        m.rotation.x += spin.x * dt;
        m.rotation.y += spin.y * dt;
        (m.material as THREE.MeshStandardMaterial).opacity = 1 - k * k;
      });
    }
  }

  /** 冲击波圈：贴地扩散的圆环 */
  shock(pos: THREE.Vector3, color = 0xfff2c0, r = 1.6) {
    const m = new THREE.Mesh(this.ring, new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false }));
    m.rotation.x = Math.PI / 2;
    m.position.copy(pos).setY(0.1);
    this.add(m, 0.35, (k) => {
      m.scale.setScalar(0.3 + k * r);
      (m.material as THREE.MeshBasicMaterial).opacity = 1 - k;
    });
  }

  /** 击中闪光：一个很快放大消失的亮球 */
  flash(pos: THREE.Vector3, color = 0xffffff) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.4, 16, 10), new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false }));
    m.position.copy(pos);
    this.add(m, 0.15, (k) => {
      m.scale.setScalar(0.5 + k * 1.4);
      (m.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - k);
    });
  }
}

// ───────── 金币 ─────────

export interface Coin {
  obj: THREE.Mesh;
  v: THREE.Vector3;
  age: number;
}

const coinGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.06, 24).rotateX(Math.PI / 2);
const coinMat = new THREE.MeshStandardMaterial({ color: 0xffc93a, metalness: 0.6, roughness: 0.3, emissive: 0x6a4a00, emissiveIntensity: 0.4 });

export function spawnCoins(scene: THREE.Scene, coins: Coin[], pos: THREE.Vector3, n: number) {
  for (let i = 0; i < n; i++) {
    const obj = new THREE.Mesh(coinGeo, coinMat);
    obj.castShadow = true;
    obj.position.copy(pos).setY(1);
    const a = Math.random() * Math.PI * 2;
    coins.push({ obj, v: new THREE.Vector3(Math.cos(a) * 2.5, 5 + Math.random() * 2, Math.sin(a) * 2.5), age: 0 });
    scene.add(obj);
  }
}

/** 金币先蹦出来落地，0.6 秒后被吸向玩家；返回这一帧收集到的数量 */
export function updateCoins(scene: THREE.Scene, coins: Coin[], dt: number, player: THREE.Vector3) {
  let got = 0;
  for (const c of coins) {
    c.age += dt;
    const to = player.clone().setY(1).sub(c.obj.position);
    if (c.age > 0.6 && to.length() < 5) {
      c.v.lerp(to.normalize().multiplyScalar(14), Math.min(1, dt * 8));
    } else {
      c.v.y -= 15 * dt;
    }
    c.obj.position.addScaledVector(c.v, dt);
    if (c.obj.position.y < 0.22 && c.age <= 0.6) {
      c.obj.position.y = 0.22;
      c.v.y = Math.abs(c.v.y) * 0.45;
      c.v.x *= 0.6;
      c.v.z *= 0.6;
    }
    c.obj.rotation.y += dt * 6;
  }
  for (let i = coins.length - 1; i >= 0; i--) {
    if (coins[i].obj.position.distanceTo(player.clone().setY(1)) < 0.6) {
      scene.remove(coins[i].obj);
      coins.splice(i, 1);
      got++;
    }
  }
  return got;
}

// ───────── 合成音效（WebAudio，不需要音频文件） ─────────

let ac: AudioContext | null = null;
function audio() {
  ac ??= new AudioContext();
  if (ac.state === 'suspended') void ac.resume();
  return ac;
}

function tone(freq: number, dur: number, type: OscillatorType, vol: number, slide = 0) {
  const a = audio();
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, a.currentTime);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), a.currentTime + dur);
  g.gain.setValueAtTime(vol, a.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, a.currentTime + dur);
  o.connect(g).connect(a.destination);
  o.start();
  o.stop(a.currentTime + dur);
}

function noise(dur: number, vol: number) {
  const a = audio();
  const buf = a.createBuffer(1, a.sampleRate * dur, a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  const s = a.createBufferSource();
  s.buffer = buf;
  const f = a.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = 1400;
  const g = a.createGain();
  g.gain.value = vol;
  s.connect(f).connect(g).connect(a.destination);
  s.start();
}

// iPhone：声明是「放音乐」，静音开关打开时网页声音也不被静音（3D 页面都会加载这个文件）
{
  const nav = navigator as Navigator & { audioSession?: { type: string } };
  if (nav.audioSession) nav.audioSession.type = 'playback';
}
// 第一次点屏幕时把音效的声音通道打开（iPhone 要求必须在点屏幕的那一刻打开，之后才能随时放声音）
for (const ev of ['pointerdown', 'touchend', 'click', 'keydown']) addEventListener(ev, () => void audio().resume(), { passive: true });

/**
 * 放一段音乐文件（结算曲、结局音乐、笑声）。走和音效同一个已经打开的声音通道，
 * 所以不是点屏幕那一刻放的也有声音（iPhone 上直接 new Audio().play() 会被拦掉）。
 * loop = 循环；文件没有 / 加载失败时调用 onFail。返回 stop()。
 */
export function playClip(url: string, opts: { vol?: number; loop?: boolean; onFail?: () => void } = {}) {
  const a = audio();
  let src: AudioBufferSourceNode | null = null;
  let stopped = false;
  const g = a.createGain();
  g.gain.value = opts.vol ?? 0.8;
  g.connect(a.destination);
  fetch(url)
    .then((r) => {
      if (!r.ok) throw new Error(String(r.status));
      return r.arrayBuffer();
    })
    .then((b) => a.decodeAudioData(b))
    .then((buf) => {
      if (stopped) return;
      src = a.createBufferSource();
      src.buffer = buf;
      src.loop = !!opts.loop;
      src.connect(g);
      src.start();
    })
    .catch(() => opts.onFail?.());
  return {
    stop() {
      stopped = true;
      try {
        src?.stop();
      } catch {
        /* 已经停了 */
      }
    },
  };
}

export const sfx = {
  swing: () => noise(0.12, 0.15),
  hit: (crit: boolean) => {
    tone(crit ? 180 : 140, 0.18, 'square', 0.12, -90);
    noise(0.1, 0.35);
    if (crit) tone(900, 0.15, 'triangle', 0.08, 300);
  },
  coin: () => tone(1320 + Math.random() * 200, 0.12, 'triangle', 0.08, 400),
  hurt: () => tone(220, 0.25, 'sawtooth', 0.08, -120),
  pop: () => {
    tone(500, 0.2, 'sine', 0.15, -350);
    noise(0.2, 0.2);
  },
  /** 脚步：轻轻一声"嗒"（跑步更响、更短） */
  step: (run: boolean, vol = 1) => {
    noise(run ? 0.04 : 0.05, (run ? 0.09 : 0.06) * vol);
    tone(run ? 150 : 120, 0.05, 'sine', (run ? 0.06 : 0.045) * vol, -50);
  },
  /** 蹚水：哗啦一声（带通的水声 + 一个小水泡音） */
  splash: (vol = 1) => {
    const a = audio();
    const dur = 0.22;
    const buf = a.createBuffer(1, a.sampleRate * dur, a.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 2);
    const s = a.createBufferSource();
    s.buffer = buf;
    const f = a.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 1.2;
    f.frequency.setValueAtTime(900 + Math.random() * 500, a.currentTime);
    f.frequency.exponentialRampToValueAtTime(400, a.currentTime + dur);
    const g = a.createGain();
    g.gain.value = 0.35 * vol;
    s.connect(f).connect(g).connect(a.destination);
    s.start();
    tone(380 + Math.random() * 120, 0.08, 'sine', 0.05 * vol, 500);
  },
  /** 降温：一阵呼呼的冷风（噪声扫频，3 秒） */
  wind: () => {
    const a = audio();
    const dur = 3;
    const buf = a.createBuffer(1, a.sampleRate * dur, a.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const s = a.createBufferSource();
    s.buffer = buf;
    const f = a.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 3;
    f.frequency.setValueAtTime(300, a.currentTime);
    f.frequency.linearRampToValueAtTime(900, a.currentTime + 1.2);
    f.frequency.linearRampToValueAtTime(400, a.currentTime + dur);
    const g = a.createGain();
    g.gain.setValueAtTime(0, a.currentTime);
    g.gain.linearRampToValueAtTime(0.5, a.currentTime + 0.8);
    g.gain.linearRampToValueAtTime(0, a.currentTime + dur);
    s.connect(f).connect(g).connect(a.destination);
    s.start();
  },
  /** 天雷：一声炸响 + 低沉的滚雷 */
  thunder: () => {
    noise(0.15, 0.5);
    tone(70, 0.8, 'sawtooth', 0.12, -30);
    setTimeout(() => noise(0.6, 0.18), 120);
  },
  /** 奶蛋炸弹爆炸 */
  boom: () => {
    noise(0.5, 0.55);
    tone(90, 0.5, 'square', 0.14, -60);
  },
};
