/**
 * 3D 页面的界面（网页元素版），和 2D 游戏风格统一：
 *   卷轴面板（scroll_wide.png）、木质按钮（button.png）、红色缎带（name_tag.png）、
 *   渐变描边标题（阿里妈妈方圆体）、浅色描边字、引导角色「系统」。
 * 九宫格切分和 2D 版 src/battle/ui.ts 的 SLICES 一致（贴图是显示尺寸的 2 倍）。
 * 游戏里的操作按钮（摇杆、跳、叼）是半透明圆形，白字。
 */

const CSS = /* css */ `
@font-face { font-family: "TitleFont"; src: url("/fonts/title.ttf") format("truetype"); font-display: swap; }
.t3-ui { position: fixed; z-index: 10; font-family: "PingFang SC", "Microsoft YaHei", sans-serif; user-select: none; -webkit-user-select: none; }
/* 渐变描边标题：底层一份描边 + 投影，上层一份渐变填充 */
.t3-title { position: relative; display: inline-block; font-family: "TitleFont", "PingFang SC", sans-serif; line-height: 1.2; isolation: isolate; white-space: nowrap; }
.t3-title::before { content: attr(data-t); position: absolute; left: 0; top: 0; z-index: -1; color: #6a3d16; -webkit-text-stroke: 0.22em #6a3d16; text-shadow: 0 0.12em 0.15em #0007; }
.t3-title > span { background: linear-gradient(#fff8c2, #ffd84a 50%, #ffa628); -webkit-background-clip: text; background-clip: text; color: transparent; }
/* 浅色描边字：直接压在场景上 */
.t3-outline { color: #fffaf0; font-weight: bold; text-shadow: 2px 0 #5a3a22, -2px 0 #5a3a22, 0 2px #5a3a22, 0 -2px #5a3a22, 1.5px 1.5px #5a3a22, -1.5px -1.5px #5a3a22, 1.5px -1.5px #5a3a22, -1.5px 1.5px #5a3a22, 0 3px 4px #0006; }
/* 红色缎带 */
.t3-tag { display: inline-flex; align-items: center; justify-content: center; height: 40px; padding: 0 46px; box-sizing: border-box;
  border: 0 solid transparent; border-image: url("/assets/ui/name_tag.png") 0 118 fill / 0 42px;
  font-family: "TitleFont", sans-serif; font-size: 17px; color: #fff; text-shadow: 2px 0 #8a2a1a, -2px 0 #8a2a1a, 0 2px #8a2a1a, 0 -2px #8a2a1a; white-space: nowrap; }
/* 卷轴面板 */
.t3-scroll { box-sizing: border-box; border: 0 solid transparent; border-image: url("/assets/ui/scroll_wide.png") 56 72 fill / 28px 36px; color: #5a3a22; }
/* 木质按钮 */
.t3-wood { box-sizing: border-box; min-width: 150px; height: 58px; padding: 0 48px 6px; border: 0 solid transparent; border-image: url("/assets/ui/button.png") 56 90 72 fill / 28px 45px 36px;
  background: none; display: inline-flex; align-items: center; justify-content: center; cursor: pointer;
  font: bold 18px "PingFang SC", sans-serif; color: #fff; text-shadow: 2px 0 #5a3a22, -2px 0 #5a3a22, 0 2px #5a3a22, 0 -2px #5a3a22, 2px 2px #5a3a22, -2px -2px #5a3a22; }
.t3-wood > span { white-space: nowrap; }
.t3-wood:active { transform: translateY(3px); filter: brightness(0.88); }
/* 半透明圆形按钮（和摇杆一样） */
.t3-round { position: fixed; border-radius: 50%; background: #ffffff22; border: 3px solid #ffffff77; color: #fff; font: 900 26px "PingFang SC", sans-serif;
  text-shadow: 0 1px 3px #0008; touch-action: none; display: flex; align-items: center; justify-content: center; padding: 0; cursor: pointer; backdrop-filter: blur(2px); -webkit-backdrop-filter: blur(2px); }
.t3-round:active { background: #ffffff44; transform: scale(0.95); }
/* 弹窗：引导、结算 */
.t3-modal { position: fixed; inset: 0; z-index: 50; background: #0008; display: flex; align-items: center; justify-content: center; }
.t3-modal .t3-scroll { width: min(760px, 86vw); min-height: 300px; padding: 44px 64px 40px; display: flex; flex-direction: column; align-items: center; text-align: center; gap: 14px; }
.t3-modal .t3-body { font-size: 18px; line-height: 1.85; white-space: pre-line; color: #5a3a22; }
.t3-modal .t3-btns { display: flex; gap: 16px; margin-top: 6px; }
.t3-guide { position: fixed; z-index: 51; height: 220px; pointer-events: none; animation: t3float 2.6s ease-in-out infinite; transition: transform 0.6s, opacity 0.6s; }
@keyframes t3float { 50% { translate: 0 -12px; } }
/* 引导页的图片 */
.t3-icons { display: flex; align-items: center; justify-content: center; gap: 18px; }
.t3-icon { display: flex; flex-direction: column; align-items: center; gap: 2px; font-size: 14px; font-weight: bold; color: #8a6a4a; }
.t3-icon img { height: 74px; max-width: 110px; object-fit: contain; filter: drop-shadow(0 3px 3px #0003); }
.t3-arrow { font-size: 30px; color: #c0601a; }
/* 提示条 */
.t3-toast { position: fixed; left: 50%; top: 52px; transform: translateX(-50%); z-index: 20; font-size: 20px; pointer-events: none; transition: opacity 0.4s, top 0.4s; white-space: nowrap; }
/* 状态面板 */
.t3-status { padding: 26px 44px 24px; font-size: 15px; line-height: 1.7; min-width: 150px; }
.t3-status b { color: #c0601a; font-size: 18px; }
/* 手机竖屏：标题、状态面板缩小，顶部提示挪到标题下面，不叠在一起 */
@media (max-width: 640px), (max-height: 500px) {
  .t3-hud { transform: scale(0.7); transform-origin: left top; }
  .t3-status { transform: scale(0.68); transform-origin: right top; }
  .t3-event { top: 76px !important; left: 14px !important; transform: none !important; font-size: 15px !important; white-space: normal !important; width: calc(100vw - 150px); }
  .hint:not(#loading) { display: none; }
  .t3-toast { font-size: 15px; white-space: normal; width: 92vw; text-align: center; }
  .t3-modal .t3-scroll { padding: 34px 30px 30px; }
  .t3-modal .t3-body { font-size: 15px; line-height: 1.7; }
  .t3-icon img { height: 56px; }
  .t3-guide { display: none; }
}
/* 手机横屏：高度很矮，状态面板再小一点，顶部提示放在标题下面、靠左 */
@media (max-height: 500px) {
  .t3-hud { transform: scale(0.6); }
  .t3-status { transform: scale(0.56); }
  .t3-event { top: 58px !important; width: auto; }
  .t3-round { transform: scale(0.82); }
}
/* 触屏设备不显示电脑键盘操作说明 */
@media (pointer: coarse) { .hint:not(#loading) { display: none; } }
`;

