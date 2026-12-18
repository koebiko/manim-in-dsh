// Host 半边（apply 组装）。根目录 index.js 仅 re-export 本模块。
// 六件事：① manim_card 工具——预检 Manim Python、登记代码、回一个最终回答用的围栏引用；
// ② 技能注册——把写法边界与 API 清单讲给模型听（不动手写代码，模型不知道边界在哪）；
// ③ KaTeX 静态资源路由——MathTex 在浏览器里渲染成 KaTeX HTML；
// ④ Pyodide 本体、按需取包、包缓存清单与预缓存——整块在 ./pyodide.js；静态资源那层在 ./assets.js；
// ⑤ 清包缓存、卡片记录读取路由（./cards.js）与导出支撑路由（./environment.js、./export.js）；
// ⑥ 全局配置（渲染引擎 web / ce）与依赖自检——配置面据此显示「Host 到底加载成功没有」。
//
// **核心包 `manim-live/node` 是动态导入的**：静态导入失败会让整个插件在加载期就消失
// （真机报障：软链安装没有 node_modules，页面只显示「已启用」但既无工具也无技能，且没有任何报错）。
// 现在依赖缺失时插件照常启动，工具回一条可读错误、`/health` 与配置面把原因摆出来。
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { HEALTH_ROUTE, KATEX_ROUTE } from '../routes.js'
import { assetRoute } from './assets.js'
import { createBeatAuditBridge, formatBeatConflicts } from './beat-audit.js'
import { createRedrawAuditBridge, formatRedraws } from './redraw-audit.js'
import { createGhostAuditBridge, formatOverlaps } from './ghost-audit.js'
import { cardRoute, createCardStore, fenceFor } from './cards.js'
import { configRoute, createConfigStore } from './config.js'
import { sendJson } from './http.js'
import { resolveCacheDir, resolveCardsDir, resolveConfigPath } from './paths.js'

export const name = 'manim-card';
export const inject = ['tools', 'systemPrompt', 'webServer'];

const PLUGIN_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const KATEX_DIR = join(PLUGIN_DIR, 'assets', 'katex');
// 全部路由的真源在 src/routes.js——Client 的 fetch 用同一个值，
// 改一边忘一边的 404 从根上堵死。
const KATEX_PATH = KATEX_ROUTE;
const SKILL_DIR = join(PLUGIN_DIR, 'skills', 'manim-card');

/** 核心包加载结果：成功时是 `manim-live/node`，失败时留住原始错误供 /health 与工具回显。 */
let core = null;
let coreError = null;
/** 依赖核心包的三块路由模块（核心缺失时保持 null，插件以降级模式工作）。 */
let pyodide = null;
let environment = null;
let exporter = null;
try {
  core = await import('manim-live/node');
} catch (error) {
  coreError = error;
  console.error('[manim-card] 核心包 manim-live 加载失败——插件以降级模式启动：', error);
}
if (core !== null) {
  try {
    [pyodide, environment, exporter] = await Promise.all([
      import('./pyodide.js'),
      import('./environment.js'),
      import('./export.js'),
    ]);
  } catch (error) {
    coreError = error;
    console.error('[manim-card] 路由模块加载失败：', error);
  }
}

