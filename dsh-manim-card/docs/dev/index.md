# 开发与调试

本页面向本插件的开发者，涵盖技术栈、目录结构、开发流程、测试与排障入口。只使用插件的读者请看[安装](/guide/installation)与[在聊天里用](/guide/usage)。

## 技术栈

| 层 | 选型 | 要点 |
| --- | --- | --- |
| 语言 | TypeScript 7 | 源码 `.ts` / `.tsx`；`tsconfig.json` 只做类型检查（`noEmit`），产出由 tsdown 负责 |
| 构建 | tsdown + 仓内构建预设 | 产物只有一个 `client.js`；预设是 `tsdown.preset.ts`，每个插件仓自带一份、逐字节相同 |
| UI | React 18（宿主提供） | 写在 `peerDependencies`——**不自带、不锁版本**；宿主基座词在构建时外部化，运行时由宿主解析 |
| 样式 | Tailwind CSS 4 | 构建期经 postcss + lightningcss 生成 CSS，以 `<style data-plugin>` 注入，作用域隔离、不引 preflight |
| 图标 | lucide-react | 具名 import，不整包引入 |
| 代码高亮 | shiki + `@shikijs/langs` | 卡片里查看 Python 源码时使用 |
| 运行时与渲染 | 核心包 `manim-live` `^0.4.0` | 浏览器内的 Python 执行与 WebGL 画布由它提供，构建时**内联**进 `client.js` |
| 测试 | Vitest 5 + v8 覆盖率 | 用例与被测文件同目录，命名 `*.test.ts` |
| 包管理 | pnpm | 唯一 lockfile 是 `pnpm-lock.yaml` |

## 目录结构

```
index.js            宿主入口：只 re-export src/host/index.js，让入口路径与目录布局解耦
client.js           客户端 bundle 产物（构建产出，随包提交）
cordis.patch.yml    本插件在宿主 profile 里的注册条目
src/
├── client/         浏览器半边——全部打进 client.js
│   ├── index.tsx       入口：ModuleLoader 注册 + 槽位接线 + ErrorBoundary
│   ├── renderer.ts     全页唯一的 Manim 渲染器：核心包的工厂在这里接到本插件的路由上
│   ├── plugin-config.tsx 插件详情页里的配置面
│   ├── components/     界面件：卡片、代码视图、状态点、悬浮提示、下拉菜单
│   ├── definition.ts   会话折叠定义：一次 manim_card 调用 = 一张渲染卡片
│   ├── render-queue.ts 渲染调度：轮到哪张卡跑、同时活几张画布
│   ├── runtime-status.ts  环境状态 → 展示口径（纯选择器）
│   ├── storage.ts      导出记录落盘（localStorage 当不可信输入读）
│   ├── clipboard.ts    复制源码：clipboard API 优先，execCommand 兜底
│   ├── code-highlight.ts  shiki 的 Python 高亮
│   ├── export.ts       导出取数（本机渲染）：把核心包的本机 CLI 导出客户端绑到本插件的路由上
│   │                   （Web导出不在这里：卡片直接把画布交给核心包，见下方 info 框）
│   ├── environment.ts / packages.ts
│   │                   两个取数层：把核心包的环境探测 / 包管理客户端绑到本插件的路由上
│   ├── i18n.ts         文案字典
│   └── styles.css      皮肤
├── host/           宿主半边——免构建的普通 JS，原样发布
│   ├── index.js        apply 组装：工具注册、资源路由、技能
│   ├── environment.js  本机环境探测（配置面「本机环境」卡的 Host 半边）
│   ├── export.js       本机 CLI 导出（导出菜单「本机渲染」那行的 Host 半边）
│   └── pyodide.js / assets.js / http.js   资源与按需取包路由
└── routes.js       全部 HTTP 路由的唯一真源，两侧共用
assets/             随包资源：pyodide / katex
scripts/gen-skill.mjs  生成给模型的领域技能正文
skills/manim-card/  技能正文（Markdown，由上面的脚本生成）
docs/               文档站（VitePress，独立依赖，与插件的依赖图无关）
```

（`*.test.ts` 与被测文件同目录，此处不列。）

本仓只有 **client / host 两个半边**，没有第三块共用区——两侧都要用的常量收在 `src/routes.js`，重量级的共用逻辑（Python 运行时、渲染）归核心包。

`src/routes.js` 是本插件**全部** HTTP 路由的唯一真源：六条常量（KaTeX、Pyodide 两条前缀式文件路由，加上 packages / cache / environment / export 四条接口路由，后四条共八个可数端点）。Host 注册的路径、Client 侧传给核心包的取数根、以及取数层的 fetch 地址全部读它。改一处忘另一处的表现是「Pyodide 卡在加载」或「公式变豆腐块」，且只在真机出现——所以 `src/client/renderer.test.ts` 里对着常量断言，不抄第二遍字面量。

::: info 导出有两条路，实现都在核心包
导出菜单里两行各是一条路：

