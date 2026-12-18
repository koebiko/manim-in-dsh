# 安装

## 前置条件

DeepSeek Harness 桌面版。运行资源（Python 运行时与公式字体）随插件分发，渲染不需要本机安装 Python 或其它依赖。唯一会用到本机的是**导出视频的本机渲染那一档**：它用本机安装的 `manim` 与 `ffmpeg`（缺了那一档置灰，不影响渲染，也不影响 Web导出的兜底档），逐项检查见[配置面](/guide/config#本机环境)。

## 安装

本插件在本仓库的 `dsh-manim-card/` 子目录里分发（fork 自 [snowowowo/dsh-manim-card](https://github.com/snowowowo/dsh-manim-card)）。先在插件目录打包，再在宿主的插件管理里安装这个 tarball；用 CLI 时指定 profile（例如 `web`）：

```bash
cd dsh-manim-card
pnpm pack
dsh plugin --profile web add ./dsh-manim-card-<版本>.tgz
```

装完刷新宿主页面，「插件」页里出现 Manim Card；打开它的详情页，包名与描述下方那一节是本插件的配置面。

## 联网

首次渲染需要把运行资源取进浏览器（约 13 MB），之后离线可用。代码用到随包之外的三方库（例如 `import pandas`）时，首次需要联网取一次，取到后缓存在本机。

## 卸载

按宿主的插件管理卸载。缓存目录 `~/.dsh/cache/manim-live/pyodide/` 在插件目录之外，卸载不会删除它；要回收空间就手动删掉这个目录。
