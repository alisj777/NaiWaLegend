/**
 * 3D 原型共用的操作。
 *   移动：左半边屏幕按下哪里，摇杆就出现在哪里（浮动摇杆），360° 任意方向，推得越远走得越快；电脑用 WASD / 方向键。
 *   视角：右半边屏幕滑动转镜头（左右转、上下俯仰）；电脑在右半边按住鼠标拖动，或按 Q / E 转。
 * 需要页面上有 #stick（底座）和 #knob（摇杆头）；按钮（button）上按下不会触发转镜头。
 */
export interface Look {
  /** 镜头绕角色水平转的角度（弧度），0 = 镜头在角色南边（+z）往北看 */
  yaw: number;
  /** 镜头俯视角（弧度） */
  pitch: number;
}

export function createInput(opts: { pitch?: number; minPitch?: number; maxPitch?: number } = {}) {
  const keys = new Set<string>();
  addEventListener('keydown', (e) => keys.add(e.key.toLowerCase()));
  addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
  const look: Look = { yaw: 0, pitch: opts.pitch ?? 0.6 };
  const minP = opts.minPitch ?? 0.12;
  const maxP = opts.maxPitch ?? 1.25;

  const stick = { x: 0, y: 0, id: -1, cx: 0, cy: 0 };
  const lookPtr = { id: -1, x: 0, y: 0 };
  const base = document.getElementById('stick');
  const knob = document.getElementById('knob');
  const R = 55;
  const DEAD = 0.12;
  const homeStyle = base ? { left: base.style.left, top: base.style.top } : null;

  const placeStick = (x: number, y: number) => {
    if (!base) return;
    const w = base.offsetWidth;
    base.style.left = `${x - w / 2}px`;
    base.style.top = `${y - w / 2}px`;
    base.style.bottom = 'auto';
  };
  const moveStick = (x: number, y: number) => {
    let dx = x - stick.cx;
    let dy = y - stick.cy;
    const l = Math.hypot(dx, dy);
    if (l > R) {
      dx *= R / l;
      dy *= R / l;
    }
    const m = Math.min(1, l / R);
    // 死区：轻轻碰一下不动；超出死区后按推的距离加速，方向保持任意角度
    const mag = m < DEAD ? 0 : (m - DEAD) / (1 - DEAD);
    const len = Math.hypot(dx, dy) || 1;
    stick.x = (dx / len) * mag;
    stick.y = (dy / len) * mag;
    if (knob) knob.style.transform = `translate(${dx}px, ${dy}px)`;
  };

  /** 摇杆上次动的时刻：太久没动又有新手指按下来，就当旧的那根已经松开了（手机偶尔会丢"松开"事件） */
  let stickMovedAt = 0;
  addEventListener('pointerdown', (e) => {
    if ((e.target as HTMLElement).closest('button, [data-ui]')) return;
    if (e.clientX < innerWidth / 2) {
      if (stick.id !== -1 && performance.now() - stickMovedAt < 500) return;
      stickMovedAt = performance.now();
      stick.id = e.pointerId;
      stick.cx = e.clientX;
      stick.cy = e.clientY;
      placeStick(e.clientX, e.clientY);
      moveStick(e.clientX, e.clientY);
    } else {
      if (lookPtr.id !== -1) return;
      lookPtr.id = e.pointerId;
      lookPtr.x = e.clientX;
      lookPtr.y = e.clientY;
    }
  });
  addEventListener('pointermove', (e) => {
    if (e.pointerId === stick.id) {
      stickMovedAt = performance.now();
      moveStick(e.clientX, e.clientY);
    }
    else if (e.pointerId === lookPtr.id) {
      look.yaw -= (e.clientX - lookPtr.x) * 0.006;
      look.pitch = Math.min(maxP, Math.max(minP, look.pitch + (e.clientY - lookPtr.y) * 0.004));
      lookPtr.x = e.clientX;
      lookPtr.y = e.clientY;
    }
  });
  const up = (e: PointerEvent) => {
    if (e.pointerId === stick.id) {
      stick.id = -1;
      stick.x = stick.y = 0;
      if (knob) knob.style.transform = '';
      if (base && homeStyle) {
        base.style.left = homeStyle.left;
        base.style.top = homeStyle.top;
        base.style.bottom = '';
      }
    }
    if (e.pointerId === lookPtr.id) lookPtr.id = -1;
  };
  addEventListener('pointerup', up);
  addEventListener('pointercancel', up);
  // 保险：屏幕上一根手指都没有了 / 切到后台 / 失去焦点 → 摇杆和视角全部松开（防止丢了"松开"事件后摇杆卡死）
  const releaseAll = () => {
    if (stick.id !== -1) up({ pointerId: stick.id } as PointerEvent);
    lookPtr.id = -1;
  };
  // 再保险：记住推摇杆的是哪一根手指（触摸事件自己的编号），这根手指一抬起 / 被取消，摇杆马上松开——
  // 不管另一根手指还在不在转镜头（之前只在所有手指都离开时才松开，边走边转镜头时会卡住一直走）
  let stickTouch = -1;
  addEventListener('touchstart', (e) => {
    for (const t of Array.from(e.changedTouches)) {
      const el = document.elementFromPoint(t.clientX, t.clientY) as HTMLElement | null;
      if (el?.closest('button, [data-ui]')) continue;
      if (t.clientX < innerWidth / 2) stickTouch = t.identifier;
    }
  });
  const touchUp = (e: TouchEvent) => {
    if (Array.from(e.changedTouches).some((t) => t.identifier === stickTouch)) {
      stickTouch = -1;
      if (stick.id !== -1) up({ pointerId: stick.id } as PointerEvent);
    }
    if (e.touches.length === 0) releaseAll();
  };
  addEventListener('touchend', touchUp);
  addEventListener('touchcancel', touchUp);
  addEventListener('blur', releaseAll);
  document.addEventListener('visibilitychange', () => document.hidden && releaseAll());

  const k = (...names: string[]) => (names.some((n) => keys.has(n)) ? 1 : 0);
  return {
    keys,
    look,
    /** 屏幕方向的输入（x 右为正，z 下为正），长度 0～1 */
    read(dt = 0) {
      look.yaw += (k('q') - k('e')) * dt * 2;
      let x = k('d', 'arrowright') - k('a', 'arrowleft') + stick.x;
      let z = k('s', 'arrowdown') - k('w', 'arrowup') + stick.y;
      const l = Math.hypot(x, z);
      if (l > 1) {
        x /= l;
        z /= l;
      }
      return { x, z };
    },
    /** 把屏幕方向的输入换成世界方向（跟着镜头转） */
    toWorld(x: number, z: number) {
      const c = Math.cos(look.yaw);
      const s = Math.sin(look.yaw);
      return { x: x * c + z * s, z: z * c - x * s };
    },
  };
}