const GUIDE = [
  '## Manim 动画（manim_card）使用规范',
  '',
  '用 manim_card 生成 Manim 动画：**工具调用只做预检与登记，不会在工作过程里显示卡片**；动画卡片由你写在最终回答里的围栏触发。',
  '1. 调用前先加载 manim-card 技能——可用 API、不支持项与替代、首选写法都在里面；不要凭记忆发明 API。',
  '2. python 优先写**完整的 Manim Python 文件**（from manim import * + class X(Scene): def construct(self):）；只写 construct 体也收，但完整文件是标准 Manim，读起来迁移起来都一致。',
  '3. 返回 ok:false 时，按 error 里的行号与提示改好**重新调用一次**——不要放弃，也不要让用户自己改代码；没拿到 ok:true 之前不要在最终回答里写围栏。',
  '4. 返回 ok:true 时，回执里有 `fence`（一个 ```manim 围栏，正文是 ref:<引用>）。**把 fence 原样放进最终回答**——单独成段、不要改写、不要包进别的代码块；卡片就长在最终回答的该位置。不要在最终回答里粘贴整段 Python，也不要用文字复述画面内容。',
  '5. **一张卡 = 一段独立动画**：要多个画面就多调用几次 manim_card，并把每个回执里的 fence 原样放进最终回答；连续讲解与旁白不在本工具的范围内。',
  '6. **修改同一段动画时复用 `scene`**：用同一个稳定标识（如 `scene: "unit-circle"`）再次调用，客户端会把旧版折叠、只展开最新版；换一段新动画就用新名字或不传 `scene`。不要为同一段动画堆一串卡片。',
  '7. **一拍一事（先因后果）**：`self.play(...)` 里的动画同时发生、同时结束；有先后因果的动作必须拆成两次 `self.play`。算法/流程动画里指针/游标/高亮「就位」单独一拍（可后接 `self.wait(0.1~0.2)`），下一拍才做比较结果、交换或移动。预检会拒收把「指针/高亮就位」和「交换/移入」并成一拍的写法（并拍冲突），按 error 拆拍后重新调用。',
  '8. **连续性，禁止整屏重画（PPT 式刷新）**：对象只建一次，状态变化只对变化的部分做动画——新增元素 `FadeIn`/`GrowFromCenter`/`Create`，邻居与已有对象 `animate.move_to` / `Transform` / `set_color`，分裂时保留原结点、只移动分出去的格与中位码、边线用 updater 或 `Transform` 跟随；不要每步按状态重建整套对象再 `FadeOut` 旧图 + `FadeIn` 新图。预检会拦「同一拍淡出画面主体（≥3 图元且占画面一半以上）同时淡入一批新建物体」与「清场后下一拍/下一步重建整屏」，返回「整屏重画」的 ok:false；要换完全不同的画面就另起一张卡。',
  '9. **重叠位置禁止交叉淡化（残影）**：同一拍里不要对重叠位置 `FadeOut` 旧图形、同时 `FadeIn`/`Create` 新图形——过渡中两套半透明图形叠在一起，暂停或截图就是残影。合并 / 变形保留原对象用 `animate.move_to` / `Transform` / `ReplacementTransform` 连续变成新形状（例：合并结点时父分界码 Text 下移、兄弟结点的框 Transform 成更宽的框）；确实要换对象就先单独一拍 `FadeOut` 旧物，下一拍再 `FadeIn` 新物。预检会拦重叠的图形交叉淡化（返回「残影」的 ok:false；纯 Text/MathTex 标签换字不算）。**一个结点画成一个外框**（多 key 用框内分隔线，别每个 key 一个描边 Rectangle 并排）。',
].join('\n');

/** 依赖自检：配置面据此显示「Host 半边加载成功 / 缺什么」。 */
function healthRoute() {
  return {
    kind: 'prefix',
    path: HEALTH_ROUTE,
    handler: async (_request, response) => {
      sendJson(response, 200, {
        ok: coreError === null,
        core: coreError === null ? 'ok' : (coreError instanceof Error ? coreError.message : String(coreError)),
      });
    },
  };
}