let injected = false;
function inject() {
  if (injected) return;
  injected = true;
  const s = document.createElement('style');
  s.textContent = CSS;
  document.head.appendChild(s);
}

const el = (tag: string, cls: string, html = '') => {
  const e = document.createElement(tag);
  e.className = cls;
  e.innerHTML = html;
  return e;
};

/** 界面固定用到的图片：卷轴、木质按钮、引导角色 */
export const UI_IMAGES = ['/assets/ui/scroll_wide.png', '/assets/ui/button.png', '/assets/story/system.png'];

const loaded = new Map<string, Promise<void>>();
/** 预先下载图片（和标题字体），全部好了再显示，图片不会比文字晚出来 */
export function preload(srcs: string[]) {
  inject();
  const one = (src: string) => {
    if (!loaded.has(src))
      loaded.set(
        src,
        new Promise<void>((ok) => {
          const img = new Image();
          img.onload = img.onerror = () => {
            // 解码好再算完成，避免显示时还要解码一下
            void (img.decode?.() ?? Promise.resolve()).catch(() => undefined).then(() => ok());
          };
          img.src = src;
        }),
      );
    return loaded.get(src)!;
  };
  const font = document.fonts?.load('34px "TitleFont"').then(() => undefined).catch(() => undefined) ?? Promise.resolve();
  return Promise.all([...srcs.map(one), font]).then(() => undefined);
}

/** 渐变描边标题 */
export function title(text: string, size: number) {
  inject();
  const t = el('div', 't3-title');
  t.dataset.t = text;
  t.style.fontSize = `${size}px`;
  t.append(el('span', '', text));
  return t;
}

/** 木质按钮 */
export function woodButton(text: string, onClick: () => void) {
  inject();
  const b = el('button', 't3-wood') as HTMLButtonElement;
  b.append(el('span', '', text));
  b.addEventListener('click', onClick);
  return b;
}

/** 半透明圆形按钮（右下角的跳、叼） */
export function roundButton(text: string, right: number, bottom: number, size: number) {
  inject();
  const b = el('button', 't3-round', text) as HTMLButtonElement;
  Object.assign(b.style, { right: `${right}px`, bottom: `${bottom}px`, width: `${size}px`, height: `${size}px` });
  document.body.append(b);
  return b;
}

