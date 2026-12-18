# 它是什么

dsh-manim-card 给 DeepSeek Harness 加一张动画卡片：AI 在会话里写标准 Manim（Python）代码，聊天流中当场出现可播放、可查看代码、可导出视频的卡片。代码在浏览器内执行，渲染不需要本机安装 Python；导出视频给两条路——本机安装的 Manim（环境缺失时那一行置灰）与 Web导出（在浏览器里逐帧编码，谁都能用、不实时播）。

| 落点 | 内容 |
| --- | --- |
| 聊天流 | 动画卡片：手动播放、查看代码、导出视频（本机渲染 / Web导出，各自可选画质） |
| 工具 | `manim_card`：AI 提交一段 Manim Python，返回前先跑一遍预检 |
| 插件详情页 | 配置面：浏览器运行时状态、本机环境探测与本机库清单 |

渲染引擎与 Python 运行时由核心包 [manim-live](https://snowowowo.github.io/manim-live/) 提供，随本插件一起装好，不需要另外配置。
