# manim-in-desktop

在 [DeepSeek Harness（DSH）](https://github.com/deepseek-ai/deepseek-harness) 的聊天里直接生成可播放的 Manim 动画卡片：模型调用 `manim_card` 提交一段标准 Manim Python，先经过干跑预检，再把一张可播放、可查看代码、可导出视频的卡片写进最终回答。仓库同时收录了配套的 **Manim 导演规范**与**抽帧自审门禁**。

## 继承与借鉴

- **聊天卡片插件**（`dsh-manim-card/`）继承自 [snowowowo/dsh-manim-card](https://github.com/snowowowo/dsh-manim-card)（MIT）：插件骨架、卡片 UI、干跑预检、浏览器内 Pyodide / manim-web 渲染、本机 / Web 双路视频导出、各本机/离线资源等均来自原项目。渲染引擎是核心包 [snowowowo/manim-live](https://github.com/snowowowo/manim-live)（MIT，作为 `manim-live@^0.5.0` 依赖引入）。
  本仓库在原项目之上增加了：
  - **围栏卡片**：`manim_card` 返回一个带 `ref:` 的 `manim` 围栏引用，卡片渲染在最终回答正文里（不随工作过程折叠）；
  - **播放速度与暂停/继续**：顶栏 0.5×–2× 速度档位、播放中暂停与续播；
  - **三层干跑审计**：并拍冲突（先因后果被塞进同一个 `self.play`）、整屏重画（PPT 式清屏重建）、残影（同拍在重叠位置交叉淡化），不通过直接返回可读错误给模型修正。
- **导演规范与自审门禁**（`AGENTS.md`、`references/manim-direction.md`、`scripts/preview.mjs`）：借鉴自 [siddhartha-yz/cs336-lecture-animation](https://github.com/siddhartha-yz/cs336-lecture-animation) `studio/` 的 VISUAL_CONSTITUTION v4 与 AGENTS.md 硬门禁（节拍、缓动、黑底高饱和色板、公式与几何颜色绑定、零 shimmer、公式接力、抽帧自审等），按聊天卡片 5–20 秒的时长与 manim-live 浏览器引擎重写并裁剪。
  原仓库是 1080p60 课程长片流水线，两者实现不同，这里只借用其美学与判据；具体适配见 [references/manim-direction.md](references/manim-direction.md)。

## 快速开始

### 1. 装插件

前置：Node.js ≥ 24.9、[pnpm](https://pnpm.io/)（`dsh plugin` 会调用它）、DeepSeek Harness（桌面版，或本仓库 `npm install` 后自带的 `@deepseek-ai/dsh` CLI）。渲染与导出不需要本机安装 Python；本机 manim/ffmpeg 只有「本机渲染」那一档导出会用到（缺了会自动退到 Web 导出）。

```bash
git clone https://github.com/koebiko/manim-in-desktop
cd manim-in-desktop

# 在插件目录打包（client.js / assets 已随仓库提交，无需先 build）
cd dsh-manim-card
pnpm pack                      # 产出 dsh-manim-card-0.3.0.tgz
cd ..

# 装进 DSH 的 web profile（指定你实际使用的 profile 名）
npm install                    # 可选：使用仓库自带的 dsh CLI 时需要
npx dsh plugin --profile web add ./dsh-manim-card/dsh-manim-card-0.3.0.tgz
npx dsh web                    # 启动 Web UI
```

如果你用 DSH 桌面端：在桌面端的插件管理里直接安装上面打出的 `.tgz`，或通过其插件页添加。

在 Web UI 中先按 DSH 文档配置模型 API key（设置 → 模型），再把本仓库目录添加为工作区（`AGENTS.md` 会作为工作区规则生效）。然后直接在会话里说：

> 用 Manim 画一个单位圆。

模型会调用 `manim_card`（预检通过后把围栏写进最终回答），卡片就出现在回答正文里。更多用法见 [dsh-manim-card/README.md](dsh-manim-card/README.md) 与 `dsh-manim-card/docs/`。

### 2. 导演规范与抽帧自审（可选，任何模型都适用）

`references/manim-direction.md` 是「怎么导戏」的规范，`examples/` 有示例场景，`scripts/preview.mjs` 用与卡片同一套 manim-live 引擎离线抽帧：

```bash
npm install
node scripts/preview.mjs examples/flash_attention.py --out preview-out
```

脚本自动使用 `dsh-manim-card/assets` 里的 Pyodide / KaTeX（离线；也可用 `MANIM_ASSETS_DIR` 指定），找不到时回退官方 CDN。需要本机有 Chrome/Chromium（Playwright 缓存、系统 Chrome、或 `CHROME_PATH`）。输出 `preview-out/frame-*.png` 与 `manifest.json`，用读图工具逐张检查重叠 / 出框 / 小字 / 白底。

## 仓库结构

```
manim-in-desktop/
├── AGENTS.md                 工作区 Agent 强制规则（两道闸 + 抽帧自审）
├── dsh-manim-card/           DSH 插件（继承自 snowowowo/dsh-manim-card）
│   ├── src/                  client（React/TS）+ host（普通 JS，含预检与审计）
│   ├── assets/               随包分发的 Pyodide / KaTeX 运行资源
│   ├── skills/manim-card/    给模型的 manim-card 技能
│   └── docs/                 VitePress 文档（中英）
├── references/
│   ├── manim-direction.md    导演规范（借鉴 cs336 studio）
│   └── patterns/             金标样板（导数几何意义）
├── scripts/preview.mjs       抽帧自审门禁
├── examples/                 示例场景（FlashAttention 分块扫描）
└── package.json              preview 脚本依赖
```

## 开发插件

```bash
cd dsh-manim-card
pnpm install
pnpm test       # 单测；Windows 上有 4 个 POSIX 断言用例会失败（见下）
pnpm build      # 重建 client.js（只改 src/host 或 skills 时不需要）
pnpm docs       # 本地起文档站
```

已知小问题：

- `pnpm test` 在 `src/host/routes.test.ts` 有 4 个断言按 POSIX 路径/软链写的，在 Windows 上失败，其余 240 项通过；与插件逻辑无关。
- 插件内的 `docs/` 源自上游，部分链接与 VitePress base 仍指向上游文档站（`snowowowo.github.io/dsh-manim-card`）。
- `manim_card` 的「残影 / 整屏重画」审计可能对复杂布局偏保守，遇到误报可先按错误提示改成对象 `Transform` / `animate.move_to`，或提 issue 附代码。

## 许可

- 本仓库原创部分（导演规范、抽帧脚本、示例等）依 **MIT**，全文见 [LICENSE](LICENSE)。
- `dsh-manim-card/` 依 **MIT** 许可，保留原项目 `LICENSE`；随包分发的第三方组件与资源（Pyodide MPL-2.0、KaTeX MIT、manim-web MIT、shiki MIT、numpy/sympy/mpmath wheel BSD-3-Clause 等）见 [dsh-manim-card/THIRD-PARTY.md](dsh-manim-card/THIRD-PARTY.md)。
- 导演规则借鉴自 [cs336-lecture-animation](https://github.com/siddhartha-yz/cs336-lecture-animation)；该仓库目前未声明许可证，此处仅借鉴其设计思路与判据并明确署名。