/** 左上角：标题 + 等级（不带缎带）+ 剩余时间。返回更新剩余时间的函数 */
export function hudTitle(text: string, level: string) {
  inject();
  const box = el('div', 't3-ui t3-hud');
  Object.assign(box.style, { left: '18px', top: '10px' });
  box.dataset.ui = '1';
  const row = el('div', '');
  Object.assign(row.style, { display: 'flex', alignItems: 'baseline', gap: '12px' });
  row.append(title(text, 28), el('div', 't3-outline', level));
  (row.lastChild as HTMLElement).style.fontSize = '17px';
  const timer = el('div', 't3-outline');
  Object.assign(timer.style, { fontSize: '22px', marginTop: '2px', marginLeft: '4px' });
  box.append(row, timer);
  document.body.append(box);
  return (s: string, warn = false) => {
    timer.textContent = s;
    timer.style.color = warn ? '#ff8a80' : '#fffaf0';
  };
}

/** 顶部正中：狂风 / 灵泉倒计时（一直显示），返回更新函数 */
export function eventLine() {
  inject();
  const t = el('div', 't3-ui t3-outline t3-event');
  Object.assign(t.style, { left: '50%', top: '16px', transform: 'translateX(-50%)', fontSize: '18px', color: '#d8ecff', whiteSpace: 'nowrap', pointerEvents: 'none' });
  document.body.append(t);
  return (s: string) => {
    if (t.textContent !== s) t.textContent = s;
  };
}

/** 右上角：卷轴小面板（我的状态），返回更新函数 */
export function statusPanel(heading: string) {
  inject();
  const box = el('div', 't3-ui t3-scroll t3-status');
  Object.assign(box.style, { right: '14px', top: '10px' });
  box.dataset.ui = '1';
  document.body.append(box);
  return (lines: string[]) => {
    box.innerHTML = `<div style="font-family:TitleFont;color:#9a6a3c;font-size:15px">${heading}</div>${lines.join('<br>')}`;
  };
}

/** 屏幕上方的提示条（浅色描边字），几秒后消失；同时有几条就往下排，不叠在一起 */
const toasts: HTMLElement[] = [];
export function toast(text: string, ms = 2600) {
  inject();
  const t = el('div', 't3-toast t3-outline', text);
  document.body.append(t);
  toasts.push(t);
  // 手机竖屏顶部有标题和天雷提示，提示条往下放
  const top = innerHeight <= 500 ? 84 : innerWidth <= 640 ? 108 : 52;
  const layout = () => toasts.forEach((x, k) => (x.style.top = `${top + k * 28}px`));
  layout();
  setTimeout(() => {
    t.style.opacity = '0';
    setTimeout(() => {
      t.remove();
      toasts.splice(toasts.indexOf(t), 1);
      layout();
    }, 450);
  }, ms);
}

/**
 * 引导弹窗：卷轴 + 系统从左边飘进来，分页，最后一页点「开始」。
 * 返回 Promise，玩家点了开始才 resolve。
 */
export interface IntroPage {
  title: string;
  text: string;
  /** 这一页展示的图片（public 下的路径）和图片下的小字；arrow = 图片之间画箭头（表示变化） */
  icons?: { src: string; label?: string }[];
  arrow?: boolean;
}

export function introDialog(pages: IntroPage[], words: { prev: string; next: string; start: string }) {
  inject();
  const srcs = [...UI_IMAGES, ...pages.flatMap((p) => (p.icons ?? []).map((i) => i.src))];
  return preload(srcs).then(() => new Promise<void>((done) => {
    const modal = el('div', 't3-modal');
    modal.dataset.ui = '1';
    const scroll = el('div', 't3-scroll');
    modal.append(scroll);
    const guide = document.createElement('img');
    guide.src = '/assets/story/system.png';
    guide.className = 't3-guide';
    Object.assign(guide.style, { left: 'calc(50% - min(380px, 43vw) - 150px)', top: 'calc(50% - 150px)', opacity: '0', transform: 'translateX(-200px)' });
    document.body.append(modal, guide);
    requestAnimationFrame(() => Object.assign(guide.style, { opacity: '1', transform: 'translateX(0)' }));
    let page = 0;
    const render = () => {
      scroll.innerHTML = '';
      const pg = pages[page];
      scroll.append(title(pg.title, 34));
      if (pg.icons?.length) {
        const row = el('div', 't3-icons');
        pg.icons.forEach((ic, k) => {
          if (k > 0 && pg.arrow) row.append(el('div', 't3-arrow', '➜'));
          const cell = el('div', 't3-icon');
          const img = document.createElement('img');
          img.src = ic.src;
          cell.append(img);
          if (ic.label) cell.append(el('div', '', ic.label));
          row.append(cell);
        });
        scroll.append(row);
      }
      scroll.append(el('div', 't3-body', pg.text));
      const btns = el('div', 't3-btns');
      if (page > 0) btns.append(woodButton(words.prev, () => (page--, render())));
      const last = page === pages.length - 1;
      btns.append(
        woodButton(last ? words.start : words.next, () => {
          if (!last) return page++, render();
          Object.assign(guide.style, { opacity: '0', transform: 'translateX(-200px)' });
          modal.remove();
          setTimeout(() => guide.remove(), 600);
          done();
        }),
      );
      scroll.append(btns);
    };
    render();
  }));
}
