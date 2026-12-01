# 交接说明（给接手的 Claude Code）

项目：网页游戏「奶蛙家族」。技术栈是 Phaser 2D（旧版关卡）+ Three.js 3D（现在主要在做）+ TypeScript + Vite。
- 路径：/Users/aliceli/naiwa-family
- 分支：stage1-and-story-art
- **所有改动都还没提交**，用户明确要求时才能 commit 或 push。

## 必须遵守的约定
- 和用户用中文交流。代码注释也用中文，写给不懂编程的人看。
- 签名密钥（*.jks、*.keystore、android/keystore.properties）绝不提交。
- art/reference 里只放用户认可的定稿美术，不放失败的候选图。
- 这台 Mac 只有 8GB 内存：Blender 和模型处理任务一次只跑一个，不能并行，无头 Chrome 截图也一个一个来。
- 素材必须能商用。不要用 macOS 的 say 生成语音。
- 用户的邮箱等个人信息不要发给任何外部服务。
- 调平衡只改 config 文件，改文字只改 copy 文件。

## 怎么运行和测试
- 开发服务器：`npm run dev -- --port 5179 --host`。用户手机通过 Tailscale 访问 `http://<你的局域网或 Tailscale 地址>:5179/`。
- 类型检查：`npx tsc --noEmit -p .`
- 无头截图：macOS 没有 timeout 命令，用 perl 代替：
  ```
  C="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
  perl -e 'alarm 200; exec @ARGV' "$C" --headless=new --use-angle=swiftshader --enable-unsafe-swiftshader \
    --window-size=1000,640 --virtual-time-budget=25000 --screenshot=/某个临时目录/x.png "http://localhost:5179/ch4.html?side=good&intro=0&t=3"
  ```
  竖屏测试用 `--window-size=400,800`。
- Blender 路径：`/Applications/Blender.app/Contents/MacOS/Blender`
- 静态模型减面：`Blender -b --factory-startup -P tools/blender/export_static.py -- 输入.glb 输出.glb 面数`

## 3D 页面一览
| 页面 | 逻辑 | 页面 / 界面 | 数值配置 |
|---|---|---|---|
| ch2.html 第二章 | src/three/ch2Game.ts | src/three/ch2.ts | src/copy/ch2_3d.ts |
| ch3.html 第三章「分化」 | src/three/ch3Game.ts（约 2100 行） | src/three/ch3.ts | src/config/ch3_3d.ts |
| ch4.html 第四章「终极决斗」 | 规则沿用 2D 的 src/stage4/duel.ts | src/three/ch4.ts（新写） | src/config/stage4.ts，文案在 src/copy/stage4.ts |

公共模块：
- src/three/ui3d.ts：界面组件，包括卷轴、木按钮、introDialog、toast、hudTitle、statusPanel、roundButton。
- src/three/fx.ts：合成音效 sfx，以及粒子效果 Fx。
- src/three/charFx.ts：角色特效，包括眩晕、星星、撒粉。
- src/three/bgm3d.ts：背景音乐，用 Web Audio 增益控制，支持 duck / restore。

## 本次会话已完成（都已截图验证）
1. **第三章选角色页（ch3.ts 的 chooseRole、makeStage；ch3Game.ts 的 showcase）**
   - 点卡片后，只有这一个角色飞到屏幕中心放大招。
   - 奶蛙的完整流程（约 6.5 秒）：
     - 0 秒：聒噪，跳起转踢 + 星星 + 声波，语音 `frog_noisy.mp3`。
     - 1.6 秒：惊鸿一瞥，眼睛射出黄色细激光。激光挂在胸口骨骼上，从眼睛位置射出。
     - 3.4 秒：大笑模型 + 白色声波。
   - 奶鸡放大招时会滚出一个蛋，奶狗会拉出一坨奶啾，奶鼠会把偷到的蛋顶在头上。
   - 台词去掉了「」。语音会提前加载。测试参数：`?select=1&ult=frog&ultT=2.5`，表示停在第 2.5 秒那一帧。
2. **音频处理**
   - `public/audio/voice/frog_laugh_big.mp3` 剪掉了开头 1.5 秒静音。
   - 新增 `frog_noisy.mp3`（来自 music/聒噪.mp3）和 `frog_noisy_dark.mp3`（来自 music/锅灶，暗.mp3）。
