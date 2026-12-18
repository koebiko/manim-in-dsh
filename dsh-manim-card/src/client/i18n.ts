/**
 * 本插件可见文案。宿主 locale 只维护中文（英文缺失时回退行为以实测为准），
 * 取词走 ctx.locale.bind(NS)，组件从 props 收 t。
 *
 * 页面上的**说明性长文案一律做成悬浮提示**（键名带 `Hint`）——页面本身只留控件，
 * 开发自己知道在干什么，不需要每次都被念一遍。
 */
export const NS = 'manimCard'

/** 宿主 locale.bind 返回的取词函数（宿主返回值未带类型，按用法声明）。 */
export type Translate = (key: string, params?: Record<string, string | number>) => string

export const DICT = {
  zh: {
    // 本插件那一块的读屏名（配置面外层 section 的 aria-label）。详情页上看得见的标题
    // 由宿主拿 package.json 的 dsh.meta.title 画，不走这里。
    sectionTitle: 'Manim卡片',

    // ---- 右侧卡片架（sidebar.right.pane.tab）----
    // 标签名用插件自己的英文短名（规范：不自起中文名）。
    tabTitle: 'manim-card',
    guideOpen: '打开卡片架',
    guideHint: '本会话的 Manim 动画按生成顺序垂直排列；点每一页的定位键可回到聊天里的原卡片。',
    shelfTitle: '本会话卡片',
    shelfCount: '{count} 页',
    shelfPage: '第 {current} / {total} 页',
    shelfNewCards: '{count} 张新卡片',
    shelfEmpty: '这个会话还没有 Manim 卡片。',
    shelfEmptyHint: '让 AI 用 manim_card 生成动画，它们会按生成顺序出现在这里。',
    shelfSlide: '第 {index} 页',
    shelfLocate: '在聊天中定位这张卡片',

    ok: '渲染完成',
    fail: '渲染失败',
    loadingPackages: '正在加载 {names}…',
    loadingPackagesHint:
      '这段代码用到了需要额外下载的库（{names}），正在下载。首次用到需要联网，下载后存在本机、之后断网也能用；下一次就不用等了。',

    cardLabel: 'Manim 动画',
    // 同一段动画的版本槽：旧版折叠成一行，最新版正常展开。
    superseded: '第 {version} 版 · 已被第 {latest} 版替换',
    showOldVersion: '展开旧版本',
    hideOldVersion: '收起旧版本',
    oldVersionTag: '旧版本',
    // 顶栏那个播放键：没在播 = ▶ 手动播放；正在播 = ⏸ 暂停；暂停中 = ▶ 继续。
    // 不用「重播」这个词——它暗示「必须播过才谈得上再播」，而中断过的卡一次都没播过。
    manualPlay: '手动播放',
    pausePlayback: '暂停播放',
    resumePlayback: '继续播放',
    // 播放速度菜单：每张卡顶栏上都有（不是设置页里的全局项）。
    playbackSpeedTitle: '播放速度（当前 {speed}）',
    speedSlow: '慢放，看清细节',
    speedNormal: '正常速度',
    speedFast: '快进',
    showCode: '查看代码',
    hideCode: '收起代码',
    copy: '复制代码',
    copied: '已复制',
    badCard: '卡片数据不完整（缺少 python 源码）',
    rejected: '代码未通过预检，未渲染',
    interrupted: '这次工具调用被中断了',
    interruptedHint:
      '这次 manim_card 没跑完就被宿主收尾了（常见于回合被停止），所以卡片不替你自动渲染——代码本身是完整的，想看就点播放。',

    // ---- 最终回答里的围栏卡片（conversation.chat.markdown.fence）----
    fenceLoading: '正在读取动画代码…',
    fenceMalformed: '动画卡片引用格式不对（围栏正文应为 ref:<32位十六进制>）。',
    fenceMissing: '找不到这段动画的代码：它可能来自别的机器，或本机卡片记录已被清理。',
    fenceFailed: '读取动画代码失败：{error}',

    // ---- 卡片：导出视频（两条路：本机 manim CLI 渲 mp4 / 核心包逐帧导出）----
    // 导出键点开是一个两行菜单：本机渲染（没装环境就灰着）+ Web导出。
    // 两行都带二级菜单（画质档位），所以行尾是 › 而不是一个直接开跑的动作。
    // 灰着的那行也要说得出为什么——所以每行都带一句说明，它同时充当「这行会做什么」与「为什么不能用」。
    exportVideo: '导出视频',
    exportLocalTitle: '本机渲染',
    exportLocalChecking: '正在检查本机环境…',
    exportLocalMissing: '缺 {missing}（到「插件」页本插件的配置里看）',
    exportLocalUnknown: '本机环境暂时检查不了',
    exportWebTitle: 'Web导出',
    exportWebProbing: '正在检查编码能力…',
    exportWebUnsupported: '这台浏览器没有可用的编码器',
    exportWebBusy: '正在逐帧导出…',
    exportWebBusyNote: '正在导出：{note}',
    exportWebDone: '已导出 {name}，存在「下载」文件夹。',
    exportBusy: '正在用本机 Manim 渲染并导出…要真跑一遍，可能得等一会儿',
    // 二级菜单里的画质档位。两条路各一套名字：本机那条的档由 manim 的 -q 定，
    // Web 那条能到 1080p60 就到顶（再往上只是更久）。第一句是档位本身，第二句是代价。
    qualityLocalDraft: '草稿 480p · 15fps',
    qualityLocalDraftWhy: '最快，看结构、对时间用',
    qualityLocalStandard: '标准 720p · 30fps',
    qualityLocalStandardWhy: '分享够用，比高清快不少',
    qualityLocalHigh: '高清 1080p · 60fps',
    qualityLocalHighWhy: '和卡片上看到的一样，最慢',
    qualityLocalUltra: '超清 1440p · 60fps',
    qualityLocalUltraWhy: '更细，但渲染明显更久',
    qualityWebSmooth: '流畅 720p · 30fps',
    qualityWebSmoothWhy: '最快：720p、30 帧，讲个大概不用等',
    qualityWebStandard: '标准 1080p · 30fps',
    qualityWebStandardWhy: '画面不降级，只少一半帧',
    qualityWebHigh: '高清 1080p · 60fps',
    qualityWebHighWhy: '最顺滑，也最慢',
    exportDone: '已导出到 {path}',
    exportFailed: '导出失败：{error}',
    revealHint: '在文件夹中显示',
    revealFailed: '打不开文件夹：{error}',
    exportGone: '上次导出的文件已经不在了（可能被移走或删掉）：{path}',

    // ---- 配置面：分组标签 ----
    // 分组标签只在卡片外面用来分组（卡片里各有自己的标题）。
    envGroup: '环境',

    // ---- 配置面：渲染引擎 ----
    engineGroup: '渲染引擎',
    engineTitle: '用哪种方式渲染',
    engineWeb: '浏览器内渲染（默认）',
    engineWebWhy: 'manim-web 在卡片里即时播放；不依赖本机环境，但字体与几何细节和 Manim CE 有差异。',
    engineCe: '本机 Manim 渲染',
    engineCeWhy: '用你电脑上的 manim CLI 渲成 mp4 再播放，画面与 CE 一致；首次需要等渲染。',
    engineCeNotReady: '本机环境未就绪：缺 {missing}',
    engineCeChecking: '正在检查本机环境…',
    engineSaving: '正在保存…',
    engineSaveFailed: '保存失败：{error}',
    engineHealthFailed: 'Host 对面没加载起来：{error}',
    engineHealthHint: '插件依赖缺失时 Host 半边会以降级模式启动；按上面的错误在插件目录执行 pnpm install 后重启应用。',
    // 卡片头部那颗引擎开关：显示的是当前引擎，点一下切到另一个（与配置面同一份全局设置）。
    engineWebShort: 'Web',
    engineCeShort: 'CE',
    engineToCe: '切换到本机 Manim 渲染（CE）',
    engineToWeb: '切换到浏览器内渲染（Web）',
    engineSwitchBlocked: '本机环境未就绪，暂不能切到 CE——到「插件」页本插件的配置里看缺什么',
    engineLoading: '正在读取渲染引擎…',
    ceRenderingStill: '正在渲染终帧…',
    ceRenderingVideo: '正在用本机 Manim 渲染动画…',
    ceRenderingHint: 'CE 模式会真跑一遍 manim：先出终帧图，点播放再渲整段 mp4。',
    cePlay: '用本机 Manim 渲染并播放动画',
    ceFailed: '本机渲染失败：{error}',
    // 环境没备齐时（本机没装 CE），要说清缺什么、去哪儿补——只说「渲染失败」会把人引去改代码。
    ceMissing: '缺 {missing}——到「插件」页本插件的配置里补齐，或改回浏览器渲染',

    // ---- 配置面：本机环境（导出视频的条件）----
    // 探测项的标题与「为什么看它」按 id 查（见 plugin-config.tsx 的 ENV_COPY）；
    // 这些命令都读本机 —— 桥里的 Pyodide 是 WebAssembly，跟本机的 Manim 完全是两套东西。
    // 分组标签（只在卡片外面用来分组）与卡片标题分开：外面是「环境」，卡片里才是「本机环境」
    envTitle: '本机环境',
    envReady: '{ready} / {total} 就绪',
    envRerun: '重新检测',
    envRerunHint: '再检查一遍。其中 Manim 那一项比较慢（要把它本身跑起来），可能要十几秒。',
    envProbing: '正在检测…',
    envPlanFailed: '拿不到检测计划：{message}',
    envMissing: '未安装',
    envError: '出错',
    envFoundAt: '找到的位置：{path}',
    envRan: '实际跑的命令：{command}',
    envPython3: 'Python 3',
    envPython3Why: 'Manim 是 Python 写的；导出时要拿你电脑上的 Python 去跑它。',
    envManim: 'Manim CLI',
    envManimWhy: 'manim 这个命令本身能不能跑 —— 本机渲染与导出的入口。',
    envManimModule: 'manim 库',
    envManimModuleWhy: 'manim 命令所用的那个 Python 里，到底装没装 manim 库。命令能用、库里没有——这种情况真的存在（比如命令是软链到某个 venv 的），所以跟上面一项分开看；探测会跟着 manim 命令找到它真正的解释器。',
    envFfmpeg: 'FFmpeg',
    envFfmpegWhy: 'Manim 出视频（mp4 / gif）要靠它；缺了只能出一张张静态图片。',
    envLatex: 'LaTeX',
    envLatexWhy: 'MathTex / Tex 用它排版公式；缺了这些写法会直接报错。',
    envDvisvgm: 'dvisvgm',
    envDvisvgmWhy: 'LaTeX 转 SVG 的那一步 —— Manim 渲染公式的第二半。',

    // ---- 配置面：浏览器运行时 / 卡片的环境提示 ----
    // 这一侧说的是**渲染**的条件，全在浏览器里发生，Host 问不到，所以数据取自当前页面。
    // 词一律用日常说法：不出现 Pyodide、WASM 这类底层名词。
    rtTitle: '浏览器运行时',
    rtRuntime: 'Python 运行时',
    rtKatex: '公式样式',
    rtWebgl: 'WebGL',
    rtWasm: 'WebAssembly',
    rtYes: '可用',
    rtNo: '不可用',
    rtReady: '就绪',
    rtIdle: '未加载',
    rtLoading: '加载中',
    rtError: '失败',
    rtLoaded: '已加载',
    rtUnconfigured: '未配置',
    rtHints: '{count} 项待处理',
    rtAllReady: '各项就绪',
    rtNoLoader: '加载器还没装上（本页还没人用过渲染器）',
    rtIndexWhy: '取数地址：{url}',
    rtKatexWhy: '没有配置公式样式的地址，公式会以无样式形态渲染。',
    rtKatexAt: '取数地址：{url}',
    rtWebglWhy: 'WebGL 是画面本身的出口；没有它，卡片渲染不出任何东西。',
    rtWasmWhy: 'WebAssembly 是 Python 解释器的运行基础；没有它，所有渲染都起不来。',

    // 卡片底部：渲染失败、且环境里确有挡住渲染的硬伤时，补一句解释
    renderEnvBlocked: '这台机器上还有条件没满足，可能正是它渲染不出来的原因：',

    // ---- 配置面：Python 库（第三方库按需缓存） ----
    // 分组标签用 pkgTitle；卡片标题另有其名（pkgCardTitle / pkgAddTitle）
    // 用词一律「缓存」不用「下载」：这些包本来就是运行时联网取的，这里做的是「提前存到本机」，
    // 说「缓存」跟「之后断网也能用」是同一件事。
    pkgTitle: 'Python 库',
    pkgCardTitle: '已缓存的库',
    pkgCountsShort: '{cached} 个 · {bytes}',
    pkgRefresh: '刷新',
    pkgRefreshHint: '再看一次：哪些库已经在本机、各占多大。',
    pkgBundled: '内置',
    // 库行前面那个状态点的读屏名（内置那档复用 pkgBundled）
    pkgStateCached: '已缓存',
    pkgStateAbsent: '未缓存',
    pkgFailed: '读不到库列表：{message}',
    pkgCache: '缓存',
    pkgCacheHint: '缓存在本机（会把它用到的其他库一起缓存），之后断网也能用。',
    pkgFetchingNote: '正在缓存 {name}…（{done}/{total}）',
    pkgFetched: '已缓存 {count} 个库',
    pkgFetchFailed: '缓存 {name} 失败：{error}',
    pkgNothingToFetch: '{name} 已经在本机了',
    pkgUnknown: '找不到这个库：{name}',
    pkgClear: '删除',
    pkgClearHint: '从本机删掉它（下次用到会重新联网缓存一次）。自带的几个不占这份空间，不受影响。',
    pkgCleared: '已删除 {name}',
    pkgClearFailed: '删除 {name} 失败：{error}',
    pkgAddTitle: '缓存其他库',
    pkgAddHint: '写上库的名字就行；输入时会有提示，按 Tab 或 → 采纳。',
    pkgManual: '库名，如 pandas',
    pkgManualLabel: '库名',
  },
}