- **本机渲染**：`src/client/export.ts` 绑核心包的 `createExportClient`，Host 半边在 `src/host/export.js`（`createLocalExport`）。这一行亮不亮读 `GET /export/ready`（Host 带 TTL 缓存），配置面「本机环境」卡逐项走 `/environment`。
- **Web导出**：本插件只做接线，实现整块在核心包（`manim-live` 的 `src/export/browser-video.ts`，底下是上游 `createWebCodecsExporter` / `createVideoExporter`）。它对着时间轴逐帧 `seek(t)` 出图再编码，**不实时播**，所以帧率稳、耗时与动画长短基本无关；`seek` 会先把每条时间轴动画 reset 再插值，时间轴上的动画逐帧都准，没排进时间轴的 updater 不动。

导出前会把**画布的像素数**对齐到所选档位（同比例，camera frame 不动），导出后还原并 seek 回末尾。这一步的坑在 dpr：上游 `width/height` 只写进编码器配置，帧是用 `new VideoFrame(canvas)` 从画布抓的，而画布物理像素 = 场景 CSS 尺寸 × pixelRatio（视网膜屏 2 倍）。核心包按实测比率折回去再 resize，并把折算后的像素数显式交给编码器——所以「标 720p 就真按 720p 渲染」，不会在 dpr=2 的屏幕上白烧四倍像素。

提到 1080p 还撞过第二堵墙：上游把 AVC 的 codec 串写死成 `avc1.42001f`，即 **Level 3.1**，宏块上限 3600 块 = 1280×720，1080p（8160 块）会在 `configure()` 当场被浏览器拒（报错原文：「coded area 2088960 exceeds the maximum coded area 921600 supported by the AVC level (3.1)」）。上游的导出选项里没有「等级」这一项，于是核心包用 `src/export/avc-level.ts` 在导出那一小段窗口内给 `VideoEncoder.configure()` 包一层，只把 codec 串末尾的等级字节抬到配得上当前像素与帧率（1080p30 → `0x28` = Level 4.0、1080p60 → `0x2a` = Level 4.2），退出即还原；编码本身仍是浏览器的原生实现。上游哪天自己按分辨率选等级，这个文件连同那层包装一起删。

**画质档位**（2026-10-24 加）走两条不同的路，别混在一起看：Web那条把 `video: { height, fps }` 交给核心包，核心包据此决定把画布 resize 到多大、每秒出几帧（耗时基本正比于「帧数 × 每帧像素」，所以调档真的能省时间）；本机那条把 manim 自己的档位字母（`l` / `m` / `h` / `p`）随 `POST /export` 的 `quality` 传给 Host，Host 原样拼成 `-q<字母>`。档位表在 `src/client/export-quality.ts`（只管数值），文案在 `card.tsx` 里逐档字面量列出——i18n 的回归网只认字面量取词。选过的档存在 localStorage（`storage.ts` 的 `loadExportQuality`），它是**用户偏好**而不是某张卡的属性，所以全页共用一个值。两条路的默认档**故意不同**：本机 `h`（1080p60）、Web `smooth`（720p30）——Web 这条每提一档都要多等好几倍，默认不该替用户先选最慢的那档；改默认只动 `DEFAULT_WEB_QUALITY` / `DEFAULT_LOCAL_QUALITY` 两行，`export-quality.test.ts` 钉着它俩。

导出菜单是**二级菜单**：一级两行（本机渲染 / Web导出），行尾的 `›` 展开二级的档位，选中即按那档开始导出。`menu.tsx` 里二级面板与一级面板一起挂，键盘漫游（↑↓）走两块面板的全部行，`→` 展开、`←` / `Esc` 退回一级。

这里曾自己写过一份「真播一遍 + `captureStream`」的实现（`export-browser.ts`）。2026-10-24 真机对比后逐帧那条更好（也更快），那份已删——同一个能力只留一份。它当初被判「不能用」，根因其实是同一块场景跑了两遍、旧物体叠在新动画上（清场修复在核心包），与 `seek` 无关。

`export` 路由在 `src/host/routes.test.ts` 的覆盖里；取数绑定在 `src/client/export.ts`。
:::

进包的内容由 `package.json` 的 `files` 决定：`index.js` / `client.js` / `src` / `assets` / `skills` / `cordis.patch.yml`。`docs/` 不进包。

## 搭建开发环境

```bash
git clone https://github.com/snowowowo/dsh-manim-card.git
cd dsh-manim-card
pnpm install
pnpm build       # 产出 client.js
```

装进宿主用 **profile 内软链 + `cordis.patch.yml` 条目**：把本仓软链进 `~/.dsh/profiles/desktop/` 的插件目录，并在该 profile 的 `cordis.patch.yml` 里加上本插件一行（即仓内 `cordis.patch.yml` 的那条 `insert`）。之后 HMR 生效，改完代码在宿主侧即可热更新。

npm 发布与 GitHub 直装两条链路尚未实测，见[安装](/guide/installation)。

## 开发流程

```bash
pnpm watch      # tsdown --watch：改 src/client 即重构建 client.js
pnpm build      # 构建产物 client.js
pnpm test       # vitest（不联网的用例）
pnpm test:net   # 联网用例（MANIM_NET=1，超时放宽到 5 分钟）
pnpm coverage   # 覆盖率（v8，只算 src）
pnpm gen-skill  # scripts/gen-skill.mjs：生成给模型的领域技能
pnpm docs       # 本地起文档站
```

