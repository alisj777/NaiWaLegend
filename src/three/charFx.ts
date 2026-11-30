import * as THREE from 'three';

/**
 * 角色身上的代码特效（不用建模）：眩晕烟雾和星星、被雷劈、奶粉撒粉、黑化、奶仆补血、替身登场。
 * 颜色和时长都在 CHAR_FX 里，想调改这里。
 */
export const CHAR_FX = {
  stun: {
    /** 眩晕烟雾：正常是粉红色，阴暗的粉色更深 */
    smoke: 0xffa8d2,
    smokeDark: 0xc2186b,
    star: 0xffe066,
    /** 每秒冒几团烟 */
    rate: 16,
  },
  thunder: { bolt: 0xfff6b0, glow: 0xb8d8ff },
  powder: { color: 0xffc2de, dark: 0xb0306f, puffs: 34, radius: 2.2 },
  darken: { color: 0x6a2ca0, swapAt: 0.55, life: 1.2 },
  heal: { color: 0xffd84a, glow: 0.3, fly: 0.45, after: 0.45 },
};

interface Live {
  t: number;
  life: number;
  obj: THREE.Object3D;
  update: (k: number, dt: number) => void;
}

/** 软边圆形贴图（烟雾、光晕用），只画一次 */
let softTex: THREE.Texture | null = null;
function soft() {
  if (softTex) return softTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.45, 'rgba(255,255,255,0.65)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  softTex = new THREE.CanvasTexture(c);
  return softTex;
}

/** 五角星形状（眩晕星星） */
let starGeo: THREE.ExtrudeGeometry | null = null;
function star() {
  if (starGeo) return starGeo;
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.45 : 1;
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    if (i) s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    else s.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  starGeo = new THREE.ExtrudeGeometry(s, { depth: 0.35, bevelEnabled: true, bevelSize: 0.12, bevelThickness: 0.12, bevelSegments: 2 });
  starGeo.center();
  return starGeo;
}

const puff = (color: number, additive = false) =>
  new THREE.Sprite(
    new THREE.SpriteMaterial({ map: soft(), color, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending }),
  );

/** 持续的特效（眩晕、被雷劈）：stop() 后慢慢消失 */
export interface FxHandle {
  stop(): void;
}

export class CharFx {
  private live: Live[] = [];
  private ticks: ((dt: number) => boolean)[] = [];
  constructor(private scene: THREE.Scene) {}

  private add(obj: THREE.Object3D, life: number, update: Live['update']) {
    this.scene.add(obj);
    this.live.push({ obj, t: 0, life, update });
  }

  update(dt: number) {
    this.ticks = this.ticks.filter((f) => f(dt));
    for (const l of this.live) {
      l.t += dt;
      l.update(Math.min(1, l.t / l.life), dt);
    }
    this.live = this.live.filter((l) => {
      if (l.t < l.life) return true;
      l.obj.removeFromParent();
      l.obj.traverse((o) => ((o as THREE.Mesh).material as THREE.Material | undefined)?.dispose());
      return false;
    });
  }

