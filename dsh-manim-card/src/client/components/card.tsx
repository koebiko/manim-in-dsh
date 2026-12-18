// 聊天卡片：AI 写出 Manim Python → 卡片挂着不拆，由渲染调度器（render-queue.ts）决定
// 「什么时候轮到它跑」「按什么顺序跑」「画布攒到几张该收」。
//
// 两条曾经的误解都会直接变成事故，写在这儿免得再踩：
//
//   1) 「聊天流是虚拟滚动的、滚出即卸载」——**是错的**。宿主的 `ChatNodeList` 是
//      `entries.map(...)` 全量渲染，宿主文档也写着 "The transcript itself remains fully
//      mounted"（被虚拟化的是右侧那条 Turn 导航条，不是正文）。行一直是挂着的，
//      所以「拆画布」从头到尾都是我们自己干的。
//   2) 于是「滚出视口就 dispose」纯属自伤：滚回来要重跑一遍 Python，屏幕上先空一块、
//      再重画——用户看到的就是「一滚动它就又播一遍」。现在**滚出视口不拆**，
//      画布只在两种情况下没：卡片真卸载，或调度器按上限淘汰（超编时收离阅读位置最远的）。
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { CircleCheck, CircleX, CodeXml, Download, History, Pause, Play, TriangleAlert } from 'lucide-react'
import { browserVideo, type Surface } from 'manim-live'
import type { ManimCardData } from '../definition'
import type { Translate } from '../i18n'
import { manimRenderer } from '../renderer'
import { loadExportReadiness, requestExport, requestStill, revealExport, type ExportReadiness, type ExportResult } from '../export'
import { exportFileUrl, loadRenderer, subscribeRenderer, type Renderer } from '../engine'
import {
  LOCAL_QUALITIES,
  WEB_QUALITIES,
  localQualityOf,
  webQualityOf,
  type LocalQualityId,
  type WebQualityId,
} from '../export-quality'
import { PLAYBACK_SPEEDS, playbackSpeedOf, speedLabel, type PlaybackSpeed } from '../playback-speed'
import { missingLabels, renderBlockHints } from '../runtime-status'
import { loadExportQuality, loadExports, loadPlaybackSpeed, rememberExport, rememberExportQuality, rememberPlaybackSpeed } from '../storage'
import { renderQueue, type RenderQueue } from '../render-queue'
import { registerSceneVersion, sceneVersionInfo, subscribeSceneVersions, type SceneVersionInfo } from '../scene-versions'
import { registerShelfCard } from '../shelf'
import { rememberFinalFrame } from '../final-frames'
import { CodeView } from './code-view'
import { MenuButton, type MenuRow } from './menu'
import { Tip } from './tip'

export interface CardResult {
  ok: boolean
  text: string
}

/**
 * CE 导出是重活（真跑 manim），全页一次只跑一张：切换引擎时几十张卡同时入队会打爆 CPU。
 * 这里只是一条模块级串行链；真正「谁先跑」由下面的可见性门槛决定。
 */
let ceChain: Promise<unknown> = Promise.resolve()
function enqueueCe<T>(task: () => Promise<T>): Promise<T> {
  const run = ceChain.then(task, task)
  ceChain = run.then(() => undefined, () => undefined)
  return run
}

/**
 * 底部状态栏的一行：图标 + 内容。
 *
 * 为什么状态都收在底部：顶栏是「这张卡是什么」——标签与动作键，高度要稳；
 * 而「现在怎么样了」是随时在变的一层，长在顶栏会把标签挤掉、还让视线往上跑。
 * 于是**顶栏只留标签与按钮**，渲染成功不吭声（画面本身就是回执），
 * 只有出错（渲染失败、调用被中断）才在底部出一条。
 *
 * warn 是给「这次调用被中断」那类：不是代码错，但也不该当作什么都没发生。
 */
export function FootRow({ tone, role, className, children }: { tone: 'ok' | 'error' | 'busy' | 'warn'; role?: 'status' | 'alert'; className?: string; children: ReactNode }) {
  const icon = tone === 'busy'
    ? <span className="mr-spinner" aria-hidden="true" />
    : tone === 'ok'
      ? <CircleCheck size={14} strokeWidth={1.8} aria-hidden="true" />
      : tone === 'warn'
        ? <TriangleAlert size={14} strokeWidth={1.8} aria-hidden="true" />
        : <CircleX size={14} strokeWidth={1.8} aria-hidden="true" />
  return (
    <div className={className === undefined ? `mr-chatcard-footrow is-${tone}` : `mr-chatcard-footrow is-${tone} ${className}`} role={role}>
      {icon}
      {children}
    </div>
  )
}

/**
 * 「这张卡在本页的自动播机会已经用掉了」。
 *
 * 为什么是模块级的：卡片滚出视口会被调度器淘汰画布、回来要重跑，组件里的状态活不过那一趟；
 * 而这条账要跨挂载——不然回来又是一条好汉、从头再播一遍。
 *
 * 为什么只记在内存、不落 localStorage：这是「这一页看过没有」。刷新之后画布本来就没了，
 * 重来一次自然重算（也符合直觉）；落盘反而会让这张卡在之后的每一天都永远是静默的。
 */
const spent = new Set<string>()

/**
 * 这一趟该「放动画」还是「直接落末帧」——整条播放规则就这一个函数。
 *
 * 自动那趟值得放的条件：**这张卡是刚生成出来的（`live`）、这一页还没放过它、而且它是本批的代表**。
 * 其余一律落末帧——重挂、滚回来、以及打开老会话时回填的整屏卡：
 * 老会话里几十张卡各播一遍，谁也等不起，而且那些画面用户早就看过了。
 *
 * 用户按下手动播放**压过全部自动规则**：
 * - 手动播放 → 一定真播。包括那张「预算已经用掉」的、老会话的、以及极速档下的——
 *   点下去就是「我要看这一段」。它**同样压过「本批只由代表播」**：那条是跨卡的省算力规则，
 *   拿它把用户按下的键按回去，等于按了个寂寞（非代表那张按下去只会跳到终态）。
 *
 * `batchTail`（本批是不是由它代表真播）不在这里判：那是**跨卡**的事（同一个 step 里谁最后到），
 * 由调度器判好了传进来，见 render-queue 的 `isBatchTail`。
 *
 * 抽成纯函数是为了能被单测钉住：这是产品规则，不该埋在 effect 里靠跑界面验证。
 */
export function decidePlay(input: {
  live: boolean
  spent: boolean
  manual: boolean
  fast: boolean
  /** 这一批（同一个 step）里由它代表真播。 */
  batchTail: boolean
}): boolean {
  if (input.manual) return true
  if (input.fast) return false
  if (input.spent) return false
  return input.live && input.batchTail
}

