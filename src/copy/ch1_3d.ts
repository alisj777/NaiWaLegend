import { STAGE1 as C } from '../config/stage1';
import { STAGE1_TEXT } from './stage1';

/**
 * 第一关 3D 版的文案（和 2D 版共用标题、名字、物品名、提示语，操作说明换成 3D 的"叼 / 放 / 啄"）。改字只改这里。
 * icons 里的图片用 2D 版同一套素材（public/assets/stage1/）。
 */
const IMG = (n: string) => `/assets/stage1/${n}.png`;
const total = C.eliminate + 2;

export const CH1_3D_TEXT = {
  title: STAGE1_TEXT.title,
  levelTag: STAGE1_TEXT.levelTag,
  playerName: STAGE1_TEXT.playerName,
  rivalNames: STAGE1_TEXT.rivalNames,
  shelterName: STAGE1_TEXT.shelterName,
  intro: {
    pages: [
      {
        title: '末世来临',
        text: `你是 Lv.1 奶蛋，生活在奶蛋园。末世来临，狂风即将席卷奶家村！\n建立你的庇护所，并囤好物资。\n${C.duration / 60} 分钟后按庇护所里的物资排名：${total} 进 ${total - C.eliminate}，最后 ${C.eliminate} 名淘汰。`,
        icons: [
          { src: IMG('egg_down'), label: STAGE1_TEXT.playerName },
          { src: IMG('egg_down'), label: STAGE1_TEXT.rivalNames[0] },
          { src: IMG('egg_down'), label: STAGE1_TEXT.rivalNames[1] },
        ],
      },
      {
        title: '叼砖 · 盖庇护所',
        text: '靠近砖块按「叼」，嘴巴伸长把砖叼起来；走到想放的地方按「放」，砖会放进绿色方块里。\n砖块上下左右围成闭合的一圈，就会变成稻草小屋。\n还没闭合的墙，谁都能叼走上面的砖——也可以去偷对手正在盖的！',
        icons: [{ src: IMG('brick'), label: '砖块' }, { src: IMG('shelter'), label: '庇护所' }],
        arrow: true,
      },
      {
        title: '狂风',
        text: `第 ${C.wind.firstAt} 秒起狂风来袭，会卷走奶蛋，吹散没闭合的砖墙。\n被卷出场地的奶蛋直接出局！\n看到地上的白色预警圈快躲开，闭合的庇护所里最安全。`,
        icons: [{ src: IMG('wind'), label: '狂风' }],
      },
      {
        title: '空瓶 · 灵泉',
        text: `灵泉冒出蓝光时，叼着空瓶走过去会自动装满。\n瓶子放进自己的小屋才算分：空瓶 ${C.score.emptyBottle} 分，满瓶 ${C.score.fullBottle} 分。`,
        icons: [{ src: IMG('bottle_empty'), label: '空瓶' }, { src: IMG('spring'), label: '灵泉' }, { src: IMG('bottle_tea'), label: '满瓶' }],
        arrow: true,
      },
      {
        title: '铁锹',
        text: '叼着铁锹对着砖块按「啄」，啄三下砖块就碎了——可以挖开别人的庇护所抢瓶子。\n小心！对手盖好庇护所后也会来抢你，最后一分钟尤其凶。',
        icons: [{ src: IMG('shovel'), label: '铁锹' }],
      },
    ],
    prev: STAGE1_TEXT.intro.prev,
    next: STAGE1_TEXT.intro.next,
    start: STAGE1_TEXT.intro.start,
  },
  hud: {
    myStatus: STAGE1_TEXT.hud.myStatus,
    myScore: STAGE1_TEXT.hud.myScore,
    timeLeft: STAGE1_TEXT.hud.timeLeft,
    windNow: STAGE1_TEXT.hud.windNow,
    windIn: STAGE1_TEXT.hud.windIn,
    springNow: STAGE1_TEXT.hud.springNow,
    springIn: STAGE1_TEXT.hud.springIn,
  },
  items: STAGE1_TEXT.items,
  toast: {
    start: '物资已投放！快去叼砖块盖庇护所',
    springAppear: (item: string) => `灵泉出现了！叼着空瓶去装满${item}`,
    windComing: STAGE1_TEXT.toast.windComing,
    filled: STAGE1_TEXT.toast.filled,
    shelterDone: '庇护所闭合了！把瓶子叼进去吧',
    brickBroken: '砖块被啄碎了！',
    dug: (who: string, victim: string) => `${who}用铁锹啄开了${victim}的庇护所！`,
    blownOut: (name: string) => `${name}被狂风卷出场外，出局！`,
    brickStolen: (who: string) => `${who}叼走了你正在盖的砖！`,
  },
  result: {
    title: '狂风停了',
    row: (rank: number, name: string, score: number) => `${rank}. ${name}　${score} 分`,
    pass: '恭喜晋级！',
    out: '你被淘汰了……',
    blown: '你被狂风卷出了场地……',
    retry: '再来一局',
    menu: '返回首页',
  },
  buttons: { jump: '跳', pick: '叼', drop: '放', peck: '啄' },
};