3. **第三章小河**
   - 可以蹚水过河：水面高度用射线测量河床模型得到，见 measureWater / streamY / wading。
   - 在水里会下沉 0.22 米、上下浮动、速度乘 0.6，并有水声 `sfx.splash` 和水花。
   - 桥身是实心的：在桥上不会从侧面掉下去，在水里也穿不过桥。
   - 配置：`CH3.river`。测试参数：`?demo=wade`。
4. **第四章 3D 版（ch4.html + src/three/ch4.ts）**
   - 新模型（原稿在 art/reference/chapter4/，压缩后在 public/models/）：竞技台 arena_stage.glb、观众席 arena_stands.glb（复制 6 段围成一圈）、帷幔 curtain.glb（拉开状态，做台口装饰）。
   - 开场：代码生成的两片红丝绒幕布从中间往两边拉开，镜头随后推到你身后。
   - 站位：你总是站在前面 +z，对手站在拱门前 -z。
   - 暗西格玛动作：TwistL / TwistR 按滑杆位置混合，不扭时 Idle 抱胸，中针时播放 NavelHit。肚脐锚点挂在 spine 骨骼上。
   - 肚脐的实际位置从模型上测量，再换算成规则单位，换算比例 U = 0.16 米。实现方式是 Duel3 子类覆盖 navelX。
   - 结算：赢家播 WinStart → Win，输家播 Purified 或 Lose。会解锁成就；奶家军获胜时播放 jingle_good_win。
   - 身份选择顺序：先看网址参数 `?side=good|dark|mole`，其次读第三章存档，都没有就弹出选择框。
   - 第三章赢了会保存结果（saveCh3Result），并在结算页显示「进入第四章」按钮。
5. **第三章降温（本次刚做完，已截图）**
   - 降温时间：`CH3.freeze.coldAt = 150` 秒。
   - 降温时的效果（逻辑在 ch3Game.updateCold，页面部分在 ch3.ts 的 game.onCold）：
     - 屏幕弹出「降温了！」，播放冷风音效 sfx.wind。
     - 播放语音 `loudVoice('cold_snap')`。**这个文件还不存在**：需要用户提供 public/audio/voice/cold_snap.mp3，没有时只显示文字。
     - 下雪（白色点粒子跟着玩家），画面叠一层淡蓝色光。
     - 顶部状态行在剩 20 秒时显示倒计时。
   - 降温后 `game.cold = true`，暗奶蛙踢中敌人会冰冻对方。冰冻逻辑原来就有，判断条件是 `CH3.freeze.enabled || this.cold`。
   - 测试参数：`?intro=0&role=frog&rods=1&cold=3&t=7`。
6. **第三章经济调整（已完成）**
   - 捡到的金币进**自己的钱包**（以前进金库，导致普通队员钱包永远是 0、没法升级）。
   - 打倒敌人得 2 金币，进打倒者自己的钱包。
   - 野生金币：每 8 秒从天上掉 2 枚到中场，配置在 `CH3.wildCoins`。
   - 金矿：12 秒后首次出现，每 2.5 秒产 1 枚。
   - 开局带来的金币改成 12，上交一半后钱包里有 6，开局就能升一级。
   - 电脑队员钱包里的钱够了会自己升级（在 distribute 里）。

## 第二个账号接手后完成的（已截图验证）
7. **第四章操作改版**：
   - 两人距离拉近（AX = 1.7）。
   - 两边都改用底部滑杆，右边一个半透明圆键（ui3d 的 roundButton）。
   - **奶家军**：滑杆左右移动 3D 准星，准星固定在对面肚脐的高度。右键「射击」，电脑上 ← → 移动准星、空格发射。
   - **暗派**：滑杆扭腰，右键「挑衅」：头顶冒出白色聊天气泡，随机显示一句颜文字（KAOMOJI 列表），冷却 1.5 秒。
     - 挑衅后电脑射手会被激怒：调用 `duel.provoke()`（src/stage4/duel.ts 新增的方法），下一针 0.3 秒后就射，误差乘 1 + angry。
     - 配置：`STAGE4.ai.provokeError`。
   - 你是奶家军时，电脑暗西格玛躲开后有 50% 概率冒一个颜文字。
   - 电脑射手调得更不准了：`aimError` 0.6、`leadChance` 0.55。
   - 暗派看不到自己身上的肚脐框（已隐藏）。
   - 测试参数：`?taunt=1` 显示气泡。