/**
 * 把导出产物交给浏览器落盘（「下载」文件夹）。核心包那条只回 Blob，磁盘路径由浏览器决定，
 * 所以这一档没有「在文件夹中显示」——那需要一条真实路径。
 */
function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  // 立刻 revoke 会让部分浏览器把下载掐断；等它落地再回收。
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/**
 * 画质档位的文案。为什么逐档写死、不做「键名拼接」：i18n 的回归网只认源码里**字面量**的
 * 取词（见 i18n.test.ts），拼出来的键漏了字典也查不出来——它只会在真机上变成一行空白。
 * 档位一共七档，写出来更稳。
 */
const localQualityCopy = (t: Translate): Record<LocalQualityId, { title: string; detail: string }> => ({
  l: { title: t('qualityLocalDraft'), detail: t('qualityLocalDraftWhy') },
  m: { title: t('qualityLocalStandard'), detail: t('qualityLocalStandardWhy') },
  h: { title: t('qualityLocalHigh'), detail: t('qualityLocalHighWhy') },
  p: { title: t('qualityLocalUltra'), detail: t('qualityLocalUltraWhy') },
})

const webQualityCopy = (t: Translate): Record<WebQualityId, { title: string; detail: string }> => ({
  smooth: { title: t('qualityWebSmooth'), detail: t('qualityWebSmoothWhy') },
  standard: { title: t('qualityWebStandard'), detail: t('qualityWebStandardWhy') },
  high: { title: t('qualityWebHigh'), detail: t('qualityWebHighWhy') },
})

/**
 * 渲染卡片：聊天流里的一张 Manim 卡（画布 + 手动播放 + 查看代码 + 导出）——
 * 「重播 / 查看代码 / 复制」这些能力都在同一处，不会再各改各的。
 *
 * - `label`  顶栏标签，缺省「Manim 动画」。
 * - `onResult` 一次渲染结束的回调（成功失败都调）。
 * - `autoStart` 不理会视口、挂载即渲染。聊天流靠 IntersectionObserver 保证「只有可见的那几张
 *   在跑」，不摆观察者的调用方则显式关掉视口门控。
 * - `fast` 极速：不等 run_time / wait，直接落终态。
 */