  /** 头顶位置（target 的世界坐标 + 高度 h） */
  private head(target: THREE.Object3D, h: number) {
    return target.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, h, 0));
  }

  /** 眩晕：头部周围不停冒粉色烟雾（阴暗的更深），头顶三颗星星绕圈 */
  stun(target: THREE.Object3D, h: number, dark = false): FxHandle {
    const C = CHAR_FX.stun;
    const color = dark ? C.smokeDark : C.smoke;
    let on = true;
    let acc = 0;
    let t = 0;
    const stars = new THREE.Group();
    const mats: THREE.MeshStandardMaterial[] = [];
    for (let i = 0; i < 3; i++) {
      const mat = new THREE.MeshStandardMaterial({ color: C.star, emissive: C.star, emissiveIntensity: 0.5, transparent: true });
      mats.push(mat);
      const m = new THREE.Mesh(star(), mat);
      m.scale.setScalar(h * 0.06);
      stars.add(m);
    }
    this.scene.add(stars);
    let fade = 1;
    this.ticks.push((dt) => {
      t += dt;
      const p = this.head(target, h * 1.02);
      stars.position.copy(p);
      stars.children.forEach((m, i) => {
        const a = t * 4 + (i / 3) * Math.PI * 2;
        m.position.set(Math.cos(a) * h * 0.22, Math.sin(a * 2) * h * 0.03, Math.sin(a) * h * 0.22);
        m.rotation.y = t * 6;
      });
      if (on) {
        acc += dt * C.rate;
        while (acc >= 1) {
          acc -= 1;
          const s = puff(color);
          const a = Math.random() * Math.PI * 2;
          const r = h * (0.12 + Math.random() * 0.18);
          const base = this.head(target, h * (0.78 + Math.random() * 0.18)).add(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r));
          const size = h * (0.24 + Math.random() * 0.14);
          s.position.copy(base);
          this.add(s, 0.9 + Math.random() * 0.4, (k) => {
            s.position.copy(base).add(new THREE.Vector3(0, k * h * 0.25, 0));
            s.scale.setScalar(size * (0.6 + k * 1.1));
            s.material.opacity = (dark ? 0.95 : 0.9) * Math.sin(Math.PI * Math.min(1, k * 1.2));
          });
        }
      } else {
        fade -= dt * 3;
        mats.forEach((m) => (m.opacity = Math.max(0, fade)));
        if (fade <= 0) {
          stars.removeFromParent();
          mats.forEach((m) => m.dispose());
          return false;
        }
      }
      return true;
    });
    return { stop: () => (on = false) };
  }

  /** 被雷劈：一道闪电从天上劈下来 + 全身蓝白电光一闪一闪（持续到 stop） */
  thunder(target: THREE.Object3D, h: number): FxHandle {
    const C = CHAR_FX.thunder;
    const top = this.head(target, 9);
    const hit = this.head(target, h * 0.9);
    // 闪电：折线
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 10; i++) {
      const p = top.clone().lerp(hit, i / 10);
      if (i > 0 && i < 10) p.add(new THREE.Vector3((Math.random() - 0.5) * 0.8, 0, (Math.random() - 0.5) * 0.8));
      pts.push(p);
    }
    const bolt = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0), 40, 0.06, 5),
      new THREE.MeshBasicMaterial({ color: C.bolt, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    this.add(bolt, 0.3, (k) => ((bolt.material as THREE.MeshBasicMaterial).opacity = k < 0.5 ? 1 : 2 - k * 2));
    let on = true;
    let t = 0;
    const glow = puff(C.glow, true);
    this.scene.add(glow);
    this.ticks.push((dt) => {
      t += dt;
      glow.position.copy(this.head(target, h * 0.5));
      glow.scale.setScalar(h * (1.5 + Math.random() * 0.4));
      glow.material.opacity = on ? (Math.sin(t * 50) > 0 ? 0.75 : 0.25) : Math.max(0, glow.material.opacity - dt * 4);
      if (on && Math.random() < dt * 25) {
        const s = puff(0xffffff, true);
        const p = this.head(target, Math.random() * h).add(new THREE.Vector3((Math.random() - 0.5) * h * 0.6, 0, (Math.random() - 0.5) * h * 0.6));
        s.position.copy(p);
        s.scale.setScalar(h * 0.12);
        this.add(s, 0.12, (k) => (s.material.opacity = 1 - k));
      }
      if (!on && glow.material.opacity <= 0) {
        glow.removeFromParent();
        glow.material.dispose();
        return false;
      }
      return true;
    });
    return { stop: () => (on = false) };
  }

  /** 黄色星星闪烁：围着角色一圈，星星一颗颗冒出来、闪两下、转着变小消失（奶蛙跳起前踢） */
  sparkle(target: THREE.Object3D, h: number, n = 14) {
    const base = target.getWorldPosition(new THREE.Vector3());
    for (let i = 0; i < n; i++) {
      const mat = new THREE.MeshStandardMaterial({ color: CHAR_FX.stun.star, emissive: CHAR_FX.stun.star, emissiveIntensity: 0.9, transparent: true });
      const m = new THREE.Mesh(star(), mat);
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.4;
      const r = h * (0.45 + Math.random() * 0.25);
      const y = h * (0.2 + Math.random() * 0.9);
      const size = h * (0.04 + Math.random() * 0.04);
      const delay = Math.random() * 0.35;
      const spin = (Math.random() - 0.5) * 8;
      m.visible = false;
      this.add(m, 1.1, (k) => {
        const u = (k * 1.1 - delay) / (1.1 - delay);
        m.visible = u > 0;
        if (u <= 0) return;
        m.position.set(base.x + Math.cos(a) * r, base.y + y + u * h * 0.15, base.z + Math.sin(a) * r);
        m.rotation.z = u * spin;
        // 闪两下（亮、暗、亮）再变小消失
        const tw = 0.55 + 0.45 * Math.cos(u * Math.PI * 4);
        m.scale.setScalar(size * Math.sin(Math.PI * Math.min(1, u * 1.15)) * (0.7 + 0.3 * tw));
        mat.emissiveIntensity = 0.4 + tw;
        mat.opacity = Math.min(1, (1 - u) * 3);
      });
    }
  }

  /** 奶粉撒粉：落地时一圈粉色粉末往四周扩散、慢慢飘起来消失 */
  powder(pos: THREE.Vector3, dark = false) {
    const C = CHAR_FX.powder;
    const color = dark ? C.dark : C.color;
    for (let i = 0; i < C.puffs; i++) {
      const s = puff(color);
      const a = (i / C.puffs) * Math.PI * 2 + Math.random() * 0.3;
      const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
      const r = C.radius * (0.6 + Math.random() * 0.5);
      const y0 = 0.2 + Math.random() * 0.5;
      const size = 0.4 + Math.random() * 0.35;
      this.add(s, 1.1 + Math.random() * 0.5, (k) => {
        const e = 1 - (1 - k) * (1 - k);
        s.position.copy(pos).addScaledVector(dir, e * r).setY(pos.y + y0 + k * 0.6);
        s.scale.setScalar(size * (0.5 + e));
        s.material.opacity = 0.8 * (1 - k);
      });
    }
    // 中心一团亮的
    const c = puff(color, true);
    this.add(c, 0.4, (k) => {
      c.position.copy(pos).setY(pos.y + 0.5);
      c.scale.setScalar(1 + k * 2.5);
      c.material.opacity = 0.9 * (1 - k);
    });
  }

  /** 黑化：紫色烟雾从脚下卷起来包住全身，swapAt 时调用 onSwap（换成阴暗模型），然后烟散开 */
  darken(target: THREE.Object3D, h: number, onSwap: () => void) {
    const C = CHAR_FX.darken;
    const base = target.getWorldPosition(new THREE.Vector3());
    for (let i = 0; i < 40; i++) {
      const s = puff(i % 4 ? C.color : 0x2a1040);
      const a = Math.random() * Math.PI * 2;
      const r = h * (0.25 + Math.random() * 0.2);
      const delay = Math.random() * 0.35;
      const size = h * (0.3 + Math.random() * 0.2);
      this.add(s, C.life, (k) => {
        const u = Math.max(0, (k - delay) / (1 - delay));
        const ang = a + u * 5;
        s.position.set(base.x + Math.cos(ang) * r * (1 + u * 0.6), base.y + u * h * 1.2, base.z + Math.sin(ang) * r * (1 + u * 0.6));
        s.scale.setScalar(size * (0.4 + u));
        s.material.opacity = u <= 0 ? 0 : 0.85 * Math.sin(Math.PI * u);
      });
    }
    let t = 0;
    let swapped = false;
    this.ticks.push((dt) => {
      t += dt;
      if (!swapped && t >= C.life * C.swapAt) {
        swapped = true;
        onSwap();
      }
      return !swapped;
    });
  }

  /**
   * 奶仆补血：奶蛋先发一下黄光 → 缩小飞进奶蛙身体里消失 → 奶蛙身上亮一下黄光。
   * egg 会被移出场景；onDone 在奶蛙亮光时调用（这时加血）。
   */
  heal(egg: THREE.Object3D, target: THREE.Object3D, h: number, onDone?: () => void) {
    const C = CHAR_FX.heal;
    const glowAt = (obj: THREE.Object3D, y: number, life: number, size: number) => {
      const g = puff(C.color, true);
      const light = new THREE.PointLight(C.color, 0, size * 3);
      g.add(light);
      this.add(g, life, (k) => {
        g.position.copy(obj.getWorldPosition(new THREE.Vector3())).add(new THREE.Vector3(0, y, 0));
        const s = Math.sin(Math.PI * k);
        g.scale.setScalar(size * (0.6 + k * 0.8));
        g.material.opacity = s;
        light.intensity = s * 6;
      });
    };
    const eggH = new THREE.Box3().setFromObject(egg).getSize(new THREE.Vector3()).y;
    glowAt(egg, eggH * 0.5, C.glow, eggH * 1.8);
    const start = egg.position.clone();
    const s0 = egg.scale.clone();
    let t = 0;
    this.ticks.push((dt) => {
      t += dt;
      if (t < C.glow) return true;
      const k = Math.min(1, (t - C.glow) / C.fly);
      const to = target.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, h * 0.45, 0));
      if (egg.parent) to.copy(egg.parent.worldToLocal(to));
      egg.position.lerpVectors(start, to, k * k).add(new THREE.Vector3(0, Math.sin(Math.PI * k) * h * 0.3, 0));
      egg.scale.copy(s0).multiplyScalar(1 - k * 0.92);
      if (k >= 1) {
        egg.removeFromParent();
        glowAt(target, h * 0.5, C.after, h * 1.6);
        onDone?.();
        return false;
      }
      return true;
    });
  }
}
