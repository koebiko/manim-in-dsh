# Manim 导演规范（manim-direction）

借鉴自 [cs336-lecture-animation](https://github.com/siddhartha-yz/cs336-lecture-animation) `studio/` 的
VISUAL_CONSTITUTION v4 与 AGENTS.md 硬门禁（理念与判据），按聊天卡片场景（5–20 秒、manim-live 浏览器引擎）重写。
原仓库是长视频流水线；这里保留它的**美学与纪律**，砍掉片幕/配音/字幕等长片设施。

## -1. 先判断：该不该用 manim（p3 教训）

**manim 只留给"连续变换 / 几何运动 / 高复杂度动态"**——极限趋近、曲线生长、向量伸缩、
矩阵分块扫描、3D 曲面、物理运动这类**帧与帧之间有连续数学关系**的内容。

**纯流程图 / 静态框图 / 管线示意 / 对比表格不要用 manim**（如"Q·K 输入 → QK^T → softmax →
P 重量化 → PV"这种方框+箭头）。它们是静态结构，用 manim 既慢又呆板，直接给：
- 聊天里一张 **SVG / Mermaid / HTML 图**（宿主原生渲染，清晰、可缩放、零渲染等待），或
- 一段结构化文字 + 表格。

判据一句话：**"去掉时间轴，这张图还成立吗？"成立 → 不是 manim 的活。**
只有"随时间演化才是信息本体"时才用 manim。

## 0. 呆板的三个病根（先诊断再开药）

1. **线性速率**：所有 `play` 默认 `linear` → 机器人匀速。除匀速物理运动外一律换缓动。
2. **没有节拍**：动作一个接一个不留气口 → 观众来不及读。beat 之间必须 `self.wait()`。
3. **一锅端入场**：所有物体同时 `Create` → 没有视觉引导。用 `LaggedStart` 分批、按叙事顺序。

## 1. 美学宪法（ adapted from True 3B1B v4）

- **活着的数学电影，不是配解说的 PPT**：让几何对象自己在空间里变换（曲线生长、向量伸缩、
  割线旋成切线），文字只 whisper——单行公式 + ≤8 字的短锚点。禁止标题横幅、底部总结条、
  "第一步/接下来" 之类的 bumper。
- **黑丝绒舞台 + 发光色板**：背景纯黑，物体用高饱和发光色。语义色绑定全片一致：

  | 角色 | cs336 原色 | Manim 常量（几何 & 公式都用它） |
  |---|---|---|
  | 主曲线/主角对象 | cyan #19B5FE | `TEAL_C` |
  | 关键量/结果 | gold #FFD43B | `GOLD_C` |
  | 辅助/第二对象 | emerald #2EC492 | `GREEN_C` |
  | 变化量/动点 | coral #E84C5C | `RED_C` |
  | 强调/第三对象 | violet #B87BFF | `PURPLE_B` |
  | 坐标轴/底噪 | — | `GRAY_D` |

- **色彩绑定**：几何里是金色的量，公式里同一个符号也必须金色。观众靠颜色把公式和图形缝起来。
- **⚠️ MathTex 着色硬红线（实测事故）**：**严禁 `\textcolor{...}` / `\color{...}` LaTeX 命令**——
  manim-live 的 KaTeX 管线会让**整条公式渲染为空**（不是变色，是消失）。正确做法：
  - 整条一色：`MathTex(r"f'(x_0)=2", color=GOLD_C)`；
  - 一条多色（符号绑定）：拆段 + 逐段 `set_color`——
    `eq = MathTex('S','=','Q','K^T'); eq[0].set_color(TEAL_C); eq[2].set_color(GOLD_C)`（已实测各色正常）。
  - 创建后 `.set_color(X)` 整体改色也可。公式颜色一律走 `color=` / `set_color`，不走 LaTeX。
- **公式锚定活几何**：公式不许孤零零漂在空屏上；旁边必须有正在动的图形对应它的每个符号。
- **一个时刻一个主角**：1 个 hero 对象 + 1 条焦点公式。画面填充 60–80%，留呼吸空间。
  下一拍开始前，上一拍的次要元素该淡出就淡出。

### 1a. 黑底与字号（硬规则，p4 教训）

- **背景必须纯黑，不许白底。** 根因：manim-live 的画布恒透明（`backgroundOpacity:0`），
  宿主浅色主题从画布后面透出来 = 白底。**注意：Python 侧改不了背景**——shim 不暴露
  `self.camera` / `config` / `background_color`（写了会报错，别浪费回合）。这是**插件/宿主层**的活：
  1. **插件建场景后置不透明黑底**（可移植，任何宿主都黑）：`scene.backgroundColor="#000000";
     scene.backgroundOpacity=1`（scene 由 `surface.collect()` 返回，已实测角像素 alpha=255）。
  2. 或宿主侧给舞台黑底：插件 CSS `.mr-stage{background:#000}`，或宿主切深色主题。
  写 Python 时**默认舞台已是黑底**来选色（发光色板）；抽帧工具 `scripts/preview.mjs` 已合成黑底。
- **字号下限**（卡片画布约 1280×720，太小看不清）：
  - 公式 `MathTex` ≥ **40**（焦点公式 44–48）；
  - 中文锚点 / 标签 `Text` ≥ **30**（标题级 36–40）；
  - 坐标轴刻度 / 次级注释 ≥ **26**。
  低于下限的字宁可删掉也别硬塞。**同屏文字总量 ≤ 60 字**（公式除外）——字多必小，小必看不清。
- **发光色在黑底上才成立**：白底会把 `TEAL_C`/`GOLD_C` 冲成淡色（用户截图的"发白"正是此因）。
  黑底 + 高饱和色 = 对比度达标。禁止在黑底上用 `GRAY_A`/`WHITE` 以外的高亮灰做正文。

## 2. 运动法则（反呆板核心）

- **缓动默认 `smooth`**。按语义选速率（只允许清单内的名字，lambda 会被预检拒）：
  - 入场带位移：`running_start`（先快后稳，有"落定"感）
  - 退场：`rush_into`（加速离开，不拖泥带水）
  - 极限/趋近：`smooth` 或 `lingering`（末端减速 = "逼近"的数学直觉）
  - 匀速物理运动（绕行、扫描、旋转）：才用 `linear`
  - 强调弹一下：`there_and_back` / `wiggle`
- **时长预算**：入场 0.6–1.2s；主角变换 1.5–3s；`Write` ≤2.5s 且必须写完（禁止半截停顿）。
  **引擎硬上限：单段 play 封顶 3s**——长过程拆成多段，别写 run_time=8。
- **分批入场**：`LaggedStart(..., lag_ratio=0.2~0.35, run_time=…)`，按叙事顺序排物体，
  不要 `self.play(Create(a), Create(b), Create(c))` 一锅端。
- **连续性优先**：相关对象之间用 `Transform` / `ReplacementTransform` / `FadeTransform`，
  不要"淡出旧的+淡入新的"——变形本身就在讲故事（割线**变成**切线 = 极限的可视化）。

## 3. 节拍结构（每张卡 4 拍）

```
setup（建舞台）→ develop（核心变换）→ payoff（结论公式）→ hold（定格消化）
```

- beat 之间 `self.wait(0.4~0.8)`；payoff 之后 **≥1s** 终态定格。
- 提问式内容：问题呈现后留 **3s** 静默 hold（cs336 的 question-hold 金标），再给答案。
- 总时长 8–20s。超过 20s 拆成多张卡（一段程序 = 一张卡）。

## 4. 公式接力（phaseSwap 纪律）

同一位置换公式：**旧的完全退场，新的才进场**，零重叠。
- 首选 `Transform(old, new)` / `ReplacementTransform`（符号对位变形）。
- 或 `self.play(FadeOut(old)); self.play(Write(new))` 串行。
- 禁止两个公式同位置同时可见；禁止 copy 未排版完的 MathTex 做残影（KaTeX 异步，见技能红线）。

## 5. 强调与静止

- 强调用 `Flash(obj, color=…)` / `Circumscribe`；**禁 `Indicate`**（剥填充/染残渣，实测事故）。
- **静止帧必须真静止**（cs336 零 shimmer 门禁）：定格前 `clear_updaters()` 清掉所有更新器
  （manim-live 桥的 `remove_updater()` 要显式传函数，无参调用会被拒——实测事故）；
  禁止待机相机呼吸/环境旋转；阅读帧上不许有任何东西在抖。

## 6. 构图红线

- 物体留在安全区（画面四边留 ≥8% 边距）；标签 `next_to(..., buff≥0.25)` 或手算坐标，零重叠。
- MathTex 定位用 `move_to(绝对坐标)`（`to_edge` 会拿 NaN 包围盒把公式挪出画框，实测事故）。
- 中文锚点用 `Text`，公式用 `MathTex`（中文进 MathTex 一个字都不显示）。
- 同屏公式 ≤2 条、短锚点 ≤3 个。

### 6a. 图文就近（p2 教训：左动画右文字隔太远）

- **解释文字必须贴着它解释的对象**，不许"左边一大块动画 + 右边一大段文字"隔空对望。
  观众视线来回扫 = 认知负担。规则：
  - 标注用 `next_to(对象, 方向, buff=0.2~0.35)` 或 `Brace`/`Arrow` 指向对象，**不另开文字面板**。
  - 确需说明区时，放在**焦点对象正下方/正上方 ≤1.5 世界单位**内，且随节拍**逐条浮现**
    （讲到哪条亮哪条），不要一次性堆满一大段。
  - 同一时刻"正在动的对象"和"正在读的文字"距离 ≤ 画面宽度的 1/3。
- **循环 / 分块扫描的可视化**（别用"远处文字播报 i=3,j=3"）：参考
  [gpu-kernels-explained](https://github.com/BrendanJamesLynskey/gpu-kernels-explained)
  的 FlashAttention/GEMM _tile loop_ 做法——
  - **让"块"自己动**：当前 K/V 块从 HBM 矩阵**高亮→飞入** SRAM 工作区，S 得分块在片上逐格点亮，
    O 块累加后写回。循环索引做成**贴在移动块上的小徽章**（`i`/`j`），不是远处面板里的播报。
  - **扫描行/列高亮带**：当前处理的行/列用半透明色带罩住，随循环推进，观众一眼看到"走到哪了"。
  - **IO 字节计数器**就地累加（FlashAttention 的 payoff 是 HBM 读写量 ∝ N·d vs N²），
    数字放在被比较的对象旁边，用 `ChangingDecimal`/`DecimalNumber` 随块推进。
  - 因果掩码：未来 K 块整块置灰 + 跳过动画（灰块淡出/划掉），对角块再逐元素 mask——
    用**空间状态**表达"跳过"，不用文字说"skip"。

## 7. 发送前 checklist（我们的 check 门禁）

- [ ] 每个 play 都有显式 rate_func（匀速物理除外，也要写明 linear 的理由）
- [ ] ≥2 处 self.wait 气口；payoff 后 ≥1s 定格
- [ ] 色彩绑定：公式符号颜色 = 几何对象颜色
- [ ] 一个时刻一个主角；没有标题栏/总结条
- [ ] 同位置公式接力零重叠； updater 在定格前清干净
- [ ] 总时长 8–20s；单段 play ≤3s
- [ ] 引擎红线过一遍（manim-card 技能：Indicate/MathTex copy/to_edge/3D 需 ThreeDScene…）
- [ ] **黑底**（场景不透明黑 or 舞台黑底）；字号达下限（公式≥40 / 中文≥30 / 刻度≥26）
- [ ] **图文就近**：解释贴着对象，无"左动画右远文字"；循环用块运动/高亮带表达
- [ ] **已跑抽帧自审**（见 §7a），逐帧看过、修掉重叠/出框/小字后才发

### 7a. 抽帧自审门禁（p1 教训：输出重叠，必须看图）

**checklist 挡不住"文字重叠/出框"这类像素级问题——必须真的看到帧。** cs336 的 preview 门禁
现已可用（同一 manim-live 引擎，像素与卡片一致）：

```bash
node scripts/preview.mjs <scene>.py --out preview-out
# 产出 preview-out/frame-XX-t<秒>.png + manifest.json（duration / segments / 帧路径）
```

- 工具把代码收集成时间轴，**按拍边界 + 均匀混合抽帧**，合成到黑底。
- **用读图工具逐张打开每个 PNG**，检查：文字/公式重叠、出框、字号过小、对比度、构图失衡、
  半截 Write。发现任何一项 → 改代码 → 重跑 preview → 再看，直到干净。
- **这一步是硬门禁，不是可选**：没抽帧看过就调 `manim_card` = 把重叠直接甩给用户。
- 迁移 Codex MCP Apps 后，把同一抽帧逻辑包成"返回帧图给模型"的工具，闭环不变。

## 8. 金标样板

`references/patterns/derivative_tangent.py` —— 导数几何意义（割线→切线），
完整演示：缓动、LaggedStart、色彩绑定、公式接力、question-hold、终态定格。
写同类题材先照它改。