export function apply(ctx) {
  const cacheDir = resolveCacheDir(ctx);
  const configPath = resolveConfigPath(ctx);
  const config = createConfigStore(configPath);
  const cardsDir = resolveCardsDir(ctx);
  const cards = createCardStore(cardsDir);
  console.info(`[manim-card] 配置：${configPath}；Pyodide 包缓存：${cacheDir}；卡片记录：${cardsDir}`);

  // 配置、自检与卡片记录读取不依赖核心包，先挂上——依赖缺失时用户仍能打开配置面看到原因。
  ctx.effect(() => ctx.webServer.register(configRoute(config)), 'manim-card: config route');
  ctx.effect(() => ctx.webServer.register(healthRoute()), 'manim-card: health route');
  ctx.effect(() => ctx.webServer.register(cardRoute(cards)), 'manim-card: card route');

  // 预检工具：返回前先干跑一遍。不通过就当场把错误回给模型（同轮自我修正）；
  // 通过后把源码登记进卡片记录，回一个 fence；卡片由 Client 从最终回答里的围栏渲染。
  ctx.effect(function* () {
    yield ctx.tools.register({
      name: 'manim_card',
      description: '预检一段 Manim Python 并登记成动画卡片引用。工具调用本身不会在工作过程里显示卡片：返回 ok:true 时会带 fence（一个 ```manim 围栏，正文形如 ref:<引用>），你必须把 fence 原样单独成段放进最终回答，卡片才会显示在那里。python 优先写完整的 Manim Python 文件（from manim import * + class X(Scene): def construct(self):），只写 construct 体也收；写之前先加载 manim-card 技能。预检不通过返回 ok:false 与 error，按它修正后重新调用。预检还会检查节拍与连续性：同一个 self.play 里把有先后因果的动作（如指针/高亮就位与元素交换/移入）并成一拍，会以「并拍冲突」返回 ok:false；每步重建整套对象再 FadeOut 旧图 + FadeIn 新图（整屏刷新 / 整屏重画，PPT 式翻页）或清场后立刻重建整屏，会以「整屏重画」返回 ok:false；同一拍里在重叠位置 FadeOut 旧图形又 FadeIn/Create 新图形（过渡叠影 / 残影）会以「残影」返回 ok:false。',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['python'],
        properties: {
          python: { type: 'string', description: 'Manim Python 源码（完整 class 外壳，或只写 construct 体内的语句）' },
          scene: {
            type: 'string',
            description: '同一段动画的稳定标识（如 unit-circle）。修改已有动画时沿用同一个值，客户端会把旧版折叠、只展开最新版；新动画另起名字或省略。',
          },
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          required: ['ok', 'mode'],
          properties: {
            ok: { type: 'boolean' },
            mode: { type: 'string', description: '固定为 fence：卡片由最终回答里的围栏渲染' },
            error: { type: 'string' },
            ref: { type: 'string', description: '围栏引用的 32 位十六进制卡片 id' },
            fence: { type: 'string', description: '要原样放进最终回答的 ```manim 围栏' },
          },
        },
        render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
      },
      execute: async (args) => {
        const python = typeof args?.python === 'string' ? args.python : '';
        if (python.trim().length === 0) return { ok: false, mode: 'fence', error: 'python 不能为空' };
        if (core === null) {
          return {
            ok: false,
            mode: 'fence',
            error: `插件依赖缺失：核心包 manim-live 无法加载（${coreError instanceof Error ? coreError.message : String(coreError)}）。请在插件目录执行 pnpm install 后重启应用。`,
          };
        }
        // 干跑一遍：语法错、未定义名、manim-web 实测缺失的能力，当场回给模型自我修正。
        // 干跑桥包三层审计：① 节拍审计——同一个 self.play 里两簇不同来源的物体抢同一落点、
        // 原物又同拍离开，就是把「指针/高亮就位」和「交换/移入」并成了一拍；② 重画审计——
        // 整屏 FadeOut 旧主体 + FadeIn 新建主体（或清场后重建）是 PPT 翻页而非连续动画；
        // ③ 残影审计——同一拍在重叠位置 FadeOut 旧图形又 FadeIn/Create 新图形，过渡里新旧叠影。
        const audit = createBeatAuditBridge(core.createDryRunBridge());
        const redraw = createRedrawAuditBridge(audit.bridge);
        const ghost = createGhostAuditBridge(redraw.bridge);
        try {
          await core.runPython(python, ghost.bridge);
        } catch (error) {
          return { ok: false, mode: 'fence', error: error instanceof Error ? error.message : String(error) };
        }
        if (audit.conflicts.length > 0) {
          return { ok: false, mode: 'fence', error: formatBeatConflicts(audit.conflicts) };
        }
        if (redraw.redraws.length > 0) {
          return { ok: false, mode: 'fence', error: formatRedraws(redraw.redraws) };
        }
        if (ghost.overlaps.length > 0) {
          return { ok: false, mode: 'fence', error: formatOverlaps(ghost.overlaps) };
        }
        const scene = typeof args?.scene === 'string' && args.scene.trim().length > 0 ? args.scene.trim() : undefined;
        try {
          const record = cards.put(python, scene);
          return { ok: true, mode: 'fence', ref: record.ref, fence: fenceFor(record.ref) };
        } catch (error) {
          return { ok: false, mode: 'fence', error: `登记动画卡片失败：${error instanceof Error ? error.message : String(error)}` };
        }
      },
    });
  }, 'manim-card tools');

  // 领域技能 = 标准 SKILL.md 文件（读盘注册，改技能就是改 markdown，不动 Host 代码）。
  // 整份正文以内存字符串注册，不设 resourceBase——模型一次调用即拿到全部，无需再去读文件。
  ctx.effect(() => {
    const skills = ctx.get('skills');
    if (!skills) {
      console.error('[manim-card] skills 服务缺席——内嵌技能未注册，AI 将只能依赖工具描述');
      return;
    }
    const raw = readFileSync(join(SKILL_DIR, 'SKILL.md'), 'utf8');
    const frontmatter = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
    const descriptionLine = frontmatter?.[1]?.split(/\r?\n/).find((line) => line.startsWith('description:'));
    const description = descriptionLine ? descriptionLine.slice('description:'.length).trim() : 'manim_card 的写法边界与可用 API';
    const body = frontmatter ? frontmatter[2] : raw;
    skills.register({
      name: 'manim-card',
      description,
      whenToUse: '调用 manim_card 写 Manim 动画之前（必读）',
      source: 'runtime',
      content: body,
    });
    console.info('[manim-card] 技能 manim-card 已注册');
  }, 'manim-card: skill registration');

  // 常驻小指引：何时调用 + 代码口径。
  ctx.effect(
    () => ctx.systemPrompt.section({ name: 'manim-card:guide', order: 520, text: GUIDE }),
    'manim-card prompt section',
  );

  // KaTeX 静态资源（css + 字体）：MathTex 在浏览器里渲染要用（不依赖核心包）。
  ctx.effect(
    () => ctx.webServer.register(assetRoute(KATEX_DIR, KATEX_PATH)),
    'manim-card: katex assets route',
  );

  if (core === null || pyodide === null || environment === null || exporter === null) {
    console.error('[manim-card] 以降级模式运行：核心包或路由模块不可用，只注册工具 / 技能 / 配置 / 自检');
    return;
  }

  pyodide.installPyodideLoader(cacheDir);

  // Pyodide 本体与随包件由这里发给 Client；缺的包在这里按需取回并落进用户缓存目录。
  ctx.effect(
    () => ctx.webServer.register(pyodide.pyodideRoute(cacheDir)),
    'manim-card: pyodide assets route',
  );

  // 设置页那两条：包清单（哪些在本地）与预缓存（先取回来，之后离线可用）。
  ctx.effect(
    () => ctx.webServer.register(pyodide.packagesRoute(cacheDir)),
    'manim-card: packages route',
  );

  // 本机环境探测：配置面「本机环境」卡逐项取数（探测计划 + 单项结果）。
  ctx.effect(
    () => ctx.webServer.register(environment.environmentRoute()),
    'manim-card: environment route',
  );

  // 本机 CLI 导出：卡片导出按钮与 CE 模式的后端（就绪结论 / 真渲染 / 读回 mp4 / 定位）。
  ctx.effect(
    () => ctx.webServer.register(exporter.exportRoute()),
    'manim-card: export route',
  );

  // 清包缓存（验「首次取包」那条路要先把本机缓存清干净）。
  ctx.effect(
    () => ctx.webServer.register(pyodide.clearCacheRoute(cacheDir)),
    'manim-card: cache clear route',
  );
}