8. **第四章结局**：
   - 结算卷轴上有「观看结局」按钮，进入后是全屏插图 + 逐字打出的文案，点一下翻页，最后显示「完」、「重新决斗」、「返回菜单」。函数是 ch4.ts 的 playEnding。
   - 胜利结局的音乐读取 `public/audio/bgm_ending_win.mp3`（**用户还没提供**，没有时自动改放 bgm_happy）。
   - 「眼睛」那一页换成 doom 音乐；暗派结局放 doom 音乐，「桀桀桀」那一页放 sfx_jiejie。
   - 测试参数：`?ending=good|dark`。

9. **第四章音乐与修正**：
   - 决斗背景音乐改为 `public/audio/bgm_ch4_duel.mp3`（原文件 music/chapter3/chapter4 背景音乐.mp3）。
   - 你赢了时播放 `jingle_ch4_win.mp3`（原文件 music/chapter3/chapter4 胜利音乐.mp3）。两个文件都已登记在 prepare_assets.py。
   - **大结局音乐和决斗胜利音乐不是同一首**：大结局仍读取 bgm_ending_win.mp3，用户还没给。
   - 比赛结束时，镜头平滑拉到台前斜上方，两个人都看得到（以前赢家倒立大轮转时贴在镜头前，看起来像画面突然放大）。结束后滑杆和按钮会隐藏。
   - 颜文字气泡移到头顶上方。
   - **暗派输了（side=dark 且奶家军赢）不显示「观看结局」**：这个结局用户说以后再讨论。
   - 测试参数：`?win=good|dark&nomodal=1` 直接结束、不弹结算卷轴。

10. **第四章操作改回 360° 摇杆**（和前三章一样，用 input.ts 的 createInput，ch4.html 加了 #stick / #knob）：
    - 奶家军：推摇杆移动准星，上下左右都能动，松手准星停在原地；右键「射击」，射出点是 (aim.x, aim.y)。
    - 暗派：摇杆左右推等于扭腰，松手回到中间。
    - 左右滑杆已删掉。ch4.html 拦截了 iPhone 的双指缩放和双击放大。
11. **音乐修复**：iPhone 上 `new Audio().play()` 不在点击的那一刻调用会被拦掉，导致胜利音乐没有声音。
    - fx.ts 新增 `playClip(url, {vol, loop, onFail})`，走第一次点击时就已打开的 Web Audio 通道；结算曲、结局音乐、笑声都改用它。
    - bgm3d 的开始播放除了 pointerdown，还挂了 touchend 和 click。
12. **结局（用户已审核）**：ch4.ts 的 playEnding 按「你在哪边 + 谁赢」选择结局：
    | 你在哪边 | 谁赢 | 结局 | 成就 |
    |---|---|---|---|
    | 奶家军 | 奶家军 | 拯救奶家村 | 拯救奶家村 |
    | 奶家军 | 暗派 | **再次重生**：「我会……找到那个时间点！」 | **再次重生**（rebirthAgain） |
    | 暗派 | 暗派 | 很会扭啊 | 很会扭啊 |
    | 暗派 | 奶家军 | **虽败犹荣**：「大笑派对！你没有被邀请」 | 无 |
    | 串子 | 奶家军 | 拯救奶家村 | 拯救奶家村 + 超级串子 |
    | 串子 | 暗派 | 很会扭啊；结算页写「串子……躲得太好了」 | **邪恶正太**（evilShota） |
    - 新结局文案在 src/copy/story.ts（STORY_END_REBIRTH、STORY_END_PARTY），新成就在 src/copy/stage3.ts 和 src/battle/achievements.ts。
    - **用户会提供「再次重生」「邪恶正太」的卡牌图片**。到了以后放进 assets，并把 ACHIEVEMENTS 里这两项改成 card: true 加卡牌贴图；ch4 结局插图也一起换掉（现在是占位：重生插图、众宾欢也插图）。
    - 结局音乐：再次重生用 bgm_rebirth；虽败犹荣用 bgm_happy 加多人大笑。
13. **背景音乐没声音的根本原因**（bgm3d.ts，所有 3D 章节共用）：
    - 第一次按下时 iPhone 不让播放，代码把状态设回「没开始」；下一次点击又把同一个 audio 接到第二个声音通道上，导致报错。
    - 结果音乐一直接在第一个从未打开的通道上，播放但没有声音。
    - 现在通道只建一次；每次点击都会检查通道开没开、音乐在不在放。新增 `bgm.stop()`，停掉后点击也不会重新开始。


