import { STAGE2 as C } from '../config/stage2';
import { STAGE2_TEXT } from './stage2';
import { STAGE1_TEXT } from './stage1';

/**
 * 第二章 3D 版的文案（标题、名字、提示语和 2D 版共用；操作说明换成 3D 的按钮）。改字只改这里。
 * icons 里的图片用 2D 版同一套素材（public/assets/stage1/）。
 */
const IMG = (n: string) => `/assets/stage1/${n}.png`;
const T = STAGE2_TEXT;

export const CH2_3D_TEXT = {
  title: T.title,
  levelTag: T.levelTag,
  intro: {
    pages: [
      {
        title: '天雷已废废',
        text: `不幸的是，你所在区域的奶鸡全部感染了！\n你的任务：保护同伴，联合同伴击退阴暗化的奶鸡。\n坚持 ${C.duration / 60} 分钟，或者把所有阴暗奶鸡撞出场外，就能过关。\n第一关的庇护所跟过来了，躲进去最安全。`,
        icons: [{ src: IMG('frog_down'), label: '你' }, { src: IMG('dark_chicken'), label: '阴暗奶鸡' }, { src: IMG('shelter'), label: '庇护所' }],
      },
      {
        title: '天雷',
        text: `每隔 ${C.thunder.interval} 秒落下一波天雷，一次 ${C.thunder.perWave} 道！落下前地上会出现紫色预警框，标出会劈到的范围，快躲开。\n躲进闭合的庇护所里才完全安全。\n被天雷累计劈中 ${C.thunder.hitsToDie} 次，小奶蛙就会夭折；同伴被劈中会变成阴暗小奶蛙。`,
        icons: [{ src: IMG('thunder'), label: '天雷' }],
      },
      {
        title: '手拉手 · 奶三角',
        text: '走到没被感染的小奶蛙身边，右边会出现「拉」键，按一下就手拉手。按住「跑」可以跑得更快。\n凑齐 2 只同伴，你们三个就组成奶三角，旋转着撞飞阴暗生物。\n阴暗小奶蛙被撞得很远，奶鸡更重，只飞一半距离。',
        icons: [{ src: IMG('frog_down'), label: '同伴' }, { src: IMG('triangle'), label: '奶三角' }],
        arrow: true,
      },
      {
        title: '奶蛋 · 炸弹',
        text: `开场 ${C.chickens.layUntil} 秒内，奶鸡每 ${C.chickens.layEvery} 秒下一颗奶蛋。被攻击或被天雷劈中就会感染，${C.egg.bombAfter} 秒后爆炸！\n长按「抓」键，奶蛋上出现黄色瞄准框，松手抛出绳索，爪子张开抓住奶蛋拉回来。\n爪子上有蛋时，走近庇护所按「投」，庇护所变透明，蛋被送进去。\n变暗的蛋也能抓！按「投」把它当炸弹空投到附近的阴暗生物身上！`,
        icons: [{ src: IMG('egg_down'), label: '奶蛋' }, { src: IMG('egg_infected'), label: '感染' }, { src: IMG('egg_bomb'), label: '爆炸' }],
        arrow: true,
      },
      {
        title: '守护庇护所',
        text: `庇护所什么时候会被炸毁？\n感染的奶蛋 ${C.egg.bombAfter} 秒后会爆炸，爆炸范围内的砖墙会被炸掉、变成焦土。\n墙一缺口，庇护所就不再闭合：稻草小屋消失，天雷和阴暗生物都能伤到里面的你和奶蛋。\n庇护所里每一格只能放一颗奶蛋；手拉手的伙伴进来也要占一格，满了就进不来。你是主人，随时都能进。\n所以别让感染的蛋靠近庇护所——抓起来扔远！记得守护好庇护所！`,
        icons: [{ src: IMG('egg_bomb'), label: '炸弹' }, { src: IMG('shelter'), label: '庇护所' }],
        arrow: true,
      },
      {
        title: '阴暗攻击',
        text: `阴暗小奶蛙会贴身攻击你和同伴，也会攻击地上的奶蛋。\n被连续攻击 ${C.dark.frogDie} 秒，小奶蛙就会夭折；跑开或者把它撞开就重新计时。\n炸弹会把人炸飞、炸开庇护所的墙，飞出场地就回不来了！`,
        icons: [{ src: IMG('dfrog_down'), label: '阴暗小奶蛙' }, { src: IMG('egg_bomb'), label: '炸弹' }],
      },
    ],
    prev: STAGE1_TEXT.intro.prev,
    next: STAGE1_TEXT.intro.next,
    start: STAGE1_TEXT.intro.start,
  },
  hud: {
    status: '小奶蛙状态',
    timeLeft: STAGE1_TEXT.hud.timeLeft,
    hits: T.hud.hits,
    attacked: T.hud.attacked,
    buddies: T.hud.buddies,
    eggs: T.hud.eggs,
    chickens: T.hud.chickens,
    thunderIn: T.hud.thunderIn,
    thunderNow: T.hud.thunderNow,
  },
  /** 开局放庇护所 */
  place: '先放好你的庇护所：走到想放的地方（面前的绿框），按「放下庇护所」',
  toast: {
    start: '天雷要来了！先去找同伴手拉手',
  },
  result: {
    win: T.result.win,
    lose: T.result.lose,
    eggs: T.result.eggs,
    retry: T.result.retry,
    menu: T.result.menu,
  },
};