export function ManimCard({ data, t, label, onResult, autoStart, fast, queue, shelf = false, actions }: {
  data: ManimCardData
  t: Translate
  label?: string
  onResult?: (result: CardResult) => void
  autoStart?: boolean
  fast?: boolean
  /** 渲染调度器；缺省是全页那一条（聊天流）。卡片架传自己的一条，免得和聊天卡抢同一个槽位。 */
  queue?: RenderQueue
  /**
   * 挂在右侧卡片架里。两件事跟着变：
   * - **不登记回卡片架**——否则架子里的卡会自己登记自己，卸载时还会把聊天卡那一条删掉；
   * - **不参与版本槽**——架子已经只留每个 scene 的最新版，不必再折叠一次。
   */
  shelf?: boolean
  /** 头部的额外动作键（卡片架用它放「在聊天中定位」）。 */
  actions?: ReactNode
}) {
  /** 这一张卡用哪条调度线：聊天流共用全页那一条，架子每条自己有。 */
  const lane = queue ?? renderQueue
  const stageRef = useRef<HTMLDivElement>(null)
  /** CE 模式没有画布，用卡片主体做可见性判定：滚到附近才开始真渲染。 */
  const bodyRef = useRef<HTMLDivElement>(null)
  const [inView, setInView] = useState(autoStart === true)
  const [status, setStatus] = useState<CardResult | null>(null)
  /**
   * 渲染失败时环境那边的硬伤（核心包给的可执行句）。空数组 = 失败与环境无关（多半是代码问题）。
   * 与状态一起被清掉，所以重跑一次就重新判一次。
   */
  const [envHints, setEnvHints] = useState<string[]>([])
  const [showCode, setShowCode] = useState(false)
  /** 画布上已经有一幅画好的终态画面了（跑完那一刻置位；被作废 / 被淘汰时清零）。 */
  const [rendered, setRendered] = useState(false)
  /** 这一趟是真播（用户在看着动画演）。决定「要不要盖骨架屏」与按钮显示哪个图标。 */
  const [playing, setPlaying] = useState(false)
  /** 这一趟正在播、且被用户按了暂停（播放键随之变成「继续」）。 */
  const [paused, setPaused] = useState(false)
  /**
   * 播放速度：每张卡顶栏都有的档位菜单，选过的档作为用户偏好落盘（见 playback-speed.ts）。
   * speedRef 给异步建画布 / 重跑的 effect 读最新值；pausedRef 让「画布还没建好就按了暂停」也能生效。
   */
  const [speed, setSpeed] = useState<PlaybackSpeed>(() => playbackSpeedOf(loadPlaybackSpeed()))
  const speedRef = useRef<PlaybackSpeed>(speed)
  const pausedRef = useRef(false)
  // 按需取包的进展：只在这段代码用到了随包之外的库时才有值，且延迟 300ms 才显示——
  // 随包件（numpy / sympy）与磁盘缓存命中都是瞬时的事，闪一下提示反而像卡住了。
  const [loading, setLoading] = useState<string[] | null>(null)
  const [slowLoading, setSlowLoading] = useState(false)
  const loadingActive = loading !== null
  /**
   * 「让渲染 effect 重跑一次」的计数。
   *
   * 只有一种情况需要它：**被中断的卡**——那种卡第一次根本不会渲染（effect 直接 return），
   * 于是没有画布、`controls` 也是空的，用户点「手动播放」时够不到任何东西，只能靠这个计数
   * 把 effect 重新叫起来。其余情况一律**原地重跑**（effect 里的 `rerun`），不回炉重注册：
   * 重注册会和上一趟迟到的 `release()` 撞在一起，把新登记的那份误标成「有画布了」。
   */
  const [attempts, setAttempts] = useState(0)
  /** 按钮下一次触发的模式（手动播放）。effect 读一次就清回 auto。 */
  const modeRef = useRef<'auto' | 'manual'>('auto')
  /** 渲染 effect 把「原地重跑」与「当前那块画布」递出来给顶栏用（闭包变量 JSX 够不到）。 */
  const controls = useRef<{ rerun: (mode: 'manual') => void; surface: () => Surface | null } | null>(null)
  // 导出视频：两条路各有一套前置条件——
  //  - 本机渲染：就绪结论问 Host（带缓存），几十张卡各问一遍也不会各跑一遍探测；
  //  - Web导出：只看这一页有没有编解码能力（WebCodecs / MediaRecorder），核心包自己 probe。
  const [readiness, setReadiness] = useState<ExportReadiness | null>(null)
  /** 正在走哪条路（null = 没在导出）。两路互斥：同一时刻只有一份产物。 */
  const [exporting, setExporting] = useState<'local' | 'web' | null>(null)
  /** Web那条的进展：上游给什么原话就转什么（逐帧编码，进度由它算）。 */
  const [exportProgress, setExportProgress] = useState<string | null>(null)
  /** Web那条路此刻能不能用。null = 还没探完。 */
  const [webReady, setWebReady] = useState<boolean | null>(null)
  /**
   * 两条路各自的画质档位。存在 localStorage 里（见 storage.ts 的 loadExportQuality）：
   * 档位是**用户的偏好**，不是这张卡的属性——选过一次之后，别的卡、刷新之后都按它来。
   */
  const [localQuality, setLocalQuality] = useState<LocalQualityId>(() => localQualityOf(loadExportQuality().local).id)
  const [webQuality, setWebQuality] = useState<WebQualityId>(() => webQualityOf(loadExportQuality().web).id)
  const [exportNote, setExportNote] = useState<{ ok: boolean; text: string; path?: string } | null>(null)
  const empty = data.python.trim().length === 0
  /**
   * 全局默认引擎（配置面里选）：null = 还没读到。
   * 读到之前**不建画布**——否则 CE 用户的卡片会先用浏览器渲一遍再切走，白跑一趟。
   */
  const [defaultEngine, setDefaultEngine] = useState<Renderer | null>(null)
  /**
   * 这张卡临时切到的引擎（卡片头部那颗开关）。
   *
   * 为什么是组件状态而不是写全局：那颗开关是「我想就这张卡先看一眼另一种渲染」，
   * 写全局会广播给每一张卡、让全页一起重渲——用户没要求这个。配置面才是改全局的地方；
   * 这里只在当前卡片实例内生效，卸载即忘。切回与全局一致那一档时清空，之后跟着配置面走。
   */
  const [localEngine, setLocalEngine] = useState<Renderer | null>(null)
  const renderer = localEngine ?? defaultEngine
  /** CE 模式：本机渲出来的终帧图与 mp4、进行中的是哪一步、失败原因。 */
  const [ceStill, setCeStill] = useState<string | null>(null)
  const [ceVideo, setCeVideo] = useState<string | null>(null)
  const ceVideoRef = useRef<HTMLVideoElement>(null)
  const [ceBusy, setCeBusy] = useState<'still' | 'video' | null>(null)
  const [ceError, setCeError] = useState<string | null>(null)
  /** 同一 scene 的版本位置；没有 scene 参数时为 null（不参与版本槽）。 */
  const [sceneInfo, setSceneInfo] = useState<SceneVersionInfo | null>(null)
  /** 旧版是否被用户手动展开（默认折叠，省资源也不挡视线）。 */
  const [expandedOld, setExpandedOld] = useState(false)
  // Host 已先预检过一遍：ok:false 表示代码没过预检，卡片只显示错误、不再起画布重跑。
  const rejected = data.feedback !== undefined && !data.feedback.ok
  // 这次工具调用被宿主中断了（回执不是我们那套 JSON，而是「这次没跑成」的收尾文案）：
  // 那张卡照样在、代码照样能看，但**不自动渲染**——那一轮用户不要了，没必要替他烧算力。
  // 中断消息通常在卡片开始播之后几秒才到（宿主预检跑了一半被打断），届时这条会把它收掉：
  // 画布拆掉、回到「未渲染 + 说明」——宁可停得干脆，也不要留一块在跑的空白。
  const interrupted = data.interrupted === true
  // 回调走 ref：调用方每次渲染都会给新函数，进依赖数组会把渲染 effect 反复重启。
  const onResultRef = useRef(onResult)
  onResultRef.current = onResult

  /** 状态既落在卡片上，也回给调用方。 */
  const report = (next: CardResult): void => {
    // 失败时顺手看一眼环境：有硬伤（起不了解释器 / 没有 WebGL / 取包失败）就把话摆出来。
    // 一次失败只取一次——不订阅环境状态，几十张卡各挂一个订阅不划算，而失败那一刻的读数就够用了。
    setEnvHints(next.ok ? [] : renderBlockHints())
    setStatus(next)
    onResultRef.current?.(next)
  }

  /**
   * CE 失败时该说什么。Host 的 error 只会说「本机环境没有备齐」，而用户真正要知道的是**缺什么**；
   * 环境类失败就把缺项翻成人话摆出来，并指回配置面。其余失败照原话。
   */
  const ceFailureText = (result: ExportResult): string => {
    if (result.ok) return ''
    const missing = result.missing ?? []
    return result.reason === 'environment' && missing.length > 0
      ? t('ceMissing', { missing: missingLabels(missing, t) })
      : result.error ?? t('fail')
  }

  useEffect(() => {
    if (!loadingActive) {
      setSlowLoading(false)
      return
    }
    const timer = setTimeout(() => setSlowLoading(true), 300)
    return () => clearTimeout(timer)
  }, [loadingActive])

  // 就绪结论挂载即取：Host 有 TTL 缓存，这里不用协调「全页只取一次」。
  // 架子里的卡不挂导出功能，也就不问——否则一开架子就是 N 个 /ready 请求。
  const ready = readiness?.ready === true
  useEffect(() => {
    if (shelf) return
    let alive = true
    loadExportReadiness()
      .then((value) => {
        if (alive) setReadiness(value)
      })
      .catch((error) => {
        console.error('[manim-card] export readiness failed:', error)
        if (alive) setReadiness({ ready: false, missing: [] })
      })
    return () => {
      alive = false
    }
  }, [shelf])

  // 浏览器那条路的可用性：核心包的 probe 只看编解码能力（WebCodecs / MediaRecorder）。
  // 问一次就够——这几个能力在一次页面生命里不会变。架子不问（不挂导出）。
  useEffect(() => {
    if (shelf) return
    let alive = true
    browserVideo.probe()
      .then((verdict) => {
        if (alive) setWebReady(verdict.ready)
      })
      .catch((error) => {
        console.error('[manim-card] browser exporter probe failed:', error)
        if (alive) setWebReady(false)
      })
    return () => {
      alive = false
    }
  }, [shelf])

  // 全局默认引擎：配置面改它时所有卡片一起换（那是「默认值」的语义）。
  // 卡片头部那颗开关只改本卡的 `localEngine`，不经过这里、也不广播。
  useEffect(() => {
    const unsubscribe = subscribeRenderer(setDefaultEngine)
    void loadRenderer()
    return unsubscribe
  }, [])

  // 引擎切换等于换一条渲染路径：清掉上一趟的画面与错误，让新路径从头跑。
  useEffect(() => {
    setRendered(false)
    setStatus(null)
    setEnvHints([])
    setPlaying(false)
    setPaused(false)
    pausedRef.current = false
    setCeStill(null)
    setCeVideo(null)
    setCeBusy(null)
    setCeError(null)
  }, [renderer])

  // CE 的动画是一段 <video>：顶栏的速度菜单同样作用于它（视频出来后再设一次也生效）。
  useEffect(() => {
    const video = ceVideoRef.current
    if (video !== null) {
      try {
        video.playbackRate = speed
      } catch (error) {
        console.error('[manim-card] set video playbackRate failed:', error)
      }
    }
  }, [speed, ceVideo])

  // CE 没有画布可观察，改用卡片主体的可见性：滚到附近才排本机渲染，不然几十张卡一起跑 manim。
  useEffect(() => {
    const body = bodyRef.current
    if (body === null || autoStart === true) return
    const observer = new IntersectionObserver(
      (entries) => setInView(entries.some((entry) => entry.isIntersecting)),
      { rootMargin: '240px' },
    )
    observer.observe(body)
    return () => observer.disconnect()
  }, [autoStart])

  // 版本槽：同 scene 只展开最新版；旧版默认折叠（不建画布、不排渲染），可手动展开。
  // 架子里的卡不参与——那里已经只留最新版，再登记一次会在两个渲染面上互相覆盖。
  useEffect(() => {
    if (shelf || data.scene === undefined) return
    const refresh = () => setSceneInfo(sceneVersionInfo(data.callId))
    const unregister = registerSceneVersion({ scene: data.scene, callId: data.callId, seq: data.seq })
    refresh()
    const unsubscribe = subscribeSceneVersions(refresh)
    return () => {
      unsubscribe()
      unregister()
    }
  }, [shelf, data.scene, data.callId, data.seq])

  // 卡片架：本会话的卡在聊天那边一挂载就登记，卸载即注销。空代码的卡不上架，
  // 架子里的卡自己也不登记（见 props 里的 `shelf`）。
  useEffect(() => {
    if (shelf || data.python.trim().length === 0) return
    return registerShelfCard({
      callId: data.callId,
      seq: data.seq,
      stepKey: data.stepKey,
      python: data.python,
      ...(data.scene === undefined ? {} : { scene: data.scene }),
      ...(data.feedback === undefined ? {} : { feedback: data.feedback }),
      ...(data.interrupted === true ? { interrupted: true as const } : {}),
    })
  }, [shelf, data.callId, data.seq, data.stepKey, data.python, data.scene, data.feedback, data.interrupted])

  const collapsed = sceneInfo !== null && !sceneInfo.latest && !expandedOld

  // CE 模式：先渲终帧 PNG（快），用户点播放时再渲 mp4。
  // 只有滚到附近（或 autoStart）才排——切换引擎时全页卡片会一起重渲，不能几十张同时跑 manim。
  useEffect(() => {
    if (renderer !== 'ce' || empty || rejected) return
    if (collapsed) return
    if (data.interrupted === true && attempts === 0) return
    if (ceStill !== null || ceVideo !== null) return
    if (!autoStart && !inView) return
    let alive = true
    setCeBusy('still')
    setCeError(null)
    enqueueCe(() => requestStill(data.python, { quality: localQualityOf(localQuality).letter }))
      .then((result) => {
        if (!alive) return
        if (!result.ok) {
          setCeError(ceFailureText(result))
          return
        }
        const still = exportFileUrl(result.file)
        setCeStill(still)
        // CE 的「终帧」就是这张 PNG：共享出去，架子直接显示它，不再各跑一遍 manim。
        rememberFinalFrame(data.callId, still)
        setRendered(true)
        report({ ok: true, text: t('ok') })
      })
      .catch((error) => {
        console.error('[manim-card] CE still render failed:', error)
        if (alive) setCeError(error instanceof Error ? error.message : String(error))
      })
      .finally(() => {
        if (alive) setCeBusy(null)
      })
    return () => {
      alive = false
    }
  }, [renderer, collapsed, inView, autoStart, ceStill, ceVideo, data.python, data.callId, data.interrupted, attempts, empty, rejected, localQuality, t])

  // 上次导出过什么：卡片会随切会话 / 刷新页面被卸载重挂（滚出视口不再拆了，见 top 注），
  // 组件里的状态活不过那一趟——所以记录跟着 callId 落在 localStorage 里，挂载时捡回来。
  // 捡回来先只当「线索」：顺手问一下 Host 文件还在不在（不打开、不跑任何系统命令），
  // 不在了就把那条回执降级——拿一条早就失效的路径当真，比不显示更糟。
  useEffect(() => {
    if (shelf) return
    const record = loadExports()[data.callId]
    if (record === undefined) return
    let alive = true
    setExportNote({ ok: true, text: t('exportDone', { path: record.file }), path: record.file })
    revealExport(record.file, { checkOnly: true })
      .then((result) => {
        if (!alive || result.ok || result.code !== 'missing') return
        setExportNote({ ok: false, text: t('exportGone', { path: record.file }) })
      })
      .catch((error) => {
        // 问不到（Host 没起来之类）就不动它：宁可留一条可能过期的线索，也别误报成「文件没了」
        console.error('[manim-card] export record check failed:', error)
      })
    return () => {
      alive = false
    }
  }, [shelf, data.callId, t])

  /**
   * 第一条路：本机 manim CLI 真渲成 mp4，交回磁盘路径。`quality` 是 manim 自己的档位字母。
   * 与画布无关（源码交给 Host，Host 起本机进程），所以画布不在也能导。
   */
  const doLocalExport = (quality: LocalQualityId): void => {
    if (exporting !== null || !ready) return
    setLocalQuality(quality)
    setExporting('local')
    setExportNote(null)
    rememberExportQuality('local', quality)
    requestExport(data.python, { quality: localQualityOf(quality).letter })
      .then((result) => {
        if (result.ok) {
          setExportNote({ ok: true, text: t('exportDone', { path: result.file }), path: result.file })
          rememberExport(data.callId, result.file)
        } else {
          const error = result.reason === 'environment'
            ? missingLabels(result.missing ?? [], t)
            : result.error ?? t('fail')
          setExportNote({ ok: false, text: t('exportFailed', { error }) })
        }
      })
      .catch((error) => {
        console.error('[manim-card] export failed:', error)
        setExportNote({ ok: false, text: t('exportFailed', { error: error instanceof Error ? error.message : String(error) }) })
      })
      .finally(() => setExporting(null))
  }

  /**
   * Web导出：直接交给核心包自带的逐帧导出器（`browserVideo`）。
   *
   * 它不实时播，而是把代码收集成时间轴，按帧 `seek(t)` 出图再编码：产物帧率稳定、不受宿主
   * 卡顿影响，耗时也不等于动画时长。`seek` 会先把时间轴上的动画逐个 reset 再 interpolate，
   * 所以 Create / Transform / FadeIn 这些时间轴动画逐帧都对；只靠 dt 累积、没排进时间轴的
   * updater 推不动，那类写法在导出里会静止。
   *
   * 收集会在同一块场景上重跑一遍代码，核心包开跑前先清场，不会叠出两套物体；代价是导完
   * 卡片上停在收集完的那一帧（不是终态）。
   *
   * **耗时基本正比于「帧数 × 每帧像素」**：所以档位不是装饰——`quality` 决定目标高度与帧率
   * （见 export-quality.ts）。流畅档的每帧像素是高清的 4/9、帧数是它的一半，合起来只有
   * 2/9 的工作量，这也是它当默认档的原因。档位由核心包落实：它按 `video.height` 决定把
   * 画布放到多大，`video.fps` 决定每秒出几帧。
   *
   * 要一块活着的画布（从它上面取帧）；没有画布、或这台浏览器没有可用编码器时那行是灰的。
   * 产物是内存里的 Blob，直接落「下载」——没有磁盘路径，也就没有「在文件夹中显示」。
   */
  const doWebExport = (quality: WebQualityId): void => {
    const surface = controls.current?.surface() ?? null
    if (exporting !== null || surface === null || webReady !== true) return
    const preset = webQualityOf(quality)
    setWebQuality(quality)
    setExporting('web')
    setExportNote(null)
    setExportProgress(null)
    rememberExportQuality('web', quality)
    browserVideo.run({
      python: data.python,
      controller: {
        canvas: () => surface.canvas(),
        isRendered: () => surface.isRendered(),
        collect: (code) => surface.collect(code),
      },
      video: { height: preset.height, fps: preset.fps },
      onProgress: (note) => setExportProgress(note),
    })
      .then((result) => {
        if (!result.ok) {
          setExportNote({ ok: false, text: t('exportFailed', { error: result.error ?? t('fail') }) })
          return
        }
        if (result.kind === 'file') {
          // 核心包这条只出 Blob；留着这一支是为了类型收窄，也为了将来它改出磁盘路径时不用重写。
          setExportNote({ ok: true, text: t('exportDone', { path: result.path }), path: result.path })
          rememberExport(data.callId, result.path)
          return
        }
        saveBlob(result.blob, result.name)
        setExportNote({ ok: true, text: t('exportWebDone', { name: result.name }) })
      })
      .catch((error) => {
        console.error('[manim-card] browser export failed:', error)
        setExportNote({ ok: false, text: t('exportFailed', { error: error instanceof Error ? error.message : String(error) }) })
      })
      .finally(() => {
        setExporting(null)
        setExportProgress(null)
      })
  }

  /** 在系统的文件浏览器里定位导出的文件（macOS：Finder 里选中它）。打不开就如实回一条错误。 */
  const showInFolder = (): void => {
    const file = exportNote?.path
    if (file === undefined) return
    revealExport(file)
      .then((result) => {
        if (result.ok) return
        setExportNote({
          ok: false,
          text: result.code === 'missing'
            ? t('exportGone', { path: file })
            : t('revealFailed', { error: result.error }),
        })
      })
      .catch((error) => {
        console.error('[manim-card] reveal failed:', error)
        setExportNote({ ok: false, text: t('revealFailed', { error: error instanceof Error ? error.message : String(error) }) })
      })
  }

  useEffect(() => {
    const stage = stageRef.current
    if (stage === null || empty || rejected) return
    // CE 模式没有画布（本机渲 mp4，另一条 effect 管）；引擎还没读到也先不建。
    if (renderer !== 'web') return
    // 被新版替换的旧卡默认不渲染（展开后才跑）。
    if (collapsed) return
    // 被中断的调用不自动渲染：那一轮用户不要了，没必要替他烧算力。
    // 想在中断之后自己看，按「手动播放」——那一下会把 attempts 从 0 顶到 1，这条 effect 重跑，
    // 于是走到下面去（不再是「直接 return」这一支）。
    if (data.interrupted === true && attempts === 0) return

    let alive = true
    let surface: Surface | null = null
    /**
     * 这一趟怎么跑：自动（按规则抽签）、手动（用户点了播放，一定真播）。
     *
     * 放在闭包里而不是 state：它只在**发车那一刻**被读一次，进 state 只会多一轮渲染。
     * 按钮那侧改 `modeRef` 再叫本组件原地重跑，见 rerun。
     */
    let mode: 'auto' | 'manual' = modeRef.current
    modeRef.current = 'auto'
    /**
     * 这一趟的编号。`rerun` / 淘汰 / 卸载都会把它顶掉——在途的那些 `await` 醒来看一眼编号，
     * 不是自己那一趟就直接收摊。没有它的话，连按两次手动播放会让两个 run 抢同一块舞台。
     */
    let generation = 0

    /** 这一次该不该真播——判据全在 decidePlay 里（含「手动压过一切」那一条），这里只负责取数。 */
    const shouldPlay = (): boolean => decidePlay({
      live: data.live === true,
      spent: spent.has(data.callId),
      manual: mode === 'manual',
      fast: fast === true,
      batchTail: lane.isBatchTail(data.callId),
    })

    /** 把这一趟作废并把画布收掉。两个出口：调度器淘汰、用户手动播放打断。
     *  （卡片卸载不在这里——组件都要没了，setState 没有意义，cleanup 里自己收更干脆。） */
    const dropSurface = (): void => {
      generation += 1
      surface?.dispose()
      surface = null
      setRendered(false)
      setPlaying(false)
      setPaused(false)
      pausedRef.current = false
      setLoading(null)
    }

    /**
     * 轮到这张卡了（调度器发的许可）。**跑完必须 release**，否则整条队列停在这儿。
     *
     * `release` 要如实报「跑完时手里还有没有画布」——被打断的那趟画布已经收了，
     * 报 `true` 会让这张卡被当成「已经有画布」而永远不再排队（台上留一块空白加骨架屏）。
     */
    const run = (release: (hasCanvas: boolean) => void): void => {
      const mine = generation
      const play = shouldPlay()
      // **决定即记账**：这一次机会用掉了，之后不再重新抽签。
      //
      // 曾经这里有个「作废就把机会还回去」的例外，而那正是「滚出屏幕、等下再回来又从头演一遍」
      // 的成因：全页一条队列，滚出去时这一趟多半还排着队 → 作废 → 机会退回 → 回来重演。
      // 用户口径早就定了：**播到一半被打断也算它播过了，不补**。
      if (play) spent.add(data.callId)
      setPlaying(play)
      setRendered(false)

      void (async () => {
        try {
          // 极速与否只看**这一趟要不要演**：不演的那趟（自动落末帧）直接落终态；
          // 要演的那趟一律真演——手动播放点下去就是要看过程。
          // 画布工厂在核心包里（`manim-live`），本插件只持有那个页面级单例渲染器（见 ../renderer.ts）。
          const created = await manimRenderer().createSurface(stage, { fast: !play })
          // 建的过程中这一趟被作废了（被淘汰、卡片卸载）：当场释放，别泄漏上下文。
          if (!alive || mine !== generation) {
            created.dispose()
            return
          }
          // 播放速度与暂停状态在建画布期间可能被用户改过：在开跑前把最新的一份装上去。
          created.setSpeed(speedRef.current)
          if (pausedRef.current) created.pause()
          surface = created
          const result = await created.run(data.python, {
            onLoading: (names) => {
              if (alive && mine === generation) setLoading(names.length === 0 ? null : names)
            },
          })
          if (!alive || mine !== generation) return
          // cancelled = 轮到它之前画布就被拆了。这不是「渲染失败」，一个字都不该报出去，
          // 但**也不退还机会**（理由见上面记账那行）。
          if (result.cancelled === true) return
          setRendered(true)
          // 把终帧拍下来共享出去：右侧卡片架据此直接显示图片，不再为同一段代码建第二块画布。
          // 只拍成功的这一趟（被打断 / 作废的早就在上面 return 了）。
          if (result.ok) {
            const frame = surface?.snapshot()
            if (frame !== undefined && frame !== null) rememberFinalFrame(data.callId, frame)
          }
          report(result.ok ? { ok: true, text: t('ok') } : { ok: false, text: result.error ?? t('fail') })
        } catch (error) {
          console.error('[manim-card] card render failed:', error)
          if (alive && mine === generation) {
            report({ ok: false, text: error instanceof Error ? error.message : String(error) })
          }
        } finally {
          if (alive && mine === generation) {
            setLoading(null)
            setPlaying(false)
            setPaused(false)
            pausedRef.current = false
          }
          // 如实报「手里还有没有画布」：被打断的那趟已经收掉了，报 false 才会重新排队。
          release(alive && mine === generation && surface !== null)
        }
      })()
    }

    lane.register(
      { callId: data.callId, seq: data.seq, stepKey: data.stepKey },
      // `autoStart` 的卡直接报「可见」，不摆观察者——那时再等视口会把渲染吊在半路。
      { visible: autoStart === true, willing: true, hasCanvas: false },
      { run, evict: dropSurface },
    )

    /**
     * 原地再跑一趟（手动播放）。
     *
     * **不回炉重注册**：重注册会把 `visible` 覆盖成传进去的那个值——聊天那一侧传的是
     * `autoStart === true`，也就是 false，这张卡于是丢掉真实可见性，要等下一次
     * IntersectionObserver 回调才回来；顺带还会把这一批的静默期重新计时。
     * 只把 `hasCanvas` 报回 false，调度器自然把它重新排进队。
     */
    const rerun = (next: 'manual'): void => {
      mode = next
      setStatus(null)
      dropSurface()
      lane.update(data.callId, { hasCanvas: false })
    }
    // 顶栏按钮长在 JSX 里，够不到上面的闭包，从这里递出去。
    // `surface` 走取值函数而不是直接存那块画布：它会被 `dropSurface` 换掉（被淘汰），
    // 存快照就会拿到一块已经 dispose 的画布。
    controls.current = { rerun, surface: () => surface }

    const observer = new IntersectionObserver(
      (entries) => {
        // 只**报**可见性，不再决定生死——拆不拆画布是调度器按上限说了算（滚出视口不拆）。
        lane.update(data.callId, { visible: entries.some((entry) => entry.isIntersecting) })
      },
      { rootMargin: '240px' }, // 提前一屏登记「可见」，滚到时不至于白等
    )
    observer.observe(stage)

    return () => {
      alive = false
      observer.disconnect()
      controls.current = null
      lane.unregister(data.callId)
      // 卸载这里不走 dropSurface：组件都要没了，setState 没有意义。
      generation += 1
      surface?.dispose()
      surface = null
    }
  }, [renderer, collapsed, data.python, data.callId, data.seq, data.stepKey, data.interrupted, empty, rejected, attempts, t, autoStart, fast])

  if (empty) {
    return (
      <div className="mr-chatcard" data-mr-call-id={data.callId}>
        <div className="mr-chatcard-foot">
          <FootRow tone="error">{t('badCard')}</FootRow>
        </div>
      </div>
    )
  }

  // 旧版默认折叠：只留一行「第 N 版 · 已被最新版替换」，不建画布、不排渲染。
  if (collapsed && sceneInfo !== null) {
    return (
      <div className="mr-chatcard is-superseded" data-mr-call-id={data.callId}>
        <div className="mr-chatcard-head">
          <span className="mr-chatcard-label">{label ?? t('cardLabel')}</span>
          <span className="mr-chatcard-version">
            {t('superseded', { version: sceneInfo.version, latest: sceneInfo.latestVersion })}
          </span>
          <span className="mr-chatcard-spacer" />
          <button
            className="mr-iconbtn"
            type="button"
            aria-label={t('showOldVersion')}
            title={t('showOldVersion')}
            onClick={() => setExpandedOld(true)}
          >
            <History size={15} strokeWidth={1.6} />
          </button>
        </div>
      </div>
    )
  }

  const toggleCode = (
    <button
      className="mr-iconbtn"
      type="button"
      aria-label={showCode ? t('hideCode') : t('showCode')}
      aria-pressed={showCode}
      title={showCode ? t('hideCode') : t('showCode')}
      onClick={() => setShowCode((open) => !open)}
    >
      <CodeXml size={15} strokeWidth={1.6} />
    </button>
  )

  if (rejected) {
    return (
      <div className="mr-chatcard" data-mr-call-id={data.callId}>
        <div className="mr-chatcard-head">
          <span className="mr-chatcard-label">{label ?? t('cardLabel')}</span>
          <span className="mr-chatcard-spacer" />
          {actions}
          {!shelf && toggleCode}
        </div>
        {showCode && <div className="mr-chatcard-code"><CodeView code={data.python} t={t} /></div>}
        {/* 「未通过预检」这件事本身就是报错——按底栏的统一口径出：叉号 + 原话 */}
        <div className="mr-chatcard-foot">
          <FootRow tone="error" role="alert">{`${t('rejected')}：${data.feedback?.error ?? t('fail')}`}</FootRow>
        </div>
      </div>
    )
  }

  // 取包的进展盖在画布正中（见下面的浮层），顶栏不再放状态——状态统一收在底部（见 FootRow）。
  const loadingNames = loading === null ? null : loading.join('、')
  const takingPackages = slowLoading && loadingNames !== null

  // 导出：点开是一个两行菜单——两条路各占一行，**灰着的那行也说得出为什么**（比把按钮整体置灰有用）。
  // 本机那行看本机环境（Python / manim / manim 库 / FFmpeg）；Web那行只看这一页的编解码能力。
  // 两行都带二级菜单（画质档位）：选了哪一档就直接按那档开始导出，档位会被记住。
  const localCopy = localQualityCopy(t)
  const webCopy = webQualityCopy(t)
  const localDetail = readiness === null
    ? t('exportLocalChecking')
    : readiness.ready
      ? localCopy[localQuality].title
      : readiness.missing.length > 0
        ? t('exportLocalMissing', { missing: missingLabels(readiness.missing, t) })
        : t('exportLocalUnknown')
  const webDetail = webReady === null
    ? t('exportWebProbing')
    : webReady
      ? webCopy[webQuality].title
      : t('exportWebUnsupported')
  const exportItems: MenuRow[] = [
    {
      id: 'local',
      title: t('exportLocalTitle'),
      detail: localDetail,
      disabled: !ready,
      children: LOCAL_QUALITIES.map((quality) => ({
        // 子项 id 带前缀：一级、二级的行共用一张 id 索引（菜单要按 id 摆二级面板）
        id: `local-${quality.id}`,
        title: localCopy[quality.id].title,
        detail: localCopy[quality.id].detail,
        checked: quality.id === localQuality,
        onSelect: () => doLocalExport(quality.id),
      })),
    },
    {
      id: 'web',
      title: t('exportWebTitle'),
      detail: webDetail,
      disabled: webReady !== true,
      children: WEB_QUALITIES.map((quality) => ({
        id: `web-${quality.id}`,
        title: webCopy[quality.id].title,
        detail: webCopy[quality.id].detail,
        checked: quality.id === webQuality,
        onSelect: () => doWebExport(quality.id),
      })),
    },
  ]
  const exportButton = (
    <MenuButton
      label={t('exportVideo')}
      icon={<Download size={15} strokeWidth={1.6} />}
      busy={exporting !== null}
      items={exportItems}
    />
  )

  // 底部状态栏的内容：渲染只在**失败**时出一条（成功不必吭声，画面本身就是回执）；
  // 导出是用户主动发起的长活儿，从进行中到成功/失败全程有回执；被中断的调用常驻一条说明。
  // 三者都在时上下几行。
  const renderFailed = status !== null && !status.ok
  const hasFoot = renderFailed || interrupted || exporting !== null || exportNote !== null || ceError !== null

  /** 导出进行中那一行的话：本机只有一句；浏览器那条把上游的进度原话转过来。 */
  const exportBusyText = exporting === 'local'
    ? t('exportBusy')
    : exportProgress === null
      ? t('exportWebBusy')
      : t('exportWebBusyNote', { note: exportProgress })

  // 被中断的卡在「还没手动播过」之前连画布都不摆——一块空边框看着像渲染坏了，
  // 跟未通过预检那张卡一个形状（头 + 说明）反而更清楚。
  const showStage = !interrupted || attempts > 0
  // 骨架屏：想渲染、还没画好、而且**不是在真播**（真播时用户就是要看过程，别盖住）。
  // 它同时盖住两种时刻：排队等许可，以及极速重跑的那一段——后者会把一串中间态频闪出来
  //（极速只是把动画时长压到 0，每个 play 仍然各画一帧），只有盖住才只剩「骨架 → 终态」。
  const skeleton = renderer === 'web' && showStage && !rendered && !playing

  // 播放速度菜单：每张卡顶栏都有（不是设置页的全局项）。选一档立刻作用到当前播放 / 之后的手动重播，
  // 并作为用户偏好记下来（下一张卡、刷新之后沿用）。
  const changeSpeed = (next: PlaybackSpeed): void => {
    speedRef.current = next
    setSpeed(next)
    rememberPlaybackSpeed(String(next))
    controls.current?.surface()?.setSpeed(next)
  }
  const speedItems: MenuRow[] = PLAYBACK_SPEEDS.map((option) => ({
    id: `speed-${option}`,
    title: speedLabel(option),
    detail: option < 1 ? t('speedSlow') : option > 1 ? t('speedFast') : t('speedNormal'),
    checked: option === speed,
    onSelect: () => changeSpeed(option),
  }))
  const speedButton = (
    <MenuButton
      label={t('playbackSpeedTitle', { speed: speedLabel(speed) })}
      text={speedLabel(speed)}
      triggerClassName="mr-speed-btn"
      items={speedItems}
    />
  )

  /**
   * 播放键。几种状态共用一个键：
   * - 没在播 → ▶ **手动播放**：一定真播一遍（跟自动那套规则无关）。
   * - 正在播 → ⏸ **暂停**：把这一趟定在当前帧；暂停中再点 → ▶ **继续**，从原处接着播。
   */
  /** CE：按需渲整段 mp4（终帧已经显示着，这里只补动画）。 */
  const startCeVideo = (): void => {
    if (renderer !== 'ce' || ceBusy !== null || ceVideo !== null) return
    setCeBusy('video')
    setCeError(null)
    enqueueCe(() => requestExport(data.python, { quality: localQualityOf(localQuality).letter }))
      .then((result) => {
        if (!result.ok) {
          setCeError(ceFailureText(result))
          return
        }
        setCeVideo(exportFileUrl(result.file))
      })
      .catch((error) => {
        console.error('[manim-card] CE video render failed:', error)
        setCeError(error instanceof Error ? error.message : String(error))
      })
      .finally(() => {
        setCeBusy(null)
      })
  }

  const onPlayButton = (): void => {
    // CE 模式：点播放 = 渲 mp4（静止不动的图先看着，按需要动画）。
    if (renderer === 'ce') {
      startCeVideo()
      return
    }
    if (playing) {
      if (paused) {
        pausedRef.current = false
        setPaused(false)
        controls.current?.surface()?.resume()
      } else {
        pausedRef.current = true
        setPaused(true)
        controls.current?.surface()?.pause()
      }
      return
    }
    pausedRef.current = false
    setPaused(false)
    // 被中断的卡先前压根没渲染（effect 直接 return 了），得先把那条 effect 叫起来。
    if (interrupted && attempts === 0) {
      modeRef.current = 'manual'
      setAttempts(1)
      return
    }
    controls.current?.rerun('manual')
  }

  /**
   * 卡片头部的引擎开关：**只切这一张卡的临时预览**，不写 Host、不广播。
   * 切到 CE 需要本机环境就绪；未就绪时按钮禁用并说明原因。
   */
  const ceBlocked = readiness?.ready !== true
  const onToggleEngine = (): void => {
    if (renderer === null) return
    const next: Renderer = renderer === 'ce' ? 'web' : 'ce'
    if (next === 'ce' && ceBlocked) return
    setLocalEngine(next === defaultEngine ? null : next)
  }
  const engineTitle = renderer === null
    ? t('engineLoading')
    : renderer === 'ce'
      ? t('engineToWeb')
      : ceBlocked
        ? t('engineSwitchBlocked')
        : t('engineToCe')

  const playButtonLabel = renderer === 'ce'
    ? t('cePlay')
    : playing
      ? (paused ? t('resumePlayback') : t('pausePlayback'))
      : t('manualPlay')

  return (
    <div className="mr-chatcard" data-mr-call-id={data.callId}>
      <div className="mr-chatcard-head">
        <span className="mr-chatcard-label">{label ?? t('cardLabel')}</span>
        <span className="mr-chatcard-spacer" />
        {actions}
        {expandedOld && sceneInfo !== null && !sceneInfo.latest && (
          <button
            className="mr-engine-toggle is-superseded"
            type="button"
            title={t('hideOldVersion')}
            onClick={() => setExpandedOld(false)}
          >
            {t('oldVersionTag')}
          </button>
        )}
        {!shelf && (
          <button
            className={`mr-engine-toggle${renderer === 'ce' ? ' is-ce' : ''}`}
            type="button"
            aria-label={engineTitle}
            title={engineTitle}
            disabled={renderer === null || (renderer === 'web' && ceBlocked)}
            onClick={onToggleEngine}
          >
            {renderer === null ? '…' : renderer === 'ce' ? t('engineCeShort') : t('engineWebShort')}
          </button>
        )}
        {!shelf && speedButton}
        {!shelf && (renderer !== 'ce' || (ceStill !== null && ceVideo === null)) && (
          <button
            className="mr-iconbtn"
            type="button"
            aria-label={playButtonLabel}
            title={playButtonLabel}
            // 浏览器导出期间不许重跑 / 切换：那会把正在取帧的那块场景换掉，导出就是半截。
            // CE 正在渲 mp4 时也不许再点。
            disabled={exporting === 'web' || (renderer === 'ce' && ceBusy !== null)}
            onClick={onPlayButton}
          >
            {renderer !== 'ce' && playing && !paused
              ? <Pause size={15} strokeWidth={1.6} />
              : <Play size={15} strokeWidth={1.6} />}
          </button>
        )}
        {!shelf && toggleCode}
        {/* 架子是浏览面（像幻灯片）：速度 / 播放 / 代码 / 导出都留在聊天卡上，窄栏里只留定位。
            要动手就点定位回聊天，那里什么都有。 */}
        {!shelf && exportButton}
      </div>
      {/* 画布与代码同一块位置：切的是视图，不是把代码挤进内容里。画布保持挂载，
          切回来接着看，不必重跑一遍 Pyodide。
          滚出视口**不拆**——拆不拆由调度器按画布上限说了算（见 render-queue.ts）。 */}
      <div className="mr-chatcard-body" ref={bodyRef}>
        {renderer === 'ce' ? (
          <div className="mr-stage mr-stage-video">
            {ceVideo !== null ? (
              <video ref={ceVideoRef} className="mr-video" src={ceVideo} controls autoPlay playsInline preload="metadata" />
            ) : ceStill !== null ? (
              <img className="mr-video" src={ceStill} alt="" />
            ) : null}
            {ceBusy !== null && ceVideo === null && (
              <div className="mr-canvas-loading" role="status" title={t('ceRenderingHint')}>
                <span className="mr-canvas-loading-pill">
                  <span className="mr-spinner" aria-hidden="true" />
                  <span className="mr-canvas-loading-text">
                    {ceBusy === 'still' ? t('ceRenderingStill') : t('ceRenderingVideo')}
                  </span>
                </span>
              </div>
            )}
          </div>
        ) : (
          showStage && <div className="mr-stage" ref={stageRef} />
        )}
        {showCode && <div className="mr-code-pane"><CodeView code={data.python} t={t} /></div>}
        {/* 骨架屏：块状、不带文字。**不能写字**——这会儿是「动画在跑」，不是「在下载什么」，
            写「正在加载」会跟取包那条撞车（那条才是真的在取东西）。 */}
        {skeleton && !showCode && (
          <div className="mr-canvas-skeleton" aria-hidden="true">
            <span className="mr-skel mr-skel-circle" />
            <span className="mr-skel mr-skel-square" />
            <span className="mr-skel mr-skel-triangle" />
          </div>
        )}
        {/* 取包进度盖在画布正中：这会儿画布还是空的，视线本来就在中间；
            换成左下角只要改 .mr-canvas-loading 的对齐（见 styles.css）。 */}
        {takingPackages && loadingNames !== null && (
          <div className="mr-canvas-loading" role="status" title={t('loadingPackagesHint', { names: loadingNames })}>
            <span className="mr-canvas-loading-pill">
              <span className="mr-spinner" aria-hidden="true" />
              <span className="mr-canvas-loading-text">{t('loadingPackages', { names: loadingNames })}</span>
            </span>
          </div>
        )}
      </div>
      {/* 底部状态栏：渲染失败、被中断的调用，都长在这一条上 */}
      {hasFoot && (
        <div className="mr-chatcard-foot">
          {renderFailed && <FootRow tone="error" role="alert">{status.text}</FootRow>}
          {/* 失败与环境有关时补一条：错在代码还是错在机器，用户要能当场分开——
              否则「渲染失败」这四个字只会把人引去改代码，而缺的是 WebGL 或那 13 MB 的运行时常量。 */}
          {renderFailed && envHints.length > 0 && (
            <FootRow tone="warn" role="status" className="is-envhint">
              <div className="mr-chatcard-envhint">
                <span>{t('renderEnvBlocked')}</span>
                <ul className="mr-chatcard-envlist">
                  {envHints.map((hint) => <li key={hint}>{hint}</li>)}
                </ul>
              </div>
            </FootRow>
          )}
          {ceError !== null && (
            <FootRow tone="error" role="alert">{t('ceFailed', { error: ceError })}</FootRow>
          )}
          {interrupted && (
            <FootRow tone="warn" role="status">
              <Tip label={t('interruptedHint')} align="start" wide>{t('interrupted')}</Tip>
            </FootRow>
          )}
          {exporting !== null && <FootRow tone="busy" role="status">{exportBusyText}</FootRow>}
          {exporting === null && exportNote !== null && (exportNote.ok && exportNote.path !== undefined ? (
            <FootRow tone="ok" role="status">
              {/* 路径本身就是唯一的入口：悬浮出气泡、点击在文件浏览器里选中它。
                  旁边不再放「复制 / 打开文件夹」两个键——那是同一个动作的第三、第四个说法，
                  悬停已经说清楚了。 */}
              <Tip label={t('revealHint')} align="start" className="mr-chatcard-pathwrap">
                <button
                  type="button"
                  className="mr-chatcard-path"
                  onClick={showInFolder}
                >
                  {exportNote.text}
                </button>
              </Tip>
            </FootRow>
          ) : (
            // 浏览器导出只有文件名（Blob 落「下载」），没有可点的路径——成功就只报文件名。
            <FootRow tone={exportNote.ok ? 'ok' : 'error'} role={exportNote.ok ? 'status' : 'alert'}>{exportNote.text}</FootRow>
          ))}
        </div>
      )}
    </div>
  )
}