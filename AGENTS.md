# manim-in-desktop

聊天内嵌 Manim 动画卡片插件工程：插件在本仓库 `dsh-manim-card/`（继承自 `snowowowo/dsh-manim-card`），导演规范、金标样板与抽帧自审工具在 `references/`、`examples/`、`scripts/`。

## 动画创作规则（强制）

凡生成教学动画，先过两道闸：

**闸 0 · 该不该用 manim**：纯流程图/静态框图/管线/对比表 → **不用 manim**，直接给 SVG/Mermaid/HTML
或结构化文字。只有"连续变换/几何运动/高复杂度动态"才用 manim（判据见规范 §-1）。

**闸 1 · 用 manim 时**：
1. **先读 `references/manim-direction.md`**（导演规范：缓动、节拍、色彩绑定、黑底字号、图文就近、构图），再写代码。
2. 从 `references/patterns/` 选最接近的金标样板改，不要凭空拼。
3. **抽帧自审（硬门禁）**：`node scripts/preview.mjs <scene>.py --out preview-out`，
   用读图工具**逐张打开每个 PNG**，修掉重叠/出框/小字/白底，重跑直到干净。**没看过帧不许调 `manim_card`。**
4. 发送前过一遍规范 §7 checklist。

技术 API 约束以宿主的 manim-card 技能为准（本仓库规范只管"怎么导戏"，不重复 API 清单）。