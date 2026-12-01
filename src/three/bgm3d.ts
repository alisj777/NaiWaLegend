/**
 * 3D 页面的背景音乐（网页 Audio 版，和 2D 版 src/battle/music.ts 用同一套曲子、同样的音量）。
 * 浏览器不允许没点过屏幕就自动放声音，所以第一次点击 / 按键时才开始，并慢慢淡入。
 * 切到后台（锁屏、切应用）自动暂停，回来接着放。
 */
const VOLUME = 0.45;

/**
 * iPhone 的 Safari 不允许网页改 audio.volume（改了也没用，永远最大声），
 * 所以音量用 Web Audio 的增益节点来控制：淡入、压低、恢复在 iPhone 上也有效。
 */
export function playBgm(url: string) {
  // iPhone：声明是「放音乐」，静音开关打开时也有声音
  const nav = navigator as Navigator & { audioSession?: { type: string } };
  if (nav.audioSession) nav.audioSession.type = 'playback';
  const a = new Audio(url);
  a.loop = true;
  a.crossOrigin = 'anonymous';
  let gain: GainNode | null = null;
  let ctx: AudioContext | null = null;
  let level = 0;
  const set = (v: number) => {
    level = v;
    if (gain && ctx) gain.gain.setTargetAtTime(v, ctx.currentTime, 0.08);
    else a.volume = Math.min(1, v);
  };
  let started = false;
  /** 主动停掉了（比如进结局换别的音乐）：之后点屏幕也不再接着放 */
  let halted = false;
  const fadeIn = () => {
    const t0 = performance.now();
    const step = () => {
      set(Math.min(VOLUME, ((performance.now() - t0) / 800) * VOLUME));
      if (level < VOLUME) requestAnimationFrame(step);
    };
    step();
  };
  // 声音通道只建一次（同一个 audio 只能接到一个通道上，接第二次会出错，以前就是这样变成没声音的）。
  // 每次点屏幕都检查一遍：通道没打开就打开、音乐没在放就接着放——iPhone 只认「抬手 / 点击」这种操作，
  // 第一次按下时可能放不出来，下一次点就能补上
  const start = () => {
    if (!ctx) {
      try {
        ctx = new AudioContext();
        gain = ctx.createGain();
        gain.gain.value = 0;
        ctx.createMediaElementSource(a).connect(gain).connect(ctx.destination);
      } catch {
        gain = null;
      }
    }
    if (ctx && ctx.state !== 'running') void ctx.resume().catch(() => undefined);
    if (halted || (started && !a.paused)) return;
    if (document.hidden) return;
    started = true;
    void a
      .play()
      .then(() => level < VOLUME && fadeIn())
      .catch(() => (started = false));
  };
  addEventListener('pointerdown', start);
  addEventListener('touchend', start);
  addEventListener('click', start);
  addEventListener('keydown', start);
  document.addEventListener('visibilitychange', () => {
    if (!started || halted) return;
    if (document.hidden) a.pause();
    else void a.play().catch(() => undefined);
  });
  return {
    audio: a,
    /** 压低（结算、角色说台词时） */
    duck(v = 0.15) {
      set(VOLUME * v);
    },
    /** 停掉（不会再被点屏幕重新开始） */
    stop() {
      halted = true;
      a.pause();
    },
    /** 恢复正常音量 */
    restore() {
      set(VOLUME);
    },
  };
}
