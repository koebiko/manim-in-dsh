# dsh-manim-card

[中文](./README.md) | [English](./README.en.md)

给 DeepSeek Harness 加一个能力：**AI 在聊天里写 Manim 代码，动画卡片出现在最终回答里**——能播放、能查看代码、能导出视频。`manim_card` 工具先做预检并把代码登记到本机，再让模型把一个小巧的围栏写进最终回答；卡片就长在回答正文的那个位置，不再藏进「工作过程」的折叠里。

代码在浏览器内执行，运行资源随插件分发，**渲染不需要本机安装 Python**，也不依赖任何外部服务。导出视频有两档：装了就交给本机 Manim 渲 mp4，没装就在浏览器里逐帧导出（见下）。

> **来源与继承**：本插件（卡片 UI、预检、浏览器内渲染与双路导出）继承自 [snowowowo/dsh-manim-card](https://github.com/snowowowo/dsh-manim-card)（MIT）；渲染引擎来自核心包 [snowowowo/manim-live](https://github.com/snowowowo/manim-live)（MIT）。在继承的基础上，本仓库增加了围栏卡片（渲染在最终回答里）、播放速度与暂停/继续、并拍 / 整屏重画 / 残影三层干跑审计；导演与创作规则（仓库根 `references/manim-direction.md`）借鉴自 [siddhartha-yz/cs336-lecture-animation](https://github.com/siddhartha-yz/cs336-lecture-animation)。

![聊天流中的 Manim 动画卡片：标题行、画布，右侧三个按钮](./docs/shots/card-preview.png)

> 文档在仓库内 `docs/`（中英双语，VitePress）：安装 / 在聊天里用 / 配置面。

## 特点

- **卡片长在最终回答里**：一行标题、一块画布，右侧按钮——播放 / 暂停、播放速度、查看代码、导出视频（点开是两条路）。卡片由最终回答里的围栏触发，不随工作过程一起收起；播放完停在终态画面，不会自己重来。
- **播放随时可控**：播放中再点一下是暂停，再点从原处继续；每张卡顶栏都有播放速度档位（0.5×–2×），选过的档位会记住。
- **先预检，再呈现**：代码返回前先在真解释器里跑一遍，语法错、不支持的写法、并拍冲突（把有先后因果的动作并进同一个 `self.play`）、整屏重画（每步重建整套对象再 `FadeOut` 旧图 + `FadeIn` 新图，PPT 式翻页）与残影（同拍在重叠位置 `FadeOut` 旧图形又 `FadeIn` 新图形）当场回给模型、同一回合修正；预检通过后才允许把卡片围栏写进最终回答。
- **渲染不要求本机 Python**：执行在浏览器内完成，运行资源随插件分发。
- **播放有分寸**：只有刚生成的那张卡真播一遍；重新挂载与旧会话里的卡一律直接落终态。手动播放一键压过全部自动规则。
- **导出视频给两条路，谁都能导出**：本机装了 Manim 就交给 manim CLI 真渲成 mp4（1080p）；没装就退到浏览器里逐帧导出（把时间轴按帧出图再编码，webm / mp4 由浏览器定），帧率稳、不实时播。两行的二级菜单各有画质档位：本机默认高清 1080p60，Web 默认流畅 720p30（逐帧编码每提一档就得多等好几倍，想要更清楚的自己往上挑）。菜单里两行各自说明条件，缺什么一目了然；本机环境的逐项探测在插件详情页的配置面里。

## 安装

本仓库把插件放在 `dsh-manim-card/`（原仓库的 fork 副本并入本仓库）。先在插件目录打包：

```bash
cd dsh-manim-card
pnpm pack                       # 产出 dsh-manim-card-0.3.0.tgz
```

然后在宿主的插件管理里安装该 tarball；用 CLI 时指定 profile（例如 `web`）：

```bash
dsh plugin --profile web add ./dsh-manim-card-0.3.0.tgz
```

装完刷新宿主页面，「插件」页里出现 Manim Card，它的详情页里有本插件的配置面。首次渲染需要取一次运行资源（约 13 MB），之后离线可用。

## 用起来

在会话里说一句「用 Manim 画一个单位圆」，卡片会出现在最终回答里。更多细节见[在聊天里用](./docs/guide/usage.md)。

## 开发

技术栈、目录结构、开发流程与测试分工见[开发与调试](./docs/dev/index.md)。

```bash
pnpm install
pnpm build      # 产出 client.js
pnpm test       # 单测（不联网那一档）
pnpm docs       # 本地起文档站
```

## 许可

本项目依 **MIT** 授权，全文见 [LICENSE](./LICENSE)。

随包分发的运行资源与构建产物内联的第三方组件，各依其自身许可——清单见 [THIRD-PARTY.md](./THIRD-PARTY.md)。