改一处代码走的几步：

1. **先判断改的是哪一半**。`src/client/**` 要重新构建才生效；`src/host/**` 是普通 JS，改完文件即生效，不用 build。
2. client 半边跑 `pnpm watch`（或改完执行一次 `pnpm build`）。
3. **刷新宿主页面**再看结果——HMR 对已卸载的槽位（尤其是配置面那一节）可能不挂回。
4. `pnpm test`；动到按需取包、真实运行时或联网行为时跑 `pnpm test:net`。
5. 动到包名或入口时，核对客户端 bundle 的**注册 id 仍等于包名**——它由 `tsdown.preset.ts` 从 `package.json` 派生，不手写。

## 测试

单测与源文件同目录（`*.test.ts`），`pnpm test` 跑不联网的那一档。四处值得知道的分工：

- `src/host/routes.test.ts` 用假 ctx 真跑一遍 `apply()`：工具、技能、常驻指引，以及每一条资源与接口路由的注册与行为边界都在这一份里；
- `src/client/renderer.test.ts` 钉的是**渲染器接线**（两条资源地址来自 `src/routes.js`、全页只建一个渲染器）；
- `src/client/runtime-status.test.ts` 钉的是**纯选择器**（状态 → 色调、待处理项、可点性），拿假取词函数驱动，不碰 DOM 与渲染结果；
- `src/client/i18n.test.ts` 是**文案缺口回归网**：键名打错或占位符对不上，当场报出是哪个源文件在用。

本机渲染本身的回归网在核心包（`manim-live` 的 `export/local.test.ts` 与 `export/client.test.ts`）：本插件那侧只剩路由与取数绑定，路由行为归 `routes.test.ts`。真运行时的行为（Pyodide、manim 适配、支持面）也在核心包自己的套件里，不在本仓。

## 依赖核心包

核心包以**版本号**依赖（`manim-live: ^0.4.0`），不用本地 `link`，便于随时对齐发布版：

```bash
pnpm add manim-live@latest   # 或在 package.json 改版本号后 pnpm install
pnpm build                    # 重新内联进 client.js
```

若曾用 `pnpm link` 指向本地核心包仓，`node_modules/manim-live` 会是软链，改版本号不会生效——先 `pnpm unlink manim-live` 解链，再 `pnpm install`；`pnpm-lock.yaml` 里应从 `link:../manim-live` 变成具体版本号。

## 排障入口

- **产物加载失败 / `duplicate factory registration`**：先核对客户端 bundle 的注册 id 是否等于包名。它由 `tsdown.preset.ts` 从 `package.json` 派生，不手写。
- **画不出来**：渲染与执行的真本事在核心包 [manim-live](https://github.com/snowowowo/manim-live)（[文档站](https://snowowowo.github.io/manim-live/)），它的排障页与开发页比这里细。环境类原因看配置面的「浏览器运行时」卡片。
- **环境状态读数为空或永远未加载**：检查是否有第二份核心包被引入。状态必须来自本插件这一份的 `manim-live`——本插件不对外提供 Cordis 服务，没有服务面可走，见[API 参考](/api/#本插件不对外提供-cordis-服务)。
- **公式变豆腐块**：核对 `src/routes.js` 的 KaTeX 路由与 `assets/katex/` 是否齐全。

## 三方分工

从「AI 写代码」到「聊天里看到动画」，链路上有三方，各管一段：

| 参与方 | 负责 | 不负责 |
| --- | --- | --- |
| 宿主 | 会话与聊天流、槽位与服务体系、`manim_card` 的调用与日志 | 渲染、Manim 语法、导出 |
| 核心包 [manim-live](https://snowowowo.github.io/manim-live/) | 浏览器内的 Python 执行、manim 适配层、WebGL 画布、环境状态判定、本机探测与本机 CLI 导出 | 宿主接入、卡片界面、资源路由 |
| 本插件 | 宿主接入（路由、工具、槽位）、卡片与播放调度、配置面、导出接线（两条路都只是接线） | 渲染、执行与导出编码本身 |

与原生 Manim 的差别只有一处需要记住：代码是同一份标准 Manim Python，执行发生在浏览器内的 Pyodide，渲染引擎是 manim-web（不是 CE 的 Cairo 管线），可用面是 Manim CE 的常用子集，覆盖范围与缺失项以核心包[支持面](https://snowowowo.github.io/manim-live/guide/support)为准。

## 边界与约定

- 语料回归由核心包仓承担（`corpus/`）；要挑或加样例，去核心包仓那边。
- 构建预设 `tsdown.preset.ts` 的唯一源是 `dsh-plugin-template` 仓，各插件包逐字节相同；改预设先改模板，再整份复制过来。
- 约定与规范的唯一来源是容器仓 `dsh-plugins` 的 `AGENTS.md` 与 `.agents/skills/`，本页只做指针。
- 文档站的中英两侧只差语言、不差内容：改了中文必须同步改英文，见 `docs/README.md`。