14. **结局卡牌和超能串子**：
    - 三张结局卡（用户提供）：再次重生、虽败犹荣、邪恶正太。原图在 art/reference/chapter4/card_*.png，游戏用 public/assets/stage4/card_*.jpg。
    - 结局里卡牌整张居中显示，配「不小心输了」（public/audio/jingle_ending_card.mp3）。
    - 串子没串成：很会扭啊两页 → 邪恶正太卡牌（STORY_END_MOLE_FAIL）。
    - 成就新增「虽败犹荣」（gloriousLoss，你是暗派却输了）；三个新成就在成就页用这三张卡牌图。
    - **3D 第三章补上超能串子**：你黑化到暗派、一下都没伤到奶家队（ch3Game.moleHurt === 0，炸弹会记录是谁下的 / 扔的）、奶家队赢 → Result3.mole。
      - 结算页显示「恭喜你解锁隐藏彩蛋」、超能串子卡牌、串子结算曲，保存 'mole'，第四章继续当串子。
      - 3D 第三章也会解锁「成长为西格玛奶蛙」「自我折磨」。
      - 测试参数：`ch3.html?intro=0&role=frog&end=mole|good|dark`。

15. **两个串子别弄混**：
    - 第三章是「超能串子」：card_mole.jpg + jingle_mole1（原文件「串子第一次结算」）。
    - 第四章是「超级串子」：card_mole_x3.jpg + jingle_mole2（原文件「串子第二次结算」）。
    - 第四章里串子让奶家军赢时，结算页一定会显示超级串子卡牌并播放 mole2；以前只在第一次解锁时播放，而且不显示卡牌。
    - 测试参数：`ch4.html?side=mole&intro=0&t=2&win=good`。

16. **网页版统一入口**（已推到 main）：
    - 首页（2D 菜单）的四个关卡按钮都改成跳到 3D 页面：「开始冒险」→ 序章剧情 → ch1.html；「第二关」→ 第二章剧情 → ch2.html；第三章 → ch3.html；第四章 → ch4.html。
    - StoryScene 的 next 以 .html 结尾时用 location.href 跳转。BootScene 支持 `index.html?story=ch2`，直接放第二章剧情。
    - 3D 过关后解锁下一关：ch1 晋级执行 saveLevel(2)，并显示「进入第二关」（先放剧情）；ch2 赢了执行 saveLevel(3)，显示「进入第三章」；ch3 赢了或超能串子执行 saveLevel(4)。
    - vite.config.ts 是多页面构建（index + ch1～ch4）；3D 代码里的资源路径都是相对路径，GitHub Pages 子路径下能加载。
    - 2D 关卡代码（Stage1～4Scene）还在仓库里，只是菜单不再进入。2D 完整版在 `2d-version` 分支。
    - 无头 Chrome 打开 2D 首页会一直停在「加载中 100%」，2D 版本来就这样，是无头模式的问题，不影响真浏览器。

## 待办
- 大结局（拯救奶家村）音乐：用户定了用「多人大笑」（sfx_laugh_group.mp3，循环播放），到「眼睛」那一页换成 doom。不再需要 bgm_ending_win。
- 和用户讨论「暗派输了」的结局。
- 用户上传降温语音后，放到 `public/audio/voice/cold_snap.mp3`。

### C. 需要向用户确认 / 等用户提供
- 降温语音 `cold_snap.mp3`：要请用户生成，文案建议「降温了！暗奶蛙获得了冰冻能力」。
- 第四章胜利 BGM：等用户上传。
- 用户之前问过：2D 版第三章的音乐要不要也换成新曲子。用户还没回答。

## 小知识（踩过的坑）
- GLTFLoader 会删掉骨骼名里的点，所以 `hand.R` 要按 `handR` 找。代码里两个名字都试了。
- iOS 上 `audio.volume` 无效，音量必须用 Web Audio 的 GainNode 控制。
- 手机显存小：贴图要缩到 1024 以内，并去掉 normal / roughness / metalness / ao 贴图，每个页面加载后都有 slim 处理。
- Meshy 生成的模型很大：用 export_static.py 减面（2M 面大约 1 分钟）。tools/compress_glb.py 是纯 numpy 实现，对带 UV 的模型压缩效果差。
- 截图时如果只渲染一帧，着色器还没编译完，画面会是空的，所以定格时要一直重画。
- 第三章场景模型的原点在身体中间，摆放时要按包围盒最低点抬高。动画播放速度要按移动速度换算，否则会滑步。
